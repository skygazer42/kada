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

// Rakazo source/version/link semantics adapted to existing local artifacts and atomic JSON.
// Fixed source, original licenses and changes: third_party/Rakazo/SAVED-PAGE-SOURCES.json.
const uuid=z.string().uuid(),digest=z.string().regex(/^[a-f0-9]{64}$/),positive=z.number().int().positive();
const requestId=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const sourceSchema=z.object({taskId:uuid,index:z.number().int().nonnegative(),deliveryId:z.string().min(1).max(120).optional(),sha256:digest}).strict();
const versionSchema=z.object({version:positive,kind:z.enum(['html','jsx']),sha256:digest,bytes:z.number().int().positive().max(256*1024),source:sourceSchema,createdAt:z.number().int().nonnegative()}).strict();
const pageSchema=z.object({id:uuid,workspace:z.string().min(1),title:PageTitleSchema,revision:positive,currentVersion:positive,versions:z.array(versionSchema).min(1).max(64),
  archived:z.boolean(),visibility:z.enum(['private','link']),share:z.object({requestId,hash:digest}).strict().optional(),createdAt:z.number().int().nonnegative(),updatedAt:z.number().int().nonnegative()}).strict();
type Page=z.output<typeof pageSchema>;
const receiptSchema=z.object({requestId,fingerprint:digest,result:z.object({id:uuid,revision:positive,currentVersion:positive}).strict()}).strict();
const storeSchema=z.object({version:z.literal(1),pages:z.array(pageSchema).max(128),receipts:z.array(receiptSchema)}).strict();
type Store=z.output<typeof storeSchema>;
export class SavedPageError extends Error {constructor(readonly status:number,message:string){super(message);}}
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
  private public(page:Page){const {share,versions,...view}=page;return {...view,versions:versions.map(version=>({...version,source:{...version.source}}))};}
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
      const now=Date.now(),page:Page=existing??{id:randomUUID(),workspace:workspace.root,title:input.title,revision:0,currentVersion:0,versions:[],archived:false,visibility:'private',createdAt:now,updatedAt:now};
      const version=page.currentVersion+1,folder=join(this.root,page.id);await mkdir(folder,{recursive:true,mode:0o700});
      await writeFile(join(folder,version+'.txt'),source,{encoding:'utf8',mode:0o600});
      page.title=input.title;page.revision++;page.currentVersion=version;page.updatedAt=now;
      page.versions.push({version,kind,sha256:file.sha256,bytes:file.bytes,source:input.source,createdAt:now});
      if(!existing)store.pages.push(page);
      const result=this.receipt(page);store.receipts.push({requestId:input.requestId,fingerprint,result});await atomicJson(this.file,store);return result;
    });
  }
  change(workspace:string,id:string,raw:unknown){
    const input=parse(z.object({requestId,revision:positive,title:PageTitleSchema.optional(),archived:z.boolean().optional(),visibility:z.enum(['private','link']).optional()}).strict(),raw);
    const fingerprint=hash(JSON.stringify(['change',workspace,id,input]));
    return this.changes.run(async()=>{
      const store=await this.load(),original=this.original(store,input.requestId,fingerprint);if(original)return original;
      const page=this.page(store,id,workspace);if(page.revision!==input.revision)throw new SavedPageError(409,'The saved page changed. Read its current revision.');
      if(input.title!==undefined)page.title=input.title;
      if(input.archived!==undefined)page.archived=input.archived;
      if(input.visibility!==undefined){
        if(input.visibility==='link'&&page.archived)throw new SavedPageError(409,'Restore the page before sharing it.');
        page.visibility=input.visibility;
        if(input.visibility==='link')page.share={requestId:input.requestId,hash:hash(this.token(id,input.requestId))};else delete page.share;
      }
      if(page.archived){page.visibility='private';delete page.share;}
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
  async shared(token:string){
    if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw new SavedPageError(404,'Shared page unavailable.');
    const page=(await this.load()).pages.find(page=>!page.archived&&page.visibility==='link'&&page.share?.hash===hash(token)&&hash(this.token(page.id,page.share.requestId))===page.share.hash);
    if(!page)throw new SavedPageError(404,'Shared page unavailable.');return this.source(page);
  }
}
