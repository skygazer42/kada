import { createHash,randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import { GogcliGmailWatchProvider,GmailWatchError,gmailHistoryIdSchema,gmailWatchProfilesSchema,type GmailWatchProfile } from './ports/gogcli-gmail-watch.js';
import type { LocalRoutines,Routine } from './routines.js';
import { atomicJson,readJson,redactCredentials,SerialQueue } from './util.js';
import { Workspace } from './workspace.js';

// Gogcli fixed Gmail watch state/processor/transitions adapted to existing native routine admission.
// MIT original source and honest differences: third_party/Gogcli/GMAIL-WATCH-REGISTRY-SOURCES.json.
const uuid=z.string().uuid(),revision=z.number().int().positive(),requestId=z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
const historyId=gmailHistoryIdSchema;
const label=z.string().trim().min(1).max(80).refine(value=>!/[\p{Cc}\u2028\u2029]/u.test(value));
const eventSchema=z.object({historyId,messageId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),kind:z.enum(['added','deleted','labels-added','labels-removed'])}).strict();
const resultSchema=z.object({id:uuid,revision,state:z.string(),enabled:z.boolean(),cursor:historyId.optional(),expiration:z.number().int().positive().optional()}).strict();
const operationSchema=z.object({workspace:z.string(),requestId,kind:z.enum(['save','renew','stop','enabled']),watchId:uuid,fingerprint:z.string().regex(/^[a-f0-9]{64}$/),state:z.enum(['pending','unknown','complete','failed']),createdAt:z.number().int().nonnegative(),result:resultSchema.optional(),error:z.object({status:z.number().int(),message:z.string().max(500)}).strict().optional()}).strict();
const batchSchema=z.object({from:historyId,to:historyId,pushMessageId:z.string().min(1).max(256),publishedAt:z.number().int().nonnegative(),events:z.array(eventSchema).max(5000),next:z.number().int().nonnegative()}).strict();
const rowSchema=z.object({id:uuid,revision,profileId:z.string(),account:z.string(),configHash:z.string().regex(/^[a-f0-9]{64}$/),workspace:z.string(),name:label,routineId:z.string(),routineRevision:revision,state:z.enum(['registering','active','paused','renewing','stopping','unknown','error','outdated','resync-required','stopped']),enabled:z.boolean(),createdAt:z.number().int().nonnegative(),updatedAt:z.number().int().nonnegative(),cursor:historyId.optional(),expiration:z.number().int().positive().optional(),renewAt:z.number().int().nonnegative().optional(),retryAt:z.number().int().nonnegative().optional(),lastPushMessageId:z.string().max(256).optional(),received:z.number().int().nonnegative(),filtered:z.number().int().nonnegative(),problem:z.string().max(500).optional(),pending:z.object({requestId,kind:z.enum(['save','renew','stop'])}).strict().optional(),batch:batchSchema.optional()}).strict();
const storeSchema=z.object({version:z.literal(1),watches:z.array(rowSchema).max(256),operations:z.array(operationSchema).max(10000)}).strict();
type Store=z.output<typeof storeSchema>;type Watch=z.output<typeof rowSchema>;type Operation=z.output<typeof operationSchema>;
const saveSchema=z.object({requestId,name:label,profileId:z.string().regex(/^[a-z][a-z0-9-]{0,47}$/),routineId:z.string().regex(/^[A-Za-z0-9_-]{1,120}$/),routineRevision:revision,acknowledgeMailboxWatch:z.literal(true)}).strict();
const lifecycleSchema=z.object({requestId,revision,acknowledgeMailboxWatch:z.literal(true)}).strict();
const enabledSchema=z.object({requestId,revision,enabled:z.boolean()}).strict();
const notificationSchema=z.object({messageId:z.string().regex(/^[A-Za-z0-9_-]{1,256}$/),historyId,account:z.string().min(1).max(320),publishedAt:z.number().int().nonnegative()}).strict();
const eventFields=new Set(['profileId','account','messageId','historyId','kind']);
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function parse<T>(schema:z.ZodType<T>,input:unknown):T{const value=schema.safeParse(input);if(!value.success)throw new GmailWatchError(400,'Provide the original Gmail watch fields, current revision and stable request ID.');return value.data;}
function result(row:Watch):z.output<typeof resultSchema>{return {id:row.id,revision:row.revision,state:row.state,enabled:row.enabled,...(row.cursor===undefined?{}:{cursor:row.cursor}),...(row.expiration===undefined?{}:{expiration:row.expiration})};}

