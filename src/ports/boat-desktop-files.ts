// Stream/link/disk-reserve/atomic publication port of OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e
// server/cloud-computer-files.ts (Apache-2.0), adapted to original Kada Workspace paths and immutable file receipts.
import { constants } from 'node:fs';
import { link,lstat,mkdir,open,statfs,unlink } from 'node:fs/promises';
import { createHash,randomUUID } from 'node:crypto';
import { dirname,isAbsolute,join,posix,relative,resolve,sep,win32 } from 'node:path';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { BoatError } from './boat-provider.js';
import type { CloudProvider } from './cloud-provider.js';
import { type BoatCopy,type SaveBoatWork } from './boat-desktop-work.js';
import { Workspace } from '../workspace.js';

const maxBytes=2*1024**3,reserveBytes=256*1024**2;
export const boatPhoneFileMaxBytes=maxBytes,boatPhoneContentMaxBytes=5*1024**2,boatPhoneChunkBytes=1024**2;
export const boatPhoneFileName=z.string().min(1).max(255).refine(value=>value!=='.'&&value!=='..'&&!/[<>:"/\\|?*\x00-\x1f\x7f]/.test(value)&&value.trim()===value&&!value.endsWith('.'),'Choose one safe filename without directories or control characters.');
const privateNames=new Set(['.openmausbot-secrets','.git','.harness','.ssh','.gnupg','.kada-workspace-snapshots','.kada-restore-staging','application-credentials','browser-logins','mcp-oauth','auth.json','credentials.json','harness.config.json','token','.npmrc']);
const privatePath=(value:string)=>value.split(/[\\/]/).some(part=>{const name=part.toLowerCase();return privateNames.has(name)||name==='.env'||name.startsWith('.env.')||/\.(?:pem|key|p12|pfx)$/.test(name);});
const inside=(root:string,path:string)=>{const part=relative(root,path);return part===''||part!=='..'&&!part.startsWith('..'+sep)&&!isAbsolute(part);};
function remotePath(value:string){if(!value.startsWith('/home/user/')&&!value.startsWith('/tmp/')||value.length>4096||/[\x00-\x1f\x7f\\]/.test(value)||value.split('/').some(part=>part==='..'||part==='.')||privatePath(value)||posix.normalize(value)!==value||value.endsWith('/'))throw new BoatError(400,'Choose one ordinary file under /home/user or /tmp, outside private credential/state paths.');return value;}
async function localPath(workspace:Workspace,dataDir:string,value:string){if(!value||isAbsolute(value)||win32.isAbsolute(value)||/[\x00-\x1f\x7f:]/.test(value)||value.split(/[\\/]/).some(part=>part==='..')||privatePath(value))throw new BoatError(400,'Choose a relative original workspace file outside private credential/state paths.');const path=await workspace.path(value);if(path===workspace.root||inside(resolve(dataDir),path))throw new BoatError(400,'Cloud transfers cannot read or replace original Kada state or credentials.');return path;}
export function boatCopyPaths(kind:BoatCopy['kind'],input:Record<string,unknown>){const remote=remotePath(String(input.path));return kind==='copy_from_computer'?{source:remote,destination:typeof input.to==='string'?input.to:posix.basename(remote)}:{source:String(input.from),destination:remote};}
async function transferLink(client:CloudProvider,id:string,kind:'download-url'|'upload-url',path:string,signal:AbortSignal){const raw=await client.request('/sandboxes/'+id+'/files/'+kind,{method:'POST',body:JSON.stringify({path,ttlSeconds:300})},signal),parsed=z.object({url:z.string().min(1).max(16384),method:z.literal(kind==='download-url'?'GET':'PUT'),path:z.string().optional()}).safeParse(raw);if(!parsed.success||parsed.data.path!==undefined&&parsed.data.path!==path)throw new BoatError(502,'The provider did not return a transfer link for the original file.');return parsed.data.url;}
function refused(response:Response,write=false){if(!response.ok)throw new BoatError(response.status,'The original cloud computer refused its file transfer link.',write&&response.status>=500);}
async function copyFrom(client:CloudProvider,id:string,workspace:Workspace,dataDir:string,row:BoatCopy,signal:AbortSignal){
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
async function copyTo(client:CloudProvider,id:string,workspace:Workspace,dataDir:string,row:BoatCopy,signal:AbortSignal){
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
export async function runBoatCopy(client:CloudProvider,id:string,workspace:Workspace,dataDir:string,row:BoatCopy,signal:AbortSignal,save:SaveBoatWork){
  try{row.file=row.kind==='copy_from_computer'?await copyFrom(client,id,workspace,dataDir,row,signal):await copyTo(client,id,workspace,dataDir,row,signal);row.state='complete';row.updatedAt=Date.now();delete row.error;await save();}
  catch(error){row.state=row.file?'unknown':error instanceof BoatError&&!error.uncertain&&error.status<500?'refused':'unknown';row.updatedAt=Date.now();row.error=error instanceof BoatError?error.message:'The original file transfer is unconfirmed. Local partial files were not published; a remote upload may have completed. Do not repeat it blindly.';await save();}
}

// The same original Boat path-specific links and publication rules, with private resumable phone content instead of a project destination.
// Chunk offsets and cache receipts are Kada adaptations; the donor supplies the provider GET/PUT transport above.
const phoneCache=(dataDir:string,id:string)=>{if(!/^[a-f0-9]{64}$/.test(id))throw new BoatError(400,'Choose the original phone file receipt.');return join(dataDir,'cloud-phone-files',id+'.bin');};
async function phoneCacheDirectory(dataDir:string,id:string){const file=phoneCache(dataDir,id),directory=dirname(file);await mkdir(directory,{recursive:true,mode:0o700});const info=await lstat(directory);if(!info.isDirectory()||info.isSymbolicLink())throw new BoatError(409,'The original private phone file cache changed.');return file;}
export async function uploadBoatPhoneFile(client:CloudProvider,id:string,path:string,content:Buffer,signal:AbortSignal){
  remotePath(path);if(content.length>boatPhoneContentMaxBytes)throw new BoatError(413,'Single-body phone uploads accept at most 5 MiB; use the original upload parts and commit for larger files.');
  const url=await transferLink(client,id,'upload-url',path,signal),response=await client.transfer(url,{method:'PUT',body:content as unknown as BodyInit,headers:{'Content-Type':'application/octet-stream','Content-Length':String(content.length)}},signal);
  try{refused(response,true);}finally{await response.body?.cancel().catch(()=>{});}signal.throwIfAborted();
  return {path,bytes:content.length,sha256:createHash('sha256').update(content).digest('hex')};
}
export async function downloadBoatPhoneFile(client:CloudProvider,id:string,dataDir:string,row:BoatCopy,signal:AbortSignal){
  remotePath(row.source);boatPhoneFileName.parse(row.destination);const target=await phoneCacheDirectory(dataDir,row.id),temporary=target+'.'+randomUUID()+'.part',disk=await statfs(dirname(target)),free=Number(disk.bavail)*Number(disk.bsize);
  const url=await transferLink(client,id,'download-url',row.source,signal),response=await client.transfer(url,{},signal),declared=response.headers.get('content-length'),length=declared===null?undefined:Number(declared),hash=createHash('sha256');
  let handle:Awaited<ReturnType<typeof open>>|undefined,created=false,bytes=0,partBytes=0,partHash=createHash('sha256');const parts:string[]=[];
  try{refused(response);if(length!==undefined&&(!Number.isSafeInteger(length)||length<0||length>boatPhoneFileMaxBytes||length+reserveBytes>free))throw new BoatError(413,'The original phone file exceeds 2 GiB or the private cache disk reserve.');
    handle=await open(temporary,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);created=true;const reader=response.body?.getReader();
    try{for(;;){signal.throwIfAborted();const chunk=await reader?.read();if(!chunk||chunk.done)break;bytes+=chunk.value.length;if(bytes>boatPhoneFileMaxBytes||bytes+reserveBytes>free)throw new BoatError(413,'The original phone file exceeds 2 GiB or the private cache disk reserve.');hash.update(chunk.value);
      for(let at=0;at<chunk.value.length;){const end=Math.min(chunk.value.length,at+boatPhoneChunkBytes-partBytes);partHash.update(chunk.value.subarray(at,end));partBytes+=end-at;at=end;if(partBytes===boatPhoneChunkBytes){parts.push(partHash.digest('hex'));partHash=createHash('sha256');partBytes=0;}}
      let written=0;while(written<chunk.value.length){const part=await handle.write(chunk.value,written,chunk.value.length-written);if(!part.bytesWritten)throw new BoatError(507,'The private cache disk did not accept this phone file.');written+=part.bytesWritten;}}}
    finally{await reader?.cancel().catch(()=>{});reader?.releaseLock();}
    if(length!==undefined&&bytes!==length)throw new BoatError(502,'The original phone download ended before its declared length.');
    await handle.sync();await handle.close();handle=undefined;signal.throwIfAborted();await phoneCacheDirectory(dataDir,row.id);
    try{await link(temporary,target);}catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;throw new BoatError(409,'This original phone snapshot already exists and was retained. No different snapshot was published.');}
    if(partBytes)parts.push(partHash.digest('hex'));return {file:{path:row.destination,bytes,sha256:hash.digest('hex')},parts};
  }finally{await response.body?.cancel().catch(()=>{});await handle?.close();if(created)await unlink(temporary).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});}
}
export async function readBoatPhoneFile(dataDir:string,id:string,file:{bytes:number;sha256:string}){
  if(!Number.isSafeInteger(file.bytes)||file.bytes<0||file.bytes>boatPhoneFileMaxBytes)throw new BoatError(409,'The original phone snapshot size is invalid.');
  if(file.bytes>boatPhoneContentMaxBytes)throw new BoatError(413,'Single-body phone downloads accept at most 5 MiB; read the original snapshot through its 1 MiB parts.');
  const target=phoneCache(dataDir,id),directory=await lstat(dirname(target));if(!directory.isDirectory()||directory.isSymbolicLink())throw new BoatError(410,'The original private phone snapshot is unavailable. It was not downloaded again.');
  const handle=await open(target,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{const before=await handle.stat();if(!before.isFile()||before.size!==file.bytes)throw new BoatError(410,'The original phone snapshot changed. It was not downloaded again.');
    const content=Buffer.alloc(file.bytes);let bytes=0;while(bytes<content.length){const part=await handle.read(content,bytes,content.length-bytes,bytes);if(!part.bytesRead)throw new BoatError(410,'The original phone snapshot is incomplete. It was not downloaded again.');bytes+=part.bytesRead;}
    const after=await handle.stat();if(after.size!==file.bytes||before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs||createHash('sha256').update(content).digest('hex')!==file.sha256)throw new BoatError(410,'The original phone snapshot changed. It was not downloaded again.');return content;
  }finally{await handle.close();}
}
function phonePartLength(bytes:number,offset:number){
  if(!Number.isSafeInteger(bytes)||bytes<0||bytes>boatPhoneFileMaxBytes||!Number.isSafeInteger(offset)||offset<0||offset%boatPhoneChunkBytes||offset>bytes||bytes>0&&offset===bytes)throw new BoatError(400,'Choose an original 1 MiB part offset within this phone file.');return Math.min(boatPhoneChunkBytes,bytes-offset);
}
async function phoneBytes(handle:Awaited<ReturnType<typeof open>>,offset:number,length:number){const content=Buffer.alloc(length);let bytes=0;while(bytes<length){const part=await handle.read(content,bytes,length-bytes,offset+bytes);if(!part.bytesRead)throw new BoatError(410,'The original private phone content is incomplete. It was not fetched again.');bytes+=part.bytesRead;}return content;}
async function phoneUploadHandle(dataDir:string,id:string,create=false){const target=(await phoneCacheDirectory(dataDir,id))+'.upload';let handle:Awaited<ReturnType<typeof open>>;
  try{handle=await open(target,constants.O_RDWR|constants.O_NOFOLLOW|constants.O_NONBLOCK);}catch(error){const code=(error as NodeJS.ErrnoException).code;if(create&&code==='ENOENT')handle=await open(target,constants.O_RDWR|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);else{if(['ENOENT','ENOTDIR','ELOOP'].includes(code??''))throw new BoatError(410,'The original partial phone file disappeared or changed. It was not replaced.');throw error;}}return {target,handle};
}
export async function writeBoatPhonePart(dataDir:string,id:string,totalBytes:number,receivedBytes:number,offset:number,content:Buffer,signal:AbortSignal){
  const length=phonePartLength(totalBytes,offset);if(content.length!==length)throw new BoatError(400,'Send the exact original 1 MiB part, or its final remaining bytes.');if(offset>receivedBytes)throw new BoatError(409,'This original phone upload is missing an earlier part. Resume at its receivedBytes offset.');
  const {target,handle}=await phoneUploadHandle(dataDir,id,receivedBytes===0);
  try{signal.throwIfAborted();const before=await handle.stat();if(!before.isFile()||before.size<receivedBytes||before.size>totalBytes||before.size>receivedBytes+Math.min(boatPhoneChunkBytes,totalBytes-receivedBytes))throw new BoatError(410,'The original partial phone file disappeared or changed. Its known progress was retained.');
    if(offset<receivedBytes){if(offset+length>receivedBytes||!content.equals(await phoneBytes(handle,offset,length)))throw new BoatError(409,'This original phone part was already stored with different bytes.');return receivedBytes;}
    const stored=before.size-receivedBytes;if(stored&&!content.subarray(0,stored).equals(await phoneBytes(handle,offset,stored)))throw new BoatError(409,'This interrupted original phone part has different bytes. Its stored prefix was retained.');
    const disk=await statfs(dirname(target));if(length-stored+reserveBytes>Number(disk.bavail)*Number(disk.bsize))throw new BoatError(507,'The private cache disk reserve cannot accept this phone part.');
    let written=stored;while(written<length){signal.throwIfAborted();const part=await handle.write(content,written,length-written,offset+written);if(!part.bytesWritten)throw new BoatError(507,'The private cache disk did not accept this phone part.');written+=part.bytesWritten;}
    await handle.sync();signal.throwIfAborted();const after=await handle.stat(),current=await lstat(target);if(after.size!==offset+length||current.dev!==before.dev||current.ino!==before.ino||current.isSymbolicLink())throw new BoatError(410,'The original partial phone file changed while storing this part.');return offset+length;
  }finally{await handle.close();}
}
export async function removeBoatPhoneUpload(dataDir:string,id:string){const target=(await phoneCacheDirectory(dataDir,id))+'.upload';await unlink(target).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});}
export async function uploadCachedBoatPhoneFile(client:CloudProvider,id:string,path:string,dataDir:string,workId:string,expected:{bytes:number;sha256:string},signal:AbortSignal,beforeSend:()=>Promise<void>){
  remotePath(path);if(!Number.isSafeInteger(expected.bytes)||expected.bytes<0||expected.bytes>boatPhoneFileMaxBytes)throw new BoatError(413,'A phone file can contain at most 2 GiB.');const {target,handle}=await phoneUploadHandle(dataDir,workId,expected.bytes===0);
  try{const before=await handle.stat();if(!before.isFile()||before.size!==expected.bytes)throw new BoatError(409,'The original phone upload does not yet contain its complete reviewed file.');const hash=createHash('sha256');
    for(let offset=0;offset<expected.bytes;offset+=boatPhoneChunkBytes){signal.throwIfAborted();hash.update(await phoneBytes(handle,offset,Math.min(boatPhoneChunkBytes,expected.bytes-offset)));}
    const checked=await handle.stat(),current=await lstat(target);if(hash.digest('hex')!==expected.sha256||checked.size!==before.size||checked.mtimeMs!==before.mtimeMs||checked.ctimeMs!==before.ctimeMs||current.dev!==before.dev||current.ino!==before.ino||current.isSymbolicLink())throw new BoatError(409,'The stored phone file does not match its original complete SHA-256 digest. No cloud upload was sent.');
    signal.throwIfAborted();await beforeSend();const url=await transferLink(client,id,'upload-url',path,signal),read=expected.bytes?handle.createReadStream({start:0,end:expected.bytes-1,autoClose:false,highWaterMark:boatPhoneChunkBytes,signal}):Readable.from([]),sentHash=createHash('sha256');let bytes=0;
    async function* body(){for await(const part of read){signal.throwIfAborted();const chunk=Buffer.from(part);bytes+=chunk.length;if(bytes>expected.bytes)throw new BoatError(409,'The original phone cache changed during upload.',true);sentHash.update(chunk);yield chunk;}}
    let response:Response;try{response=await client.transfer(url,{method:'PUT',body:Readable.from(body()) as unknown as BodyInit,headers:{'Content-Type':'application/octet-stream','Content-Length':String(expected.bytes)},duplex:'half'} as RequestInit,signal);}finally{read.destroy();}
    try{refused(response,true);}finally{await response.body?.cancel().catch(()=>{});}signal.throwIfAborted();const after=await handle.stat(),landed=await lstat(target);
    if(bytes!==expected.bytes||sentHash.digest('hex')!==expected.sha256||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs||landed.dev!==before.dev||landed.ino!==before.ino||landed.isSymbolicLink())throw new BoatError(409,'The original phone cache changed during upload; its cloud result is unconfirmed and was not repeated.',true);return {path,bytes,sha256:expected.sha256};
  }finally{await handle.close();}
}
export async function readBoatPhonePart(dataDir:string,id:string,file:{bytes:number;sha256:string},offset:number,parts:readonly string[]|undefined){
  const length=phonePartLength(file.bytes,offset);if(!parts){const content=(await readBoatPhoneFile(dataDir,id,file)).subarray(offset,offset+length);return {content,sha256:createHash('sha256').update(content).digest('hex')};}
  if(parts.length!==Math.ceil(file.bytes/boatPhoneChunkBytes))throw new BoatError(410,'The original phone snapshot part receipts changed. It was not fetched again.');
  const target=phoneCache(dataDir,id),directory=await lstat(dirname(target));if(!directory.isDirectory()||directory.isSymbolicLink())throw new BoatError(410,'The original private phone snapshot is unavailable. It was not downloaded again.');const handle=await open(target,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{const before=await handle.stat();if(!before.isFile()||before.size!==file.bytes)throw new BoatError(410,'The original phone snapshot changed. It was not downloaded again.');const content=await phoneBytes(handle,offset,length),sha256=createHash('sha256').update(content).digest('hex'),after=await handle.stat(),current=await lstat(target);
    if(sha256!==(file.bytes===0?file.sha256:parts[offset/boatPhoneChunkBytes])||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs||current.dev!==before.dev||current.ino!==before.ino||current.isSymbolicLink())throw new BoatError(410,'The original phone snapshot part changed. It was not downloaded again.');return {content,sha256};
  }finally{await handle.close();}
}
