import { createHash } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { isAbsolute,posix,relative,resolve,sep } from 'node:path';
import { Workspace } from './workspace.js';

export type RoutineFilesCheck={paths:string[]};
type FileEntry={path:string;kind:'file'|'directory'|'missing';bytes?:number;sha256?:string};
export type RoutineFilesSample={sha256:string;entries:FileEntry[]};
export type RoutineFilesChange={paths:string[];sha256:string;changes:(FileEntry&{change:'created'|'modified'|'deleted'})[];totalChanges:number;truncated?:true};
const maxEntries=2000,maxBytes=64*1024*1024;
const inside=(root:string,path:string)=>{const rel=relative(root,path);return rel===''||!rel.startsWith(`..${sep}`)&&rel!=='..'&&!isAbsolute(rel);};

export function normalizeRoutineFiles(input:unknown):RoutineFilesCheck {
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>key!=='paths'))throw new Error('Choose explicit project-relative file or directory paths.');
  const {paths}=input as Record<string,unknown>;
  if(!Array.isArray(paths)||!paths.length||paths.length>16||paths.some(path=>typeof path!=='string'||!path.trim()||path.length>2048||/[\u0000-\u001f\u007f:*?\[\]{}]/.test(path)||/^(?:[\\/]|[A-Za-z]:)/.test(path)))throw new Error('Choose one to sixteen relative paths without wildcards or control characters.');
  const normalized=(paths as string[]).map(path=>posix.normalize(path.replaceAll('\\','/')).replace(/\/$/,''));
  const identity=(path:string)=>process.platform==='win32'?path.toLowerCase():path;
  if(normalized.some(path=>path==='..'||path.startsWith('../'))||new Set(normalized.map(identity)).size!==normalized.length)throw new Error('File watch paths must be distinct and stay inside the project.');
  return {paths:normalized.sort()};
}

export async function sampleRoutineFiles(workspace:string,check:RoutineFilesCheck,dataDir:string,signal:AbortSignal):Promise<RoutineFilesSample> {
  const files=await Workspace.open(workspace,{create:false});if(files.root!==workspace)throw new Error('The original file watch workspace changed.');
  const exclude=[resolve(workspace,'.git'),...(inside(workspace,resolve(dataDir))?[resolve(dataDir)]:[])];
  const entries=new Map<string,FileEntry>();let bytes=0;
  const add=(entry:FileEntry)=>{if(!entries.has(entry.path)){bytes+=entry.bytes??0;if(entries.size>=maxEntries||bytes>maxBytes)throw new Error('File watches support at most 2000 entries and 64 MiB per check.');entries.set(entry.path,entry);}};
  const targets:{input:string;absolute:string}[]=[];
  for(const input of check.paths){
    signal.throwIfAborted();const absolute=await files.path(input);
    if(exclude.some(root=>inside(root,absolute)))throw new Error('Choose project inputs outside Git and Kada runtime state.');
    targets.push({input,absolute});
  }
  for(const {input,absolute} of targets.filter(target=>!targets.some(parent=>parent!==target&&inside(parent.absolute,target.absolute)))){
    signal.throwIfAborted();
    try {
      const tree=await files.inspectTree(input,undefined,{exclude,maxEntries:maxEntries-entries.size,maxBytes:maxBytes-bytes,signal});
      const name=(path:string)=>relative(workspace,path).split(sep).join('/')||'.';
      if('kind' in tree.root){add({path:name(tree.root.path),kind:'directory'});for(const directory of tree.directories)add({path:name(directory),kind:'directory'});}
      for(const file of tree.files)add({path:name(file.path),kind:'file',bytes:file.bytes,sha256:file.sha256});
    } catch(error){
      if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;
      // Only a missing selected root is a state; a disappearing child invalidates the sample.
      try{await lstat(absolute);}catch(current){
        if((current as NodeJS.ErrnoException).code!=='ENOENT')throw current;
        add({path:input,kind:'missing'});continue;
      }
      throw error;
    }
  }
  signal.throwIfAborted();const sorted=[...entries.values()].sort((a,b)=>a.path.localeCompare(b.path));
  return {sha256:createHash('sha256').update(JSON.stringify(sorted)).digest('hex'),entries:sorted};
}

export function routineFilesChange(check:RoutineFilesCheck,previous:RoutineFilesSample,current:RoutineFilesSample):RoutineFilesChange {
  const before=new Map(previous.entries.map(entry=>[entry.path,entry])),after=new Map(current.entries.map(entry=>[entry.path,entry]));
  const changes:RoutineFilesChange['changes']=[];
  for(const path of [...new Set([...before.keys(),...after.keys()])].sort()){
    const old=before.get(path),next=after.get(path);if(JSON.stringify(old)===JSON.stringify(next))continue;
    const change=!next||next.kind==='missing'?'deleted':!old||old.kind==='missing'?'created':'modified';
    changes.push({...(next??old!),change});
  }
  return {paths:[...check.paths],sha256:current.sha256,changes:changes.slice(0,50),totalChanges:changes.length,...(changes.length>50?{truncated:true as const}:{})};
}
