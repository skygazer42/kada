import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import type { RemoteComputer } from './config.js';
import { atomicJson, readJson, redactCredentials, SerialQueue } from './util.js';
import { stableJson } from './routine-fingerprint.js';
import { Workspace } from './workspace.js';
import { publishAssistantBytes } from './assistant-files.js';
import { pickComputer } from './ports/computer-selection.js';
import { COMPUTER_LETTER_KEEP_MS, COMPUTER_LETTER_MAX_WAITING, COMPUTER_LETTER_RETRY_MS, computerOutboxHeads } from './ports/computer-outbox.js';

// Shared-computer selection/ownership contract adapted from OpenMausBot; native Pi owns execution.
// Fixed sources and changes: third_party/OpenMausBot/COMPUTER-SOURCES.json.
const digest=(value:unknown)=>createHash('sha256').update(stableJson(value)).digest('hex');
const hash=z.string().regex(/^[a-f0-9]{64}$/),uuid=z.string().uuid(),request=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const artifactSchema=z.object({name:z.string().min(1).max(255),kind:z.enum(['file','directory']),bytes:z.number().int().nonnegative().max(25*1024*1024),sha256:hash,href:z.string().max(500)}).strict();
const resultSchema=z.object({requestId:z.string().min(1).max(200),status:z.string().min(1).max(40),current:z.boolean(),summary:z.string().max(128000),deliveryId:z.string().optional(),artifacts:z.array(artifactSchema).max(128)});
const responseSchema=z.object({messageId:z.string(),state:z.enum(['accepted','submitted','interrupted','unknown']),requestId:z.string().optional(),taskId:uuid.optional(),result:resultSchema.nullable().optional(),waiting:z.boolean().optional(),waitingFor:z.string().max(40).optional()});
const deliverySchema=z.object({enabled:z.boolean(),acknowledged:z.boolean(),expiresAt:z.number().int(),nextAt:z.number().int(),attempts:z.number().int().nonnegative(),sends:z.number().int().nonnegative(),stoppedAt:z.number().int().optional(),waitingFor:z.string().max(40).optional()}).strict();
const jobSchema=z.object({id:hash,requestId:request,sourceTaskId:uuid.optional(),workspace:z.string().min(1),computerId:hash,bindingHash:hash,credentialHash:hash,selectionHash:hash.optional(),identityRetired:z.object({recoveryId:hash,retiredAt:z.number().int()}).strict().optional(),
  peer:z.object({name:z.string(),origin:z.string(),taskId:uuid,tokenEnv:z.string()}).strict(),message:z.string().min(1).max(8000),messageId:z.string().max(80),
  state:z.enum(['pending','queued','blocked','unknown','submitted','interrupted','settled']),createdAt:z.number(),updatedAt:z.number(),result:resultSchema.optional(),problem:z.string().optional(),reported:z.boolean().default(false),notified:z.string().optional(),delivery:deliverySchema.optional(),
  files:z.array(z.object({artifact:hash,path:z.string(),sha256:hash,bytes:z.number().int().nonnegative()}).strict()).default([])}).strict();
export type RemoteComputerJob=z.output<typeof jobSchema>;
export type RemoteComputerPeer=RemoteComputerJob['peer'];
export type RemoteComputerRouteInfo={identity:string;status:string;pairingId?:string;keyAvailable?:boolean;recoveryPending?:boolean;retiredBy?:string|null};
export const remoteComputerId=(origin:string)=>digest(origin);
export const remoteComputerBindingHash=(peer:Pick<RemoteComputerPeer,'origin'|'taskId'|'tokenEnv'>)=>digest([peer.origin,peer.taskId,peer.tokenEnv]);
const storeSchema=z.object({version:z.literal(1),jobs:z.array(jobSchema).max(512)}).strict();
type Store=z.output<typeof storeSchema>;
export class RemoteComputerError extends Error{constructor(readonly status:number,message:string,readonly kind?:'binding'|'transport'|'protocol'){super(message);}}
const done=new Set(['answered','completed','failed','interrupted','cancelled','superseded']);
function parsed<T>(schema:z.ZodType<T>,value:unknown):T{const result=schema.safeParse(value);if(!result.success)throw new RemoteComputerError(400,'Provide the selected computer binding, original request and valid work fields.');return result.data;}

