import { createHash,createHmac,createPrivateKey,createPublicKey,generateKeyPairSync,randomBytes,randomUUID,sign } from 'node:crypto';
import type { IncomingMessage,Server,ServerResponse } from 'node:http';
import { request as localRequest } from 'node:http';
import { join } from 'node:path';
import { WebSocketServer,WebSocket } from 'ws';
import { z } from 'zod';
import { atomicJson,readJson,SerialQueue } from './util.js';
import type { RemoteDevices } from './remote-devices.js';
import type { NativeMobileConfig } from './config.js';
import { computerId,decode,nativeHandshake,rawPublic,verifyDevice,type NativeFrames } from './ports/relay/channel.js';
import { sigCanonical } from './ports/relay/sig.js';
import { VERSION } from './version.js';
import { desktopHostProofBytes,type DesktopHostProof } from './desktop-host-proof.js';

const publicKey=z.string().regex(/^[A-Za-z0-9_-]{43}$/),scopeId=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/);
const digest=z.string().regex(/^[a-f0-9]{64}$/),requestId=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),signature=z.string().regex(/^[A-Za-z0-9_-]{86}$/);
const clientSchema=z.object({key:publicKey,accountId:z.string(),deviceId:z.string(),tokenHash:digest,revision:z.number().int().positive().default(1),createdAt:z.number().int().optional(),lastSeenAt:z.number().int().optional(),label:z.string().max(100).optional(),revokedAt:z.number().int().optional(),replacedBy:publicKey.optional()}).strict();
const keyReceiptSchema=z.object({id:digest,requestId,fingerprint:digest,kind:z.enum(['replace','revoke','label','approve']),actor:z.enum(['owner','paired-client']),computerId:z.string(),accountId:z.string(),deviceId:z.string(),tokenHash:digest,key:publicKey,newKey:publicKey.optional(),createdAt:z.number().int(),result:clientSchema}).strict();
const stateSchema=z.object({version:z.literal(1),signing:z.string(),box:z.string(),aclVersion:z.number().int().nonnegative(),
  devices:z.array(clientSchema).max(1024),
  offers:z.array(z.object({id:z.string().uuid(),accountId:scopeId,deviceId:scopeId,hash:z.string(),expiresAt:z.number(),deviceKey:publicKey.optional(),paired:z.boolean().optional()})),keyReceipts:z.array(keyReceiptSchema).max(512).default([])});
