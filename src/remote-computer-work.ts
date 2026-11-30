import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import type { RemoteComputer } from './config.js';
import { atomicJson, readJson, redactCredentials, SerialQueue } from './util.js';
import { stableJson } from './routine-fingerprint.js';
import { Workspace } from './workspace.js';
import { publishAssistantBytes } from './assistant-files.js';
import { pickComputer } from './ports/computer-selection.js';

// Shared-computer selection/ownership contract adapted from OpenMausBot; native Pi owns execution.
// Fixed sources and changes: third_party/OpenMausBot/COMPUTER-SOURCES.json.
const digest=(value:unknown)=>createHash('sha256').update(stableJson(value)).digest('hex');
const hash=z.string().regex(/^[a-f0-9]{64}$/),uuid=z.string().uuid(),request=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const artifactSchema=z.object({name:z.string().min(1).max(255),kind:z.enum(['file','directory']),bytes:z.number().int().nonnegative().max(25*1024*1024),sha256:hash,href:z.string().max(500)}).strict();
const resultSchema=z.object({requestId:z.string().min(1).max(200),status:z.string().min(1).max(40),current:z.boolean(),summary:z.string().max(128000),deliveryId:z.string().optional(),artifacts:z.array(artifactSchema).max(128)});
const responseSchema=z.object({messageId:z.string(),state:z.enum(['accepted','submitted','interrupted','unknown']),requestId:z.string().optional(),taskId:uuid.optional(),result:resultSchema.nullable().optional()});
const jobSchema=z.object({id:hash,requestId:request,sourceTaskId:uuid.optional(),workspace:z.string().min(1),computerId:hash,bindingHash:hash,credentialHash:hash,
  peer:z.object({name:z.string(),origin:z.string(),taskId:uuid,tokenEnv:z.string()}).strict(),message:z.string().min(1).max(8000),messageId:z.string().max(80),
  state:z.enum(['pending','unknown','submitted','interrupted','settled']),createdAt:z.number(),updatedAt:z.number(),result:resultSchema.optional(),problem:z.string().optional(),reported:z.boolean().default(false),notified:z.string().optional(),
  files:z.array(z.object({artifact:hash,path:z.string(),sha256:hash,bytes:z.number().int().nonnegative()}).strict()).default([])}).strict();
