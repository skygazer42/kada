// Viewer/control/proxy port of OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e (Apache-2.0):
// routes/desktop-viewer.ts, browser/desktop/views.ts, components/computer-takeover.ts and lib/desktop-connection.ts.
import { createHash,randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage,Server,ServerResponse } from 'node:http';
import { WebSocket,WebSocketServer,type RawData } from 'ws';
import { z } from 'zod';
import { CloudComputers,CloudComputerError,type CloudViewerTarget } from './cloud-computers.js';
import { createLocalBrowserSessions } from './local-browser-sessions.js';
import { RfbClientFilter } from './ports/boat-rfb-filter.js';
import { cloudDesktopDocument } from './cloud-desktop-page.js';
import { Workspace } from './workspace.js';
import { SerialQueue } from './util.js';
import { CloudViewerRelayPeer,type ViewerPeer } from './ports/cloud-viewer-relay.js';

export type CloudViewerControl=(profile:string,driver:string,action:'takeover'|'return',controlOwner?:string)=>Promise<unknown>;
export type CloudViewerAccess=<T>(work:()=>Promise<T>)=>Promise<T>;
type Endpoint=Awaited<ReturnType<CloudComputers['viewerConnection']>>;
type View={id:string;requestKey:string;fingerprint:string;workspace:string;provider:string;machineId:string;createdAt:number;expiresAt:number;lastSeen:number;state:'opening'|'ready'|'connected'|'closed'|'failed';
  sourceLive:()=>boolean;access?:CloudViewerAccess;abort:AbortController;target?:CloudViewerTarget;endpoint?:Endpoint;endpointUsed?:boolean;error?:string;take?:Promise<unknown>;prepare?:Promise<void>;release?:Promise<void>;stream?:{close:()=>Promise<void>;client:ViewerPeer};relay?:{requests:Map<string,CloudViewerRelayPeer>}};
const bytes=(data:RawData)=>Buffer.isBuffer(data)?data:Array.isArray(data)?Buffer.concat(data):Buffer.from(data);
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const defaultPrefix='/cloud-computers/viewer';

