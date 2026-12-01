import { createHash, createHmac, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { artifactTarget } from './artifacts.js';
import type { TaskStatus } from './client.js';
import { atomicJson, readJson, SerialQueue } from './util.js';
import { Workspace } from './workspace.js';
import { checkPageSource } from './ports/rakazo-page-validate.js';
import { PageSourceSchema, PageTitleSchema, pageShareUrl } from './ports/saved-page-contracts.js';
import { PageCommentBody,PageSection,PageSectionOccurrence } from './ports/page-review-contracts.js';
import { stableJson } from './routine-fingerprint.js';
import { mergePageData,type PageJson } from './page-data-merge.js';

// Rakazo source/version/link semantics adapted to existing local artifacts and atomic JSON.
// Fixed source, original licenses and changes: third_party/Rakazo/SAVED-PAGE-SOURCES.json.
const uuid=z.string().uuid(),digest=z.string().regex(/^[a-f0-9]{64}$/),positive=z.number().int().positive();
const requestId=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const pageDataInput=z.object({requestId,revision:z.number().int().nonnegative(),value:z.json()}).strict();
const dataBaseSchema=z.object({revision:z.number().int().nonnegative(),value:z.json(),token:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).strict();
const mergeFields={base:dataBaseSchema,value:z.json(),choices:z.array(z.object({path:z.string().max(8192),choose:z.enum(['local','remote'])}).strict()).max(1024).default([])};
const mergePreviewSchema=z.object({mode:z.literal('merge-preview'),...mergeFields}).strict();
const mergeWriteSchema=z.object({mode:z.literal('merge'),requestId,revision:z.number().int().nonnegative(),previewToken:z.string().regex(/^[A-Za-z0-9_-]{43}$/),...mergeFields}).strict();
const pageCommentInput=z.object({requestId,version:positive,section:PageSection,sectionOccurrence:PageSectionOccurrence.optional(),body:PageCommentBody}).strict();
const pageResolveInput=z.object({requestId,revision:positive,resolved:z.boolean()}).strict();
const sourceSchema=z.object({taskId:uuid,index:z.number().int().nonnegative(),deliveryId:z.string().min(1).max(120).optional(),sha256:digest}).strict();
const versionSchema=z.object({version:positive,kind:z.enum(['html','jsx']),sha256:digest,bytes:z.number().int().positive().max(256*1024),source:sourceSchema,createdAt:z.number().int().nonnegative()}).strict();
const dataPolicySchema=z.object({enabled:z.boolean(),publicRead:z.boolean(),participantWrite:z.boolean(),generation:uuid}).strict();
const dataSchema=z.object({revision:z.number().int().nonnegative(),value:z.json(),updatedAt:z.number().int().nonnegative(),receipts:z.array(z.object({id:z.string(),fingerprint:digest,revision:positive}).strict())}).strict();
const commentSchema=z.object({id:digest,version:positive,author:z.string(),section:PageSection,sectionOccurrence:PageSectionOccurrence.optional(),body:PageCommentBody,
  revision:positive,createdAt:z.number().int().nonnegative(),resolvedAt:z.number().int().nonnegative().nullable()}).strict();
const commentReceiptSchema=z.object({id:digest,fingerprint:digest,result:z.object({id:digest,revision:positive,version:positive,resolved:z.boolean()}).strict()}).strict();
const revisionRequestSchema=z.object({id:digest,requestId,fingerprint:digest,taskId:uuid,commentId:digest,baseVersion:positive,sourceHash:digest,
  instructions:z.string().max(4000),section:z.string(),title:z.string(),kind:z.enum(['html','jsx']),createdAt:z.number(),
  budget:z.object({maxEstimatedCostUsd:z.number().positive(),maxDurationMs:positive,maxTotalTokens:positive.optional()}).strict(),
  assistant:z.object({id:uuid,revision:positive}).strict().optional(),status:z.enum(['pending','ready','published','cancelled']),
  output:sourceSchema.optional(),resultVersion:positive.optional(),
  publish:z.object({requestId,fingerprint:digest,revision:positive,title:PageTitleSchema,source:sourceSchema}).strict().optional()}).strict();
const pageSchema=z.object({id:uuid,workspace:z.string().min(1),title:PageTitleSchema,revision:positive,currentVersion:positive,versions:z.array(versionSchema).min(1).max(64),
  archived:z.boolean(),visibility:z.enum(['private','people','link']),share:z.object({requestId,hash:digest}).strict().optional(),createdAt:z.number().int().nonnegative(),updatedAt:z.number().int().nonnegative(),
  dataPolicy:dataPolicySchema.optional(),data:dataSchema.optional(),peopleFirstVersion:positive.optional(),comments:z.array(commentSchema).max(2000).default([]),commentReceipts:z.array(commentReceiptSchema).default([]),
  revisions:z.array(revisionRequestSchema).max(128).default([])}).strict();
type Page=z.output<typeof pageSchema>;
const receiptSchema=z.object({requestId,fingerprint:digest,result:z.object({id:uuid,revision:positive,currentVersion:positive}).strict()}).strict();
const storeSchema=z.object({version:z.literal(1),pages:z.array(pageSchema).max(128),receipts:z.array(receiptSchema)}).strict();
type Store=z.output<typeof storeSchema>;
export class SavedPageError extends Error {constructor(readonly status:number,message:string){super(message);}}
export type PageActor={kind:'owner'}|{kind:'paired';accountId:string;canComment:boolean;canEditData:boolean;canReadSource?:boolean;firstVersion?:number}|{kind:'link';token:string};
export const ownerPageActor:PageActor={kind:'owner'};
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
function parse<T>(schema:z.ZodType<T>,input:unknown):T{const parsed=schema.safeParse(input);if(!parsed.success)throw new SavedPageError(400,'Provide valid page fields, the current revision and a stable request ID.');return parsed.data;}

export class SavedPages {
  private changes=new SerialQueue();
  private root:string;
  private file:string;
  constructor(dataDir:string,private status:(id:string)=>Promise<TaskStatus>,private shareKey:string){this.root=join(dataDir,'saved-pages');this.file=join(this.root,'index.json');}
  private async load():Promise<Store>{
    const input=await readJson<unknown>(this.file).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});
    if(input===undefined)return {version:1,pages:[],receipts:[]};
    const parsed=storeSchema.safeParse(input);
    if(!parsed.success||new Set(parsed.data.pages.map(page=>page.id)).size!==parsed.data.pages.length)throw new SavedPageError(409,'The saved-page index is invalid.');
    for(const page of parsed.data.pages)if(page.currentVersion!==page.versions.length||page.versions.some((version,index)=>version.version!==index+1)||page.visibility==='link'&&!page.share)throw new SavedPageError(409,'The saved-page version or share state is invalid.');
    return parsed.data;
  }
  private public(page:Page){const {share,versions,data,comments,commentReceipts,revisions,...view}=page;return {...view,commentCount:comments.length,dataRevision:data?.revision??0,versions:versions.map(version=>({...version,source:{...version.source}}))};}
  private receipt(page:Page){return {id:page.id,revision:page.revision,currentVersion:page.currentVersion};}
  private original(store:Store,id:string,fingerprint:string){const row=store.receipts.find(row=>row.requestId===id);if(row&&row.fingerprint!==fingerprint)throw new SavedPageError(409,'This page request already has different content.');return row?.result;}
  private page(store:Store,id:string,workspace:string){const row=store.pages.find(page=>page.id===id&&page.workspace===workspace);if(!row)throw new SavedPageError(404,'Saved page not found in the original project.');return row;}
  private token(pageId:string,request:string){return createHmac('sha256',this.shareKey).update(JSON.stringify(['kada.saved-page.share.v1',pageId,request])).digest('base64url');}
  async list(workspace:string){return (await this.load()).pages.filter(page=>page.workspace===workspace).map(page=>this.public(page));}
  async inspect(workspace:string,id:string){return this.public(this.page(await this.load(),id,workspace));}
  save(raw:unknown){
    const input=parse(z.object({requestId,id:uuid.optional(),revision:z.number().int().nonnegative(),workspace:z.string().min(1),title:PageTitleSchema,source:sourceSchema}).strict(),raw);
    const fingerprint=hash(JSON.stringify(['save',input]));
    return this.changes.run(async()=>{
      const store=await this.load(),original=this.original(store,input.requestId,fingerprint);if(original)return original;
      const workspace=await Workspace.open(input.workspace,{create:false});if(workspace.root!==input.workspace)throw new SavedPageError(409,'Choose the canonical original project path.');
      const existing=input.id?this.page(store,input.id,input.workspace):undefined;
      if(existing?.archived||(existing?.revision??0)!==input.revision||!existing&&store.pages.length>=128||existing&&existing.versions.length>=64)throw new SavedPageError(409,'The page changed, is archived, or reached its version limit.');
      const status=await this.status(input.source.taskId);if(status.workspace!==workspace.root||status.remotePolicy)throw new SavedPageError(404,'Choose an original local task in this project.');
      const artifact=await artifactTarget(status,input.source.index,input.source.deliveryId);
      if(artifact.sha256!==input.source.sha256||artifact.kind!=='file'||!(/\.html?$/i.test(artifact.name)||/\.jsx$/i.test(artifact.name))||artifact.bytes>256*1024)throw new SavedPageError(409,'Choose the current verified HTML/JSX artifact up to 256 KiB and its displayed digest.');
      const {file,text}=await(await Workspace.open(artifact.workspace,{create:false})).readSnapshot(artifact.path);
      if(file.sha256!==input.source.sha256)throw new SavedPageError(409,'The original verified page bytes changed.');
      const source=parse(PageSourceSchema,text);if(!source.trim()||hash(source)!==file.sha256)throw new SavedPageError(400,'Choose a nonblank page with valid original UTF-8 bytes.');
      const kind=/\.jsx$/i.test(artifact.name)?'jsx' as const:'html' as const;
      if(kind==='jsx'&&!checkPageSource(source).ok)throw new SavedPageError(400,'The verified JSX source does not compile with the original page kit.');
      const now=Date.now(),page:Page=existing??{id:randomUUID(),workspace:workspace.root,title:input.title,revision:0,currentVersion:0,versions:[],archived:false,visibility:'private',createdAt:now,updatedAt:now,comments:[],commentReceipts:[],revisions:[]};
      const version=page.currentVersion+1,folder=join(this.root,page.id);await mkdir(folder,{recursive:true,mode:0o700});
      await writeFile(join(folder,version+'.txt'),source,{encoding:'utf8',mode:0o600});
      page.title=input.title;page.revision++;page.currentVersion=version;page.updatedAt=now;
      page.versions.push({version,kind,sha256:file.sha256,bytes:file.bytes,source:input.source,createdAt:now});
      for(const revision of page.revisions)if(['pending','ready'].includes(revision.status)&&revision.baseVersion<version&&!revision.publish)revision.status='cancelled';
      if(!existing)store.pages.push(page);
      const result=this.receipt(page);store.receipts.push({requestId:input.requestId,fingerprint,result});await atomicJson(this.file,store);return result;
    });
  }
  change(workspace:string,id:string,raw:unknown){
    const input=parse(z.object({requestId,revision:positive,title:PageTitleSchema.optional(),archived:z.boolean().optional(),visibility:z.enum(['private','people','link']).optional(),
      dataPolicy:dataPolicySchema.omit({generation:true}).optional()}).strict(),raw);
    const fingerprint=hash(JSON.stringify(['change',workspace,id,input]));
    return this.changes.run(async()=>{
      const store=await this.load(),original=this.original(store,input.requestId,fingerprint);if(original)return original;
      const page=this.page(store,id,workspace);if(page.revision!==input.revision)throw new SavedPageError(409,'The saved page changed. Read its current revision.');
      if(input.title!==undefined)page.title=input.title;
      if(input.archived!==undefined)page.archived=input.archived;
      if(input.dataPolicy!==undefined){
        if(page.archived)throw new SavedPageError(409,'Restore this page before enabling its data.');
        if(!input.dataPolicy.enabled&&(input.dataPolicy.publicRead||input.dataPolicy.participantWrite))throw new SavedPageError(400,'Enable page data before choosing readers or writers.');
        page.dataPolicy={...input.dataPolicy,generation:randomUUID()};
      }
      if(input.visibility!==undefined){
        if(input.visibility==='link'&&page.archived)throw new SavedPageError(409,'Restore the page before sharing it.');
        if(input.visibility==='people'&&page.visibility!=='people')page.peopleFirstVersion=page.currentVersion;
        page.visibility=input.visibility;
        if(input.visibility==='link')page.share={requestId:input.requestId,hash:hash(this.token(id,input.requestId))};else delete page.share;
      }
      if(page.archived){page.visibility='private';delete page.share;for(const row of page.revisions)if(['pending','ready'].includes(row.status)&&!row.publish)row.status='cancelled';}
      page.revision++;page.updatedAt=Date.now();const result=this.receipt(page);
      store.receipts.push({requestId:input.requestId,fingerprint,result});await atomicJson(this.file,store);return result;
    });
  }
  async link(workspace:string,id:string,revision:number,origin:string){
    const page=this.page(await this.load(),id,workspace);
    if(page.revision!==revision||page.archived||page.visibility!=='link'||!page.share)throw new SavedPageError(409,'Explicitly enable this original page link at its current revision first.');
    const token=this.token(id,page.share.requestId);if(hash(token)!==page.share.hash)throw new SavedPageError(409,'The local sharing key changed. Re-enable this page link explicitly.');
    return {url:pageShareUrl(origin,page.title,token),revision:page.revision};
  }
  private async source(page:Page,version=page.currentVersion){
    const saved=page.versions.find(item=>item.version===version);if(!saved||page.archived)throw new SavedPageError(404,'Saved page version unavailable.');
    let bytes:Buffer;
    try{({data:bytes}=await(await Workspace.open(this.root,{create:false})).readBinarySnapshot(join(this.root,page.id,version+'.txt'),256*1024));}
    catch{throw new SavedPageError(409,'The saved page source is missing, unreadable or outside its original storage.');}
    if(bytes.length!==saved.bytes||hash(bytes.toString('utf8'))!==saved.sha256)throw new SavedPageError(409,'The saved page source changed or is unavailable.');
    return {id:page.id,title:page.title,workspace:page.workspace,version,source:bytes.toString('utf8'),kind:saved.kind,sha256:saved.sha256,updatedAt:page.updatedAt};
  }
  async read(workspace:string,id:string,version?:number){return this.source(this.page(await this.load(),id,workspace),version);}
  async resource(id:string){const page=(await this.load()).pages.find(page=>page.id===id);if(!page)throw new SavedPageError(404,'Saved page not found.');return this.public(page);}
  private authorized(store:Store,id:string,actor:PageActor,workspace?:string){
    const page=store.pages.find(page=>page.id===id&&(workspace===undefined||page.workspace===workspace));
    if(!page||page.archived)throw new SavedPageError(404,'Saved page unavailable.');
    if(actor.kind==='paired'&&page.visibility!=='people')throw new SavedPageError(404,'This page is no longer shared with people.');
    if(actor.kind==='link'&&(page.visibility!=='link'||!page.share||hash(actor.token)!==page.share.hash||hash(this.token(page.id,page.share.requestId))!==page.share.hash))throw new SavedPageError(404,'Shared page unavailable.');
    return page;
  }
  async sharedCatalog(ids:readonly string[]){return (await this.load()).pages.filter(page=>ids.includes(page.id)&&page.visibility==='people'&&!page.archived).map(page=>({id:page.id,title:page.title,revision:page.revision,currentVersion:page.currentVersion,updatedAt:page.updatedAt,commentCount:page.comments.length,dataEnabled:page.dataPolicy?.enabled===true}));}
  async view(id:string,actor:PageActor,workspace?:string){
    const page=this.authorized(await this.load(),id,actor,workspace);
    return this.pageView(page,actor);
  }
  private pageView(page:Page,actor:PageActor){
    return {id:page.id,title:page.title,revision:page.revision,currentVersion:page.currentVersion,updatedAt:page.updatedAt,
      versions:page.versions.filter(item=>actor.kind==='owner'||actor.kind==='paired'&&item.version>=Math.max(page.peopleFirstVersion??page.currentVersion,actor.kind==='paired'?(actor.firstVersion??page.currentVersion):1)||actor.kind==='link'&&item.version===page.currentVersion).map(({version,createdAt})=>({version,createdAt})),visibility:page.visibility,dataEnabled:page.dataPolicy?.enabled===true,
      canComment:actor.kind==='owner'||actor.kind==='paired'&&actor.canComment,canEditData:page.dataPolicy?.enabled===true&&(actor.kind==='owner'||actor.kind==='paired'&&actor.canEditData&&page.dataPolicy.participantWrite),
      canReadSource:actor.kind==='owner'||actor.kind==='paired'&&actor.canReadSource===true,
      dataPolicy:actor.kind==='owner'?page.dataPolicy:undefined};
  }
  async readFor(id:string,actor:PageActor,version?:number,workspace?:string){const page=this.authorized(await this.load(),id,actor,workspace),selected=version??page.currentVersion;if(actor.kind==='paired'&&selected<Math.max(page.peopleFirstVersion??page.currentVersion,actor.kind==='paired'?(actor.firstVersion??page.currentVersion):1)||actor.kind==='link'&&selected!==page.currentVersion)throw new SavedPageError(404,'This source version is outside the current sharing scope.');return this.source(page,selected);}
  async dataBinding(id:string,actor:PageActor,version:number,workspace?:string){
    const page=this.authorized(await this.load(),id,actor,workspace);
    if(page.currentVersion!==version||!page.dataPolicy?.enabled||actor.kind==='link'&&!page.dataPolicy.publicRead)return;
    return {generation:page.dataPolicy.generation,writable:actor.kind==='owner'||actor.kind==='paired'&&actor.canEditData&&page.dataPolicy.participantWrite};
  }
  private dataPage(store:Store,id:string,version:number,generation:string,actor:PageActor,workspace?:string,write=false){
    const page=this.authorized(store,id,actor,workspace),policy=page.dataPolicy;
    if(!policy?.enabled||policy.generation!==generation||page.currentVersion!==version||actor.kind==='link'&&!policy.publicRead)throw new SavedPageError(409,'The page data policy or current source version changed. Reopen this page.');
    if(write&&(actor.kind==='link'||actor.kind==='paired'&&(!actor.canEditData||!policy.participantWrite)))throw new SavedPageError(403,'This page does not grant current data-writing access.');
    return page;
  }
  async readData(id:string,version:number,generation:string,actor:PageActor,workspace?:string){
    const page=this.dataPage(await this.load(),id,version,generation,actor,workspace);
    const revision=page.data?.revision??0,value=page.data?.value??{},writable=actor.kind==='owner'||actor.kind==='paired'&&actor.canEditData&&page.dataPolicy!.participantWrite;
    return {revision,value,updatedAt:page.data?.updatedAt??page.createdAt,...(writable?{baseToken:this.dataProof('base',id,version,generation,actor,[revision,value])}:{})};
  }
  private dataProof(kind:'base'|'merge',id:string,version:number,generation:string,actor:PageActor,value:unknown){
    const who=actor.kind==='owner'?'owner':actor.kind==='paired'?'account:'+actor.accountId:'link';
    return createHmac('sha256',this.shareKey).update(stableJson(['kada.page-data.'+kind+'.v1',id,version,generation,who,value])).digest('base64url');
  }
  private mergePlan(page:Page,id:string,version:number,generation:string,actor:PageActor,input:z.output<typeof mergePreviewSchema>|z.output<typeof mergeWriteSchema>){
    if(Buffer.byteLength(JSON.stringify(input))>820000||[input.base.value,input.value].some(value=>Buffer.byteLength(JSON.stringify(value))>256*1024))throw new SavedPageError(400,'Original base and draft values must each fit within 256 KiB.');
    const revision=page.data?.revision??0,value=page.data?.value??{};
    if(input.base.revision>revision||input.base.token!==this.dataProof('base',id,version,generation,actor,[input.base.revision,input.base.value]))throw new SavedPageError(409,'The original data base belongs to another value, source version, policy or account. Reopen the original data scope.');
    let merged;try{merged=mergePageData(input.base.value as PageJson,input.value as PageJson,value as PageJson,input.choices);}catch(error){throw new SavedPageError(400,(error as Error).message);}
    if(merged.value!==undefined&&Buffer.byteLength(JSON.stringify(merged.value))>256*1024)throw new SavedPageError(400,'The merged page value exceeds 256 KiB.');
    const previewToken=this.dataProof('merge',id,version,generation,actor,[input.base,input.value,input.choices,revision,value]);
    return {revision,version,generation,...merged,previewToken};
  }
  mergeData(id:string,version:number,generation:string,actor:PageActor,raw:unknown,workspace?:string){
    const preview=!!raw&&typeof raw==='object'&&(raw as {mode?:unknown}).mode==='merge-preview',input=preview?parse(mergePreviewSchema,raw):parse(mergeWriteSchema,raw);
    return this.changes.run(async()=>{
      const store=await this.load(),page=this.dataPage(store,id,version,generation,actor,workspace,true),who=actor.kind==='owner'?'owner':actor.kind==='paired'?'account:'+actor.accountId:'link';
      const fingerprint=hash(stableJson(['merge',version,generation,input]));
      if('requestId'in input){const old=page.data?.receipts.find(row=>row.id===who+':'+input.requestId);if(old){if(old.fingerprint!==fingerprint)throw new SavedPageError(409,'This original merge request already has different content.');return {revision:old.revision};}}
      const plan=this.mergePlan(page,id,version,generation,actor,input);if(preview)return plan;
      if(!('requestId'in input)||input.revision!==plan.revision||input.previewToken!==plan.previewToken)throw new SavedPageError(409,'The current data changed after this merge preview. Keep the draft and review the new merge.');
      if(plan.unresolved.length||plan.value===undefined)throw new SavedPageError(409,'Choose every original conflict path before saving the merge.');
      const data=page.data??={revision:0,value:{},updatedAt:page.createdAt,receipts:[]};if(data.receipts.length>=20000)throw new SavedPageError(409,'This page reached its retained data-write receipt limit.');
      data.value=plan.value;data.revision++;data.updatedAt=Date.now();data.receipts.push({id:who+':'+input.requestId,fingerprint,revision:data.revision});await atomicJson(this.file,store);return {revision:data.revision};
    });
  }
  writeData(id:string,version:number,generation:string,actor:PageActor,raw:unknown,workspace?:string){
    if(raw&&typeof raw==='object'&&['merge-preview','merge'].includes(String((raw as {mode?:unknown}).mode)))return this.mergeData(id,version,generation,actor,raw,workspace);
    const input=parse(pageDataInput,raw);
    if(Buffer.byteLength(JSON.stringify(input.value))>256*1024)throw new SavedPageError(400,'Page data must fit within 256 KiB.');
    return this.changes.run(async()=>{
      const store=await this.load(),page=this.dataPage(store,id,version,generation,actor,workspace,true),who=actor.kind==='owner'?'owner':actor.kind==='paired'?'account:'+actor.accountId:'link';
      const data=page.data??={revision:0,value:{},updatedAt:page.createdAt,receipts:[]},key=who+':'+input.requestId,fingerprint=hash(stableJson([version,generation,input]));
      const previous=data.receipts.find(row=>row.id===key);if(previous){if(previous.fingerprint!==fingerprint)throw new SavedPageError(409,'This data write already has different content.');return {revision:previous.revision};}
      if(data.revision!==input.revision)throw new SavedPageError(409,'The page data changed. Load the current data before saving again.');
      if(data.receipts.length>=20000)throw new SavedPageError(409,'This page reached its retained data-write receipt limit.');
      data.value=input.value;data.revision++;data.updatedAt=Date.now();data.receipts.push({id:key,fingerprint,revision:data.revision});await atomicJson(this.file,store);return {revision:data.revision};
    });
  }
  async comments(id:string,actor:PageActor,workspace?:string){
    const page=this.authorized(await this.load(),id,actor,workspace);return this.commentView(page,actor);
  }
  private commentView(page:Page,actor:PageActor){
    if(actor.kind==='link')throw new SavedPageError(403,'Public links do not expose review comments.');
    const who=actor.kind==='owner'?'owner':'account:'+actor.accountId;
    return {currentVersion:page.currentVersion,items:page.comments.filter(row=>actor.kind==='owner'||row.version>=Math.max(page.peopleFirstVersion??page.currentVersion,actor.kind==='paired'?(actor.firstVersion??page.currentVersion):1)).map(({author,...comment})=>({...comment,mine:author===who,canResolve:actor.kind==='owner'||author===who,author:author==='owner'?'Owner':'Reviewer'}))};
  }
  async collaboration(id:string,actor:PageActor,workspace?:string){
    const stored=this.authorized(await this.load(),id,actor,workspace),page=this.pageView(stored,actor),comments=this.commentView(stored,actor);
    const revisions=actor.kind==='owner'?stored.revisions.map(row=>({...row})):undefined;
    return {stamp:hash(stableJson([page,comments,revisions,stored.data?.revision??0])),page,comments,...(revisions?{revisions}:{})};
  }
  comment(id:string,actor:PageActor,raw:unknown,workspace?:string){
    const input=parse(pageCommentInput,raw);
    return this.changes.run(async()=>{
      const store=await this.load(),page=this.authorized(store,id,actor,workspace);
      if(actor.kind==='link'||actor.kind==='paired'&&!actor.canComment)throw new SavedPageError(403,'Commenting requires this page’s participant access.');
      const who=actor.kind==='owner'?'owner':'account:'+actor.accountId,commentId=hash(JSON.stringify([id,who,input.requestId])),existing=page.comments.find(row=>row.id===commentId);
      if(existing){if(existing.version!==input.version||existing.section!==input.section||existing.sectionOccurrence!==input.sectionOccurrence||existing.body!==input.body)throw new SavedPageError(409,'This original review comment already has different content.');return {id:existing.id,revision:existing.revision};}
      if(page.currentVersion!==input.version)throw new SavedPageError(409,'This page has a newer source version. Read it before commenting.');
      if(page.comments.length>=2000||actor.kind!=='owner'&&page.comments.filter(row=>row.author===who&&row.createdAt>=Date.now()-3600000).length>=30)throw new SavedPageError(429,'This page reached its comment limit.');
      page.comments.push({id:commentId,author:who,version:input.version,section:input.section,...(input.sectionOccurrence===undefined?{}:{sectionOccurrence:input.sectionOccurrence}),body:input.body,revision:1,createdAt:Date.now(),resolvedAt:null});await atomicJson(this.file,store);return {id:commentId,revision:1};
    });
  }
  resolveComment(id:string,commentId:string,actor:PageActor,raw:unknown,workspace?:string){
    const input=parse(pageResolveInput,raw);
    return this.changes.run(async()=>{
      const store=await this.load(),page=this.authorized(store,id,actor,workspace);if(actor.kind==='link'||actor.kind==='paired'&&!actor.canComment)throw new SavedPageError(403,'This review action is unavailable.');
      const who=actor.kind==='owner'?'owner':'account:'+actor.accountId,row=page.comments.find(comment=>comment.id===commentId);if(!row||actor.kind!=='owner'&&(row.author!==who||row.version<Math.max(page.peopleFirstVersion??page.currentVersion,actor.kind==='paired'?(actor.firstVersion??page.currentVersion):1)))throw new SavedPageError(404,'Original review comment unavailable.');
      const key=hash(JSON.stringify([who,input.requestId])),fingerprint=hash(stableJson([commentId,input])),previous=page.commentReceipts.find(receipt=>receipt.id===key);
      if(previous){if(previous.fingerprint!==fingerprint)throw new SavedPageError(409,'This comment decision already has different content.');return previous.result;}
      if(row.revision!==input.revision)throw new SavedPageError(409,'This comment changed. Read its current revision.');
      if(page.commentReceipts.length>=20000)throw new SavedPageError(409,'This page reached its retained review-action receipt limit.');
      row.revision++;row.resolvedAt=input.resolved?Date.now():null;
      if(input.resolved)for(const revision of page.revisions)if(revision.commentId===row.id&&['pending','ready'].includes(revision.status)&&!revision.publish)revision.status='cancelled';
      const result={id:row.id,version:row.version,revision:row.revision,resolved:input.resolved};page.commentReceipts.push({id:key,fingerprint,result});await atomicJson(this.file,store);return result;
    });
  }
  async requestReceipt(id:string,actor:PageActor,raw:unknown,workspace?:string){
    const query=parse(z.object({kind:z.enum(['page-comment','page-resolve','page-data']),requestId,body:z.record(z.string(),z.unknown()),commentId:digest.optional()}).strict(),raw);
    if(actor.kind==='link')throw new SavedPageError(403,'Public links cannot read private request receipts.');
    const page=this.authorized(await this.load(),id,actor,workspace),who=actor.kind==='owner'?'owner':'account:'+actor.accountId;
    if(query.body.requestId!==query.requestId||query.kind!=='page-resolve'&&query.commentId!==undefined)throw new SavedPageError(400,'Choose the original page request fields.');
    let result:unknown=null;
    if(query.kind==='page-comment'){
      const input=parse(pageCommentInput,query.body),row=page.comments.find(row=>row.id===hash(JSON.stringify([id,who,input.requestId])));
      if(row){if(row.version!==input.version||row.section!==input.section||row.sectionOccurrence!==input.sectionOccurrence||row.body!==input.body)throw new SavedPageError(409,'This original comment has different content.');result={id:row.id,revision:1};}
    }else if(query.kind==='page-resolve'){
      const input=parse(pageResolveInput,query.body);if(!query.commentId)throw new SavedPageError(400,'Choose the original comment.');
      const row=page.commentReceipts.find(row=>row.id===hash(JSON.stringify([who,input.requestId])));
      if(row){if(row.fingerprint!==hash(stableJson([query.commentId,input])))throw new SavedPageError(409,'This original review decision has different content.');result=row.result;}
    }else{
      let originalRequest:string,fingerprint:string;
      if(query.body.mode==='merge'){const {version,generation,...input}=parse(mergeWriteSchema.extend({version:positive,generation:uuid}).strict(),query.body);originalRequest=input.requestId;fingerprint=hash(stableJson(['merge',version,generation,input]));}
      else{const {version,generation,...input}=parse(pageDataInput.extend({version:positive,generation:uuid}).strict(),query.body);originalRequest=input.requestId;fingerprint=hash(stableJson([version,generation,input]));}
      const row=page.data?.receipts.find(row=>row.id===who+':'+originalRequest);
      if(row){if(row.fingerprint!==fingerprint)throw new SavedPageError(409,'This original data write has different content.');result={revision:row.revision};}
    }
    return {id,kind:query.kind,requestId:query.requestId,...(query.commentId?{commentId:query.commentId}:{}),result};
  }
  async revisionRequests(workspace:string,id:string){return this.page(await this.load(),id,workspace).revisions.map(row=>({...row}));}
  requestRevision(workspace:string,id:string,raw:unknown){
    const input=parse(z.object({requestId,commentId:digest,version:positive,budget:revisionRequestSchema.shape.budget,assistant:revisionRequestSchema.shape.assistant}).strict(),raw);
    return this.changes.run(async()=>{
      const store=await this.load(),page=this.authorized(store,id,ownerPageActor,workspace),fingerprint=hash(stableJson(input)),previous=page.revisions.find(row=>row.requestId===input.requestId);
      if(previous){if(previous.fingerprint!==fingerprint)throw new SavedPageError(409,'This page-revision request already has different content.');return {...previous};}
      const comment=page.comments.find(row=>row.id===input.commentId);
      if(!comment||comment.resolvedAt||comment.version!==input.version||page.currentVersion!==input.version)throw new SavedPageError(409,'Read the current unresolved comment on the current source before requesting a revision.');
      if(page.revisions.length>=128||page.revisions.filter(row=>row.createdAt>Date.now()-86400000).length>=10)throw new SavedPageError(429,'This page reached its revision-request limit.');
      const revisionId=hash(JSON.stringify([id,input.requestId])),taskHash=hash('page-revision:'+revisionId),taskId=taskHash.slice(0,8)+'-'+taskHash.slice(8,12)+'-4'+taskHash.slice(13,16)+'-a'+taskHash.slice(17,20)+'-'+taskHash.slice(20,32),source=page.versions[input.version-1]!;
      const row:z.output<typeof revisionRequestSchema>={id:revisionId,requestId:input.requestId,fingerprint,taskId,commentId:comment.id,baseVersion:source.version,sourceHash:source.sha256,kind:source.kind,title:page.title,
        instructions:comment.body,section:comment.section,createdAt:Date.now(),budget:input.budget,...(input.assistant?{assistant:input.assistant}:{}),status:'pending'};
      page.revisions.push(row);await atomicJson(this.file,store);return {...row};
    });
  }
  async revisionAdmission(workspace:string,id:string,revisionId:string){
    const page=this.authorized(await this.load(),id,ownerPageActor,workspace),row=page.revisions.find(row=>row.id===revisionId),comment=page.comments.find(comment=>comment.id===row?.commentId);
    if(!row||row.status!=='pending'||page.currentVersion!==row.baseVersion||!comment||comment.resolvedAt)throw new SavedPageError(409,'The original page revision was cancelled, resolved or superseded.');return row;
  }
  readyRevision(workspace:string,id:string,revisionId:string,output:unknown){
    const source=parse(sourceSchema,output);
    return this.changes.run(async()=>{const store=await this.load(),page=this.authorized(store,id,ownerPageActor,workspace),row=page.revisions.find(row=>row.id===revisionId);
      if(!row||row.taskId!==source.taskId)throw new SavedPageError(409,'The original revision task changed.');
      if(row.status==='published')return {...row};
      if(row.status==='cancelled'||page.currentVersion!==row.baseVersion||page.comments.find(comment=>comment.id===row.commentId)?.resolvedAt)throw new SavedPageError(409,'The original page/comment changed before the draft was ready.');
      row.output=source;row.status='ready';await atomicJson(this.file,store);return {...row};});
  }
  prepareRevisionPublish(workspace:string,id:string,revisionId:string,raw:unknown){
    const input=parse(z.object({requestId,revision:positive,sha256:digest}).strict(),raw);
    return this.changes.run(async()=>{const store=await this.load(),page=this.authorized(store,id,ownerPageActor,workspace),row=page.revisions.find(row=>row.id===revisionId),fingerprint=hash(stableJson(input));
      if(!row)throw new SavedPageError(404,'Original page revision not found.');
      if(row.publish){if(row.publish.fingerprint!==fingerprint)throw new SavedPageError(409,'This draft already has a different original publish request.');return {...row.publish};}
      if(row.status!=='ready'||!row.output||row.output.sha256!==input.sha256||page.currentVersion!==row.baseVersion||page.revision!==input.revision||page.comments.find(comment=>comment.id===row.commentId)?.resolvedAt)throw new SavedPageError(409,'Read the current ready draft and page revision before publishing.');
      row.publish={requestId:input.requestId,fingerprint,revision:input.revision,title:page.title,source:row.output};await atomicJson(this.file,store);return {...row.publish};});
  }
  finishRevisionPublish(workspace:string,id:string,revisionId:string,version:number){
    return this.changes.run(async()=>{const store=await this.load(),page=this.page(store,id,workspace),row=page.revisions.find(row=>row.id===revisionId);
      if(!row?.publish||!page.versions.some(item=>item.version===version&&item.source.taskId===row.taskId&&item.sha256===row.publish!.source.sha256))throw new SavedPageError(409,'The original published source receipt is unavailable.');
      row.status='published';row.resultVersion=version;const comment=page.comments.find(comment=>comment.id===row.commentId);if(comment&&!comment.resolvedAt){comment.resolvedAt=Date.now();comment.revision++;}await atomicJson(this.file,store);return {id:revisionId,status:row.status,resultVersion:version};});
  }
  async shared(token:string){
    if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw new SavedPageError(404,'Shared page unavailable.');
    const page=(await this.load()).pages.find(page=>!page.archived&&page.visibility==='link'&&page.share?.hash===hash(token)&&hash(this.token(page.id,page.share.requestId))===page.share.hash);
    if(!page)throw new SavedPageError(404,'Shared page unavailable.');return this.source(page);
  }
}
