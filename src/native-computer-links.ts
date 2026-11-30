import { createHash,createPrivateKey,createPublicKey,generateKeyPairSync,sign } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import type { RemoteComputer } from './config.js';
import { remoteComputerId,remoteComputerBindingHash,type RemoteComputerPeer } from './remote-computer-work.js';
import { nativeComputerRequest,NativeComputerCallError,type NativeComputerRoute,type NativePortalInput } from './native-computer-client.js';
import { decode,rawPublic } from './ports/relay/channel.js';
import { atomicJson,readJson,SerialQueue } from './util.js';

const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const digest=z.string().regex(/^[a-f0-9]{64}$/),pub=z.string().regex(/^[A-Za-z0-9_-]{43}$/),nativeId=z.string().regex(/^[A-Za-z0-9_-]{22}$/);
function origin(value:string,relay=false){const url=URL.parse(value);if(!url||url.username||url.password||url.href!==url.origin+'/'||
  url.protocol!=='https:'&&!(relay&&url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)))throw new NativeComputerLinkError(400,'Use an original HTTPS origin; relay HTTP is limited to loopback.','binding');return url.origin;}
const hostSchema=z.object({id:nativeId,name:z.string().max(100),origin:z.string(),signKey:pub,boxKey:pub,relay:z.string().optional()});
const peerSchema=z.object({name:z.string(),origin:z.string(),taskId:z.string().uuid(),tokenEnv:z.string()}).strict();
const linkSchema=z.object({id:digest,computerId:digest,bindingHash:digest,credentialHash:digest,peer:peerSchema,host:hostSchema,
  accountId:z.string(),deviceId:z.string(),pairingId:digest,privateKey:z.string(),status:z.enum(['pending','enabled','disabled']),revision:z.number().int().positive(),registered:z.boolean(),
  hints:z.array(z.string()).max(16),verifiedOrigin:z.string().optional(),lastRoute:z.string().optional(),lastSeenAt:z.number().int().optional()}).strict();
type Link=z.output<typeof linkSchema>;
const storeSchema=z.object({version:z.literal(1),links:z.array(linkSchema).max(128)}).strict();
const responseSchema=z.object({status:z.number().int().min(200).max(599),headers:z.record(z.string(),z.string()),body:z.string().max(40*1024*1024),computer:hostSchema});
export class NativeComputerLinkError extends Error{constructor(readonly status:number,message:string,readonly kind:'binding'|'transport'|'protocol'='transport'){super(message);}}

