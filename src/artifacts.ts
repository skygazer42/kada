import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import type { TaskStatus } from './client.js';
import { Workspace,type PathSnapshot,type FileSnapshot } from './workspace.js';
import type { GoalState } from './goal.js';
import { publishAssistantBytes } from './assistant-files.js';

export type WorkDeliverySnapshot={id:string;summary:string;completedAt:number;workspace:string;artifacts:{path:string;binding:string;snapshot:PathSnapshot;unavailable?:true}[]};
export function artifactBinding(goal:GoalState,path:string,snapshot:PathSnapshot){return createHash('sha256').update(JSON.stringify({revision:goal.revision,candidate:goal.candidate,proof:goal.mechanical,verification:goal.verification,path,snapshot})).digest('hex');}
const matches=(a:PathSnapshot,b:PathSnapshot)=>a.bytes===b.bytes&&a.sha256===b.sha256&&('kind' in a?a.entries:undefined)===('kind' in b?b.entries:undefined);

/** Copies only declared verified outputs; retries reuse fixed bytes and never overwrite a different version. */
export async function retainArtifacts(workspace:Workspace,goal:GoalState,directory:string):Promise<WorkDeliverySnapshot>{
  if(goal.phase!=='completed'||!goal.candidate||goal.candidate.revision!==goal.revision||!goal.mechanical?.passed||!goal.verification)throw new ArtifactError(409,'Only a verified completed delivery can be retained.');
  const store=await Workspace.open(directory),artifacts:WorkDeliverySnapshot['artifacts']=[];
  const inspect=async(path:string)=>{try{return await store.inspectTree(path);}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return;throw error;}};
  const copy=async(file:FileSnapshot,path:string)=>{
    const prior=await inspect(path);if(prior){if(!matches(prior.root,file))throw new ArtifactError(409,'A retained artifact changed; its original copy was not overwritten.');return;}
    const original=await workspace.readBinarySnapshot(file.path,file.bytes);if(!matches(original.file,file))throw new ArtifactError(409,'The original artifact changed while being retained.');
    await publishAssistantBytes(store,path,original.data);
  };
  for(const [index,artifact] of goal.candidate.artifacts.entries()){
    const path=await workspace.path(artifact),saved=goal.mechanical.files.find(file=>file.path===path)??goal.mechanical.directories?.find(file=>file.path===path);
    if(!saved)throw new ArtifactError(409,'This artifact is outside the verified scope.');
    const destination=await store.path(join(String(index),basename(path))),snapshot={...saved,path:destination};
    const record={path:relative(workspace.root,path),binding:artifactBinding(goal,path,saved),snapshot};
    const prior=await inspect(destination);if(prior&&matches(prior.root,saved)){artifacts.push(record);continue;}
    let original;try{original=await workspace.inspectTree(path);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
    if(!original||!matches(original.root,saved)){artifacts.push({...record,unavailable:true});continue;}
    if('kind' in saved){
      await mkdir(destination,{recursive:true});for(const folder of original.directories)await mkdir(await store.path(join(destination,relative(path,folder))),{recursive:true});
      for(const file of original.files)await copy(file,await store.path(join(destination,relative(path,file.path))));
    }else await copy(saved,destination);
    if(!matches((await store.inspectTree(destination)).root,saved))throw new ArtifactError(409,'The retained artifact does not match its verified bytes.');
    artifacts.push(record);
  }
  return {id:goal.candidate.id,summary:goal.candidate.summary,completedAt:goal.verification.completedAt,workspace:store.root,artifacts};
}

export class ArtifactError extends Error {
  constructor(readonly status: 400 | 404 | 409, message: string) { super(message); }
}