export function createCloudDesktopViewer(cloud:CloudComputers,origin:string,body:(req:IncomingMessage)=>Promise<Record<string,unknown>>,control:CloudViewerControl,prefix=defaultPrefix){
  if(![defaultPrefix,'/remote/cloud-desktop/viewer'].includes(prefix))throw new Error('Use the original local or paired desktop viewer route.');
  const channel=prefix+'/channel',assets=prefix===defaultPrefix?'/cloud-computers/vendor/novnc/1.7.0/':prefix+'/vendor/novnc/1.7.0/';
  const sessions=createLocalBrowserSessions(),views=new Map<string,View>(),requests=new Map<string,View>(),host=new URL(origin).host,server=new WebSocketServer({noServer:true,maxPayload:512*1024,perMessageDeflate:false});let stopped=false;
  let assetNames:Promise<Set<string>>|undefined;
  const pending=new Set<Promise<unknown>>();
  function track<T>(work:Promise<T>){const active:Promise<T>=work.finally(()=>pending.delete(active));pending.add(active);return active;}
  function access<T>(view:View,work:()=>Promise<T>):Promise<T>{const active=view.access?view.access(work):work();return active.catch(error=>{void release(view);throw error;});}
  const alive=(view:View)=>!stopped&&view.expiresAt>Date.now()&&view.state!=='closed'&&view.state!=='failed'&&view.sourceLive()&&!!view.target&&cloud.viewerAlive(view.target,view.id);
  const publicView=(view:View)=>({id:view.id,...(prefix===defaultPrefix?{workspace:view.workspace}:{}),provider:view.provider,machineId:view.machineId,state:view.state,held:view.target?.bridge.ownsControl(view.id)??false,computerMode:view.target?.bridge.status().mode??'unavailable',canView:alive(view),createdAt:view.createdAt,error:view.error??null});
  async function retire(view:View){if(view.state!=='failed')view.state='closed';view.abort.abort();delete view.endpoint;await view.stream?.close();for(const peer of view.relay?.requests.values()??[])peer.terminate();}
  function release(view:View){if(view.release)return view.release;view.release=track((async()=>{await retire(view);await view.take?.catch(()=>{});if(view.target?.bridge.ownsControl(view.id))try{await control(view.target.profile,view.target.driver,'return',view.id);view.error=undefined;}catch{view.error='The original viewer ended, but its hand-back is unconfirmed. Return control from the original project.';}})()).finally(()=>{view.release=undefined;});return view.release;}
  async function prepare(view:View,input:{machineId:string;revision:number}){try{await access(view,async()=>{view.target=await cloud.viewerTarget(view.workspace,view.provider,input);if(!view.sourceLive()||stopped||view.abort.signal.aborted)throw new CloudComputerError(409,'The original viewer request expired.');view.take=control(view.target.profile,view.target.driver,'takeover',view.id);await view.take;view.endpoint=await cloud.viewerConnection(view.target,view.id,view.abort.signal);if(!alive(view))throw new CloudComputerError(409,'The original viewer hold changed.');view.state='ready';view.lastSeen=Date.now();});}catch{view.state='failed';view.error='The original cloud desktop could not open. No computer was started or replaced.';await release(view);}}
  async function open(workspace:string,provider:string,input:unknown,sourceLive:()=>boolean,scope?:CloudViewerAccess){const parsed=z.object({requestId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),machineId:z.string().regex(/^bx_[23456789abcdefghjkmnpqrstuvwxyz]{8}$/),revision:z.number().int().positive()}).strict().safeParse(input);if(!parsed.success||!sourceLive())throw new CloudComputerError(400,'Provide the exact original viewer request, computer ID and revision.');workspace=(await Workspace.open(workspace,{create:false})).root;
    const requestKey=hash([workspace,provider,parsed.data.requestId]),fingerprint=hash(parsed.data);let view=requests.get(requestKey);
    if(view&&view.fingerprint!==fingerprint)throw new CloudComputerError(409,'The original viewer request already has different content.');
    if(!view){if(stopped||views.size>=64)throw new CloudComputerError(409,'The local viewer registry is unavailable or full; original holds were retained.');const now=Date.now();view={id:randomBytes(32).toString('base64url'),requestKey,fingerprint,workspace,provider,machineId:parsed.data.machineId,createdAt:now,expiresAt:now+8*60*60_000,lastSeen:now,state:'opening',sourceLive,access:scope,abort:new AbortController()};views.set(view.id,view);requests.set(requestKey,view);view.prepare=track(prepare(view,{machineId:parsed.data.machineId,revision:parsed.data.revision}));}
    await view.prepare;return access(view,async()=>{if(!['ready','connected'].includes(view.state)||!alive(view))return {...publicView(view),url:null};return {...publicView(view),url:origin+prefix+'#'+sessions.ticket(view.id)};});
  }
  function viewFor(req:IncomingMessage){const id=sessions.scope(req.headers.authorization),view=id?views.get(id):undefined;return view&&view.expiresAt>Date.now()?view:undefined;}
  async function asset(path:string){
    assetNames??=readFile(new URL('../third_party/noVNC/SOURCES.json',import.meta.url),'utf8').then(raw=>new Set((JSON.parse(raw) as {files:string[]}).files));
    if(!/^[A-Za-z0-9_.\/-]+$/.test(path)||path.split('/').some(part=>part==='..'||part==='.')||!(await assetNames).has(path))throw new CloudComputerError(404,'Viewer asset not found.');
    return {content:await readFile(new URL('../third_party/noVNC/'+path,import.meta.url)),type:path.endsWith('.js')?'text/javascript; charset=utf-8':'text/plain; charset=utf-8'};
  }
  function originalView(workspace:string,id:string){const view=views.get(id);if(!view||view.workspace!==workspace)throw new CloudComputerError(404,'The original relay viewer is not in this project.');return view;}
  function relayPeer(view:View,id:string){const peer=[...(view.relay?.requests.values()??[])].find(row=>row.id===id);if(!peer)throw new CloudComputerError(404,'The original desktop relay stream was not found.');return peer;}
  async function relayState(workspace:string,id:string){const view=originalView(workspace,id);return access(view,async()=>{view.lastSeen=Date.now();return publicView(view);});}
  async function relayOpen(workspace:string,id:string,input:unknown){const parsed=z.object({requestId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)}).strict().safeParse(input);if(!parsed.success)throw new CloudComputerError(400,'Choose the exact original relay connection request.');const view=originalView(workspace,id);return access(view,async()=>{
    if(!alive(view))throw new CloudComputerError(409,'The original viewer no longer owns this computer.');view.relay??={requests:new Map()};const prior=view.relay.requests.get(parsed.data.requestId);if(prior)return {relayId:prior.id,closed:prior.readyState!==WebSocket.OPEN};
    if(view.relay.requests.size>=32)throw new CloudComputerError(409,'This original viewer relay history is full; close and explicitly open another viewer.');
    if(view.stream)await view.stream.close();if([...views.values()].filter(row=>row.stream).length>=16)throw new CloudComputerError(409,'The original viewer stream limit was reached.');
    if(!view.endpoint||view.endpointUsed){view.endpoint=await cloud.viewerConnection(view.target!,view.id,view.abort.signal);view.endpointUsed=false;}
    const peer=new CloudViewerRelayPeer();view.relay.requests.set(parsed.data.requestId,peer);view.lastSeen=Date.now();connect(peer,view);return {relayId:peer.id,closed:peer.readyState!==WebSocket.OPEN};
  });}
  async function relayRead(workspace:string,id:string,input:unknown){const parsed=z.object({relayId:z.string().regex(/^[A-Za-z0-9_-]{43}$/),cursor:z.number().int().nonnegative().safe()}).strict().safeParse(input);if(!parsed.success)throw new CloudComputerError(400,'Read the exact original relay and acknowledged frame cursor.');const view=originalView(workspace,id),peer=relayPeer(view,parsed.data.relayId);
    await access(view,async()=>{if(!alive(view))throw new CloudComputerError(409,'The original relay hold ended.');});const result=await peer.read(parsed.data.cursor);return access(view,async()=>{if(!alive(view))throw new CloudComputerError(409,'The original relay hold ended.');view.lastSeen=Date.now();return result;});
  }
  async function relayWrite(workspace:string,id:string,input:unknown){const parsed=z.object({relayId:z.string().regex(/^[A-Za-z0-9_-]{43}$/),sequence:z.number().int().positive().safe(),data:z.string().max(350000)}).strict().safeParse(input);if(!parsed.success)throw new CloudComputerError(400,'Send only the next bounded original relay input.');const view=originalView(workspace,id);return access(view,async()=>{if(!alive(view))throw new CloudComputerError(409,'The original relay hold ended.');return relayPeer(view,parsed.data.relayId).write(parsed.data.sequence,parsed.data.data);});}
  async function relayClose(workspace:string,id:string,input:unknown){const parsed=z.object({relayId:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).strict().safeParse(input);if(!parsed.success)throw new CloudComputerError(400,'Close the exact original relay stream.');const view=originalView(workspace,id);return access(view,async()=>{relayPeer(view,parsed.data.relayId).terminate();return {relayId:parsed.data.relayId,closed:true};});}
  async function relayDocument(workspace:string,id:string){const view=originalView(workspace,id);return access(view,async()=>{if(!alive(view))throw new CloudComputerError(409,'The original relay viewer ended.');const nonce=randomBytes(18).toString('base64url');return {content:cloudDesktopDocument(nonce,'','/vendor/novnc/1.7.0/',true),type:'text/html; charset=utf-8'};});}
  async function relayAsset(workspace:string,id:string,path:string){const view=originalView(workspace,id);return access(view,async()=>{if(!alive(view))throw new CloudComputerError(409,'The original relay viewer ended.');return asset(path);});}
  async function handle(req:IncomingMessage,res:ServerResponse,url:URL){
    if(url.pathname!==prefix&&!url.pathname.startsWith(prefix+'/')&&!url.pathname.startsWith(assets))return false;
    const send=(status:number,value:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));return true;};
    if(req.headers.host!==host||req.headers.origin&&req.headers.origin!==origin||!['GET','HEAD'].includes(req.method??'')&&req.headers.origin!==origin)return send(403,{error:'Use the original local cloud viewer page.'});
    if(url.pathname.startsWith(assets)&&req.method==='GET'){
      let path:string;try{path=decodeURIComponent(url.pathname.slice(assets.length));}catch{return send(400,{error:'Invalid viewer asset path.'});}
      const data=await asset(path);res.writeHead(200,{'Content-Type':data.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});res.end(data.content);return true;
    }
    if(url.pathname===prefix&&req.method==='GET'){const nonce=randomBytes(18).toString('base64url');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':`default-src 'none'; script-src 'self' 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self' ${origin.replace(/^http/,'ws')}; img-src 'self' data: blob:; worker-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`,'X-Content-Type-Options':'nosniff'});res.end(cloudDesktopDocument(nonce,prefix,assets));return true;}
    if(url.pathname===prefix+'/session'&&req.method==='POST'){const token=sessions.exchange((await body(req)).ticket),scope=token?sessions.scope('Bearer '+token):undefined,view=scope?views.get(scope):undefined;if(!view||!alive(view))return send(401,{error:'Reopen the original cloud viewer from the project.'});return access(view,async()=>send(200,{token,...publicView(view)}));}
    const view=viewFor(req);if(!view)return send(401,{error:'Open this original viewer again from its project.'});
    if(url.pathname===prefix+'/state'&&req.method==='GET')return access(view,async()=>send(200,publicView(view)));
    if(url.pathname===prefix+'/close'&&req.method==='POST'){await release(view);return send(200,publicView(view));}
    if(url.pathname===prefix+'/socket-ticket'&&req.method==='POST')return access(view,async()=>{
      if(!alive(view))return send(409,{error:'The original viewer no longer owns control.'});
      if(view.stream)await view.stream.close();if(!view.endpoint||view.endpointUsed){view.endpoint=await cloud.viewerConnection(view.target!,view.id,view.abort.signal);view.endpointUsed=false;}view.state='ready';view.lastSeen=Date.now();return send(200,{ticket:sessions.ticket(view.id),path:channel});
    });
    return send(405,{error:'This viewer action is unavailable.'});
  }
  function connect(client:ViewerPeer,view:View){
    const endpoint=view.endpoint;if(!endpoint||!alive(view)||view.stream){client.close(4409,'The original viewer hold changed.');return;}
    let peer:WebSocket|undefined,ended=false,unregister:(()=>void)|undefined,recheck:ReturnType<typeof setInterval>|undefined,ping:ReturnType<typeof setInterval>|undefined,handshake:ReturnType<typeof setTimeout>|undefined;
    let done!:()=>void;const closed=new Promise<void>(resolve=>{done=resolve;});
    const filter=new RfbClientFilter({allowInput:()=>alive(view),onInput:()=>{view.lastSeen=Date.now();}});
    const finish=()=>{unregister?.();if(view.stream?.client===client){view.stream=undefined;if(view.state==='connected'){view.state='ready';view.lastSeen=Date.now();}}done();};
    const close=()=>{if(ended)return closed;ended=true;clearInterval(recheck);clearInterval(ping);clearTimeout(handshake);
      if(peer?.readyState===WebSocket.OPEN){const up=filter.release();if(up.length)peer.send(up,{binary:true});peer.close(1000,'Original viewer ended.');}else peer?.terminate();
      if(client.readyState===WebSocket.OPEN)client.close(1000,'Original viewer ended.');else client.terminate();
      const timer=setTimeout(()=>{peer?.terminate();client.terminate();finish();},2000);timer.unref();
      if(peer&&peer.readyState!==WebSocket.CLOSED)peer.once('close',()=>{clearTimeout(timer);client.terminate();finish();});else{clearTimeout(timer);finish();}
      return closed;};
    view.stream={close,client};
    try{unregister=view.target!.bridge.registerControlViewer(view.id,()=>retire(view));peer=new WebSocket(endpoint.socket,{origin:endpoint.origin,followRedirects:false,handshakeTimeout:10000,maxPayload:8*1024*1024,perMessageDeflate:false});}
    catch{void release(view);return;}
    const upstream=peer;view.endpointUsed=true;let pong=true;
    handshake=setTimeout(()=>{void release(view);},10000);handshake.unref();
    const traffic=new SerialQueue();let queued=0;
    const guarded=(size:number,work:()=>void)=>{if(ended)return;queued+=size;if(queued>8*1024*1024){void release(view);return;}void traffic.run(()=>access(view,async()=>{if(ended||!alive(view))throw new Error('The original desktop viewer is no longer authorized.');work();})).catch(()=>release(view)).finally(()=>{queued-=size;});};
    upstream.once('open',()=>{clearTimeout(handshake);guarded(0,()=>{if(client.readyState!==WebSocket.OPEN){void close();return;}view.state='connected';client.send(JSON.stringify({ready:true,password:endpoint.password}));});});
    upstream.on('message',(data,binary)=>{if(ended)return;if(!binary){void close();return;}const payload=bytes(data);guarded(payload.length,()=>{client.send(payload,{binary:true},()=>{if(upstream.isPaused&&client.bufferedAmount<1024*1024)upstream.resume();});if(client.bufferedAmount>4*1024*1024)upstream.pause();});});
    client.on('message',(data,binary)=>{if(ended)return;if(!binary||upstream.readyState!==WebSocket.OPEN){void release(view);return;}const payload=bytes(data);guarded(payload.length,()=>{const forward=filter.feed(payload);if(forward.length)upstream.send(forward,{binary:true},()=>{if(client.isPaused&&upstream.bufferedAmount<1024*1024)client.resume();});if(upstream.bufferedAmount>4*1024*1024)client.pause();});});
    upstream.once('close',()=>{void close();});upstream.on('error',()=>{void release(view);});upstream.on('unexpected-response',(_request,response)=>{response.resume();void release(view);});
    client.once('close',()=>{void close();});client.on('error',()=>{void close();});client.on('pong',()=>{pong=true;view.lastSeen=Date.now();});
    let checking=false;recheck=setInterval(()=>{if(checking||ended)return;checking=true;void access(view,()=>cloud.viewerCurrent(view.target!,view.id)).then(ok=>{if(!ok||!view.sourceLive())return release(view);},()=>release(view)).finally(()=>{checking=false;});},5000);recheck.unref();
    ping=setInterval(()=>{if(!pong){void release(view);return;}pong=false;if(client.readyState===WebSocket.OPEN)client.ping();},15000);ping.unref();
  }
  function attach(http:Server){http.on('upgrade',(req,socket,head)=>{const url=URL.parse(req.url??'/',origin);if(url?.pathname!==channel)return;if(stopped||req.headers.host!==host||req.headers.origin!==origin||url.search||server.clients.size>=16){socket.destroy();return;}server.handleUpgrade(req,socket,head,client=>{const timeout=setTimeout(()=>client.close(4401,'Viewer ticket required.'),10000);timeout.unref();client.once('message',(raw,binary)=>{clearTimeout(timeout);try{if(binary||bytes(raw).length>4096)throw new Error('Invalid viewer ticket');const value=z.object({ticket:z.string()}).strict().parse(JSON.parse(bytes(raw).toString('utf8'))),id=sessions.consumeTicket(value.ticket),view=id?views.get(id):undefined;if(!view||!alive(view))throw new Error('Expired viewer');void access(view,async()=>connect(client,view)).catch(()=>client.close(4401,'The original viewer grant was withdrawn.'));}catch{client.close(4401,'The original viewer ticket expired.');}});client.on('error',()=>client.terminate());});});}
  const maintenance=setInterval(()=>{for(const [id,view]of views){if(!alive(view)&&view.state!=='opening'||view.state==='ready'&&Date.now()-view.lastSeen>120000){void release(view);}if(view.expiresAt<=Date.now()&&(view.state==='closed'||view.state==='failed')){views.delete(id);requests.delete(view.requestKey);}}},5000);maintenance.unref();
  return {open,handle,attach,channel,relayState,relayOpen,relayRead,relayWrite,relayClose,relayDocument,relayAsset,receipt(workspace:string,provider:string,input:{requestId:string;machineId:string;revision:number}){const view=requests.get(hash([workspace,provider,input.requestId]));if(!view)return null;if(view.fingerprint!==hash(input))throw new CloudComputerError(409,'The original viewer request has different fields.');return publicView(view);},state:(workspace:string)=>[...views.values()].filter(view=>view.workspace===workspace).map(publicView),async closeForProject(workspace:string,id:string){const view=views.get(id);if(!view||view.workspace!==workspace)throw new CloudComputerError(404,'The original viewer is not in this project.');await release(view);return publicView(view);},async close(){stopped=true;clearInterval(maintenance);await Promise.allSettled([...views.values()].map(release));await Promise.allSettled([...pending]);for(const client of server.clients)client.terminate();server.close();}};
}
export type CloudDesktopViewer=ReturnType<typeof createCloudDesktopViewer>;