/** Original device key/host proof/relay protocol, adapted to configured Kada computer bindings. No new execution runtime. */
export class NativeComputerLinks{
  private readonly file:string;private readonly changes=new SerialQueue();private readonly abort=new AbortController();private readonly cooldown=new Map<string,number>();
  constructor(dataDir:string,private readonly computers:readonly RemoteComputer[],private readonly discovered:()=>{computers:{id:string;origins:string[]}[]}){this.file=join(dataDir,'native-computer-links.json');}
  private async load(){const raw=await readJson<unknown>(this.file).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw new NativeComputerLinkError(409,'The original native identity registry could not be read.','binding');});if(raw===undefined)return {version:1 as const,links:[] as Link[]};
    const value=storeSchema.safeParse(raw);if(!value.success)throw new NativeComputerLinkError(409,'The original native computer identity registry is invalid.','binding');return value.data;}
  private peer(id:string){const computer=this.computers.find(row=>remoteComputerId(row.origin)===id);if(!computer?.assistant)throw new NativeComputerLinkError(404,'Choose a configured computer and its original named assistant.','binding');
    return {name:computer.name,origin:origin(computer.origin),...computer.assistant};}
  private token(peer:RemoteComputerPeer){const token=process.env[peer.tokenEnv];if(!token||!/^[A-Za-z0-9_-]{43}$/.test(token))throw new NativeComputerLinkError(503,'The original pairing environment credential is unavailable.','binding');return token;}
  private host(input:unknown){const value=hostSchema.safeParse(input);if(!value.success)throw new NativeComputerLinkError(502,'The original native identity descriptor is invalid.','protocol');
    const host=value.data;if(createHash('sha256').update(decode(host.signKey,32)).digest().subarray(0,16).toString('base64url')!==host.id)throw new NativeComputerLinkError(409,'The native identity does not match its signing key.','binding');
    decode(host.boxKey,32);return {...host,origin:origin(host.origin,true),...(host.relay?{relay:origin(host.relay,true)}:{})};}
  private public(row:Link){return {id:row.id,computerId:row.computerId,name:row.peer.name,identity:row.host.id,hostName:row.host.name,status:row.status,revision:row.revision,registered:row.registered,
    origin:row.peer.origin,advertisedOrigin:row.host.origin,verifiedOrigin:row.verifiedOrigin??null,relay:row.host.relay??null,hints:row.hints,lastRoute:row.lastRoute??null,lastSeenAt:row.lastSeenAt??null};}
  private async json(peer:RemoteComputerPeer,path:string,token?:string,body?:unknown){
    let response:Response;try{response=await fetch(peer.origin+path,{method:body===undefined?'GET':'POST',headers:{Origin:peer.origin,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
      ...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.any([this.abort.signal,AbortSignal.timeout(20000)])});}catch{throw new NativeComputerLinkError(503,'The original HTTPS computer enrollment route is unavailable.');}
    if(!response.ok){await response.body?.cancel();throw new NativeComputerLinkError(response.status,'The original computer refused native client enrollment.',response.status<500?'binding':'transport');}
    const reader=response.body?.getReader();if(!reader)throw new NativeComputerLinkError(502,'The original computer descriptor is missing.','protocol');let size=0;const chunks:Buffer[]=[];
    try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>64*1024)throw new NativeComputerLinkError(502,'The original computer enrollment response is too large.','protocol');chunks.push(Buffer.from(part.value));}
      return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size))) as unknown;}
    finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  }
  async list(){return (await this.load()).links.map(row=>this.public(row));}
  async routeInfo(peer:RemoteComputerPeer){const rows=(await this.load()).links.filter(row=>row.computerId===remoteComputerId(peer.origin));if(!rows.length)return;
    const token=process.env[peer.tokenEnv],current=rows.find(row=>row.bindingHash===remoteComputerBindingHash(peer)&&token&&row.credentialHash===hash(token));
    return current?this.public(current):{pinned:true,identity:rows[0]!.host.id,status:'pairing-changed',origin:peer.origin};}
  async enroll(computerId:string,input:unknown){
    const value=z.object({bindingHash:digest}).strict().safeParse(input);if(!value.success)throw new NativeComputerLinkError(400,'Provide the original configured binding hash.','binding');
    const peer=this.peer(computerId),bindingHash=remoteComputerBindingHash(peer);if(value.data.bindingHash!==bindingHash)throw new NativeComputerLinkError(409,'The original computer binding changed.','binding');
    const token=this.token(peer),credentialHash=hash(token),id=hash(JSON.stringify([computerId,bindingHash,credentialHash])),saved=await this.load(),existing=saved.links.find(row=>row.id===id);
    if(existing?.status==='disabled')throw new NativeComputerLinkError(409,'This native route is disabled; explicitly enable the original record.','binding');
    if(existing?.status==='enabled'&&existing.registered)return this.public(existing);
    const host=this.host(await this.json(peer,'/native/identity'));
    if(saved.links.some(row=>row.computerId===computerId&&(row.host.id!==host.id||row.host.signKey!==host.signKey)))throw new NativeComputerLinkError(409,'The pinned original computer identity changed. Original records were preserved.','binding');
    const session=z.object({accountId:z.string(),deviceId:z.string(),pairingId:digest,assistantChatTaskId:z.string().uuid().nullable().optional()}).safeParse(await this.json(peer,'/remote/api/session',token));
    if(!session.success||session.data.assistantChatTaskId!==peer.taskId)throw new NativeComputerLinkError(409,'The original pairing is not bound to this named assistant.','binding');
    const row=await this.changes.run(async()=>{const state=await this.load(),prior=state.links.find(row=>row.id===id);if(prior)return prior;if(state.links.length>=128)throw new NativeComputerLinkError(409,'The native computer registry is full; original identities were preserved.','binding');
      const privateKey=generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'}).toString();
      const created:Link={id,computerId,bindingHash,credentialHash,peer,host,accountId:session.data.accountId,deviceId:session.data.deviceId,pairingId:session.data.pairingId,privateKey,status:'pending',revision:1,registered:false,hints:[]};
      state.links.push(created);await atomicJson(this.file,state);return created;});
    if(row.host.id!==host.id||row.host.signKey!==host.signKey||row.pairingId!==session.data.pairingId)throw new NativeComputerLinkError(409,'The original pending enrollment changed.','binding');
    const signing=createPrivateKey(row.privateKey),deviceKey=rawPublic(createPublicKey(signing)).toString('base64url'),message=Buffer.from(JSON.stringify(['kada/computer-client/v1',host.id,row.pairingId,deviceKey]));
    const bound=z.object({computer:hostSchema,accountId:z.string(),deviceId:z.string(),pairingId:digest}).safeParse(await this.json(peer,'/remote/api/native-clients',token,{deviceKey,signature:sign(null,message,signing).toString('base64url')}));
    if(!bound.success||bound.data.computer.id!==host.id||bound.data.computer.signKey!==host.signKey||bound.data.accountId!==row.accountId||bound.data.deviceId!==row.deviceId||bound.data.pairingId!==row.pairingId)throw new NativeComputerLinkError(409,'The native enrollment response belongs to another identity or pairing.','binding');
    return this.changes.run(async()=>{const state=await this.load(),current=state.links.find(link=>link.id===id);if(!current||current.status==='disabled')throw new NativeComputerLinkError(409,'The original native enrollment was stopped.','binding');
      if(current.status!=='enabled'||!current.registered){current.status='enabled';current.registered=true;current.revision++;await atomicJson(this.file,state);}return this.public(current);});
  }
  async control(id:string,input:unknown){const parsed=z.object({revision:z.number().int().positive(),action:z.enum(['enable','disable','hint']),origin:z.string().optional()}).strict().safeParse(input);
    if(!parsed.success)throw new NativeComputerLinkError(400,'Choose the original native record revision and action.','binding');
    return this.changes.run(async()=>{const state=await this.load(),row=state.links.find(row=>row.id===id);if(!row)throw new NativeComputerLinkError(404,'Native computer record not found.','binding');
      if(row.revision!==parsed.data.revision)throw new NativeComputerLinkError(409,'The original native computer record changed.','binding');
      if(parsed.data.action==='hint'){if(!parsed.data.origin)throw new NativeComputerLinkError(400,'Provide the candidate HTTPS origin.','binding');const candidate=origin(parsed.data.origin);if(!row.hints.includes(candidate)){if(row.hints.length>=16)throw new NativeComputerLinkError(409,'The original hint list is full.','binding');row.hints.push(candidate);row.revision++;}}
      else{const status=parsed.data.action==='disable'?'disabled':row.registered?'enabled':'pending';if(row.status!==status){row.status=status;row.revision++;}}
      await atomicJson(this.file,state);return this.public(row);});
  }
  private routes(row:Link):NativeComputerRoute[]{
    const hints=this.discovered().computers.filter(item=>item.id===row.host.id).flatMap(item=>item.origins),direct=[row.host.origin.startsWith('https:')?row.host.origin:undefined,row.verifiedOrigin,row.peer.origin,...row.hints,...hints];
    const routes:NativeComputerRoute[]=[];for(const value of direct){if(!value)continue;const candidate=origin(value);if(!routes.some(route=>route.kind==='direct'&&route.origin===candidate))routes.push({kind:'direct',origin:candidate});}
    if(row.host.relay)routes.push({kind:'relay',origin:origin(row.host.relay,true)});
    const available=routes.filter(route=>(this.cooldown.get(row.id+':'+route.kind+':'+route.origin)??0)<=Date.now());return available.length?available:routes;
  }
  private async observed(row:Link,route:NativeComputerRoute,computer:unknown){const host=this.host(computer);if(host.id!==row.host.id||host.signKey!==row.host.signKey)throw new NativeComputerLinkError(409,'The authenticated computer identity changed.','binding');
    await this.changes.run(async()=>{const state=await this.load(),current=state.links.find(link=>link.id===row.id);if(!current)throw new NativeComputerLinkError(409,'The original native computer record disappeared.','binding');
      current.lastSeenAt=Date.now();current.lastRoute=route.kind;current.host={...host};if(route.kind==='direct')current.verifiedOrigin=route.origin;
      if(current.status==='pending'){current.status='enabled';current.registered=true;current.revision++;}await atomicJson(this.file,state);});
  }
  private async direct(row:Link,routes:NativeComputerRoute[],params:NativePortalInput,signal:AbortSignal){
    const controllers=routes.map(()=>new AbortController());let winner:NativeComputerRoute|undefined,winnerError:unknown,configurationError:unknown;
    const timer=setTimeout(()=>{if(!winner)controllers.forEach(controller=>controller.abort());},1500);timer.unref();
    try{return await Promise.any(routes.map(async(route,index)=>{
      try{const raw=await nativeComputerRequest(row.host,row.privateKey,route,params,AbortSignal.any([signal,controllers[index]!.signal]),()=>{
          if(winner)return false;winner=route;clearTimeout(timer);controllers.forEach((controller,other)=>{if(other!==index)controller.abort();});return true;
        });return {raw,route};}
      catch(error){if(winner===route)winnerError=error;if(!(error instanceof NativeComputerCallError))configurationError=error;
        if(!winner)this.cooldown.set(row.id+':direct:'+route.origin,Date.now()+60000);throw error;}
    }));}
    catch{if(winnerError)throw winnerError;if(configurationError)throw new NativeComputerLinkError(409,'The original saved native client identity is unavailable.','binding');throw new NativeComputerCallError(503,'No direct address proved the original computer identity.');}
    finally{clearTimeout(timer);controllers.forEach(controller=>controller.abort());}
  }
  async request(peer:RemoteComputerPeer,path:string,body:unknown,signal:AbortSignal):Promise<Response|undefined>{
    const computerId=remoteComputerId(peer.origin),state=await this.load(),records=state.links.filter(row=>row.computerId===computerId);if(!records.length)return;
    const token=this.token(peer),row=records.find(row=>row.bindingHash===remoteComputerBindingHash(peer)&&row.credentialHash===hash(token));
    if(!row)throw new NativeComputerLinkError(409,'The original native computer pairing changed; explicitly enroll this pairing.','binding');
    if(row.status==='disabled')throw new NativeComputerLinkError(409,'The original native route is disabled. No plaintext fallback was used.','binding');
    if(!path.startsWith('/remote/api/')||path.startsWith('//')||path.includes('#'))throw new NativeComputerLinkError(400,'Only the original paired portal API can use this native route.','binding');
    const deadline=AbortSignal.any([signal,this.abort.signal,AbortSignal.timeout(35000)]);
    const params:NativePortalInput={method:body===undefined?'GET':'POST',path,token,headers:body===undefined?{}:{'Content-Type':'application/json'},...(body===undefined?{}:{body:Buffer.from(JSON.stringify(body)).toString('base64')})};
    const routes=this.routes(row),direct=routes.filter(route=>route.kind==='direct');
    const attempts:(()=>Promise<{raw:unknown;route:NativeComputerRoute}>)[]=[...(direct.length?[()=>this.direct(row,direct,params,deadline)]:[]),
      ...routes.filter(route=>route.kind==='relay').map(route=>async()=>({raw:await nativeComputerRequest(row.host,row.privateKey,route,params,deadline),route}))];
    for(const attempt of attempts){
      if(deadline.aborted)break;
      try{
        const {raw,route}=await attempt(),parsed=responseSchema.safeParse(raw);
        if(!parsed.success)throw new NativeComputerLinkError(502,'The authenticated native portal response is invalid.','protocol');
        const value=parsed.data,bytes=Buffer.from(value.body,'base64');if(bytes.toString('base64')!==value.body||bytes.length>28*1024*1024)throw new NativeComputerLinkError(502,'The authenticated native body exceeds its original bounds.','protocol');
        await this.observed(row,route,value.computer);
        const headers=Object.fromEntries(Object.entries(value.headers).filter(([name])=>['content-type','x-kada-sha256','content-disposition'].includes(name.toLowerCase())));
        return new Response([204,205,304].includes(value.status)?null:new Uint8Array(bytes),{status:value.status,headers});
      }catch(error){
        if(error instanceof NativeComputerLinkError)throw error;
        if(!(error instanceof NativeComputerCallError))throw new NativeComputerLinkError(409,'The original saved native client identity is unavailable.','binding');
        if(error.sent||error.authenticated)throw new NativeComputerLinkError(error.status,error.message,error.kind);
      }
    }
    throw new NativeComputerLinkError(503,'No authenticated route to the original pinned computer is available. Preserve its original request.');
  }
  async close(){this.abort.abort();await this.changes.run(async()=>{});}
}