/** Recheck the bytes on every open; a completed task does not keep a mutable file verified. */
export async function artifactTarget(status: TaskStatus, index: number,deliveryId?:string) {
  if(deliveryId!==undefined){
    const delivery=status.deliveries.find(delivery=>delivery.id===deliveryId),artifact=delivery?.artifacts[index];
    if(!Number.isSafeInteger(index)||index<0||!delivery||!artifact)throw new ArtifactError(404,'Artifact delivery not found.');
    if(artifact.unavailable)throw new ArtifactError(409,'The original artifact was missing or changed before it could be retained.');
    const workspace=await Workspace.open(delivery.workspace,{create:false}).catch(error=>{if((error as NodeJS.ErrnoException).code==='ENOENT')throw new ArtifactError(409,'The retained delivery is missing.');throw error;});if(workspace.root!==delivery.workspace)throw new ArtifactError(409,'The retained delivery location changed.');
    const path=await workspace.path(artifact.snapshot.path);let current;
    try{current=await workspace.inspectPath(path);}catch{throw new ArtifactError(409,'This retained artifact is missing or changed.');}
    if(!matches(current,artifact.snapshot))throw new ArtifactError(409,'This retained artifact changed after verification.');
    return {index,path,workspace:workspace.root,name:basename(artifact.path),kind:'kind' in artifact.snapshot?'directory' as const:'file' as const,bytes:current.bytes,sha256:current.sha256,deliveryId};
  }
  const goal = status.goal;
  const artifact = goal?.candidate?.artifacts[index];
  if (!Number.isSafeInteger(index) || index < 0 || artifact === undefined) throw new ArtifactError(404, 'Artifact not found.');
  const workspace = await Workspace.open(status.workspace, {create:false});
  const path = await workspace.path(artifact);
  if (status.status !== 'completed' || !goal?.mechanical?.passed || goal.candidate?.revision !== goal.revision) {
    throw new ArtifactError(409, 'This candidate has not been verified for delivery.');
  }
  const file = goal.mechanical.files.find(file => file.path === path);
  const directory = goal.mechanical.directories?.find(file => file.path === path);
  const saved = file ?? directory;
  if (!saved) throw new ArtifactError(409, 'This artifact is outside the verified scope.');
  let current;
  try { current = await workspace.inspectPath(path); }
  catch { throw new ArtifactError(409, 'This artifact is missing or changed after verification.'); }
  if (saved.bytes !== current.bytes || saved.sha256 !== current.sha256 ||
      (directory && (!('kind' in current) || current.entries !== directory.entries))) {
    throw new ArtifactError(409, 'This artifact changed after verification.');
  }
  return {index, path,workspace:workspace.root, name:basename(path), kind:directory ? 'directory' as const : 'file' as const, bytes:current.bytes, sha256:current.sha256};
}

export async function artifactList(status: TaskStatus,history=false) {
  const current=await Promise.all((status.goal?.candidate?.artifacts ?? []).map(async (path,index) => {
    try { return {...await artifactTarget(status,index), state:'verified' as const}; }
    catch (error) {
      return {index,path:resolve(status.workspace,path),name:basename(path),state:status.status === 'completed' ? 'changed' as const : 'unverified' as const,
        reason:error instanceof Error ? error.message : 'Artifact unavailable.'};
    }
  }));
  if(!history)return current;
  const previous=await Promise.all(status.deliveries.flatMap(delivery=>delivery.artifacts.map(async(artifact,index)=>{
    try{return {...await artifactTarget(status,index,delivery.id),state:'verified' as const,completedAt:delivery.completedAt};}
    catch(error){if(!(error instanceof ArtifactError))throw error;return {index,deliveryId:delivery.id,path:artifact.snapshot.path,name:basename(artifact.path),state:'changed' as const,reason:error.message,completedAt:delivery.completedAt};}
  })));
  return [...current,...previous];
}

export function openLocalPath(path: string, kind: 'file' | 'directory', reveal = false) {
  // Executable formats are revealed in their folder; opening an artifact never runs its script.
  const document = /\.(txt|md|json|csv|pdf|png|jpe?g|gif|webp|docx|xlsx|pptx|wav)$/i.test(extname(path));
  const folder = reveal || kind === 'directory' || !document;
  const command = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? [folder && kind === 'file' ? '/select,' + path : path]
    : process.platform === 'darwin' ? [...(folder && kind === 'file' ? ['-R'] : []),path]
    : [folder && kind === 'file' ? dirname(path) : path];
  return new Promise<void>((resolve,reject) => {
    const child = spawn(command,args,{detached:true,stdio:'ignore'});
    child.once('error',reject);
    child.once('spawn',() => { child.unref(); resolve(); });
  });
}