export class RemoteComputerWork{
  private file:string;
  private changes=new SerialQueue();
  private abort=new AbortController();
  private running?:Promise<void>;
  private nextReadAt=0;
  private closed=false;
  constructor(dataDir:string,private computers:readonly RemoteComputer[],private hooks:{
    authorize?(job:RemoteComputerJob):Promise<void>;
    report?(job:RemoteComputerJob):Promise<boolean>;
    request?(peer:RemoteComputerPeer,path:string,body:unknown,signal:AbortSignal):Promise<Response|undefined>;
    routeInfo?(peer:RemoteComputerPeer):Promise<RemoteComputerRouteInfo|undefined>;
  }={}){this.file=join(dataDir,'remote-computer-work.json');}
  private async load():Promise<Store>{
    const input=await readJson<unknown>(this.file).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});
    if(input===undefined)return {version:1,jobs:[]};
    const state=storeSchema.safeParse(input);if(!state.success)throw new RemoteComputerError(409,'The saved remote work registry is invalid.');return state.data;
  }
  private peer(id:string){
    const {option}=pickComputer(this.computers.map(computer=>({surface:digest(computer.origin),available:!!computer.assistant,ready:false,canStart:false,canCreate:false,computer})),id,undefined,false);
    const computer=option?.computer;
    if(!computer?.assistant)throw new RemoteComputerError(404,'Select a configured computer with an explicitly paired original named-assistant binding.','binding');
    const origin=URL.parse(computer.origin);
    if(!origin||origin.protocol!=='https:'||origin.href!==origin.origin+'/')throw new RemoteComputerError(400,'The remote computer requires its original HTTPS origin.','binding');
    return {name:computer.name,origin:origin.origin,taskId:computer.assistant.taskId,tokenEnv:computer.assistant.tokenEnv};
  }
  private token(peer:RemoteComputerJob['peer']){
    const token=process.env[peer.tokenEnv];if(!token||!/^[A-Za-z0-9_-]{43}$/.test(token))throw new RemoteComputerError(503,'The original computer pairing credential is unavailable.','binding');return token;
  }
  private binding(peer:RemoteComputerJob['peer']){return remoteComputerBindingHash(peer);}
  private async selection(peer:RemoteComputerPeer){const native=await this.hooks.routeInfo?.(peer);return {native,selectionHash:digest([this.binding(peer),digest(this.token(peer)),native?.identity??null,native?.pairingId??null])};}
  private requireRoute(native:RemoteComputerRouteInfo|undefined){if(native&&(native.status!=='enabled'||native.keyAvailable===false||native.recoveryPending||native.retiredBy))throw new RemoteComputerError(409,'The pinned computer requires its original enrollment, key recovery or explicit host replacement before new work.','binding');}
  private async current(job:RemoteComputerJob){
    if(job.identityRetired)throw new RemoteComputerError(409,'This work belongs to a retired computer identity. Its cached results remain available; it cannot follow the replacement host.','binding');
    const peer=this.peer(job.computerId);
    if(this.binding(peer)!==job.bindingHash||digest(this.token(peer))!==job.credentialHash)throw new RemoteComputerError(409,'The original computer, assistant or pairing changed. Restore that binding before reading or continuing this work.','binding');
    const selection=await this.selection(peer);this.requireRoute(selection.native);if(job.selectionHash&&selection.selectionHash!==job.selectionHash)throw new RemoteComputerError(409,'The originally selected computer identity changed. This work cannot switch to the new selection.','binding');return peer;
  }
  private public(job:RemoteComputerJob){
    return {id:job.id,requestId:job.requestId,computerId:job.computerId,computer:job.peer.name,origin:job.peer.origin,targetTaskId:job.peer.taskId,
      state:job.state,createdAt:job.createdAt,updatedAt:job.updatedAt,message:redactCredentials(job.message),...(job.sourceTaskId?{sourceTaskId:job.sourceTaskId}:{}),...(job.identityRetired?{identityRetired:job.identityRetired}:{}),problem:job.problem?redactCredentials(job.problem):null,
      ...(job.delivery?{delivery:{...job.delivery,...(job.delivery.waitingFor?{waitingFor:redactCredentials(job.delivery.waitingFor)}:{})}}:{}),result:job.result?{...job.result,summary:redactCredentials(job.result.summary),
        artifacts:job.result.artifacts.map(item=>({name:item.name,kind:item.kind,bytes:item.bytes,sha256:item.sha256,artifact:digest(item)}))}:null,files:job.files};
  }
  private row(state:Store,id:string,workspace:string,sourceTaskId?:string){
    const row=state.jobs.find(job=>job.id===id&&job.workspace===workspace&&job.sourceTaskId===sourceTaskId);
    if(!row)throw new RemoteComputerError(404,'Remote work not found in this original conversation/project.');return row;
  }
  private async bytes(response:Response,limit:number){
    if(Number(response.headers.get('content-length'))>limit){await response.body?.cancel();throw new RemoteComputerError(502,'The remote computer response exceeds its allowed size.','protocol');}
    const reader=response.body?.getReader();if(!reader)throw new RemoteComputerError(502,'The remote computer response is missing.','protocol');
    const chunks:Buffer[]=[];let size=0;
    try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>limit)throw new RemoteComputerError(502,'The remote computer response exceeds its allowed size.','protocol');chunks.push(Buffer.from(part.value));}return Buffer.concat(chunks,size);}
    catch(error){if(error instanceof RemoteComputerError)throw error;throw new RemoteComputerError(503,'The original remote response was interrupted.','transport');}
    finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  }
  private async call(peer:RemoteComputerJob['peer'],path:string,body?:unknown){
    const headers=new Headers({Authorization:'Bearer '+this.token(peer),Origin:peer.origin});if(body!==undefined)headers.set('Content-Type','application/json');
    let response:Response;
    const signal=AbortSignal.any([this.abort.signal,AbortSignal.timeout(35_000)]);
    try{const routed=await this.hooks.request?.(peer,path,body,signal);response=routed??await fetch(peer.origin+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal});}
    catch(error){if(error instanceof RemoteComputerError)throw error;throw new RemoteComputerError(503,'The original remote computer could not be reached; a dispatched action may already have been accepted.','transport');}
    if(!response.ok){await response.body?.cancel();throw new RemoteComputerError(response.status,'The remote computer refused this request (HTTP '+response.status+').');}
    return response;
  }
  private async json(peer:RemoteComputerJob['peer'],path:string,body?:unknown){
    const response=await this.call(peer,path,body),bytes=await this.bytes(response,2*1024*1024);
    try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as unknown;}catch{throw new RemoteComputerError(502,'The remote computer returned invalid JSON.','protocol');}
  }
  async catalog(){
    return Promise.all(this.computers.map(async computer=>{const peer=computer.assistant?{name:computer.name,origin:computer.origin,...computer.assistant}:undefined,selection=peer&&process.env[peer.tokenEnv]?await this.selection(peer):undefined,native=selection?.native??(peer?await this.hooks.routeInfo?.(peer):undefined);
      return {id:digest(computer.origin),name:computer.name,origin:computer.origin,dispatch:!!computer.assistant,
        ...(peer?{taskId:peer.taskId,bindingHash:this.binding(peer),selectionHash:selection?.selectionHash??null,credentialConfigured:!!process.env[peer.tokenEnv]}:{}),...(native?{native}:{})};}));
  }
  async describe(id:string){
    const peer=this.peer(id),selection=await this.selection(peer);this.requireRoute(selection.native);const session=parsed(z.object({accountId:z.string(),deviceId:z.string(),assistantChatTaskId:uuid.nullable().optional(),computerDispatch:z.boolean().optional()}),await this.json(peer,'/remote/api/session'));
    if(session.computerDispatch!==true)throw new RemoteComputerError(409,'The target must support original computer-dispatch receipts before receiving remote work.','binding');
    if(session.assistantChatTaskId!==peer.taskId)throw new RemoteComputerError(409,'This pairing is no longer bound to the selected remote named assistant.','binding');
    return {id,name:peer.name,origin:peer.origin,taskId:peer.taskId,bindingHash:this.binding(peer),selectionHash:selection.selectionHash,online:true};
  }
  async dispatch(raw:unknown,scope:{workspace:string;sourceTaskId?:string}){
    const input=parsed(z.object({computerId:hash,bindingHash:hash,selectionHash:hash.optional(),requestId:request,message:z.string().trim().min(1).max(8000)}).strict(),raw);
    const workspace=await Workspace.open(scope.workspace,{create:false});if(workspace.root!==scope.workspace)throw new RemoteComputerError(409,'The original local project changed.');
    const id=digest([scope.workspace,scope.sourceTaskId??'owner',input.requestId]);
    return this.changes.run(async()=>{
      const state=await this.load(),previous=state.jobs.find(job=>job.id===id);
      if(previous){if(previous.message!==input.message||previous.computerId!==input.computerId||previous.bindingHash!==input.bindingHash||input.selectionHash!==undefined&&previous.selectionHash!==input.selectionHash)throw new RemoteComputerError(409,'This remote dispatch request already has different content.');return this.public(previous);}
      const peer=this.peer(input.computerId);if(this.binding(peer)!==input.bindingHash)throw new RemoteComputerError(409,'Read the current computer/assistant binding before dispatching.');
      const selection=await this.selection(peer);this.requireRoute(selection.native);if(input.selectionHash!==selection.selectionHash)throw new RemoteComputerError(409,'Choose the current catalog selectionHash before creating new work. A delayed selection cannot adopt another host or pairing.','binding');
      if(state.jobs.length>=512)throw new RemoteComputerError(409,'The remote work registry holds at most 512 original jobs.');
      if(state.jobs.filter(job=>job.delivery?.enabled&&!job.delivery.acknowledged).length>=COMPUTER_LETTER_MAX_WAITING)throw new RemoteComputerError(409,'At most 200 original deliveries may wait for other computers.');
      const now=Date.now(),job:RemoteComputerJob={id,...input,...scope,peer,credentialHash:digest(this.token(peer)),messageId:'computer-'+id,state:'queued',createdAt:now,updatedAt:now,reported:false,files:[],
        delivery:{enabled:true,acknowledged:false,expiresAt:now+COMPUTER_LETTER_KEEP_MS,nextAt:now,attempts:0,sends:0}};
      state.jobs.push(job);await atomicJson(this.file,state);
      return this.public(job);
    });
  }
  async list(workspace:string,sourceTaskId?:string,allSources=false){return (await this.load()).jobs.filter(job=>job.workspace===workspace&&(allSources||job.sourceTaskId===sourceTaskId)).map(job=>this.public(job));}
  async retireComputerIdentity(computerId:string,recoveryId:string){parsed(z.object({computerId:hash,recoveryId:hash}).strict(),{computerId,recoveryId});return this.changes.run(async()=>{const state=await this.load(),now=Date.now();let retired=0;for(const job of state.jobs)if(job.computerId===computerId&&!job.identityRetired){job.identityRetired={recoveryId,retiredAt:now};if(job.delivery)job.delivery.enabled=false;job.updatedAt=now;retired++;}if(retired)await atomicJson(this.file,state);return {computerId,recoveryId,retired};});}
  async scopeForOwner(id:string,workspace:string){const job=(await this.load()).jobs.find(job=>job.id===id&&job.workspace===workspace);if(!job)throw new RemoteComputerError(404,'Remote work not found in this original project.');return {workspace:job.workspace,sourceTaskId:job.sourceTaskId};}
  private accept(job:RemoteComputerJob,reply:z.output<typeof responseSchema>){
    if(reply.messageId!==job.messageId||reply.taskId&&reply.taskId!==job.peer.taskId)throw new RemoteComputerError(502,'The remote receipt belongs to another original work request.','protocol');
    if(job.delivery?.acknowledged&&(reply.state==='unknown'||reply.waiting)){
      job.state='unknown';job.delivery.enabled=false;job.problem='The target previously answered this original delivery but its receipt is now unavailable. No replacement will be sent.';return;
    }
    if(reply.waiting){
      if(reply.waitingFor==='cancelled'){job.state='blocked';if(job.delivery)job.delivery.enabled=false;job.problem='The original target assistant was cancelled. Resolve it on that computer before explicitly continuing delivery.';}
      else if(job.delivery&&!job.delivery.enabled){job.state='blocked';job.problem=job.delivery.expiresAt<=Date.now()?'The original delivery window expired; explicit continuation is required.':'Further delivery attempts are stopped; the target still holds the original waiting receipt.';}
      else{job.state='queued';delete job.problem;}
      if(job.delivery)job.delivery.waitingFor=reply.waitingFor??'busy';return;
    }
    if(reply.result){if(reply.result.status!=='unknown'&&reply.result.status!==job.result?.status)job.reported=false;job.result={...reply.result,summary:redactCredentials(reply.result.summary)};}
    const accepted=reply.state==='submitted'||!!reply.result&&reply.result.status!=='unknown';
    if(accepted&&job.delivery){job.delivery.acknowledged=true;job.delivery.enabled=false;delete job.delivery.waitingFor;}
    if(reply.result&&done.has(reply.result.status)){job.state='settled';delete job.problem;}
    else if(reply.state==='interrupted'){job.state='interrupted';if(job.delivery){job.delivery.enabled=false;job.delivery.acknowledged=true;}job.problem='The original target submission was interrupted; its execution is not automatically retried.';}
    else if(accepted){job.state='submitted';delete job.problem;}
    else{job.state=job.delivery?(job.delivery.enabled?'queued':'blocked'):'unknown';job.problem=job.delivery&&!job.delivery.enabled?(job.delivery.expiresAt<=Date.now()?'The original delivery window expired; explicit continuation is required.':'Further delivery attempts are stopped; the original receipt remains available for inspection.'):reply.state==='unknown'?'The target has no receipt yet for this original message ID.':'The target has not placed this original input yet.';}
  }
  private retainLegacyAcknowledgment(job:RemoteComputerJob){
    if(!job.delivery&&(job.reported||['submitted','settled','interrupted'].includes(job.state)||job.result&&job.result.status!=='unknown'))job.delivery={enabled:false,acknowledged:true,expiresAt:job.updatedAt,nextAt:job.updatedAt,attempts:0,sends:0};
  }
  private async advance(id:string,workspace:string,sourceTaskId:string|undefined,send:boolean){
    return this.changes.run(async()=>{
      const state=await this.load(),job=this.row(state,id,workspace,sourceTaskId);let authorizing=false;
      if(job.identityRetired)return this.public(job);
      this.retainLegacyAcknowledgment(job);
      try{
        const peer=await this.current(job),delivery=job.delivery;
        if(send&&delivery?.enabled&&!delivery.acknowledged&&Date.now()>=delivery.expiresAt){delivery.enabled=false;job.state='blocked';job.problem='The 24-hour delivery window expired. The original request is retained for explicit continuation.';}
        const due=!!(send&&delivery?.enabled&&!delivery.acknowledged&&Date.now()>=delivery.nextAt);
        if(due&&delivery){delivery.attempts++;delivery.nextAt=Date.now()+COMPUTER_LETTER_RETRY_MS;}
        const reply=parsed(responseSchema,await this.json(peer,'/remote/api/assistant-threads/'+peer.taskId+'?messageId='+encodeURIComponent(job.messageId)+'&work=true'));
        this.accept(job,reply);
        if(due&&delivery?.enabled&&!delivery.acknowledged&&(reply.state==='unknown'||reply.waiting===true)){
          authorizing=true;await this.hooks.authorize?.(job);const original=await Workspace.open(job.workspace,{create:false});if(original.root!==job.workspace)throw new RemoteComputerError(409,'The original dispatch project changed.','binding');
          authorizing=false;await this.describe(job.computerId);await this.current(job);
          authorizing=true;await this.hooks.authorize?.(job);authorizing=false;
          delivery.sends++;job.state='unknown';await atomicJson(this.file,state);
          const accepted=parsed(responseSchema,await this.json(peer,'/remote/api/assistant-threads/'+peer.taskId+'/messages',{messageId:job.messageId,text:job.message,dispatch:true}));
          this.accept(job,accepted);
        }
        if(send&&delivery?.enabled)delivery.nextAt=Date.now()+COMPUTER_LETTER_RETRY_MS;
      }catch(error){
        job.problem=error instanceof RemoteComputerError?error.message:authorizing?'The original source no longer authorizes this delivery.':'The original computer result could not be read.';
        const retry=!authorizing&&error instanceof RemoteComputerError&&error.kind!=='binding'&&error.kind!=='protocol'&&[408,429,500,502,503,504].includes(error.status);
        if(job.delivery?.enabled&&!job.delivery.acknowledged&&retry){job.state='queued';if(send)job.delivery.nextAt=Date.now()+COMPUTER_LETTER_RETRY_MS;}
        else{job.state=retry?'unknown':'blocked';if(job.delivery)job.delivery.enabled=false;}
      }
      job.updatedAt=Date.now();await atomicJson(this.file,state);return this.public(job);
    });
  }
  async refresh(id:string,workspace:string,sourceTaskId?:string){return this.advance(id,workspace,sourceTaskId,false);}
  async deliveryControl(id:string,workspace:string,input:unknown,sourceTaskId?:string){
    const value=parsed(z.object({action:z.enum(['resume','stop'])}).strict(),input);
    return this.changes.run(async()=>{
      const state=await this.load(),job=this.row(state,id,workspace,sourceTaskId),now=Date.now();
      if(job.identityRetired){if(value.action==='resume')throw new RemoteComputerError(409,'A retired computer’s original work cannot resume on the replacement host.','binding');return this.public(job);}
      this.retainLegacyAcknowledgment(job);
      if(value.action==='resume'){
        if(job.delivery?.acknowledged||['submitted','settled','interrupted'].includes(job.state)||job.result&&done.has(job.result.status))throw new RemoteComputerError(409,'The target already accepted or interrupted this request. Delivery continuation never restarts its execution.');
        await this.current(job);await this.hooks.authorize?.(job);
        if(job.delivery?.enabled&&job.delivery.expiresAt>now)return this.public(job);
        if(state.jobs.filter(row=>row.id!==job.id&&row.delivery?.enabled&&!row.delivery.acknowledged).length>=COMPUTER_LETTER_MAX_WAITING)throw new RemoteComputerError(409,'At most 200 original deliveries may wait.');
        job.delivery={enabled:true,acknowledged:false,expiresAt:now+COMPUTER_LETTER_KEEP_MS,nextAt:now,attempts:job.delivery?.attempts??0,sends:job.delivery?.sends??0};job.state='queued';delete job.problem;
      }else{
        if(job.delivery&&!job.delivery.enabled&&job.delivery.stoppedAt!==undefined)return this.public(job);
        job.delivery={enabled:false,acknowledged:job.delivery?.acknowledged??['submitted','settled'].includes(job.state),expiresAt:job.delivery?.expiresAt??now,nextAt:now,
          attempts:job.delivery?.attempts??0,sends:job.delivery?.sends??0,stoppedAt:now};
        job.problem='Further delivery attempts stopped. An already sent remote action may still run; original remote controls remain separate.';
      }
      job.updatedAt=now;await atomicJson(this.file,state);return this.public(job);
    });
  }
  async collect(id:string,workspace:string,input:unknown,sourceTaskId?:string,authorize?:()=>Promise<void>){
    const request=parsed(z.object({artifact:hash,destination:z.string().min(1).max(2000)}).strict(),input);
    if(this.row(await this.load(),id,workspace,sourceTaskId).identityRetired)throw new RemoteComputerError(409,'Retired work retains cached metadata and already collected files. New remote collection cannot use the replacement host.','binding');
    await this.refresh(id,workspace,sourceTaskId);
    return this.changes.run(async()=>{
      const state=await this.load(),job=this.row(state,id,workspace,sourceTaskId),peer=await this.current(job);
      if(job.state!=='settled'||job.result?.status!=='completed'||!job.result.current)throw new RemoteComputerError(409,'Only this original current verified remote delivery can be collected.');
      const artifact=job.result.artifacts.find(item=>digest(item)===request.artifact);
      if(!artifact||artifact.kind!=='file')throw new RemoteComputerError(400,'Choose one original verified remote file.');
      const prefix='/remote/api/assistant-threads/'+peer.taskId+'/artifacts/';
      if(!artifact.href.startsWith(prefix)||!/^\d+\/[a-f0-9]{64}$/.test(artifact.href.slice(prefix.length)))throw new RemoteComputerError(502,'The remote file path is outside its original assistant.');
      const target=await Workspace.open(workspace,{create:false});if(target.root!==workspace||request.destination.startsWith('/')||/^(?:[A-Za-z]:|\\)/.test(request.destination))throw new RemoteComputerError(400,'Choose a relative destination inside the original local workspace.');
      const response=await this.call(peer,artifact.href);
      if(response.headers.get('X-Kada-SHA256')!==artifact.sha256){await response.body?.cancel();throw new RemoteComputerError(409,'The remote file digest changed.');}
      const bytes=await this.bytes(response,25*1024*1024);if(bytes.length!==artifact.bytes||createHash('sha256').update(bytes).digest('hex')!==artifact.sha256)throw new RemoteComputerError(409,'The returned remote bytes do not match their original delivery.');
      await this.current(job);await this.hooks.authorize?.(job);await authorize?.();
      const file=await publishAssistantBytes(target,request.destination,bytes);
      const saved={artifact:request.artifact,path:file.path,sha256:file.sha256,bytes:file.bytes};if(!job.files.some(item=>item.artifact===saved.artifact&&item.path===saved.path))job.files.push(saved);
      await atomicJson(this.file,state);return saved;
    });
  }
  tick(){
    if(this.closed||this.running||Date.now()<this.nextReadAt)return;this.nextReadAt=Date.now()+5000;
    this.running=(async()=>{
      const snapshots=(await this.load()).jobs,heads=new Set(computerOutboxHeads(snapshots).map(job=>job.id));
      for(const snapshot of snapshots){
        if(snapshot.identityRetired)continue;
        if(snapshot.delivery?.enabled&&!snapshot.delivery.acknowledged){
          if(!heads.has(snapshot.id)||snapshot.delivery.nextAt>Date.now())continue;
          await this.advance(snapshot.id,snapshot.workspace,snapshot.sourceTaskId,true);
        }else if(snapshot.state!=='settled'&&snapshot.state!=='interrupted'&&
          (snapshot.delivery?(snapshot.delivery.acknowledged||snapshot.delivery.sends>0):snapshot.sourceTaskId&&!snapshot.reported)){
          try{await this.refresh(snapshot.id,snapshot.workspace,snapshot.sourceTaskId);}catch{continue;}
        }
        if(!snapshot.sourceTaskId)continue;
        const job=(await this.load()).jobs.find(job=>job.id===snapshot.id)!;
        if(job.reported)continue;
        if(!job.result&&job.state==='blocked'&&!job.delivery?.stoppedAt&&job.notified!=='delivery:blocked'&&await this.hooks.report?.(job))await this.changes.run(async()=>{const state=await this.load(),row=this.row(state,job.id,job.workspace,job.sourceTaskId);row.notified='delivery:blocked';await atomicJson(this.file,state);});
        if(['waiting_user','awaiting_confirmation','clarifying','paused','budget_limited','needs_attention','blocked'].includes(job.result?.status??'')&&job.notified!==job.result!.status&&await this.hooks.report?.(job))await this.changes.run(async()=>{const state=await this.load(),row=this.row(state,job.id,job.workspace,job.sourceTaskId);row.notified=job.result!.status;await atomicJson(this.file,state);});
        if((job.state==='settled'||job.state==='interrupted')&&await this.hooks.report?.(job))await this.changes.run(async()=>{const state=await this.load(),row=this.row(state,job.id,job.workspace,job.sourceTaskId);row.reported=true;await atomicJson(this.file,state);});
      }
    })().catch(error=>{console.error('Remote computer result delivery: '+(error instanceof RemoteComputerError?error.message:'The original result could not be delivered.'));}).finally(()=>{this.running=undefined;});
  }
  async close(){this.closed=true;this.abort.abort();await this.running;await this.changes.run(async()=>{});}
}