/** Only original mailbox intent, progress and frozen admission batch; Pi owns every execution and event receipt. */
export class GmailWatches{
  private readonly file:string;private readonly changes=new SerialQueue();private readonly abort=new AbortController();private readonly profiles:readonly GmailWatchProfile[];
  private readonly provider:Pick<GogcliGmailWatchProvider,'watch'|'stop'|'history'|'verifyAccount'>;private closed=false;private running?:Promise<void>;private nextTick=0;private lastProblem?:string;
  constructor(dataDir:string,profiles:readonly GmailWatchProfile[],private routines:Pick<LocalRoutines,'list'|'receiveEvent'>,provider?:Pick<GogcliGmailWatchProvider,'watch'|'stop'|'history'|'verifyAccount'>){this.file=join(dataDir,'gmail-watches.json');this.profiles=gmailWatchProfilesSchema.parse(profiles);this.provider=provider??new GogcliGmailWatchProvider();}
  private async workspace(value:string){const current=(await Workspace.open(value,{create:false})).root;if(current!==value)throw new GmailWatchError(409,'Choose the original canonical watch workspace.');return current;}
  private async load():Promise<Store>{
    const raw=await readJson<unknown>(this.file).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});if(raw===undefined)return {version:1,watches:[],operations:[]};
    const parsed=storeSchema.safeParse(raw);if(!parsed.success)throw new GmailWatchError(409,'The original Gmail watch business state is invalid.');const store=parsed.data;
    if(new Set(store.watches.map(row=>row.id)).size!==store.watches.length||new Set(store.operations.map(row=>JSON.stringify([row.workspace,row.requestId]))).size!==store.operations.length)throw new GmailWatchError(409,'The original watch or operation identity is duplicated.');
    const live=store.watches.filter(row=>row.state!=='stopped');if(new Set(live.map(row=>row.profileId)).size!==live.length||new Set(live.map(row=>row.account)).size!==live.length)throw new GmailWatchError(409,'A mailbox already has another retained original watch.');
    for(const row of store.watches){if(row.batch&&(row.cursor!==row.batch.from||row.batch.next>row.batch.events.length||BigInt(row.batch.to)<BigInt(row.batch.from)||row.batch.events.some(event=>BigInt(event.historyId)<=BigInt(row.batch!.from)||BigInt(event.historyId)>BigInt(row.batch!.to))))throw new GmailWatchError(409,'The original frozen Gmail history batch no longer matches its cursor.');if(row.pending){const operation=store.operations.find(item=>item.watchId===row.id&&item.workspace===row.workspace&&item.requestId===row.pending!.requestId);if(!operation||!['pending','unknown'].includes(operation.state)||operation.kind!==row.pending.kind)throw new GmailWatchError(409,'The original Gmail mutation intent is unavailable.');row.state='unknown';if(operation.state==='pending')operation.state='unknown';}}
    return store;
  }
  private persist(store:Store){if(!storeSchema.safeParse(store).success||Buffer.byteLength(JSON.stringify(store))>32*1024*1024)throw new GmailWatchError(409,'The retained Gmail watch business state reached its original bound.');return atomicJson(this.file,store);}
  private profile(row:Watch){const profile=this.profiles.find(item=>item.id===row.profileId);if(!profile||profile.account!==row.account||this.profileHash(profile)!==row.configHash)throw new GmailWatchError(409,'Restore the exact original Gmail profile/account/topic/subscription and credential reference before continuing.');return profile;}
  private profileHash(profile:GmailWatchProfile){return hash(profile);}
  private row(store:Store,workspace:string,id:string){const row=store.watches.find(item=>item.id===id&&item.workspace===workspace);if(!row)throw new GmailWatchError(404,'Gmail watch not found in the original workspace.');return row;}
  private operationFor(store:Store,workspace:string,id:string){return store.operations.find(item=>item.workspace===workspace&&item.requestId===id);}
  private replay(store:Store,workspace:string,request:string,fingerprint:string){const operation=this.operationFor(store,workspace,request);if(operation&&operation.fingerprint!==fingerprint)throw new GmailWatchError(409,'This original Gmail watch request already has different fields.');return operation;}
  private completed(operation:Operation){if(operation.result)return operation.result;if(operation.state==='failed'&&operation.error)throw new GmailWatchError(operation.error.status,operation.error.message);throw new GmailWatchError(409,'The original Gmail mutation outcome remains unknown. Preserve its request; do not create another registration.',true);}
  private rule(row:Watch,rules:readonly Routine[]){
    const rule=rules.find(item=>item.id===row.routineId&&item.revision===row.routineRevision&&item.workspace===row.workspace&&item.status==='scheduled'&&item.schedule.kind==='event'&&item.event?.source==='webhook'&&item.event.type==='gmail-watch');
    if(!rule||!rule.event||!Object.keys(rule.event.equals).length||Object.keys(rule.event.equals).some(field=>!eventFields.has(field))||Object.entries(rule.event.equals).some(([field,value])=>typeof value!=='string'||field==='profileId'&&value!==row.profileId||field==='account'&&value!==row.account||field==='historyId'&&!historyId.safeParse(value).success||field==='kind'&&!['added','deleted','labels-added','labels-removed'].includes(value)))throw new GmailWatchError(409,'Select the original scheduled Gmail webhook rule, workspace, revision and explicit allowed scalar event-field filter.');return rule;
  }
  private noSecrets(value:unknown){const raw=JSON.stringify(value);if(redactCredentials(raw)!==raw||this.profiles.some(profile=>{const token=process.env[profile.accessTokenEnv];return !!token&&(raw.includes(token)||raw.includes(JSON.stringify(token).slice(1,-1)));}))throw new GmailWatchError(400,'Keep OAuth credentials in the original environment reference, outside Gmail watch settings.');}
  private describe(error:unknown,uncertain=false){if(error instanceof GmailWatchError)return error;return new GmailWatchError(503,'The original Gmail source operation could not be confirmed.',uncertain);}
  private async begin(store:Store,row:Watch,kind:'save'|'renew'|'stop',request:string,fingerprint:string){
    if(store.operations.length>=10000)throw new GmailWatchError(409,'The original Gmail operation history is full; existing requests were preserved.');
    const operation:Operation={workspace:row.workspace,requestId:request,kind,watchId:row.id,fingerprint,state:'pending',createdAt:Date.now()};store.operations.push(operation);row.pending={requestId:request,kind};row.state=kind==='save'?'registering':kind==='renew'?'renewing':'stopping';row.updatedAt=Date.now();delete row.problem;await this.persist(store);return operation;
  }
  private renewTime(profile:GmailWatchProfile,expiration:number){return Math.max(Date.now()+60_000,Math.min(expiration-5*60_000,Date.now()+profile.renewalMinutes*60_000));}
  private async watch(store:Store,row:Watch,profile:GmailWatchProfile,operation:Operation){
    let registered:Awaited<ReturnType<GogcliGmailWatchProvider['watch']>>;
    try{
      registered=await this.provider.watch(profile,this.abort.signal);if(!historyId.safeParse(registered.historyId).success||!Number.isSafeInteger(registered.expiration)||registered.expiration<=Date.now())throw new GmailWatchError(502,'The original Gmail registration returned no valid future expiration or history identity.',true);
    }catch(raw){const error=this.describe(raw,true);operation.state=error.uncertain?'unknown':'failed';if(!error.uncertain){delete row.pending;operation.error={status:error.status,message:'The original Gmail watch registration was refused (HTTP '+error.status+').'};}row.state=error.uncertain?'unknown':'error';row.problem=error.uncertain?'registration_outcome_unknown':'watch_registration_refused';row.updatedAt=Date.now();if(error.retryAt!==undefined)row.retryAt=error.retryAt;await this.persist(store);throw new GmailWatchError(error.status,error.uncertain?'The account-wide Gmail watch outcome is unknown. Do not blindly re-register.':'The original Gmail watch registration was refused.',error.uncertain,error.retryAt);}
    if(row.cursor===undefined)row.cursor=registered.historyId;row.expiration=registered.expiration;row.renewAt=this.renewTime(profile,registered.expiration);row.state=row.enabled?'active':'paused';row.updatedAt=Date.now();delete row.pending;delete row.problem;delete row.retryAt;operation.state='complete';operation.result=result(row);await this.persist(store);return operation.result;
  }
  async list(workspace:string){await this.workspace(workspace);return this.changes.run(async()=>{
    const store=await this.load(),rules=await this.routines.list();return {profiles:this.profiles.map(({id,account,topic,subscription,labelIds,callbackOrigin,renewalMinutes})=>({id,account,topic,subscription,labelIds,callbackUrl:callbackOrigin+'/hooks/gmail/'+id,renewalMinutes})),watches:store.watches.filter(row=>row.workspace===workspace).map(row=>{
      const {batch,pending,...saved}=row,currentProfile=this.profiles.some(profile=>profile.id===row.profileId&&this.profileHash(profile)===row.configHash);let currentRule=true;try{this.rule(row,rules);}catch{currentRule=false;}
      return {...saved,currentProfile,currentRule,...(!pending&&row.state!=='stopped'&&(!currentProfile||!currentRule)?{state:'outdated' as const,problem:'original_profile_or_rule_changed'}:{}),...(pending?{pending:{...pending}}:{}),...(batch?{pendingEvents:batch.events.length-batch.next}:{})};
    }),problem:this.lastProblem??null};
  });}
  save(workspace:string,input:unknown){const value=parse(saveSchema,input);this.noSecrets(value);return this.changes.run(async()=>{
    await this.workspace(workspace);const store=await this.load(),fingerprint=hash(['save',workspace,value]),prior=this.replay(store,workspace,value.requestId,fingerprint);if(prior)return this.completed(prior);
    const profile=this.profiles.find(item=>item.id===value.profileId);if(!profile)throw new GmailWatchError(404,'Choose the original configured Gmail watch profile.');
    if(store.watches.some(row=>row.state!=='stopped'&&(row.profileId===profile.id||row.account===profile.account)))throw new GmailWatchError(409,'This mailbox/profile already has a retained original watch. Stop or resolve that exact record first.');
    if(store.watches.length>=256)throw new GmailWatchError(409,'The retained Gmail watch history is full.');
    const now=Date.now(),row:Watch={id:randomUUID(),revision:1,profileId:profile.id,account:profile.account,configHash:this.profileHash(profile),workspace,name:value.name,routineId:value.routineId,routineRevision:value.routineRevision,state:'registering',enabled:true,createdAt:now,updatedAt:now,received:0,filtered:0};this.rule(row,await this.routines.list());store.watches.push(row);
    const operation=await this.begin(store,row,'save',value.requestId,fingerprint);return this.watch(store,row,profile,operation);
  });}
  async operation(workspace:string,id:unknown){const request=parse(requestId,id);await this.workspace(workspace);return this.changes.run(async()=>{const original=this.operationFor(await this.load(),workspace,request);return {result:original?.result??null,operation:original?{kind:original.kind,watchId:original.watchId,state:original.state,...(original.error?{problem:original.error.message}:{})}:null};});}
  setEnabled(workspace:string,id:string,input:unknown){const value=parse(enabledSchema,input);return this.changes.run(async()=>{
    await this.workspace(workspace);const store=await this.load(),fingerprint=hash(['enabled',workspace,id,value]),prior=this.replay(store,workspace,value.requestId,fingerprint);if(prior)return this.completed(prior);const row=this.row(store,workspace,id);
    if(row.revision!==value.revision||row.state==='stopped'||row.pending)throw new GmailWatchError(409,'The original watch changed, stopped or has an unresolved mutation.');
    if(value.enabled){this.profile(row);this.rule(row,await this.routines.list());if(!row.cursor||!row.expiration||row.expiration<=Date.now()||row.state==='resync-required'||!['active','paused'].includes(row.state))throw new GmailWatchError(409,'Resolve or explicitly renew the original watch source/cursor before enabling delivery.');}
    row.enabled=value.enabled;row.revision++;if(['active','paused'].includes(row.state))row.state=value.enabled?'active':'paused';row.updatedAt=Date.now();const saved=result(row);store.operations.push({workspace,requestId:value.requestId,kind:'enabled',watchId:id,fingerprint,state:'complete',createdAt:Date.now(),result:saved});await this.persist(store);return saved;
  });}
  renew(workspace:string,id:string,input:unknown){const value=parse(lifecycleSchema,input);return this.changes.run(async()=>{
    await this.workspace(workspace);const store=await this.load(),fingerprint=hash(['renew',workspace,id,value]),prior=this.replay(store,workspace,value.requestId,fingerprint);if(prior)return this.completed(prior);const row=this.row(store,workspace,id);
    if(row.revision!==value.revision||row.state==='stopped'||row.pending?.kind==='stop'||row.state==='resync-required')throw new GmailWatchError(409,'This original watch revision cannot be renewed; do not reset a stale history cursor.');const profile=this.profile(row);this.rule(row,await this.routines.list());row.revision++;const operation=await this.begin(store,row,'renew',value.requestId,fingerprint);return this.watch(store,row,profile,operation);
  });}
  stop(workspace:string,id:string,input:unknown){const value=parse(lifecycleSchema,input);return this.changes.run(async()=>{
    await this.workspace(workspace);const store=await this.load(),fingerprint=hash(['stop',workspace,id,value]),prior=this.replay(store,workspace,value.requestId,fingerprint);
    if(prior&&(prior.state==='complete'||prior.state==='failed'))return this.completed(prior);const row=this.row(store,workspace,id);let operation:Operation;
    const profile=this.profile(row);
    if(prior){if(prior.kind!=='stop'||row.pending?.requestId!==value.requestId||row.pending.kind!=='stop')throw new GmailWatchError(409,'Continue only the same original unresolved account-wide stop.');operation=prior;operation.state='pending';await this.persist(store);}
    else{if(row.revision!==value.revision||row.state==='stopped'||row.pending?.kind==='stop')throw new GmailWatchError(409,'Continue the original stop or use the current exact watch revision before an explicit account-wide stop.');row.enabled=false;row.revision++;operation=await this.begin(store,row,'stop',value.requestId,fingerprint);}
    try{await this.provider.stop(profile,this.abort.signal);}
    catch(raw){const error=this.describe(raw,true);operation.state=error.uncertain?'unknown':'failed';if(!error.uncertain){delete row.pending;operation.error={status:error.status,message:'The original Gmail stop was refused (HTTP '+error.status+').'};}row.state=error.uncertain?'unknown':'error';row.problem=error.uncertain?'stop_outcome_unknown':'stop_refused';if(error.retryAt!==undefined)row.retryAt=error.retryAt;await this.persist(store);throw new GmailWatchError(error.status,'The original account-wide Gmail stop is not confirmed.',error.uncertain,error.retryAt);}
    row.enabled=false;row.state='stopped';row.updatedAt=Date.now();delete row.pending;delete row.problem;delete row.retryAt;operation.state='complete';operation.result=result(row);await this.persist(store);return operation.result;
  });}
  private async drain(store:Store,row:Watch){
    const batch=row.batch;if(!batch)return {accepted:false};await this.workspace(row.workspace);await this.provider.verifyAccount(this.profile(row),this.abort.signal);let accepted=false;
    for(;batch.next<batch.events.length;){this.profile(row);this.rule(row,await this.routines.list());if(this.closed||!row.enabled||row.pending)throw new GmailWatchError(409,'The original Gmail delivery gate no longer admits this frozen batch.');const event=batch.events[batch.next]!,deliveryId=hash([row.id,event.historyId,event.messageId,event.kind]),webhookId='gmail-'+row.id;
      const admitted=await this.routines.receiveEvent(row.routineId,{source:'webhook',type:'gmail-watch',eventId:'webhook-'+hash([webhookId,deliveryId]),data:{profileId:row.profileId,account:row.account,messageId:event.messageId,historyId:event.historyId,kind:event.kind}},row.routineRevision,{id:webhookId,deliveryId});if(admitted.outcome==='accepted'){row.received++;accepted=true;}else row.filtered++;batch.next++;await this.persist(store);
    }
    row.cursor=batch.to;row.lastPushMessageId=batch.pushMessageId;row.updatedAt=Date.now();delete row.batch;delete row.problem;await this.persist(store);return {accepted};
  }
  receive(profileId:string,input:{messageId:string;historyId:string;account:string;publishedAt:number}){const value=parse(notificationSchema,input);return this.changes.run(async()=>{
    if(this.closed)throw new GmailWatchError(503,'The original Gmail watch registry is closed.');const store=await this.load(),profile=this.profiles.find(item=>item.id===profileId),row=store.watches.find(item=>item.profileId===profileId&&item.state!=='stopped');
    if(!profile||!row)return {accepted:false};this.profile(row);await this.workspace(row.workspace);if(value.account.toLowerCase()!==row.account.toLowerCase())throw new GmailWatchError(409,'The callback mailbox differs from the original watch.');if(value.publishedAt<row.createdAt)return {accepted:false};
    if(row.pending||!row.cursor||!row.expiration||!['active','paused'].includes(row.state))throw new GmailWatchError(409,'Resolve the original Gmail registration/history state before receiving new events.');if(!row.enabled)return {accepted:false};
    try{this.rule(row,await this.routines.list());}catch(error){row.state='outdated';row.problem='native_rule_changed';await this.persist(store);throw error;}
    let accepted=false;if(row.batch)accepted=(await this.drain(store,row)).accepted;
    if(row.lastPushMessageId===value.messageId||BigInt(value.historyId)<=BigInt(row.cursor!))return {accepted};if(row.retryAt&&row.retryAt>Date.now())throw new GmailWatchError(429,'The original Gmail history source is rate limited.',false,row.retryAt);
    let history:Awaited<ReturnType<GogcliGmailWatchProvider['history']>>;
    try{history=await this.provider.history(profile,row.cursor!,this.abort.signal);}catch(raw){const error=this.describe(raw);row.problem=error.status===404?'history_cursor_stale':'history_read_failed';if(error.status===404)row.state='resync-required';if(error.retryAt!==undefined)row.retryAt=error.retryAt;await this.persist(store);throw error;}
    const to=parse(historyId,history.historyId),events=parse(z.array(eventSchema).max(5000),history.events);if(BigInt(to)<BigInt(row.cursor!)||BigInt(to)<BigInt(value.historyId)||events.some(event=>BigInt(event.historyId)>BigInt(to)))throw new GmailWatchError(502,'The original Gmail history page set is incomplete; its cursor was retained.');
    const seen=new Set<string>(),selected=events.filter(event=>BigInt(event.historyId)>BigInt(row.cursor!)).sort((left,right)=>BigInt(left.historyId)<BigInt(right.historyId)?-1:BigInt(left.historyId)>BigInt(right.historyId)?1:left.messageId.localeCompare(right.messageId)||left.kind.localeCompare(right.kind)).filter(event=>{const id=hash([event.historyId,event.messageId,event.kind]);if(seen.has(id))return false;seen.add(id);return true;});
    row.batch={from:row.cursor!,to,pushMessageId:value.messageId,publishedAt:value.publishedAt,events:selected,next:0};if(Buffer.byteLength(JSON.stringify(row.batch))>2*1024*1024)throw new GmailWatchError(502,'The original Gmail history batch exceeds its retained admission bound.');await this.persist(store);accepted=(await this.drain(store,row)).accepted||accepted;return {accepted};
  });}
  private async maintain(){
    const store=await this.load();for(const row of store.watches){if(this.closed||row.state==='stopped'||row.pending||!row.enabled)continue;let profile:GmailWatchProfile;try{profile=this.profile(row);await this.workspace(row.workspace);this.rule(row,await this.routines.list());}catch{row.state='outdated';row.problem='original_profile_or_rule_changed';await this.persist(store);continue;}
      if(row.batch&&row.state==='active'){try{await this.drain(store,row);}catch(error){row.problem='frozen_admission_unconfirmed';this.lastProblem=this.describe(error).message;await this.persist(store);continue;}}
      if(row.state!=='active'||!row.expiration||Date.now()<(row.retryAt??0)||Date.now()<(row.renewAt??0))continue;
      row.revision++;const request='maintenance-'+row.id+'-'+row.revision,operation=await this.begin(store,row,'renew',request,hash(['maintenance',row.id,row.configHash,row.expiration,row.revision]));try{await this.watch(store,row,profile,operation);}catch(error){this.lastProblem=this.describe(error).message;}
    }
  }
  tick(){if(this.closed||this.running||!this.profiles.length||Date.now()<this.nextTick)return;this.nextTick=Date.now()+60_000;this.running=this.changes.run(()=>this.maintain()).catch(error=>{this.lastProblem=this.describe(error).message;}).finally(()=>{this.running=undefined;});}
  async close(){this.closed=true;this.abort.abort();await this.running;await this.changes.run(async()=>{});}
}