export type RemoteComputerJob=z.output<typeof jobSchema>;
const storeSchema=z.object({version:z.literal(1),jobs:z.array(jobSchema).max(512)}).strict();
type Store=z.output<typeof storeSchema>;
export class RemoteComputerError extends Error{constructor(readonly status:number,message:string){super(message);}}
const done=new Set(['answered','completed','failed','interrupted','cancelled','budget_limited','needs_attention','blocked','superseded']);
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
  }={}){this.file=join(dataDir,'remote-computer-work.json');}
  private async load():Promise<Store>{
    const input=await readJson<unknown>(this.file).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});
    if(input===undefined)return {version:1,jobs:[]};
    const state=storeSchema.safeParse(input);if(!state.success)throw new RemoteComputerError(409,'The saved remote work registry is invalid.');return state.data;
  }
  private peer(id:string){
    const {option}=pickComputer(this.computers.map(computer=>({surface:digest(computer.origin),available:!!computer.assistant,ready:false,canStart:false,canCreate:false,computer})),id,undefined,false);
    const computer=option?.computer;
    if(!computer?.assistant)throw new RemoteComputerError(404,'Select a configured computer with an explicitly paired original named-assistant binding.');
    const origin=URL.parse(computer.origin);
    if(!origin||origin.protocol!=='https:'||origin.href!==origin.origin+'/')throw new RemoteComputerError(400,'The remote computer requires its original HTTPS origin.');
    return {name:computer.name,origin:origin.origin,taskId:computer.assistant.taskId,tokenEnv:computer.assistant.tokenEnv};
  }
  private token(peer:RemoteComputerJob['peer']){
    const token=process.env[peer.tokenEnv];if(!token||!/^[A-Za-z0-9_-]{43}$/.test(token))throw new RemoteComputerError(503,'The original computer pairing credential is unavailable.');return token;
  }
  private binding(peer:RemoteComputerJob['peer']){return digest([peer.origin,peer.taskId,peer.tokenEnv]);}
  private current(job:RemoteComputerJob){
    const peer=this.peer(job.computerId);
    if(this.binding(peer)!==job.bindingHash||digest(this.token(peer))!==job.credentialHash)throw new RemoteComputerError(409,'The original computer, assistant or pairing changed. Restore that binding before reading or continuing this work.');
    return peer;
  }
  private public(job:RemoteComputerJob){
    return {id:job.id,requestId:job.requestId,computerId:job.computerId,computer:job.peer.name,origin:job.peer.origin,targetTaskId:job.peer.taskId,
      state:job.state,createdAt:job.createdAt,updatedAt:job.updatedAt,problem:job.problem??null,result:job.result?{...job.result,summary:redactCredentials(job.result.summary),
        artifacts:job.result.artifacts.map(item=>({name:item.name,kind:item.kind,bytes:item.bytes,sha256:item.sha256,artifact:digest(item)}))}:null,files:job.files};
  }
  private row(state:Store,id:string,workspace:string,sourceTaskId?:string){
    const row=state.jobs.find(job=>job.id===id&&job.workspace===workspace&&job.sourceTaskId===sourceTaskId);
    if(!row)throw new RemoteComputerError(404,'Remote work not found in this original conversation/project.');return row;
  }
  private async bytes(response:Response,limit:number){
    if(Number(response.headers.get('content-length'))>limit){await response.body?.cancel();throw new RemoteComputerError(502,'The remote computer response exceeds its allowed size.');}
    const reader=response.body?.getReader();if(!reader)throw new RemoteComputerError(502,'The remote computer response is missing.');
    const chunks:Buffer[]=[];let size=0;
    try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>limit)throw new RemoteComputerError(502,'The remote computer response exceeds its allowed size.');chunks.push(Buffer.from(part.value));}return Buffer.concat(chunks,size);}
    finally{await reader.cancel();reader.releaseLock();}
  }
  private async call(peer:RemoteComputerJob['peer'],path:string,body?:unknown){
    const headers=new Headers({Authorization:'Bearer '+this.token(peer),Origin:peer.origin});if(body!==undefined)headers.set('Content-Type','application/json');
    let response:Response;
    try{response=await fetch(peer.origin+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.any([this.abort.signal,AbortSignal.timeout(35_000)])});}
    catch{throw new RemoteComputerError(503,'The original remote computer could not be reached; a dispatched action may already have been accepted.');}
    if(!response.ok){await response.body?.cancel();throw new RemoteComputerError(response.status,'The remote computer refused this request (HTTP '+response.status+').');}
    return response;
  }
  private async json(peer:RemoteComputerJob['peer'],path:string,body?:unknown){
    const response=await this.call(peer,path,body),bytes=await this.bytes(response,2*1024*1024);
    try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as unknown;}catch{throw new RemoteComputerError(502,'The remote computer returned invalid JSON.');}
  }
  async catalog(){
    return this.computers.map(computer=>({id:digest(computer.origin),name:computer.name,origin:computer.origin,dispatch:!!computer.assistant,
      ...(computer.assistant?{taskId:computer.assistant.taskId,bindingHash:this.binding({name:computer.name,origin:computer.origin,...computer.assistant}),credentialConfigured:!!process.env[computer.assistant.tokenEnv]}:{})}));
  }
  async describe(id:string){
    const peer=this.peer(id),session=parsed(z.object({accountId:z.string(),deviceId:z.string(),assistantChatTaskId:uuid.nullable().optional(),computerDispatch:z.boolean().optional()}),await this.json(peer,'/remote/api/session'));
    if(session.computerDispatch!==true)throw new RemoteComputerError(409,'The target must support original computer-dispatch receipts before receiving remote work.');
    if(session.assistantChatTaskId!==peer.taskId)throw new RemoteComputerError(409,'This pairing is no longer bound to the selected remote named assistant.');
    return {id,name:peer.name,origin:peer.origin,taskId:peer.taskId,bindingHash:this.binding(peer),online:true};
  }
  async dispatch(raw:unknown,scope:{workspace:string;sourceTaskId?:string}){
    const input=parsed(z.object({computerId:hash,bindingHash:hash,requestId:request,message:z.string().trim().min(1).max(8000)}).strict(),raw);
    const peer=this.peer(input.computerId);if(this.binding(peer)!==input.bindingHash)throw new RemoteComputerError(409,'Read the current computer/assistant binding before dispatching.');
    const workspace=await Workspace.open(scope.workspace,{create:false});if(workspace.root!==scope.workspace)throw new RemoteComputerError(409,'The original local project changed.');
    const id=digest([scope.workspace,scope.sourceTaskId??'owner',input.requestId]);
    return this.changes.run(async()=>{
      const state=await this.load(),previous=state.jobs.find(job=>job.id===id);
      if(previous){if(previous.message!==input.message||previous.computerId!==input.computerId||previous.bindingHash!==input.bindingHash)throw new RemoteComputerError(409,'This remote dispatch request already has different content.');return this.public(previous);}
      if(state.jobs.length>=512)throw new RemoteComputerError(409,'The remote work registry holds at most 512 original jobs.');
      const now=Date.now(),job:RemoteComputerJob={id,...input,...scope,peer,credentialHash:digest(this.token(peer)),messageId:'computer-'+id,state:'pending',createdAt:now,updatedAt:now,reported:false,files:[]};
      state.jobs.push(job);await atomicJson(this.file,state);
      try{
        await this.hooks.authorize?.(job);await this.describe(job.computerId);this.current(job);
        const reply=parsed(responseSchema,await this.json(peer,'/remote/api/assistant-threads/'+peer.taskId+'/messages',{messageId:job.messageId,text:job.message,dispatch:true}));
        if(reply.messageId!==job.messageId||reply.taskId&&reply.taskId!==peer.taskId)throw new RemoteComputerError(502,'The remote work receipt belongs to a different original request.');
        job.state=reply.state==='submitted'?'submitted':reply.state==='interrupted'?'interrupted':'unknown';delete job.problem;
      }catch(error){job.state='unknown';job.problem=error instanceof RemoteComputerError?error.message:'The original dispatch outcome is unknown. Read its original receipt before taking further action.';}
      job.updatedAt=Date.now();await atomicJson(this.file,state);return this.public(job);
    });
  }
  async list(workspace:string,sourceTaskId?:string){return (await this.load()).jobs.filter(job=>job.workspace===workspace&&job.sourceTaskId===sourceTaskId).map(job=>this.public(job));}
  async refresh(id:string,workspace:string,sourceTaskId?:string){
    return this.changes.run(async()=>{
      const state=await this.load(),job=this.row(state,id,workspace,sourceTaskId),peer=this.current(job);
      const reply=parsed(responseSchema,await this.json(peer,'/remote/api/assistant-threads/'+peer.taskId+'?messageId='+encodeURIComponent(job.messageId)+'&work=true'));
      if(reply.messageId!==job.messageId||reply.taskId&&reply.taskId!==peer.taskId)throw new RemoteComputerError(502,'The remote computer returned a different work identity.');
      if(reply.state==='unknown'){job.state='unknown';job.problem='The target has no receipt for this original dispatch; no new work was sent.';}
      else if(reply.result){
        const result=reply.result;job.result={...result,summary:redactCredentials(result.summary)};
        if(done.has(result.status)){job.state='settled';delete job.problem;}else{job.state=reply.state==='interrupted'?'interrupted':'submitted';delete job.problem;}
      }else job.state=reply.state==='interrupted'?'interrupted':'submitted';
      job.updatedAt=Date.now();await atomicJson(this.file,state);return this.public(job);
    });
  }
  async collect(id:string,workspace:string,input:unknown,sourceTaskId?:string,authorize?:()=>Promise<void>){
    const request=parsed(z.object({artifact:hash,destination:z.string().min(1).max(2000)}).strict(),input);
    await this.refresh(id,workspace,sourceTaskId);
    return this.changes.run(async()=>{
      const state=await this.load(),job=this.row(state,id,workspace,sourceTaskId),peer=this.current(job);
      if(job.result?.status!=='completed'||!job.result.current)throw new RemoteComputerError(409,'Only this original current verified remote delivery can be collected.');
      const artifact=job.result.artifacts.find(item=>digest(item)===request.artifact);
      if(!artifact||artifact.kind!=='file')throw new RemoteComputerError(400,'Choose one original verified remote file.');
      const prefix='/remote/api/assistant-threads/'+peer.taskId+'/artifacts/';
      if(!artifact.href.startsWith(prefix)||!/^\d+\/[a-f0-9]{64}$/.test(artifact.href.slice(prefix.length)))throw new RemoteComputerError(502,'The remote file path is outside its original assistant.');
      const target=await Workspace.open(workspace,{create:false});if(target.root!==workspace||request.destination.startsWith('/')||/^(?:[A-Za-z]:|\\)/.test(request.destination))throw new RemoteComputerError(400,'Choose a relative destination inside the original local workspace.');
      const response=await this.call(peer,artifact.href);
      if(response.headers.get('X-Kada-SHA256')!==artifact.sha256){await response.body?.cancel();throw new RemoteComputerError(409,'The remote file digest changed.');}
      const bytes=await this.bytes(response,25*1024*1024);if(bytes.length!==artifact.bytes||createHash('sha256').update(bytes).digest('hex')!==artifact.sha256)throw new RemoteComputerError(409,'The returned remote bytes do not match their original delivery.');
      this.current(job);await this.hooks.authorize?.(job);await authorize?.();
      const file=await publishAssistantBytes(target,request.destination,bytes);
      const saved={artifact:request.artifact,path:file.path,sha256:file.sha256,bytes:file.bytes};if(!job.files.some(item=>item.artifact===saved.artifact&&item.path===saved.path))job.files.push(saved);
      await atomicJson(this.file,state);return saved;
    });
  }
  tick(){
    if(this.closed||this.running||Date.now()<this.nextReadAt)return;this.nextReadAt=Date.now()+5000;
    this.running=(async()=>{
      for(const snapshot of (await this.load()).jobs){
        if(!snapshot.sourceTaskId||snapshot.reported)continue;
        if(snapshot.state!=='settled'&&snapshot.state!=='interrupted'){
          try{await this.refresh(snapshot.id,snapshot.workspace,snapshot.sourceTaskId);}catch{continue;}
        }
        const job=(await this.load()).jobs.find(job=>job.id===snapshot.id)!;
        if(['waiting_user','awaiting_confirmation','clarifying','paused'].includes(job.result?.status??'')&&job.notified!==job.result!.status&&await this.hooks.report?.(job))await this.changes.run(async()=>{const state=await this.load(),row=this.row(state,job.id,job.workspace,job.sourceTaskId);row.notified=job.result!.status;await atomicJson(this.file,state);});
        if((job.state==='settled'||job.state==='interrupted')&&await this.hooks.report?.(job))await this.changes.run(async()=>{const state=await this.load(),row=this.row(state,job.id,job.workspace,job.sourceTaskId);row.reported=true;await atomicJson(this.file,state);});
      }
    })().catch(error=>{console.error('Remote computer result delivery: '+(error instanceof RemoteComputerError?error.message:'The original result could not be delivered.'));}).finally(()=>{this.running=undefined;});
  }
  async close(){this.closed=true;this.abort.abort();await this.running;await this.changes.run(async()=>{});}
}
