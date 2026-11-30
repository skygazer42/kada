// Stream/link/disk-reserve/atomic publication port of OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e
// server/cloud-computer-files.ts (Apache-2.0), adapted to original Kada Workspace paths and immutable file receipts.
import { constants } from 'node:fs';
import { link,lstat,mkdir,open,statfs,unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname,isAbsolute,posix,relative,resolve,sep,win32 } from 'node:path';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { BoatProvider,BoatError } from './boat-provider.js';
import { type BoatCopy,type SaveBoatWork } from './boat-desktop-work.js';
import { Workspace } from '../workspace.js';

const maxBytes=2*1024**3,reserveBytes=256*1024**2;
const privateNames=new Set(['.openmausbot-secrets','.git','.harness','.ssh','.gnupg','.kada-workspace-snapshots','.kada-restore-staging','application-credentials','browser-logins','mcp-oauth','auth.json','credentials.json','harness.config.json','token','.npmrc']);
const privatePath=(value:string)=>value.split(/[\\/]/).some(part=>{const name=part.toLowerCase();return privateNames.has(name)||name==='.env'||name.startsWith('.env.')||/\.(?:pem|key|p12|pfx)$/.test(name);});
const inside=(root:string,path:string)=>{const part=relative(root,path);return part===''||part!=='..'&&!part.startsWith('..'+sep)&&!isAbsolute(part);};
function remotePath(value:string){if(!value.startsWith('/home/user/')&&!value.startsWith('/tmp/')||value.length>4096||/[\x00-\x1f\x7f\\]/.test(value)||value.split('/').some(part=>part==='..'||part==='.')||privatePath(value)||posix.normalize(value)!==value||value.endsWith('/'))throw new BoatError(400,'Choose one ordinary file under /home/user or /tmp, outside private credential/state paths.');return value;}
async function localPath(workspace:Workspace,dataDir:string,value:string){if(!value||isAbsolute(value)||win32.isAbsolute(value)||/[\x00-\x1f\x7f:]/.test(value)||value.split(/[\\/]/).some(part=>part==='..')||privatePath(value))throw new BoatError(400,'Choose a relative original workspace file outside private credential/state paths.');const path=await workspace.path(value);if(path===workspace.root||inside(resolve(dataDir),path))throw new BoatError(400,'Cloud transfers cannot read or replace original Kada state or credentials.');return path;}
export function boatCopyPaths(kind:BoatCopy['kind'],input:Record<string,unknown>){const remote=remotePath(String(input.path));return kind==='copy_from_computer'?{source:remote,destination:typeof input.to==='string'?input.to:posix.basename(remote)}:{source:String(input.from),destination:remote};}
async function transferLink(client:BoatProvider,id:string,kind:'download-url'|'upload-url',path:string,signal:AbortSignal){const raw=await client.request('/sandboxes/'+id+'/files/'+kind,{method:'POST',body:JSON.stringify({path,ttlSeconds:300})},signal),parsed=z.object({url:z.string().min(1).max(16384),method:z.literal(kind==='download-url'?'GET':'PUT'),path:z.string().optional()}).safeParse(raw);if(!parsed.success||parsed.data.path!==undefined&&parsed.data.path!==path)throw new BoatError(502,'The provider did not return a transfer link for the original file.');return parsed.data.url;}
function refused(response:Response,write=false){if(!response.ok)throw new BoatError(response.status,'The original cloud computer refused its file transfer link.',write&&response.status>=500);}
async function copyFrom(client:BoatProvider,id:string,workspace:Workspace,dataDir:string,row:BoatCopy,signal:AbortSignal){
  remotePath(row.source);const target=await localPath(workspace,dataDir,row.destination);await mkdir(dirname(target),{recursive:true,mode:0o700});await workspace.path(target);
  const temporary=await workspace.path(target+'.'+row.id+'.part'),disk=await statfs(dirname(target)),free=Number(disk.bavail)*Number(disk.bsize),url=await transferLink(client,id,'download-url',row.source,signal),response=await client.transfer(url,{},signal);
  const declared=response.headers.get('content-length'),length=declared===null?undefined:Number(declared);let created=false,bytes=0;const hash=createHash('sha256');
  let handle:Awaited<ReturnType<typeof open>>|undefined;
  try{refused(response);if(length!==undefined&&(!Number.isSafeInteger(length)||length<0||length>maxBytes||length+reserveBytes>free))throw new BoatError(413,'The original file exceeds 2 GiB or the workspace disk reserve.');
    handle=await open(temporary,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
    created=true;
    const reader=response.body?.getReader();
    try{for(;;){signal.throwIfAborted();const chunk=await reader?.read();if(!chunk||chunk.done)break;bytes+=chunk.value.length;if(bytes>maxBytes||bytes+reserveBytes>free)throw new BoatError(413,'The original file exceeds 2 GiB or the workspace disk reserve.');hash.update(chunk.value);let written=0;while(written<chunk.value.length){const part=await handle.write(chunk.value,written,chunk.value.length-written);if(!part.bytesWritten)throw new BoatError(507,'The original workspace disk did not accept this file.');written+=part.bytesWritten;}}}
    finally{await reader?.cancel().catch(()=>{});reader?.releaseLock();}
    if(length!==undefined&&bytes!==length)throw new BoatError(502,'The original cloud download ended before its declared length.');
    await handle.sync();await handle.close();handle=undefined;signal.throwIfAborted();await localPath(workspace,dataDir,row.destination);await workspace.path(temporary);
    const sha256=hash.digest('hex');
    try{await link(temporary,target);}catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;const existing=await workspace.inspect(target);if(existing.bytes!==bytes||existing.sha256!==sha256)throw new BoatError(409,'A different local file already exists. It was retained; choose another destination.');}
    const file=await workspace.inspect(target);if(file.bytes!==bytes||file.sha256!==sha256)throw new BoatError(409,'The original local file changed during publication.',true);return {path:relative(workspace.root,target),bytes,sha256};
  }finally{await response.body?.cancel().catch(()=>{});await handle?.close();if(created){await workspace.path(temporary);await unlink(temporary).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});}}
}
async function copyTo(client:BoatProvider,id:string,workspace:Workspace,dataDir:string,row:BoatCopy,signal:AbortSignal){
  remotePath(row.destination);const source=await localPath(workspace,dataDir,row.source),handle=await open(source,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);let bytes=0;const hash=createHash('sha256');
  try{const before=await handle.stat();if(!before.isFile()||before.size>maxBytes)throw new BoatError(413,'Cloud uploads require one regular workspace file of at most 2 GiB.');
    const url=await transferLink(client,id,'upload-url',row.destination,signal),read=before.size?handle.createReadStream({start:0,end:before.size-1,autoClose:false,signal}):Readable.from([]);
    async function* body(){for await(const part of read){signal.throwIfAborted();const chunk=Buffer.from(part);bytes+=chunk.length;if(bytes>before.size)throw new BoatError(409,'The original upload source changed.');hash.update(chunk);yield chunk;}}
    let response:Response;try{response=await client.transfer(url,{method:'PUT',body:Readable.from(body()) as unknown as BodyInit,headers:{'Content-Type':'application/octet-stream','Content-Length':String(before.size)},duplex:'half'} as RequestInit,signal);}finally{read.destroy();}
    try{refused(response,true);}finally{await response.body?.cancel().catch(()=>{});}
    signal.throwIfAborted();const after=await handle.stat(),current=await lstat(await localPath(workspace,dataDir,row.source));
    if(bytes!==before.size||before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs||current.dev!==before.dev||current.ino!==before.ino)throw new BoatError(409,'The upload source changed; the original remote result is unconfirmed and was not repeated.',true);
    return {path:row.destination,bytes,sha256:hash.digest('hex')};
  }finally{await handle.close();}
}
export async function runBoatCopy(client:BoatProvider,id:string,workspace:Workspace,dataDir:string,row:BoatCopy,signal:AbortSignal,save:SaveBoatWork){
  try{row.file=row.kind==='copy_from_computer'?await copyFrom(client,id,workspace,dataDir,row,signal):await copyTo(client,id,workspace,dataDir,row,signal);row.state='complete';row.updatedAt=Date.now();delete row.error;await save();}
  catch(error){row.state=row.file?'unknown':error instanceof BoatError&&!error.uncertain&&error.status<500?'refused':'unknown';row.updatedAt=Date.now();row.error=error instanceof BoatError?error.message:'The original file transfer is unconfirmed. Local partial files were not published; a remote upload may have completed. Do not repeat it blindly.';await save();}
}
