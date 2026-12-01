import { createHash,randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import type { ComputerBridge } from './computer.js';
import type { CloudDesktopActor } from './shared-cloud-desktops.js';
import { CloudComputerError } from './cloud-computers.js';
import type { RemoteDevice } from './remote.js';
import type { RemoteDevices } from './remote-devices.js';
import { windowsHumanInputSchema } from './ports/windows-human-frame.js';
import { atomicJson,readJson,SerialQueue } from './util.js';
import type { DesktopHostProof } from './desktop-host-proof.js';

// Windows-MCP capture/input + original OpenMaus exact-holder workflow on original Codync paired commands.
// Source/license: third_party/WindowsMCP/NATIVE-SYSTEM-DESKTOP-SOURCES.json.
const digest=z.string().regex(/^[a-f0-9]{64}$/),request=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),id=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const systemDesktopGrantSchema=z.object({grantId:z.string().uuid(),profile:z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/).nullable(),driverKey:digest,deviceId:z.string().regex(/^[A-Za-z0-9_.:-]{1,100}$/),sessionId:z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/)}).strict();
export type SystemDesktopGrant=z.output<typeof systemDesktopGrantSchema>;
export const systemDesktopScopeId=(grant:SystemDesktopGrant)=>hash(['kada/paired-system-desktop/v1',grant]);
const openBody=z.object({requestId:request,driverKey:digest}).strict(),inputBody=z.object({requestId:request,frameId:digest,input:windowsHumanInputSchema}).strict(),closeBody=z.object({requestId:request}).strict();
const commandSchema=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('open'),requestId:request,body:openBody}).strict(),
  z.object({kind:z.literal('input'),requestId:request,body:inputBody,viewId:id}).strict(),
  z.object({kind:z.literal('close'),requestId:request,body:closeBody,viewId:id}).strict(),
]).refine(value=>value.requestId===value.body.requestId,'Use the identical original request ID.');
const effectSchema=z.object({kind:z.enum(['open','input','close']),requestId:request,fingerprint:digest,status:z.enum(['open','returned','closed','unknown','refused']),error:z.string().max(500).optional()}).strict();
const viewSchema=z.object({id,actor:digest,scopeId:digest,grant:systemDesktopGrantSchema,createdAt:z.number().int(),closed:z.boolean(),operations:z.array(effectSchema).max(256)}).strict();
const storeSchema=z.object({version:z.literal(1),views:z.array(viewSchema).max(128)}).strict();
type View=z.output<typeof viewSchema>;type Effect=z.output<typeof effectSchema>;type Store=z.output<typeof storeSchema>;
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export type SystemDesktopBridge=Pick<ComputerBridge,'browserKey'|'browserSession'|'status'|'ownsControl'|'humanDesktop'>;
export class SharedSystemDesktops{
  private readonly path:string;private readonly changes=new SerialQueue();private closed=false;
  constructor(dataDir:string,private devices:Pick<RemoteDevices,'withPairedDevice'>,private source:(profile:string|null)=>SystemDesktopBridge|undefined,private control:(profile:string|null,driverKey:string,action:'takeover'|'return',viewId:string)=>Promise<unknown>,private sourceLive:()=>boolean,private signProof?:(input:Omit<DesktopHostProof,'computerId'>)=>Promise<{computerId:string;signKey:string;payload:string;signature:string}>){this.path=join(dataDir,'desktop-holds','paired-views.json');}
  private actor(actor:CloudDesktopActor){return hash([actor.accountId,actor.deviceId,actor.pairingId,actor.tokenHash]);}
  private async paired<T>(actor:CloudDesktopActor,work:(device:RemoteDevice)=>Promise<T>,identity=false){const result=await this.devices.withPairedDevice(actor.tokenHash,async device=>{
    const pairingId=createHash('sha256').update('kada:browser-pairing:'+device.tokenHash).digest('hex');if(device.accountId!==actor.accountId||device.deviceId!==actor.deviceId||actor.pairingId!==pairingId)throw new CloudComputerError(401,'The original native desktop pairing changed.');return work(device);
  },identity?'identity':undefined);if(result===undefined)throw new CloudComputerError(401,'The original desktop pairing was removed.');return result;}
  private grants(device:RemoteDevice){const parsed=z.array(systemDesktopGrantSchema).max(32).safeParse(device.sharedSystemDesktops??[]);if(!parsed.success)throw new CloudComputerError(409,'The original native desktop grants are invalid.');return parsed.data;}
  private async grant(actor:CloudDesktopActor,scopeId:string){return this.paired(actor,async device=>{if(this.closed||!this.sourceLive())throw new CloudComputerError(503,'The original system desktop source is unavailable.');const grant=this.grants(device).find(value=>systemDesktopScopeId(value)===scopeId);if(!grant)throw new CloudComputerError(404,'This original desktop grant was withdrawn or replaced.');this.target(grant);return grant;});}
  private target(grant:SystemDesktopGrant){const bridge=this.source(grant.profile),status=bridge?.status();if(!bridge||!status?.connected||status.kind!=='windows-desktop'||status.driver!== 'windows-mcp'||status.deviceId!==grant.deviceId||status.sessionId!==grant.sessionId||bridge.browserKey()!==grant.driverKey)throw new CloudComputerError(409,'The original Windows desktop profile, device or transport changed.');return bridge;}
  private async load():Promise<Store>{const raw=await readJson<unknown>(this.path).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});if(raw===undefined)return {version:1,views:[]};const parsed=storeSchema.safeParse(raw);if(!parsed.success)throw new CloudComputerError(409,'The original native desktop receipts are invalid; preserve them.');return parsed.data;}
  private save(store:Store){return atomicJson(this.path,store);}
  private own(store:Store,actor:CloudDesktopActor,scopeId:string,viewId:string){const view=store.views.find(value=>value.id===viewId&&value.actor===this.actor(actor)&&value.scopeId===scopeId);if(!view)throw new CloudComputerError(404,'This original desktop viewer does not belong to the current pairing.');return view;}
  private result(view:View,effect:Effect,content=false){let held=false,controlKnown=true;try{held=this.target(view.grant).ownsControl(view.id);}catch(error){if(!(error instanceof CloudComputerError))throw error;controlKnown=false;}return {id:view.id,status:effect.status,held,controlKnown,canView:content&&held&&!view.closed,...(effect.error?{error:effect.error}:{}),deviceId:view.grant.deviceId,sessionId:view.grant.sessionId};}
  private envelope(view:View,effect:Effect,content=false){return {scopeId:view.scopeId,kind:effect.kind,requestId:effect.requestId,result:this.result(view,effect,content)};}
  private original(view:View,kind:Effect['kind'],body:unknown,requestId:string){const fingerprint=hash(body),effect=view.operations.find(value=>value.requestId===requestId&&value.kind===kind);if(effect&&effect.fingerprint!==fingerprint)throw new CloudComputerError(409,'The original desktop request already has different fields.');return {effect,fingerprint};}
  private async authorize(actor:CloudDesktopActor,view:View){const grant=await this.grant(actor,view.scopeId);if(hash(grant)!==hash(view.grant)||view.closed)throw new CloudComputerError(409,'The original desktop viewer or grant generation changed.');return this.target(grant);}
  async list(actor:CloudDesktopActor){return this.paired(actor,async device=>this.grants(device).map(grant=>{let available=!this.closed&&this.sourceLive();try{this.target(grant);}catch(error){if(!(error instanceof CloudComputerError))throw error;available=false;}return {scopeId:systemDesktopScopeId(grant),profile:grant.profile,driverKey:grant.driverKey,deviceId:grant.deviceId,sessionId:grant.sessionId,available};}));}
  async proof(actor:CloudDesktopActor,scopeId:string,raw:unknown){const parsed=z.object({nonce:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).strict().safeParse(raw);if(!parsed.success)throw new CloudComputerError(400,'Provide a fresh original desktop identity challenge.');const grant=await this.grant(actor,scopeId),bridge=this.target(grant),physicalSession=bridge.browserSession(),status=bridge.status();if(!this.signProof||status.localProcessOwnership?.state!=='held'||!physicalSession||!/^win-[a-f0-9]{64}$/.test(physicalSession))throw new CloudComputerError(409,'This Windows profile has no current local host/session ownership proof. An arbitrary remote MCP endpoint cannot inherit the native host identity.');const now=Date.now(),result=await this.signProof({version:1,type:'kada/system-desktop-host/v1',scopeId,driverKey:grant.driverKey,deviceId:grant.deviceId,sessionId:grant.sessionId,physicalSession,nonce:parsed.data.nonce,issuedAt:now,expiresAt:now+30000});await this.grant(actor,scopeId);if(this.target(grant).browserSession()!==physicalSession)throw new CloudComputerError(409,'The original desktop session changed before its identity proof.');return result;}
  async open(actor:CloudDesktopActor,scopeId:string,raw:unknown){const parsed=openBody.safeParse(raw);if(!parsed.success)throw new CloudComputerError(400,'Choose the exact original desktop driver and request.');const body=parsed.data,grant=await this.grant(actor,scopeId);if(body.driverKey!==grant.driverKey)throw new CloudComputerError(409,'The original desktop driver key changed.');return this.changes.run(async()=>{
    const store=await this.load();let view=store.views.find(value=>value.actor===this.actor(actor)&&value.scopeId===scopeId&&value.operations.some(effect=>effect.kind==='open'&&effect.requestId===body.requestId));
    if(view){const {effect}=this.original(view,'open',body,body.requestId);return this.envelope(view,effect!,true);}
    if(store.views.length>=128)throw new CloudComputerError(409,'The original native desktop receipt history is full; earlier records were preserved.');
    view={id:randomBytes(32).toString('base64url'),actor:this.actor(actor),scopeId,grant,createdAt:Date.now(),closed:false,operations:[{kind:'open',requestId:body.requestId,fingerprint:hash(body),status:'unknown'}]};store.views.push(view);await this.save(store);const effect=view.operations[0]!;
    try{await this.authorize(actor,view);await this.control(grant.profile,grant.driverKey,'takeover',view.id);if(!this.target(grant).ownsControl(view.id))throw new Error('The original system desktop hold was not confirmed.');await this.authorize(actor,view);effect.status='open';}
    catch{effect.status='unknown';effect.error='The original desktop takeover is unconfirmed. Read this exact receipt and hand back only its own viewer.';}
    await this.save(store);return this.envelope(view,effect,true);
  });}
  async frame(actor:CloudDesktopActor,scopeId:string,viewId:string){return this.changes.run(async()=>{const store=await this.load(),view=this.own(store,actor,scopeId,viewId),bridge=await this.authorize(actor,view);if(!bridge.ownsControl(view.id))throw new CloudComputerError(409,'The original Windows viewer no longer holds control.');
    const result=await bridge.humanDesktop(view.id,view.grant.driverKey,{kind:'frame'},async()=>{await this.authorize(actor,view);});await this.authorize(actor,view);if(result.kind!=='frame'||!bridge.ownsControl(view.id))throw new CloudComputerError(409,'The original Windows frame changed before delivery.');return {scopeId,viewId,frame:result.frame,held:true};
  });}
  async input(actor:CloudDesktopActor,scopeId:string,viewId:string,raw:unknown){const parsed=inputBody.safeParse(raw);if(!parsed.success)throw new CloudComputerError(400,'Use the exact original frame, input and request.');const body=parsed.data;return this.changes.run(async()=>{
    const store=await this.load(),view=this.own(store,actor,scopeId,viewId),bridge=await this.authorize(actor,view),original=this.original(view,'input',body,body.requestId);if(original.effect)return this.envelope(view,original.effect);
    if(view.operations.length>=255)throw new CloudComputerError(409,'This original viewer input history is full. Close and explicitly open a new viewer.');if(!bridge.ownsControl(view.id))throw new CloudComputerError(409,'The original Windows viewer no longer holds control.');
    const effect:Effect={kind:'input',requestId:body.requestId,fingerprint:original.fingerprint,status:'unknown'};view.operations.push(effect);await this.save(store);
    try{await bridge.humanDesktop(view.id,view.grant.driverKey,{kind:'input',frameId:body.frameId,input:body.input},async()=>{await this.authorize(actor,view);});effect.status='returned';}
    catch{effect.status='unknown';effect.error='This original Windows input may have run. Take a new frame instead of replaying it.';}
    await this.save(store);return this.envelope(view,effect);
  });}
  async receipt(actor:CloudDesktopActor,scopeId:string,raw:unknown){const parsed=commandSchema.safeParse(raw);if(!parsed.success)throw new CloudComputerError(400,'Query the identical original native desktop command.');const command=parsed.data;await this.paired(actor,async()=>true,true);return this.changes.run(async()=>{
    const store=await this.load(),view=command.kind==='open'?store.views.find(value=>value.actor===this.actor(actor)&&value.scopeId===scopeId&&value.operations.some(effect=>effect.kind==='open'&&effect.requestId===command.requestId)):store.views.find(value=>value.actor===this.actor(actor)&&value.scopeId===scopeId&&value.id===command.viewId);
    if(!view)return {scopeId,kind:command.kind,requestId:command.requestId,result:null};const {effect}=this.original(view,command.kind,command.body,command.requestId);return effect?this.envelope(view,effect):{scopeId,kind:command.kind,requestId:command.requestId,result:null};
  });}
  async closeView(actor:CloudDesktopActor,scopeId:string,viewId:string,raw:unknown){const parsed=closeBody.safeParse(raw);if(!parsed.success)throw new CloudComputerError(400,'Choose the same original viewer close request.');await this.paired(actor,async()=>true,true);return this.changes.run(async()=>{
    const store=await this.load(),view=this.own(store,actor,scopeId,viewId),original=this.original(view,'close',parsed.data,parsed.data.requestId);if(original.effect?.status==='closed')return this.envelope(view,original.effect);
    const effect:Effect=original.effect??{kind:'close',requestId:parsed.data.requestId,fingerprint:original.fingerprint,status:'unknown'};if(!original.effect){if(view.operations.length>=256)throw new CloudComputerError(409,'The original viewer receipt history is full; close from its original host.');view.operations.push(effect);}await this.save(store);
    try{const bridge=this.target(view.grant);if(bridge.ownsControl(view.id))await this.control(view.grant.profile,view.grant.driverKey,'return',view.id);if(bridge.ownsControl(view.id))throw new Error('Original hold remains.');view.closed=true;effect.status='closed';delete effect.error;}
    catch{effect.status='unknown';effect.error='The original viewer hand-back is unconfirmed. Restore the same driver and continue this same close request.';}
    await this.save(store);return this.envelope(view,effect);
  });}
  close(){this.closed=true;}
}
