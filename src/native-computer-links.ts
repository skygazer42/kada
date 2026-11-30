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
  accountId:z.string(),deviceId:z.string(),pairingId:digest,privateKey:z.string().optional(),clientKey:pub.optional(),retiredBy:digest.optional(),status:z.enum(['pending','enabled','disabled']),revision:z.number().int().positive(),registered:z.boolean(),
  hints:z.array(z.string()).max(16),verifiedOrigin:z.string().optional(),lastRoute:z.string().optional(),lastSeenAt:z.number().int().optional()}).strict();
type Link=z.output<typeof linkSchema>;
const keyChangeSchema=z.object({id:digest,requestId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),fingerprint:digest,linkId:digest,sourceRevision:z.number().int().positive(),bindingHash:digest,credentialHash:digest,
  host:hostSchema,accountId:z.string(),deviceId:z.string(),pairingId:digest,oldKey:pub,newKey:pub,newPrivateKey:z.string(),oldSignature:z.string(),newSignature:z.string(),
  status:z.enum(['prepared','applying','unknown','complete','refused','cancelled']),createdAt:z.number().int(),updatedAt:z.number().int(),receiptId:digest.optional(),error:z.string().optional()}).strict();
type KeyChange=z.output<typeof keyChangeSchema>;
const recoverySchema=z.object({id:digest,requestId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),fingerprint:digest,kind:z.enum(['recover-client','replace-host']),linkId:digest,computerId:digest,sourceRevision:z.number().int().positive(),
  peer:peerSchema,bindingHash:digest,credentialHash:digest,host:hostSchema,accountId:z.string(),deviceId:z.string(),pairingId:digest,oldKey:pub.optional(),oldPrivateKey:z.string().optional(),newKey:pub,newPrivateKey:z.string(),
  status:z.enum(['prepared','applying','unknown','complete','cancelled']),createdAt:z.number().int(),updatedAt:z.number().int(),replacementId:digest.optional(),error:z.string().optional()}).strict();
type Recovery=z.output<typeof recoverySchema>;
const recoveryPending=(row:Recovery)=>['prepared','applying','unknown'].includes(row.status);
const storeSchema=z.object({version:z.literal(1),links:z.array(linkSchema).max(128),keyChanges:z.array(keyChangeSchema).max(256).default([]),recoveries:z.array(recoverySchema).max(256).default([])}).strict();
const responseSchema=z.object({status:z.number().int().min(200).max(599),headers:z.record(z.string(),z.string()),body:z.string().max(40*1024*1024),computer:hostSchema});
export class NativeComputerLinkError extends Error{constructor(readonly status:number,message:string,readonly kind:'binding'|'transport'|'protocol'='transport',readonly sent=false,readonly authenticated=false){super(message);}}

