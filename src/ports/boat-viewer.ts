// Boat VNC mint + noVNC socket/credential rules adapted from OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e
// server/boat.ts mintDesktopUrl and src/lib/desktop-connection.ts (Apache-2.0).
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { BoatError } from './boat-provider.js';
import type { CloudProvider } from './cloud-provider.js';

export function boatViewerEndpoint(value:string,api:string){
  const page=URL.parse(value),provider=new URL(api),local=provider.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(provider.hostname);
  if(!page||value.length>16384||page.username||page.password||!['https:','wss:'].includes(page.protocol)&&!(local&&['http:','ws:'].includes(page.protocol)&&page.hostname===provider.hostname))throw new BoatError(502,'The original provider did not return a supported secure VNC address.');
  const fragment=new URLSearchParams(page.hash.slice(1)),setting=(name:string)=>fragment.get(name)??page.searchParams.get(name),password=setting('password')??'';
  if(password.length>4096)throw new BoatError(502,'The original VNC credential is invalid.');
  if(page.protocol==='wss:'||page.protocol==='ws:'){page.hash='';page.searchParams.delete('password');return {socket:page,password,origin:page.origin.replace(/^ws/,'http')};}
  if(!/\/vnc(?:_lite)?\.html$/.test(page.pathname)||setting('host')&&setting('host')!==page.hostname||setting('port')&&setting('port')!==(page.port|| (page.protocol==='https:'?'443':'80')))throw new BoatError(502,'The provider desktop address does not identify its original standard noVNC endpoint.');
  const socket=new URL(setting('path')??'websockify',page);
  if(socket.origin!==page.origin||socket.username||socket.password||socket.hash)throw new BoatError(502,'The original VNC stream changed its provider origin.');
  for(const name of ['_token','token']){const token=setting(name);if(token&&!socket.searchParams.has(name))socket.searchParams.set(name,token);}
  socket.protocol=page.protocol==='https:'?'wss:':'ws:';return {socket,password,origin:page.origin};
}
export async function mintBoatViewer(client:CloudProvider,id:string,signal:AbortSignal,actionId?:string){
  if(client.viewer){if(!actionId||!/^[a-f0-9]{64}$/.test(actionId))throw new BoatError(400,'The original persisted cloud viewer startup identity is required.');return client.viewer(id,actionId,signal);}
  const until=Date.now()+60000,active=AbortSignal.any([signal,AbortSignal.timeout(60000)]);
  for(;;){active.throwIfAborted();const raw=await client.request('/sandboxes/'+id+'/desktop?vnc=1',{method:'POST',body:'{}'},active),body=z.object({desktopUrl:z.string().max(16384).optional(),provisioning:z.boolean().optional()}).safeParse(raw);
    if(!body.success)throw new BoatError(502,'The original cloud computer returned an invalid desktop response.');
    if(body.data.desktopUrl)return boatViewerEndpoint(body.data.desktopUrl,client.config.api);
    if(body.data.provisioning!==true||Date.now()+3000>=until)throw new BoatError(409,'The original VNC desktop is not ready. Retry this same computer; no new one was started.');
    await delay(3000,undefined,{signal:active});
  }
}
