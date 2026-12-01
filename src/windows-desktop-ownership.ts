import { createHash,randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { mkdir,unlink,writeFile } from 'node:fs/promises';
import { userInfo } from 'node:os';
import { join,resolve } from 'node:path';
import lockfile from 'proper-lockfile';
import { z } from 'zod';
import { atomicJson,readJson } from './util.js';

// proper-lockfile 4.1.2 (MIT) owns atomic mkdir/lock health; real release stays Windows-MCP's.
// Exact installed source and the retained-lock adaptation: third_party/WindowsMCP/OWNERSHIP-SOURCES.json.
const ownerSchema=z.object({version:z.literal(1),session:z.string().regex(/^(?:win|cua)-[a-f0-9]{64}$/),instance:z.string().uuid(),driver:z.string().regex(/^[a-f0-9]{64}$/).optional()}).strict();
export const windowsDesktopOwnershipDirectory=()=>join(userInfo().homedir,'.kada','desktop-ownership');
export const desktopOwnershipRecordSchema=ownerSchema;
export function desktopOwnershipPaths(session:string,directory=windowsDesktopOwnershipDirectory()){
  if(!/^(?:win|cua)-[a-f0-9]{64}$/.test(session))throw new Error('Use the original local desktop session identity.');
  const root=resolve(directory),resource=join(root,createHash('sha256').update(session).digest('hex'));
  return {root,resource,lock:resource+'.lock',record:resource+'.owner.json'};
}

export async function acquireWindowsDesktopOwnership(session:string,onLost:()=>void,directory=windowsDesktopOwnershipDirectory()){
  if(!/^(?:win|cua)-[a-f0-9]{64}$/.test(session))throw new Error('Use the original local desktop session identity.');
  const root=resolve(directory);
  await mkdir(root,{recursive:true,mode:0o700});
  const path=join(root,createHash('sha256').update(session).digest('hex')),record=path+'.owner.json';
  let problem:Error|undefined,driver:string|undefined,released=false,unlockApproved=false;
  const retain=(error:Error)=>{if(!problem){problem=error;onLost();}return error;};
  let unlock:()=>Promise<void>;
  try{
    // An elapsed heartbeat cannot prove that an in-flight desktop action stopped.
    unlock=await lockfile.lock(path,{realpath:false,stale:Number.MAX_SAFE_INTEGER,update:10_000,retries:0,
      // The dependency's process-exit hook has no proof that Windows input was released.
      fs:{...fs,rmdirSync:(target:fs.PathLike)=>{if(target!==path+'.lock'||unlockApproved)fs.rmdirSync(target);}},
      onCompromised:error=>{retain(error);}});
  }catch(error){throw new Error('This local Windows desktop is already owned or its original release remains unconfirmed. Return control and close its original Kada connection first. Retained ownership: '+path+'.lock',{cause:error});}
  const original={version:1 as const,session,instance:randomUUID()};
  try{await writeFile(record,JSON.stringify(original)+'\n',{flag:'wx',mode:0o600});}
  catch(error){throw retain(new Error('The local Windows desktop ownership record could not be established. Preserve its original record and lock before reconnecting.',{cause:error}));}
  const assertOwned=async()=>{
    if(problem)throw new Error('The original local Windows desktop process ownership is unconfirmed. Preserve its retained lock.',{cause:problem});
    if(released)throw new Error('The original local Windows desktop process ownership was released.');
    try{
      const saved=ownerSchema.parse(await readJson<unknown>(record));
      if(saved.session!==session||saved.instance!==original.instance||driver!==undefined&&saved.driver!==driver)throw new Error('The original local Windows desktop ownership record changed.');
      return saved;
    }catch(error){throw retain(new Error('The original local Windows desktop ownership record is invalid or unavailable; preserve it before continuing.',{cause:error}));}
  };
  return {
    session,
    status:()=>({state:problem?'unconfirmed' as const:released?'released' as const:'held' as const,session}),
    assertOwned,
    bind:async(value:string)=>{const saved=await assertOwned();if(!/^[a-f0-9]{64}$/.test(value)||saved.driver&&saved.driver!==value)throw retain(new Error('Restore the exact original local Windows desktop driver before changing process ownership.'));await atomicJson(record,{...saved,driver:value});driver=value;},
    release:async()=>{
      await assertOwned();
      try{await unlink(record);unlockApproved=true;await unlock();released=true;}
      catch(error){unlockApproved=false;throw retain(new Error('Windows input may be released, but the original local process ownership could not be relinquished. Preserve its retained lock.',{cause:error}));}
    },
    retain:()=>{retain(new Error('The original Windows desktop disconnected without a confirmed input release and close.'));},
  };
}
export type WindowsDesktopOwnership=Awaited<ReturnType<typeof acquireWindowsDesktopOwnership>>;