/** Original device key/host proof/relay protocol, adapted to configured Kada computer bindings. No new execution runtime. */
export class NativeComputerLinks{
  private readonly file:string;private readonly changes=new SerialQueue();private readonly abort=new AbortController();private readonly cooldown=new Map<string,number>();
  private readonly keyCalls=new Map<string,Promise<ReturnType<NativeComputerLinks['publicChange']>>>();
  private readonly recoveryCalls=new Map<string,Promise<ReturnType<NativeComputerLinks['publicRecovery']>>>();
  private readonly enrollments=new Set<Promise<ReturnType<NativeComputerLinks['public']>>>();
  constructor(dataDir:string,private readonly computers:readonly RemoteComputer[],private readonly discovered:()=>{computers:{id:string;origins:string[]}[]},private readonly hooks:{retireComputerIdentity?:(computerId:string,recoveryId:string)=>Promise<unknown>}={}){this.file=join(dataDir,'native-computer-links.json');}
  private async load(){const raw=await readJson<unknown>(this.file).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw new NativeComputerLinkError(409,'The original native identity registry could not be read.','binding');});if(raw===undefined)return {version:1 as const,links:[] as Link[],keyChanges:[] as KeyChange[],recoveries:[] as Recovery[]};
    const value=storeSchema.safeParse(raw);if(!value.success)throw new NativeComputerLinkError(409,'The original native computer identity registry is invalid.','binding');return value.data;}
  private peer(id:string){const computer=this.computers.find(row=>remoteComputerId(row.origin)===id);if(!computer?.assistant)throw new NativeComputerLinkError(404,'Choose a configured computer and its original named assistant.','binding');
    return {name:computer.name,origin:origin(computer.origin),...computer.assistant};}
  private token(peer:RemoteComputerPeer){const token=process.env[peer.tokenEnv];if(!token||!/^[A-Za-z0-9_-]{43}$/.test(token))throw new NativeComputerLinkError(503,'The original pairing environment credential is unavailable.','binding');return token;}
  private clientKey(row:Link){if(row.clientKey)return row.clientKey;if(!row.privateKey)return;try{return rawPublic(createPublicKey(createPrivateKey(row.privateKey))).toString('base64url');}catch{return;}}
  private keyAvailable(row:Link){if(!row.privateKey)return false;try{const key=rawPublic(createPublicKey(createPrivateKey(row.privateKey))).toString('base64url');return !row.clientKey||key===row.clientKey;}catch{return false;}}
  private privateKey(row:Link){if(!this.keyAvailable(row))throw new NativeComputerLinkError(409,'The original local native private key is unavailable. Prepare explicit client recovery; no new key was substituted.','binding');return row.privateKey!;}
  private host(input:unknown){const value=hostSchema.safeParse(input);if(!value.success)throw new NativeComputerLinkError(502,'The original native identity descriptor is invalid.','protocol');
    const host=value.data;if(createHash('sha256').update(decode(host.signKey,32)).digest().subarray(0,16).toString('base64url')!==host.id)throw new NativeComputerLinkError(409,'The native identity does not match its signing key.','binding');
    decode(host.boxKey,32);return {...host,origin:origin(host.origin,true),...(host.relay?{relay:origin(host.relay,true)}:{})};}
  private public(row:Link){return {id:row.id,computerId:row.computerId,name:row.peer.name,identity:row.host.id,hostName:row.host.name,status:row.status,revision:row.revision,registered:row.registered,
    origin:row.peer.origin,advertisedOrigin:row.host.origin,verifiedOrigin:row.verifiedOrigin??null,relay:row.host.relay??null,hints:row.hints,lastRoute:row.lastRoute??null,lastSeenAt:row.lastSeenAt??null,clientKey:this.clientKey(row)??null,keyAvailable:this.keyAvailable(row),retiredBy:row.retiredBy??null,accountId:row.accountId,deviceId:row.deviceId,pairingId:row.pairingId,taskId:row.peer.taskId};}
  private publicChange(row:KeyChange){return {id:row.id,requestId:row.requestId,linkId:row.linkId,identity:row.host.id,hostName:row.host.name,accountId:row.accountId,deviceId:row.deviceId,oldKey:row.oldKey,newKey:row.newKey,status:row.status,createdAt:row.createdAt,updatedAt:row.updatedAt,receiptId:row.receiptId??null,error:row.error??null};}
  private publicRecovery(row:Recovery){return {id:row.id,requestId:row.requestId,kind:row.kind,linkId:row.linkId,computerId:row.computerId,identity:row.host.id,signKey:row.host.signKey,hostName:row.host.name,accountId:row.accountId,deviceId:row.deviceId,pairingId:row.pairingId,taskId:row.peer.taskId,oldKey:row.oldKey??null,newKey:row.newKey,status:row.status,createdAt:row.createdAt,updatedAt:row.updatedAt,replacementId:row.replacementId??null,error:row.error??null};}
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
  async keyChanges(){return (await this.load()).keyChanges.map(row=>this.publicChange(row));}
  async recoveries(){return (await this.load()).recoveries.map(row=>this.publicRecovery(row));}
  async roster(){const discovered=this.discovered(),state=await this.load(),known=new Set(state.links.map(row=>row.host.id)),links=state.links.map(row=>this.public(row)),computers=new Map<string,{identity:string;pinned:boolean;name:string|null;origins:string[];authenticatedOrigins:string[];bindings:typeof links}>();
    for(const link of links){let row=computers.get(link.identity);if(!row){row={identity:link.identity,pinned:true,name:link.hostName,origins:[],authenticatedOrigins:[],bindings:[]};computers.set(link.identity,row);}row.bindings.push(link);for(const value of [link.origin,link.advertisedOrigin,...link.hints])if(value&&!row.origins.includes(value))row.origins.push(value);if(link.verifiedOrigin&&!row.authenticatedOrigins.includes(link.verifiedOrigin))row.authenticatedOrigins.push(link.verifiedOrigin);}
    for(const hint of discovered.computers){let row=computers.get(hint.id);if(!row){row={identity:hint.id,pinned:false,name:null,origins:[],authenticatedOrigins:[],bindings:[]};computers.set(hint.id,row);}for(const value of hint.origins)if(!row.origins.includes(value))row.origins.push(value);}
    return {computers:[...computers.values()],links,keyChanges:state.keyChanges.map(row=>this.publicChange(row)),recoveries:state.recoveries.map(row=>this.publicRecovery(row)),discovered:discovered.computers.map(row=>({identity:row.id,origins:row.origins,pinned:known.has(row.id),trusted:false}))};}
  async prepareKeyChange(id:string,input:unknown){const parsed=z.object({requestId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),revision:z.number().int().positive()}).strict().safeParse(input);if(!parsed.success)throw new NativeComputerLinkError(400,'Provide the original native record revision and stable key-change request.','binding');return this.changes.run(async()=>{this.abort.signal.throwIfAborted();const state=await this.load(),row=state.links.find(row=>row.id===id);if(!row)throw new NativeComputerLinkError(404,'Original native computer link not found.','binding');const changeId=hash(JSON.stringify(['native-client-key',id,parsed.data.requestId])),fingerprint=hash(JSON.stringify(parsed.data)),previous=state.keyChanges.find(row=>row.id===changeId);if(previous){if(previous.fingerprint!==fingerprint)throw new NativeComputerLinkError(409,'This original key-change request already has different content.','binding');return this.publicChange(previous);}
      if(row.retiredBy||state.recoveries.some(change=>change.computerId===row.computerId&&recoveryPending(change))||row.revision!==parsed.data.revision||row.status!=='enabled'||!row.registered||state.keyChanges.length>=256||state.keyChanges.some(change=>change.linkId===id&&['prepared','applying','unknown'].includes(change.status)))throw new NativeComputerLinkError(409,'The original link changed, is unavailable, or already has a retained key/recovery intent.','binding');
      const peer=this.peer(row.computerId);if(remoteComputerBindingHash(peer)!==row.bindingHash||hash(this.token(peer))!==row.credentialHash)throw new NativeComputerLinkError(409,'Restore this original pairing before changing its native key.','binding');
      const old=createPrivateKey(this.privateKey(row)),oldKey=rawPublic(createPublicKey(old)).toString('base64url'),replacement=generateKeyPairSync('ed25519'),newKey=rawPublic(replacement.publicKey).toString('base64url'),message=Buffer.from(JSON.stringify(['kada/native-key-replace/v1',row.host.id,row.accountId,row.deviceId,row.pairingId,parsed.data.requestId,oldKey,newKey])),now=Date.now();
      const change:KeyChange={id:changeId,requestId:parsed.data.requestId,fingerprint,linkId:id,sourceRevision:row.revision,bindingHash:row.bindingHash,credentialHash:row.credentialHash,host:row.host,accountId:row.accountId,deviceId:row.deviceId,pairingId:row.pairingId,oldKey,newKey,newPrivateKey:replacement.privateKey.export({format:'pem',type:'pkcs8'}).toString(),oldSignature:sign(null,message,old).toString('base64url'),newSignature:sign(null,message,replacement.privateKey).toString('base64url'),status:'prepared',createdAt:now,updatedAt:now};state.keyChanges.push(change);await atomicJson(this.file,state);return this.publicChange(change);
    });}
  async stopKeyChange(id:string){return this.changes.run(async()=>{this.abort.signal.throwIfAborted();const state=await this.load(),row=state.keyChanges.find(row=>row.id===id);if(!row)throw new NativeComputerLinkError(404,'Original native key change not found.','binding');if(row.status==='applying'||row.status==='unknown')throw new NativeComputerLinkError(409,'The original key may already have changed. Continue its record or disable the original link; the old key is not restored.','binding');if(row.status==='prepared'){row.status='cancelled';row.updatedAt=Date.now();await atomicJson(this.file,state);}return this.publicChange(row);});}
  applyKeyChange(id:string){const running=this.keyCalls.get(id);if(running)return running;const work=this.replaceKey(id).finally(()=>this.keyCalls.delete(id));this.keyCalls.set(id,work);return work;}
  private async replaceKey(id:string){const saved=await this.changes.run(async()=>{this.abort.signal.throwIfAborted();const state=await this.load(),change=state.keyChanges.find(row=>row.id===id);if(!change)throw new NativeComputerLinkError(404,'Original native key change not found.','binding');if(!['prepared','applying','unknown'].includes(change.status))return {change};const row=state.links.find(row=>row.id===change.linkId);if(!row||row.status==='disabled'&&change.status==='prepared'||row.bindingHash!==change.bindingHash||row.credentialHash!==change.credentialHash||row.host.id!==change.host.id||row.host.signKey!==change.host.signKey||row.pairingId!==change.pairingId)throw new NativeComputerLinkError(409,'The original native pairing/host changed, or its unused plan belongs to a disabled route.','binding');
      const currentKey=this.clientKey(row),newKey=rawPublic(createPublicKey(createPrivateKey(change.newPrivateKey))).toString('base64url');if(newKey!==change.newKey||currentKey&&currentKey!==change.oldKey&&currentKey!==change.newKey)throw new NativeComputerLinkError(409,'The original local key material changed; preserve and restore it.','binding');if(change.status==='prepared'&&row.revision!==change.sourceRevision)throw new NativeComputerLinkError(409,'The original native record changed before adopting this key plan.','binding');
      const token=this.token(row.peer);if(hash(token)!==change.credentialHash)throw new NativeComputerLinkError(409,'The original pairing credential changed.','binding');change.status='applying';change.updatedAt=Date.now();await atomicJson(this.file,state);return {change,row,token,currentKey};});
    if(!saved.row)return this.publicChange(saved.change);const {change,row,token,currentKey}=saved,signal=AbortSignal.any([this.abort.signal,AbortSignal.timeout(70000)]),body={requestId:change.requestId,pairingId:change.pairingId,oldKey:change.oldKey,newKey:change.newKey,oldSignature:change.oldSignature,newSignature:change.newSignature},params:NativePortalInput={method:'POST',path:'/remote/api/native-clients/replace',token,headers:{'Content-Type':'application/json'},body:Buffer.from(JSON.stringify(body)).toString('base64')};
    try{const routes=this.routes(row),replacement={...row,privateKey:change.newPrivateKey,clientKey:change.newKey};let answer:Response;try{answer=await this.send(replacement,params,signal,routes);}catch(error){if(!(error instanceof NativeComputerLinkError)||error.sent||error.authenticated||currentKey!==change.oldKey)throw error;
        if(!this.keyAvailable(row))throw new NativeComputerLinkError(409,'The original key cannot send this prepared rotation. Restore its key or finish the original new-key receipt before client recovery.','binding');try{answer=await this.send(row,params,signal,routes);}catch(oldError){if(!(oldError instanceof NativeComputerLinkError)||!oldError.sent&&!oldError.authenticated)throw oldError;
          // Replacement closes the old channel: confirm the same signed, idempotent identity receipt with the new key, never replay Pi work.
          answer=await this.send(replacement,params,signal,routes);}
      }
      if(!answer.ok){await answer.body?.cancel();throw new NativeComputerLinkError(answer.status,'The original host refused this exact native key replacement.','binding',true,true);}const raw=await answer.text();if(Buffer.byteLength(raw)>65536)throw new NativeComputerLinkError(502,'The original native key receipt is too large.','protocol',true,true);
      const value=z.object({receiptId:digest,computer:hostSchema,accountId:z.string(),deviceId:z.string(),pairingId:digest,oldKey:pub,newKey:pub,revision:z.number().int().positive()}).safeParse(JSON.parse(raw)),expectedReceipt=hash(JSON.stringify(['native-key-replace',change.host.id,change.pairingId,change.requestId,change.oldKey]));if(!value.success||value.data.receiptId!==expectedReceipt||value.data.computer.id!==change.host.id||value.data.computer.signKey!==change.host.signKey||value.data.accountId!==change.accountId||value.data.deviceId!==change.deviceId||value.data.pairingId!==change.pairingId||value.data.oldKey!==change.oldKey||value.data.newKey!==change.newKey)throw new NativeComputerLinkError(409,'The key replacement receipt belongs to another original host or pairing.','protocol',true,true);
      return this.changes.run(async()=>{const state=await this.load(),current=state.links.find(link=>link.id===row.id),operation=state.keyChanges.find(op=>op.id===id);if(!current||!operation||current.bindingHash!==change.bindingHash||current.credentialHash!==change.credentialHash||current.host.id!==change.host.id||current.pairingId!==change.pairingId)throw new NativeComputerLinkError(409,'The original native link changed before recording its key receipt.','binding');current.privateKey=change.newPrivateKey;current.clientKey=change.newKey;current.registered=true;if(current.status!=='disabled')current.status='enabled';current.revision++;operation.status='complete';operation.receiptId=value.data.receiptId;operation.updatedAt=Date.now();delete operation.error;await atomicJson(this.file,state);return this.publicChange(operation);});
    }catch(error){return this.changes.run(async()=>{const state=await this.load(),operation=state.keyChanges.find(op=>op.id===id);if(!operation)throw error;operation.status=error instanceof NativeComputerLinkError&&error.authenticated&&error.status>=400&&error.status<500&&error.kind==='binding'?'refused':'unknown';operation.error=error instanceof NativeComputerLinkError?error.message:'The original key replacement result is unknown; preserve and continue this record.';operation.updatedAt=Date.now();await atomicJson(this.file,state);return this.publicChange(operation);});}
  }
  async prepareRecovery(id:string,input:unknown){
    const base={requestId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),revision:z.number().int().positive()},parsed=z.discriminatedUnion('kind',[
      z.object({...base,kind:z.literal('recover-client')}).strict(),
      z.object({...base,kind:z.literal('replace-host'),host:hostSchema,accountId:z.string().min(1).max(100),deviceId:z.string().min(1).max(100)}).strict(),
    ]).safeParse(input);if(!parsed.success)throw new NativeComputerLinkError(400,'Choose the original link/revision, stable recovery request and exact replacement identity.','binding');
    return this.changes.run(async()=>{this.abort.signal.throwIfAborted();const state=await this.load(),row=state.links.find(row=>row.id===id);if(!row)throw new NativeComputerLinkError(404,'Original native link not found.','binding');
      const value=parsed.data,recoveryId=hash(JSON.stringify(['native-identity-recovery',id,value.requestId])),fingerprint=hash(JSON.stringify(value)),previous=state.recoveries.find(row=>row.id===recoveryId);if(previous){if(previous.fingerprint!==fingerprint)throw new NativeComputerLinkError(409,'This recovery request already has different content.','binding');return this.publicRecovery(previous);}
      if(row.retiredBy||row.revision!==value.revision||state.recoveries.length>=256||state.recoveries.some(change=>change.computerId===row.computerId&&recoveryPending(change))||state.keyChanges.some(change=>state.links.some(link=>link.computerId===row.computerId&&link.id===change.linkId)&&['prepared','applying','unknown'].includes(change.status)))throw new NativeComputerLinkError(409,'The original computer changed or already holds a key/recovery intent. Continue that original record.','binding');
      const peer=this.peer(row.computerId),bindingHash=remoteComputerBindingHash(peer),credentialHash=hash(this.token(peer)),host=value.kind==='replace-host'?this.host(value.host):row.host,pairingId=hash('kada:browser-pairing:'+credentialHash);
      if(value.kind==='recover-client'&&(row.bindingHash!==bindingHash||row.credentialHash!==credentialHash||row.pairingId!==pairingId))throw new NativeComputerLinkError(409,'Client recovery requires the same original host, pairing and named assistant.','binding');
      if(value.kind==='replace-host'&&(host.id===row.host.id||state.links.some(link=>link.computerId===row.computerId&&link.credentialHash===credentialHash)||state.links.length>=128))throw new NativeComputerLinkError(409,'Replacing the host requires a distinct explicitly accepted identity and fresh pairing credential. Old pins are retained.','binding');
      const keys=generateKeyPairSync('ed25519'),now=Date.now(),recovery:Recovery={id:recoveryId,requestId:value.requestId,fingerprint,kind:value.kind,linkId:id,computerId:row.computerId,sourceRevision:row.revision,peer,bindingHash,credentialHash,host,
        accountId:value.kind==='replace-host'?value.accountId:row.accountId,deviceId:value.kind==='replace-host'?value.deviceId:row.deviceId,pairingId,oldKey:this.clientKey(row),oldPrivateKey:row.privateKey,newKey:rawPublic(keys.publicKey).toString('base64url'),newPrivateKey:keys.privateKey.export({format:'pem',type:'pkcs8'}).toString(),status:'prepared',createdAt:now,updatedAt:now};
      state.recoveries.push(recovery);await atomicJson(this.file,state);return this.publicRecovery(recovery);
    });
  }
  async stopRecovery(id:string){return this.changes.run(async()=>{this.abort.signal.throwIfAborted();const state=await this.load(),row=state.recoveries.find(row=>row.id===id);if(!row)throw new NativeComputerLinkError(404,'Original recovery not found.','binding');if(row.status==='applying'||row.status==='unknown')throw new NativeComputerLinkError(409,'This recovery may already have fenced the old identity. Continue the same record; no old work is re-enabled.','binding');if(row.status==='prepared'){row.status='cancelled';row.updatedAt=Date.now();await atomicJson(this.file,state);}return this.publicRecovery(row);});}
  applyRecovery(id:string){const running=this.recoveryCalls.get(id);if(running)return running;const work=this.recoverIdentity(id).finally(()=>this.recoveryCalls.delete(id));this.recoveryCalls.set(id,work);return work;}
  private async recoverIdentity(id:string){
    const saved=await this.changes.run(async()=>{this.abort.signal.throwIfAborted();const state=await this.load(),recovery=state.recoveries.find(row=>row.id===id);if(!recovery)throw new NativeComputerLinkError(404,'Original recovery not found.','binding');if(!recoveryPending(recovery))return {recovery};
      const row=state.links.find(link=>link.id===recovery.linkId);if(!row||row.retiredBy||recovery.status==='prepared'&&row.revision!==recovery.sourceRevision)throw new NativeComputerLinkError(409,'The original recovery source changed. Its saved key and history were preserved.','binding');
      const peer=this.peer(recovery.computerId),token=this.token(peer);if(remoteComputerBindingHash(peer)!==recovery.bindingHash||hash(token)!==recovery.credentialHash)throw new NativeComputerLinkError(409,'Restore the exact pairing and assistant selected by this recovery.','binding');
      if(rawPublic(createPublicKey(createPrivateKey(recovery.newPrivateKey))).toString('base64url')!==recovery.newKey)throw new NativeComputerLinkError(409,'Restore the saved recovery private key; no substitute was generated.','binding');
      if(recovery.kind==='replace-host'&&!this.hooks.retireComputerIdentity)throw new NativeComputerLinkError(503,'The original work-retirement bridge is unavailable.','binding');
      recovery.status='applying';recovery.updatedAt=Date.now();await atomicJson(this.file,state);return {recovery,row,token};
    });
    if(!saved.row)return this.publicRecovery(saved.recovery);const {recovery,row,token}=saved;
    try{
      // Work may be waiting on a native observation: never hold the native queue across its retirement queue.
      if(recovery.kind==='replace-host')await this.hooks.retireComputerIdentity!(recovery.computerId,recovery.id);
      const candidate:Link={id:recovery.kind==='replace-host'?hash(JSON.stringify([recovery.computerId,recovery.bindingHash,recovery.credentialHash])):row.id,computerId:recovery.computerId,bindingHash:recovery.bindingHash,credentialHash:recovery.credentialHash,peer:recovery.peer,host:recovery.host,accountId:recovery.accountId,deviceId:recovery.deviceId,pairingId:recovery.pairingId,privateKey:recovery.newPrivateKey,clientKey:recovery.newKey,status:'pending',revision:1,registered:false,hints:recovery.kind==='recover-client'?row.hints:[],...(recovery.kind==='recover-client'&&row.verifiedOrigin?{verifiedOrigin:row.verifiedOrigin}:{})};
      const answer=await this.send(candidate,{method:'GET',path:'/remote/api/session',token,headers:{}},AbortSignal.any([this.abort.signal,AbortSignal.timeout(35000)]),this.routes(candidate),false);
      if(!answer.ok){await answer.body?.cancel();throw new NativeComputerLinkError(answer.status,'The approved recovery key cannot read the exact original pairing.','binding',true,true);}const raw=await answer.text();if(Buffer.byteLength(raw)>65536)throw new NativeComputerLinkError(502,'The recovery session response is too large.','protocol',true,true);
      const session=z.object({accountId:z.string(),deviceId:z.string(),pairingId:digest,assistantChatTaskId:z.string().uuid().nullable().optional(),computerDispatch:z.boolean().optional()}).safeParse(JSON.parse(raw));
      if(!session.success||session.data.accountId!==recovery.accountId||session.data.deviceId!==recovery.deviceId||session.data.pairingId!==recovery.pairingId||session.data.assistantChatTaskId!==recovery.peer.taskId||session.data.computerDispatch!==true)throw new NativeComputerLinkError(409,'The authenticated recovery session belongs to another account, pairing or named assistant.','binding',true,true);
      return this.changes.run(async()=>{this.abort.signal.throwIfAborted();const state=await this.load(),operation=state.recoveries.find(change=>change.id===id),current=state.links.find(link=>link.id===row.id);if(!operation||!current||current.retiredBy||!recoveryPending(operation)||hash(this.token(this.peer(recovery.computerId)))!==recovery.credentialHash||remoteComputerBindingHash(this.peer(recovery.computerId))!==recovery.bindingHash)throw new NativeComputerLinkError(409,'The selected recovery changed before recording its authenticated result.','binding');
        if(recovery.kind==='replace-host'){
          if(state.links.length>=128||state.links.some(link=>link.id===candidate.id))throw new NativeComputerLinkError(409,'The replacement identity registry changed; its original recovery remains retained.','binding');
          candidate.status=current.status==='disabled'?'disabled':'enabled';candidate.registered=true;candidate.lastSeenAt=Date.now();
          for(const link of state.links)if(link.computerId===recovery.computerId&&!link.retiredBy){link.retiredBy=id;link.status='disabled';link.revision++;}
          state.links.push(candidate);operation.replacementId=candidate.id;
        }else{current.privateKey=recovery.newPrivateKey;current.clientKey=recovery.newKey;current.registered=true;if(current.status!=='disabled')current.status='enabled';current.revision++;current.lastSeenAt=Date.now();operation.replacementId=current.id;}
        operation.status='complete';operation.updatedAt=Date.now();delete operation.error;await atomicJson(this.file,state);return this.publicRecovery(operation);
      });
    }catch(error){return this.changes.run(async()=>{const state=await this.load(),operation=state.recoveries.find(row=>row.id===id);if(!operation)throw error;if(operation.status==='complete')return this.publicRecovery(operation);operation.status='unknown';operation.error=error instanceof NativeComputerLinkError?error.message:'The saved recovery is incomplete. Approve its exact public key on the selected host and continue this same record.';operation.updatedAt=Date.now();await atomicJson(this.file,state);return this.publicRecovery(operation);});}
  }
  async routeInfo(peer:RemoteComputerPeer){const state=await this.load(),rows=state.links.filter(row=>row.computerId===remoteComputerId(peer.origin));if(!rows.length)return;
    const token=process.env[peer.tokenEnv],current=rows.find(row=>!row.retiredBy&&row.bindingHash===remoteComputerBindingHash(peer)&&token&&row.credentialHash===hash(token)),pending=state.recoveries.some(change=>change.computerId===remoteComputerId(peer.origin)&&recoveryPending(change));
    return current?{...this.public(current),recoveryPending:pending}:{pinned:true,identity:rows.find(row=>!row.retiredBy)?.host.id??rows[0]!.host.id,status:pending?'recovery-pending':'pairing-changed',recoveryPending:pending,origin:peer.origin};}
  enroll(computerId:string,input:unknown){const work:Promise<ReturnType<NativeComputerLinks['public']>>=this.enrollOriginal(computerId,input).finally(()=>this.enrollments.delete(work));this.enrollments.add(work);return work;}
  private async enrollOriginal(computerId:string,input:unknown){
    this.abort.signal.throwIfAborted();
    const value=z.object({bindingHash:digest}).strict().safeParse(input);if(!value.success)throw new NativeComputerLinkError(400,'Provide the original configured binding hash.','binding');
    const peer=this.peer(computerId),bindingHash=remoteComputerBindingHash(peer);if(value.data.bindingHash!==bindingHash)throw new NativeComputerLinkError(409,'The original computer binding changed.','binding');
    const token=this.token(peer),credentialHash=hash(token),id=hash(JSON.stringify([computerId,bindingHash,credentialHash])),saved=await this.load(),existing=saved.links.find(row=>row.id===id);
    if(saved.recoveries.some(change=>change.computerId===computerId&&recoveryPending(change)))throw new NativeComputerLinkError(409,'Continue or cancel the original identity recovery before ordinary enrollment.','binding');
    if(existing?.retiredBy||existing?.status==='disabled')throw new NativeComputerLinkError(409,'This original native route is retired or disabled. Retired host pins cannot be re-enabled.','binding');
    if(existing){this.privateKey(existing);if(existing.status==='enabled'&&existing.registered)return this.public(existing);}
    const host=this.host(await this.json(peer,'/native/identity'));
    if(saved.links.some(row=>row.computerId===computerId&&!row.retiredBy&&(row.host.id!==host.id||row.host.signKey!==host.signKey)))throw new NativeComputerLinkError(409,'The pinned original computer identity changed. Prepare explicit host replacement; original records were preserved.','binding');
    const session=z.object({accountId:z.string(),deviceId:z.string(),pairingId:digest,assistantChatTaskId:z.string().uuid().nullable().optional()}).safeParse(await this.json(peer,'/remote/api/session',token));
    if(!session.success||session.data.assistantChatTaskId!==peer.taskId)throw new NativeComputerLinkError(409,'The original pairing is not bound to this named assistant.','binding');
    const row=await this.changes.run(async()=>{const state=await this.load();if(state.recoveries.some(change=>change.computerId===computerId&&recoveryPending(change)))throw new NativeComputerLinkError(409,'An original identity recovery now owns this computer.','binding');const prior=state.links.find(row=>row.id===id);if(prior){if(prior.retiredBy||prior.status==='disabled')throw new NativeComputerLinkError(409,'The original enrollment was retired or disabled.','binding');return prior;}if(state.links.length>=128||state.links.some(link=>link.computerId===computerId&&!link.retiredBy&&(link.host.id!==host.id||link.host.signKey!==host.signKey)))throw new NativeComputerLinkError(409,'The original identity registry changed or is full; existing pins were preserved.','binding');
      const privateKey=generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'}).toString();
      const created:Link={id,computerId,bindingHash,credentialHash,peer,host,accountId:session.data.accountId,deviceId:session.data.deviceId,pairingId:session.data.pairingId,privateKey,clientKey:rawPublic(createPublicKey(createPrivateKey(privateKey))).toString('base64url'),status:'pending',revision:1,registered:false,hints:[]};
      state.links.push(created);await atomicJson(this.file,state);return created;});
    if(row.host.id!==host.id||row.host.signKey!==host.signKey||row.pairingId!==session.data.pairingId)throw new NativeComputerLinkError(409,'The original pending enrollment changed.','binding');
    const signing=createPrivateKey(this.privateKey(row)),deviceKey=rawPublic(createPublicKey(signing)).toString('base64url'),message=Buffer.from(JSON.stringify(['kada/computer-client/v1',host.id,row.pairingId,deviceKey]));
    const bound=z.object({computer:hostSchema,accountId:z.string(),deviceId:z.string(),pairingId:digest}).safeParse(await this.json(peer,'/remote/api/native-clients',token,{deviceKey,signature:sign(null,message,signing).toString('base64url')}));
    if(!bound.success||bound.data.computer.id!==host.id||bound.data.computer.signKey!==host.signKey||bound.data.accountId!==row.accountId||bound.data.deviceId!==row.deviceId||bound.data.pairingId!==row.pairingId)throw new NativeComputerLinkError(409,'The native enrollment response belongs to another identity or pairing.','binding');
    return this.changes.run(async()=>{const state=await this.load(),current=state.links.find(link=>link.id===id);if(!current||current.retiredBy||current.status==='disabled'||state.recoveries.some(change=>change.computerId===computerId&&recoveryPending(change)))throw new NativeComputerLinkError(409,'The original native enrollment was stopped or entered recovery.','binding');
      if(current.status!=='enabled'||!current.registered){current.status='enabled';current.registered=true;current.revision++;await atomicJson(this.file,state);}return this.public(current);});
  }
  async control(id:string,input:unknown){const parsed=z.object({revision:z.number().int().positive(),action:z.enum(['enable','disable','hint']),origin:z.string().optional()}).strict().safeParse(input);
    if(!parsed.success)throw new NativeComputerLinkError(400,'Choose the original native record revision and action.','binding');
    return this.changes.run(async()=>{this.abort.signal.throwIfAborted();const state=await this.load(),row=state.links.find(row=>row.id===id);if(!row)throw new NativeComputerLinkError(404,'Native computer record not found.','binding');
      if(row.retiredBy||row.revision!==parsed.data.revision)throw new NativeComputerLinkError(409,'The original native computer record changed or was retired by explicit host replacement.','binding');
      if(parsed.data.action==='enable'&&state.recoveries.some(change=>change.computerId===row.computerId&&recoveryPending(change)))throw new NativeComputerLinkError(409,'Continue the saved identity recovery before enabling this route.','binding');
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
    await this.changes.run(async()=>{if(this.abort.signal.aborted)throw new NativeComputerLinkError(503,'The native route is closing; its late identity observation was not written.');const state=await this.load(),current=state.links.find(link=>link.id===row.id);if(!current)throw new NativeComputerLinkError(409,'The original native computer record disappeared.','binding');
      if(current.retiredBy||current.host.id!==row.host.id||current.host.signKey!==row.host.signKey)throw new NativeComputerLinkError(409,'The original observation belongs to a retired host.','binding');
      current.lastSeenAt=Date.now();current.lastRoute=route.kind;current.host={...host};if(route.kind==='direct')current.verifiedOrigin=route.origin;
      if(current.status==='pending'){current.status='enabled';current.registered=true;current.revision++;}await atomicJson(this.file,state);});
  }
  private async direct(row:Link,routes:NativeComputerRoute[],params:NativePortalInput,signal:AbortSignal){
    const controllers=routes.map(()=>new AbortController());let winner:NativeComputerRoute|undefined,winnerError:unknown,configurationError:unknown;
    const timer=setTimeout(()=>{if(!winner)controllers.forEach(controller=>controller.abort());},1500);timer.unref();
    try{return await Promise.any(routes.map(async(route,index)=>{
       try{const raw=await nativeComputerRequest(row.host,this.privateKey(row),route,params,AbortSignal.any([signal,controllers[index]!.signal]),()=>{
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
    if(state.recoveries.some(change=>change.computerId===computerId&&(change.status==='applying'||change.status==='unknown')))throw new NativeComputerLinkError(409,'Continue this computer’s original identity recovery before sending or reading more work.','binding');
    const token=this.token(peer),row=records.find(row=>!row.retiredBy&&row.bindingHash===remoteComputerBindingHash(peer)&&row.credentialHash===hash(token));
    if(!row)throw new NativeComputerLinkError(409,'The original native computer pairing changed; explicitly enroll this pairing.','binding');
    if(row.status==='disabled')throw new NativeComputerLinkError(409,'The original native route is disabled. No plaintext fallback was used.','binding');this.privateKey(row);
    if(state.keyChanges.some(change=>change.linkId===row.id&&(change.status==='applying'||change.status==='unknown')))throw new NativeComputerLinkError(409,'Continue the original pending native key change before dispatching or reading more work.','binding');
    if(!path.startsWith('/remote/api/')||path.startsWith('//')||path.includes('#'))throw new NativeComputerLinkError(400,'Only the original paired portal API can use this native route.','binding');
    const deadline=AbortSignal.any([signal,this.abort.signal,AbortSignal.timeout(35000)]);
    const params:NativePortalInput={method:body===undefined?'GET':'POST',path,token,headers:body===undefined?{}:{'Content-Type':'application/json'},...(body===undefined?{}:{body:Buffer.from(JSON.stringify(body)).toString('base64')})};
    return this.send(row,params,deadline);
  }
  private async send(row:Link,params:NativePortalInput,deadline:AbortSignal,routes=this.routes(row),observe=true):Promise<Response>{
    this.privateKey(row);
    const direct=routes.filter(route=>route.kind==='direct');
    const attempts:(()=>Promise<{raw:unknown;route:NativeComputerRoute}>)[]=[...(direct.length?[()=>this.direct(row,direct,params,deadline)]:[]),
      ...routes.filter(route=>route.kind==='relay').map(route=>async()=>({raw:await nativeComputerRequest(row.host,this.privateKey(row),route,params,deadline),route}))];
    for(const attempt of attempts){
      if(deadline.aborted)break;
      let answered=false;
      try{
        const {raw,route}=await attempt();answered=true;const parsed=responseSchema.safeParse(raw);
        if(!parsed.success)throw new NativeComputerLinkError(502,'The authenticated native portal response is invalid.','protocol');
        const value=parsed.data,bytes=Buffer.from(value.body,'base64');if(bytes.toString('base64')!==value.body||bytes.length>28*1024*1024)throw new NativeComputerLinkError(502,'The authenticated native body exceeds its original bounds.','protocol');
        if(value.computer.id!==row.host.id||value.computer.signKey!==row.host.signKey)throw new NativeComputerLinkError(409,'The authenticated computer response belongs to another pinned identity.','binding');
        if(observe)await this.observed(row,route,value.computer);
        const headers=Object.fromEntries(Object.entries(value.headers).filter(([name])=>['content-type','x-kada-sha256','content-disposition'].includes(name.toLowerCase())));
        return new Response([204,205,304].includes(value.status)?null:new Uint8Array(bytes),{status:value.status,headers});
      }catch(error){
        if(error instanceof NativeComputerLinkError)throw answered?new NativeComputerLinkError(error.status,error.message,error.kind,true,true):error;
        if(!(error instanceof NativeComputerCallError))throw new NativeComputerLinkError(409,'The original saved native client identity is unavailable.','binding');
        if(error.sent||error.authenticated)throw new NativeComputerLinkError(error.status,error.message,error.kind,error.sent,error.authenticated);
      }
    }
    throw new NativeComputerLinkError(503,'No authenticated route to the original pinned computer is available. Preserve its original request.');
  }
  async close(){this.abort.abort();await Promise.allSettled([...this.keyCalls.values(),...this.recoveryCalls.values(),...this.enrollments]);await this.changes.run(async()=>{});}
}