type State=z.infer<typeof stateSchema>;
export class NativeMobileError extends Error{constructor(readonly status:number,message:string){super(message);}}
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const authority=(origin:string)=>new URL(origin).host;
type Channel={frames?:NativeFrames;key:string;send:(value:unknown)=>void;close:()=>void;expiresAt:number;running:number;queue:SerialQueue};
export class NativeMobile{
  private file:string;
  private changes=new SerialQueue();
  private channels=new Map<string,Channel>();
  private direct?:WebSocketServer;
  private relay?:WebSocket;
  private relayTimer?:ReturnType<typeof setTimeout>;
  private maintenance?:ReturnType<typeof setInterval>;
  private advertising?:{destroy():void};
  private discovered=new Map<string,{id:string;name:string;origins:string[];seenAt:number}>();
  private refreshDiscovery?:()=>void;
  private closed=false;
  private relayProblem?:string;
  constructor(dataDir:string,private config:NativeMobileConfig|undefined,private origin:string,private port:number,private devices:RemoteDevices){this.file=join(dataDir,'native-mobile.json');}
  private enabled(){if(!this.config)throw new NativeMobileError(503,'Configure nativeMobile before creating a native device offer.');return this.config;}
  private async load():Promise<State>{
    if(this.closed)throw new NativeMobileError(503,'The native host is closing; original identity records were retained.');
    const input=await readJson<unknown>(this.file).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});
    if(input!==undefined)return stateSchema.parse(input);
    const signing=generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'}).toString(),box=generateKeyPairSync('x25519').privateKey.export({format:'pem',type:'pkcs8'}).toString();
    const state:State={version:1,signing,box,aclVersion:0,devices:[],offers:[],keyReceipts:[]};await atomicJson(this.file,state);return state;
  }
  private descriptor(state:State){const settings=this.enabled(),signing=createPrivateKey(state.signing);return {id:computerId(signing),name:settings.name,origin:this.origin,signKey:rawPublic(createPublicKey(signing)).toString('base64url'),boxKey:rawPublic(createPublicKey(createPrivateKey(state.box))).toString('base64url'),...(settings.relayOrigin?{relay:settings.relayOrigin}:{})};}
  async status(){if(!this.config)return {enabled:false,id:null};return this.changes.run(async()=>({...this.descriptor(await this.load()),enabled:true,relayConnected:this.relay?.readyState===WebSocket.OPEN,relayProblem:this.relayProblem??null}));}
  async signDesktopHostProof(input:Omit<DesktopHostProof,'computerId'>){this.enabled();return this.changes.run(async()=>{const state=await this.load(),descriptor=this.descriptor(state),value={...input,computerId:descriptor.id},payload=desktopHostProofBytes(value);return {computerId:descriptor.id,signKey:descriptor.signKey,payload:payload.toString('base64'),signature:sign(null,payload,createPrivateKey(state.signing)).toString('base64url')};});}
  candidates(){this.refreshDiscovery?.();return {enabled:!!this.config?.discovery,computers:[...this.discovered.values()].filter(item=>Date.now()-item.seenAt<120000),trusted:false};}
  async offer(input:unknown){
    this.enabled();const value=z.object({accountId:scopeId,deviceId:scopeId}).strict().parse(input);
    return this.changes.run(async()=>{
      const state=await this.load();state.offers=state.offers.filter(offer=>offer.expiresAt>Date.now());if(state.offers.length>=64)throw new NativeMobileError(409,'Too many pending native pairing offers.');
      const code=randomBytes(32).toString('base64url'),id=randomUUID(),expiresAt=Date.now()+120000;
      state.offers.push({id,...value,hash:hash(code),expiresAt});await atomicJson(this.file,state);
      const host=this.descriptor(state),query=new URLSearchParams({v:'1',id:host.id,name:host.name,origin:host.origin,sk:host.signKey,bk:host.boxKey,offer:id,code,...(host.relay?{relay:host.relay}:{})});
      return {url:'kada://pair?'+query,expiresAt};
    });
  }
  async pair(input:unknown){
    this.enabled();const value=z.object({offer:z.string().uuid(),code:z.string().regex(/^[A-Za-z0-9_-]{43}$/),deviceKey:publicKey,signature:z.string().regex(/^[A-Za-z0-9_-]{86}$/)}).strict().parse(input);
    return this.changes.run(async()=>{
      const state=await this.load(),offer=state.offers.find(row=>row.id===value.offer&&row.hash===hash(value.code));
      if(!offer||offer.expiresAt<=Date.now()||offer.deviceKey&&offer.deviceKey!==value.deviceKey)throw new NativeMobileError(403,'The original native pairing offer expired or was used by another device.');
      const message=Buffer.from(JSON.stringify(['kada/mobile-pair/v1',value.offer,value.code,value.deviceKey]));if(!verifyDevice(value.deviceKey,message,value.signature))throw new NativeMobileError(403,'The device pairing signature is invalid.');
      const token=createHmac('sha256',state.signing).update(JSON.stringify(['kada/mobile-token/v1',offer.id,value.code,value.deviceKey])).digest('base64url');
      if(offer.paired&&!(await this.devices.credentials()).some(device=>device.accountId===offer.accountId&&device.deviceId===offer.deviceId&&device.tokenHash===hash(token)))throw new NativeMobileError(403,'This original pairing was withdrawn. Create a new owner offer.');
      if(offer.paired&&state.devices.some(row=>row.key===value.deviceKey&&row.tokenHash===hash(token)&&row.revokedAt!==undefined))throw new NativeMobileError(403,'This old native key was revoked. A fresh owner offer is required; the old offer cannot restore it.');
      if(offer.paired){if(!state.devices.some(row=>row.key===value.deviceKey&&row.tokenHash===hash(token)&&row.revokedAt===undefined))throw new NativeMobileError(409,'The original paired key record is missing. Create a fresh owner offer.');return {...this.descriptor(state),accountId:offer.accountId,deviceId:offer.deviceId,token};}
      const retained=state.devices.filter(row=>row.key!==value.deviceKey&&!(row.accountId===offer.accountId&&row.deviceId===offer.deviceId));if(retained.length>=1024)throw new NativeMobileError(409,'The native key registry is full; existing pairings were retained.');
      offer.deviceKey=value.deviceKey;await atomicJson(this.file,state);
      const pairing=await this.devices.pair(offer.accountId,offer.deviceId,token);
      const retired=state.devices.filter(row=>!retained.includes(row));offer.paired=true;state.devices=retained;state.devices.push({key:value.deviceKey,accountId:offer.accountId,deviceId:offer.deviceId,tokenHash:hash(token),revision:1,createdAt:Date.now()});await atomicJson(this.file,state);for(const row of retired)this.closeKey(row.key);this.refreshAcl();
      return {...this.descriptor(state),...pairing};
    });
  }
  async bindClient(tokenHash:string,input:unknown){
    this.enabled();const value=z.object({deviceKey:publicKey,signature:z.string().regex(/^[A-Za-z0-9_-]{86}$/)}).strict().parse(input);
    return this.changes.run(async()=>{
      const state=await this.load(),identity=this.descriptor(state);
      const admitted=await this.devices.withPairedDevice(tokenHash,async device=>{
        const pairingId=hash('kada:browser-pairing:'+device.tokenHash),message=Buffer.from(JSON.stringify(['kada/computer-client/v1',identity.id,pairingId,value.deviceKey]));
        if(!verifyDevice(value.deviceKey,message,value.signature))throw new NativeMobileError(403,'The original computer client proof is invalid.');
        const existing=state.devices.find(row=>row.key===value.deviceKey);
        if(existing&&(existing.accountId!==device.accountId||existing.deviceId!==device.deviceId||existing.tokenHash!==device.tokenHash))throw new NativeMobileError(409,'This client identity belongs to another original pairing.');
        if(existing?.revokedAt!==undefined)throw new NativeMobileError(403,'This native key was revoked and cannot be re-enabled by its old registration proof.');
        if(!existing){
          if(state.devices.length>=1024||state.devices.filter(row=>row.accountId===device.accountId&&row.deviceId===device.deviceId&&row.tokenHash===device.tokenHash&&row.revokedAt===undefined).length>=16)throw new NativeMobileError(409,'The native client key registry is full; original keys were preserved.');
          state.devices.push({key:value.deviceKey,accountId:device.accountId,deviceId:device.deviceId,tokenHash:device.tokenHash,revision:1,createdAt:Date.now()});await atomicJson(this.file,state);
        }
        return {computer:identity,accountId:device.accountId,deviceId:device.deviceId,pairingId};
      },'identity');
      if(!admitted)throw new NativeMobileError(401,'The original device is no longer paired.');
      this.refreshAcl();return admitted;
    });
  }
  private publicClient(row:z.output<typeof clientSchema>,active?:boolean){return {key:row.key,fingerprint:createHash('sha256').update(decode(row.key,32)).digest('hex'),accountId:row.accountId,deviceId:row.deviceId,pairingId:hash('kada:browser-pairing:'+row.tokenHash),revision:row.revision,label:row.label??null,createdAt:row.createdAt??null,lastSeenAt:row.lastSeenAt??null,revokedAt:row.revokedAt??null,replacedBy:row.replacedBy??null,...(active===undefined?{}:{active}),channels:[...this.channels.values()].filter(channel=>channel.key===row.key).length};}
  private closeKey(key:string){for(const channel of this.channels.values())if(channel.key===key)channel.close();}
  private refreshAcl(){if(this.closed)return;void this.publishAcl().catch(()=>{this.relayProblem='The native ACL is saved locally; publication to the original relay is pending.';});}
  private publicPairings(rows:Awaited<ReturnType<RemoteDevices['credentials']>>){return rows.map(row=>({accountId:row.accountId,deviceId:row.deviceId,pairingId:hash('kada:browser-pairing:'+row.tokenHash),assistantChatTaskId:row.assistantChatTaskId??null}));}
  async roster(){if(!this.config)return {enabled:false,computer:null,pairings:this.publicPairings(await this.devices.credentials()),clients:[],changes:[]};return this.changes.run(async()=>{const state=await this.load(),current=await this.devices.credentials(),active=(row:z.output<typeof clientSchema>)=>row.revokedAt===undefined&&current.some(device=>device.accountId===row.accountId&&device.deviceId===row.deviceId&&device.tokenHash===row.tokenHash);return {enabled:true,computer:this.descriptor(state),pairings:this.publicPairings(current),clients:state.devices.map(row=>this.publicClient(row,active(row))),changes:state.keyReceipts.map(row=>({id:row.id,requestId:row.requestId,kind:row.kind,actor:row.actor,key:row.key,newKey:row.newKey??null,accountId:row.accountId,deviceId:row.deviceId,createdAt:row.createdAt}))};});}
  async clientControl(input:unknown){this.enabled();const parsed=z.object({requestId,key:publicKey,pairingId:digest,revision:z.number().int().positive(),action:z.enum(['revoke','label']),label:z.string().max(100).optional()}).strict().safeParse(input);if(!parsed.success)throw new NativeMobileError(400,'Choose the original native key/pairing generation/revision, stable request and owner action.');
    const result=await this.changes.run(async()=>{const state=await this.load(),id=hash(JSON.stringify(['native-owner-key',parsed.data.requestId])),fingerprint=hash(JSON.stringify(parsed.data)),previous=state.keyReceipts.find(row=>row.id===id);if(previous){if(previous.fingerprint!==fingerprint)throw new NativeMobileError(409,'This native key request already has different content.');return this.publicClient(previous.result);}
      const row=state.devices.find(row=>row.key===parsed.data.key);if(!row)throw new NativeMobileError(404,'Original native key not found.');if(row.revision!==parsed.data.revision||hash('kada:browser-pairing:'+row.tokenHash)!==parsed.data.pairingId||state.keyReceipts.length>=512)throw new NativeMobileError(409,'The native key/pairing changed or its retained action history is full.');
      if(parsed.data.action==='revoke')row.revokedAt??=Date.now();else{if(parsed.data.label===undefined)throw new NativeMobileError(400,'Provide the explicit native client label.');row.label=parsed.data.label;}
      row.revision++;state.keyReceipts.push({id,requestId:parsed.data.requestId,fingerprint,kind:parsed.data.action,actor:'owner',computerId:this.descriptor(state).id,accountId:row.accountId,deviceId:row.deviceId,tokenHash:row.tokenHash,key:row.key,createdAt:Date.now(),result:{...row}});await atomicJson(this.file,state);return this.publicClient(row);
    });if(parsed.data.action==='revoke'){this.closeKey(parsed.data.key);this.refreshAcl();}return result;
  }
  async approveClient(input:unknown){this.enabled();const parsed=z.object({requestId,key:publicKey,accountId:scopeId,deviceId:scopeId,pairingId:digest,label:z.string().max(100).optional()}).strict().safeParse(input);if(!parsed.success)throw new NativeMobileError(400,'Provide the exact owner-approved public key and current original pairing generation.');decode(parsed.data.key,32);
    const result=await this.changes.run(async()=>{const state=await this.load(),value=parsed.data,id=hash(JSON.stringify(['native-owner-approve',value.requestId])),fingerprint=hash(JSON.stringify(value)),previous=state.keyReceipts.find(row=>row.id===id);if(previous){if(previous.fingerprint!==fingerprint)throw new NativeMobileError(409,'This owner approval already has different content.');return this.publicClient(previous.result);}
      const device=(await this.devices.credentials()).find(row=>row.accountId===value.accountId&&row.deviceId===value.deviceId);if(!device||hash('kada:browser-pairing:'+device.tokenHash)!==value.pairingId)throw new NativeMobileError(409,'The original pairing was removed or paired again before approving this public key.');
      if(state.devices.some(row=>row.key===value.key)||state.devices.length>=1024||state.keyReceipts.length>=512||state.devices.filter(row=>row.tokenHash===device.tokenHash&&row.revokedAt===undefined).length>=16)throw new NativeMobileError(409,'The public key already belongs to a retained record or the original key registry is full.');
      const row:z.output<typeof clientSchema>={key:value.key,accountId:device.accountId,deviceId:device.deviceId,tokenHash:device.tokenHash,revision:1,createdAt:Date.now(),...(value.label===undefined?{}:{label:value.label})};state.devices.push(row);state.keyReceipts.push({id,requestId:value.requestId,fingerprint,kind:'approve',actor:'owner',computerId:this.descriptor(state).id,accountId:row.accountId,deviceId:row.deviceId,tokenHash:row.tokenHash,key:row.key,createdAt:Date.now(),result:{...row}});await atomicJson(this.file,state);return this.publicClient(row);
    });this.refreshAcl();return result;
  }
  async revokePairing(input:unknown){const parsed=z.object({accountId:scopeId,deviceId:scopeId,pairingId:digest}).strict().safeParse(input);if(!parsed.success)throw new NativeMobileError(400,'Choose the exact original account/device and pairing generation.');const {accountId,deviceId,pairingId}=parsed.data;await this.changes.run(async()=>{if(this.closed)throw new NativeMobileError(503,'The native host is closing.');await this.devices.revoke(accountId,deviceId,pairingId);if(this.config){const state=await this.load();for(const row of state.devices)if(row.accountId===accountId&&row.deviceId===deviceId&&hash('kada:browser-pairing:'+row.tokenHash)===pairingId){if(row.revokedAt===undefined){row.revokedAt=Date.now();row.revision++;}this.closeKey(row.key);}await atomicJson(this.file,state);}});this.refreshAcl();return {revoked:true,accountId,deviceId,pairingId};}
  async replaceClient(tokenHash:string,input:unknown){this.enabled();const parsed=z.object({requestId,pairingId:digest,oldKey:publicKey,newKey:publicKey,oldSignature:signature,newSignature:signature}).strict().safeParse(input);if(!parsed.success||parsed.data.oldKey===parsed.data.newKey)throw new NativeMobileError(400,'Provide the original pair, distinct client keys and both signed replacement proofs.');
    const value=parsed.data,result=await this.changes.run(async()=>{const state=await this.load(),identity=this.descriptor(state),admitted=await this.devices.withPairedDevice(tokenHash,async device=>{const pairingId=hash('kada:browser-pairing:'+device.tokenHash);if(pairingId!==value.pairingId)throw new NativeMobileError(409,'The original key replacement belongs to another pairing.');
      const message=Buffer.from(JSON.stringify(['kada/native-key-replace/v1',identity.id,device.accountId,device.deviceId,pairingId,value.requestId,value.oldKey,value.newKey]));if(!verifyDevice(value.oldKey,message,value.oldSignature)||!verifyDevice(value.newKey,message,value.newSignature))throw new NativeMobileError(403,'The original and replacement native keys must both prove possession.');
      const id=hash(JSON.stringify(['native-key-replace',identity.id,pairingId,value.requestId,value.oldKey])),fingerprint=hash(JSON.stringify(value)),previous=state.keyReceipts.find(row=>row.id===id);if(previous){if(previous.fingerprint!==fingerprint||previous.tokenHash!==device.tokenHash)throw new NativeMobileError(409,'The original key replacement already has different content.');return {receiptId:id,computer:identity,accountId:device.accountId,deviceId:device.deviceId,pairingId,oldKey:value.oldKey,newKey:value.newKey,revision:previous.result.revision};}
      const old=state.devices.find(row=>row.key===value.oldKey);if(!old||old.accountId!==device.accountId||old.deviceId!==device.deviceId||old.tokenHash!==device.tokenHash||old.revokedAt!==undefined)throw new NativeMobileError(403,'The old native key is not active in this exact original pairing.');
      if(state.devices.some(row=>row.key===value.newKey)||state.devices.length>=1024||state.keyReceipts.length>=512)throw new NativeMobileError(409,'The replacement key already belongs to a record or the retained registry is full.');
      old.revokedAt=Date.now();old.replacedBy=value.newKey;old.revision++;const created:z.output<typeof clientSchema>={key:value.newKey,accountId:old.accountId,deviceId:old.deviceId,tokenHash:old.tokenHash,revision:1,createdAt:Date.now(),...(old.label?{label:old.label}:{})};state.devices.push(created);state.keyReceipts.push({id,requestId:value.requestId,fingerprint,kind:'replace',actor:'paired-client',computerId:identity.id,accountId:old.accountId,deviceId:old.deviceId,tokenHash:old.tokenHash,key:old.key,newKey:value.newKey,createdAt:Date.now(),result:{...created}});await atomicJson(this.file,state);return {receiptId:id,computer:identity,accountId:old.accountId,deviceId:old.deviceId,pairingId,oldKey:old.key,newKey:created.key,revision:created.revision};
    },'identity');if(!admitted)throw new NativeMobileError(401,'The original pairing was withdrawn.');return admitted;});this.closeKey(value.oldKey);this.refreshAcl();return result;
  }
  private async allowed(key:string,token?:string){
    const row=(await this.load()).devices.find(device=>device.key===key);if(!row||row.revokedAt!==undefined)throw new NativeMobileError(403,'This native device key is no longer paired.');
    const current=(await this.devices.credentials()).find(device=>device.accountId===row.accountId&&device.deviceId===row.deviceId&&device.tokenHash===row.tokenHash);
    if(!current||token!==undefined&&hash(token)!==row.tokenHash)throw new NativeMobileError(403,'This native device is no longer paired.');return row;
  }
  private async touchClient(key:string){await this.changes.run(async()=>{if(this.closed)throw new NativeMobileError(503,'The native host is closing.');const state=await this.load(),row=state.devices.find(row=>row.key===key);if(!row||row.revokedAt!==undefined)throw new NativeMobileError(403,'This original native key was revoked during its handshake.');if(row.lastSeenAt===undefined||Date.now()-row.lastSeenAt>=30000){row.lastSeenAt=Date.now();await atomicJson(this.file,state);}});}
  async proxy(key:string,input:unknown){
    const value=z.object({method:z.enum(['GET','POST','PATCH','PUT','DELETE']),path:z.string().min(1).max(2500),token:z.string().regex(/^[A-Za-z0-9_-]{43}$/),headers:z.record(z.string(),z.string()).default({}),body:z.string().max(8*1024*1024).optional()}).strict().parse(input);
    await this.allowed(key,value.token);
    const url=URL.parse(value.path,this.origin);if(!url||url.origin!==this.origin||!url.pathname.startsWith('/remote/api/')||value.path.startsWith('//')||url.hash)throw new NativeMobileError(403,'Native devices can address only the paired portal API.');
    const bytes=value.body?Buffer.from(value.body,'base64'):undefined;if(bytes&&bytes.length>5*1024*1024)throw new NativeMobileError(413,'Native upload exceeds its original portal limit.');
    const headers:Record<string,string>={Host:authority(this.origin),Origin:this.origin,Authorization:'Bearer '+value.token};
    for(const [key,content]of Object.entries(value.headers)){if(!['content-type','x-kada-filename','x-kada-sha256'].includes(key.toLowerCase())||/[\r\n]/.test(content))throw new NativeMobileError(400,'Unsupported native request header.');headers[key]=content;}
    return new Promise<{status:number;headers:Record<string,string>;body:string;computer:ReturnType<NativeMobile['descriptor']>}>((resolve,reject)=>{
      const request=localRequest({hostname:'127.0.0.1',port:this.port,path:url.pathname+url.search,method:value.method,headers,signal:AbortSignal.timeout(60000)},response=>{
        const chunks:Buffer[]=[];let total=0;response.on('data',(part:Buffer)=>{total+=part.length;if(total>28*1024*1024){response.destroy();reject(new NativeMobileError(502,'Native response exceeds its allowed size.'));}else chunks.push(Buffer.from(part));});
        response.on('error',reject);response.on('end',()=>{void this.allowed(key,value.token).then(async()=>{const headers:Record<string,string>={};for(const key of ['content-type','x-kada-sha256','content-disposition','x-kada-file-sha256','x-kada-file-bytes','x-kada-offset','x-kada-next-offset'])if(typeof response.headers[key]==='string')headers[key]=response.headers[key] as string;resolve({status:response.statusCode??502,headers,body:Buffer.concat(chunks,total).toString('base64'),computer:this.descriptor(await this.load())});}).catch(reject);});
      });request.on('error',reject);request.end(bytes);
    });
  }
  private connection(id:string,key:string,send:(value:unknown)=>void,close:()=>void){
    const channel:Channel={key,send,close,expiresAt:Date.now()+24*60*60000,running:0,queue:new SerialQueue()};this.channels.set(id,channel);return channel;
  }
  private async receive(channel:Channel,message:unknown){
    if(!message||typeof message!=='object'||Array.isArray(message))throw new NativeMobileError(400,'Malformed native channel.');const value=message as Record<string,unknown>;
    if(!channel.frames){
      if(value.dk!==channel.key)throw new NativeMobileError(403,'Native channel device changed.');await this.allowed(channel.key);
      const state=await this.load(),identity=this.descriptor(state),hello=nativeHandshake(createPrivateKey(state.signing),identity.id,value);await this.touchClient(channel.key);channel.frames=hello.frames;channel.send(hello.welcome);return;
    }
    const inner=channel.frames.open(value);if(inner===undefined)return;
    if(!inner||typeof inner!=='object'||Array.isArray(inner))throw new NativeMobileError(400,'Invalid native request.');
    const request=inner as {t?:unknown;id?:unknown;method?:unknown;params?:unknown};if(request.t==='cancel')return;
    if(request.t!=='req'||!Number.isSafeInteger(request.id)||request.method!=='portal'||channel.running>=32)throw new NativeMobileError(400,'Unsupported native channel request.');
    channel.running++;
    void(async()=>{
      let reply:unknown;
      try{if(Date.now()>=channel.expiresAt)throw new NativeMobileError(401,'Native channel expired.');reply={t:'res',id:request.id,result:await this.proxy(channel.key,request.params)};}
      catch(error){reply={t:'res',id:request.id,error:{status:error instanceof NativeMobileError?error.status:500,message:error instanceof NativeMobileError?error.message:'The original portal request failed.'}};}
      finally{channel.running--;}
      for(const frame of channel.frames!.seal(reply))channel.send(frame);
    })().catch(()=>channel.close());
  }
  async handle(req:IncomingMessage,res:ServerResponse,url:URL,body:(req:IncomingMessage)=>Promise<Record<string,unknown>>){
    if(!this.config||!['/native/identity','/native/pair'].includes(url.pathname))return false;
    const send=(status:number,data:unknown)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end(JSON.stringify(data));return true;};
    if(req.headers.host?.toLowerCase()!==authority(this.origin)||req.headers.origin&&req.headers.origin!==this.origin)return send(403,{error:'Use the native host’s configured origin.'});
    if(url.pathname==='/native/identity'&&req.method==='GET')return this.changes.run(async()=>send(200,this.descriptor(await this.load())));
    if(url.pathname==='/native/pair'&&req.method==='POST')try{return send(200,await this.pair(await body(req)));}catch(error){return send(error instanceof NativeMobileError?error.status:400,{error:error instanceof NativeMobileError?error.message:'Invalid native pairing request.'});}
    return send(405,{error:'Method not allowed.'});
  }
  async attach(server:Server){
    if(!this.config)return;await this.changes.run(()=>this.load());
    this.direct=new WebSocketServer({noServer:true,maxPayload:1024*1024});
    server.on('upgrade',(req,socket,head)=>{
      const url=URL.parse(req.url??'/',this.origin);if(url?.pathname!=='/native/channel')return;
      if(req.headers.host?.toLowerCase()!==authority(this.origin)||req.headers.origin&&req.headers.origin!==this.origin){socket.destroy();return;}
      this.direct!.handleUpgrade(req,socket,head,ws=>{
        const id=randomUUID();let channel:Channel|undefined;
        const timeout=setTimeout(()=>ws.close(4001,'handshake timeout'),10000);
        ws.on('message',raw=>{void(async()=>{const message=JSON.parse(raw.toString()) as Record<string,unknown>;channel??=this.connection(id,String(message.dk),value=>{if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(value));},()=>ws.close(4001,'device unavailable'));await channel.queue.run(()=>this.receive(channel!,message));if(channel.frames)clearTimeout(timeout);})().catch(()=>ws.close(4002,'protocol error'));});
        ws.on('close',()=>{clearTimeout(timeout);this.channels.delete(id);});ws.on('error',()=>ws.close());
      });
    });
    this.maintenance=setInterval(()=>{for(const [id,channel]of this.channels)void this.allowed(channel.key).catch(()=>{channel.close();this.channels.delete(id);});this.refreshAcl();},20000);this.maintenance.unref();
    if(this.config.relayOrigin)void this.connectRelay();
    if(this.config.discovery)await this.advertise();
  }
  private async signed(method:string,path:string,body:Buffer){const state=await this.load(),identity=this.descriptor(state),ts=Date.now(),nonce=randomBytes(16).toString('base64url'),canonical=await sigCanonical(method,authority(this.config!.relayOrigin!),path,ts,nonce,body);return {identity,signature:'v=1,kid='+identity.signKey+',ts='+ts+',nonce='+nonce+',sig='+sign(null,Buffer.from(canonical),createPrivateKey(state.signing)).toString('base64url')};}
  private async publishAcl(){
    if(this.relay?.readyState!==WebSocket.OPEN)return;
    await this.changes.run(async()=>{const state=await this.load(),paired=await this.devices.credentials();state.aclVersion++;await atomicJson(this.file,state);
      const acl={v:1,computerId:this.descriptor(state).id,ver:state.aclVersion,devices:state.devices.filter(row=>row.revokedAt===undefined&&paired.some(device=>device.accountId===row.accountId&&device.deviceId===row.deviceId&&device.tokenHash===row.tokenHash)).map(row=>({dk:row.key,grant:null})),offers:[]},bytes=Buffer.from(JSON.stringify(acl));
      this.relay?.send(JSON.stringify({t:'acl',d:bytes.toString('base64url'),sig:sign(null,bytes,createPrivateKey(state.signing)).toString('base64url')}));
    });
  }
  private async connectRelay(){
    if(this.closed||!this.config?.relayOrigin)return;
    try{
      const origin=this.config.relayOrigin,identity=this.descriptor(await this.load()),body=Buffer.from(JSON.stringify({boxKey:identity.boxKey,name:identity.name,version:VERSION,platform:process.platform==='darwin'?'macos':process.platform==='win32'?'windows':'linux',device:null})),registration=await this.signed('POST','/v1/host/register',body);
      const token=this.config.relayTokenEnv?process.env[this.config.relayTokenEnv]:undefined;
      const response=await fetch(origin+'/v1/host/register',{method:'POST',headers:{'Content-Type':'application/json','Codync-Sig':registration.signature,...(token?{'Codync-Relay-Token':token}:{})},body:new Uint8Array(body),redirect:'error',signal:AbortSignal.timeout(20000)});await response.body?.cancel();if(!response.ok)throw new Error('Relay enrollment refused.');
      const path='/v1/relay/host?v=1',signed=await this.signed('GET',path,Buffer.alloc(0)),url=new URL(path,origin);url.protocol=url.protocol==='https:'?'wss:':'ws:';
      const ws=new WebSocket(url,{headers:{'Codync-Sig':signed.signature}});this.relay=ws;
      let ping:ReturnType<typeof setInterval>|undefined;
      ws.on('open',()=>{delete this.relayProblem;this.refreshAcl();ping=setInterval(()=>{if(ws.readyState===WebSocket.OPEN)ws.send('{"t":"ping"}');},30000);ping.unref();});
      ws.on('message',raw=>{void(async()=>{const message=JSON.parse(raw.toString()) as Record<string,unknown>;
        if(message.t==='acl.ok'){ws.send(JSON.stringify({t:'ready'}));return;}
        if(message.t==='open'){const id=String(message.link),key=String(message.dk);if(message.pair===true){ws.send(JSON.stringify({t:'close',link:id,code:4001,reason:'Pair through the original owner offer first.'}));return;}await this.allowed(key);this.connection('relay:'+id,key,value=>{if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({t:'data',link:id,m:value}));},()=>{if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({t:'close',link:id,code:4001,reason:'revoked'}));});return;}
        if(message.t==='close'){this.channels.delete('relay:'+String(message.link));return;}
        if(message.t==='data'){const channel=this.channels.get('relay:'+String(message.link));if(!channel)return;await channel.queue.run(()=>this.receive(channel,message.m));}
      })().catch(()=>ws.close(4002,'invalid relay frame'));});
      ws.on('close',()=>{if(ping)clearInterval(ping);this.relay=undefined;for(const [id,channel]of this.channels)if(id.startsWith('relay:')){channel.close();this.channels.delete(id);}if(!this.closed)this.relayTimer=setTimeout(()=>void this.connectRelay(),5000);});
      ws.on('error',()=>{this.relayProblem='The relay connection is unavailable.';ws.close();});
    }catch{this.relayProblem='The configured relay could not be enrolled or reached.';if(!this.closed)this.relayTimer=setTimeout(()=>void this.connectRelay(),10000);}
  }
  private async advertise(){
    const settings=this.enabled(),identity=this.descriptor(await this.load()),url=new URL(this.origin);
    const {Bonjour}=await import('bonjour-service'),bonjour=new Bonjour();
    if(!url.hostname.endsWith('.ts.net')&&!/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(url.hostname))bonjour.publish({name:'Kada '+identity.id,type:'kada',port:Number(url.port)||(url.protocol==='https:'?443:80),txt:{id:identity.id,urls:Buffer.byteLength(this.origin)<=240?this.origin:'',name:settings.name}});
    const observe=(service:{name?:string;txt?:Record<string,unknown>})=>{
      const txt=service.txt??{},id=String(txt.id??''),name=String(txt.name??service.name??''),origins=String(txt.urls??'').split(',').flatMap(value=>{const url=URL.parse(value);return url?.protocol==='https:'&&url.href===url.origin+'/'?[url.origin]:[];});
      if(id!==identity.id&&/^[A-Za-z0-9_-]{22}$/.test(id)&&origins.length)this.discovered.set(id,{id,name:name.slice(0,100),origins:origins.slice(0,16),seenAt:Date.now()});
    };
    const browser=bonjour.find({type:'kada'},observe);
    this.refreshDiscovery=()=>{const live=new Set<string>();for(const service of browser.services){observe(service);live.add(String(service.txt?.id??''));}for(const id of this.discovered.keys())if(!live.has(id))this.discovered.delete(id);};
    this.advertising=bonjour;
  }
  async close(){this.closed=true;if(this.maintenance)clearInterval(this.maintenance);if(this.relayTimer)clearTimeout(this.relayTimer);this.relay?.close();for(const channel of this.channels.values())channel.close();this.channels.clear();for(const socket of this.direct?.clients??[])socket.terminate();this.direct?.close();this.advertising?.destroy();await this.changes.run(async()=>{});}
}
