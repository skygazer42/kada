import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import type { RemoteComputer } from './config.js';
import { remoteComputerId,remoteComputerBindingHash,type RemoteComputerPeer,type RemoteComputerRouteInfo } from './remote-computer-work.js';
import { atomicJson,readJson,SerialQueue } from './util.js';
import { stableJson } from './routine-fingerprint.js';
import { Workspace } from './workspace.js';
import type { TemplateLibrary } from './template-library.js';
import { TEAM_TEMPLATE_SLUG } from './ports/openmaus-share/team-templates.js';
import type { TemplateScope } from './ports/openmaus-share/share-card.js';

// Fixed OpenMaus org-library release/digest and portable template folder imports on original Kada computer routes.
// Source/license: third_party/OpenMausBot/REMOTE-CATALOG-SOURCES.json and ORG-LIBRARY-COMPLETION-SOURCES.json.
const digest=(value:unknown)=>createHash('sha256').update(stableJson(value)).digest('hex');
const hash=z.string().regex(/^[a-f0-9]{64}$/),slug=z.string().regex(TEAM_TEMPLATE_SLUG),requestId=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const sourceInput=z.object({computerId:hash,bindingHash:hash,selectionHash:hash,slug,digest:hash,targetSlug:slug,expectedDigest:hash.optional()}).strict();
const importInput=sourceInput.extend({requestId}).strict();
const sessionSchema=z.object({accountId:z.string().min(1).max(80),deviceId:z.string().min(1).max(80),pairingId:hash,assistantChatTaskId:z.string().uuid().nullish(),sharedTemplates:z.boolean().optional()});
const catalogItem=z.object({slug,digest:hash,scope:z.enum(['bot','department']),name:z.string().min(1).max(100),release:z.string().max(100),license:z.string().max(200),summary:z.string().max(16000).optional(),tagline:z.string().max(200).optional(),canRequestInstall:z.boolean(),counts:z.record(z.string(),z.number().int().nonnegative()).optional()});
const importSchema=z.object({version:z.literal(1),id:hash,workspace:z.string(),fingerprint:hash,input:importInput,source:z.object({computer:z.string(),origin:z.string(),accountId:z.string(),deviceId:z.string(),pairingId:hash,identity:z.string().nullable(),credentialHash:hash}),scope:z.enum(['bot','department']),document:z.unknown(),state:z.enum(['prepared','complete']),createdAt:z.number(),completedAt:z.number().optional()}).strict();
type ImportRecord=z.output<typeof importSchema>;
export class RemoteTemplateError extends Error{constructor(readonly status:number,message:string){super(message);}}
function parse<T>(schema:z.ZodType<T>,value:unknown):T{const result=schema.safeParse(value);if(!result.success)throw new RemoteTemplateError(400,'Use the reviewed original computer, template digest, local slug and request fields.');return result.data;}

// Adapted from OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e server/org-library.ts parseOrgLibraryCatalog (Apache-2.0).
function parseCatalog(value:unknown){
  const rows=parse(z.array(z.unknown()).max(500),value),seen=new Set<string>();
  return rows.flatMap(raw=>{
    const entry=catalogItem.safeParse(raw);
    if(!entry.success||seen.has(entry.data.slug))return [];
    seen.add(entry.data.slug);
    return [entry.data];
  });
}

export class RemoteTemplateCatalog{
  private readonly changes=new SerialQueue();private readonly abort=new AbortController();
  constructor(private readonly directory:string,private readonly computers:readonly RemoteComputer[],private readonly templates:TemplateLibrary,private readonly routes:{request?(peer:RemoteComputerPeer,path:string,body:unknown,signal:AbortSignal):Promise<Response|undefined>;routeInfo?(peer:RemoteComputerPeer):Promise<RemoteComputerRouteInfo|undefined>}={}){}
  sources(){return this.computers.filter(row=>row.assistant).map(row=>{const peer=this.peer(remoteComputerId(row.origin));return {computerId:remoteComputerId(peer.origin),name:peer.name,origin:peer.origin,bindingHash:remoteComputerBindingHash(peer)};});}
  private peer(id:string):RemoteComputerPeer{
    const row=this.computers.find(row=>remoteComputerId(row.origin)===id),url=row&&URL.parse(row.origin);
    if(!row?.assistant||!url||url.protocol!=='https:'||url.href!==url.origin+'/'||url.username||url.password)throw new RemoteTemplateError(404,'Choose an explicitly configured original computer and paired assistant binding.');
    return {name:row.name,origin:url.origin,taskId:row.assistant.taskId,tokenEnv:row.assistant.tokenEnv};
  }
  private token(peer:RemoteComputerPeer){const token=process.env[peer.tokenEnv];if(!token||!/^[A-Za-z0-9_-]{43}$/.test(token))throw new RemoteTemplateError(503,'The original computer pairing credential is unavailable.');return token;}
  private async json(peer:RemoteComputerPeer,path:string,maximum=6*1024*1024){
    const token=this.token(peer),signal=AbortSignal.any([this.abort.signal,AbortSignal.timeout(35000)]);let response:Response;
    try{response=await this.routes.request?.(peer,path,undefined,signal)??await fetch(peer.origin+path,{headers:{Authorization:'Bearer '+token,Origin:peer.origin},redirect:'error',signal});}
    catch(error){if(error&&typeof error==='object'&&'status'in error&&typeof error.status==='number')throw new RemoteTemplateError(error.status,'The original computer route is unavailable; restore its original identity before continuing.');throw new RemoteTemplateError(503,'The original template source could not be reached.');}
    if(!response.ok){await response.body?.cancel();throw new RemoteTemplateError(response.status,'The original computer refused template access (HTTP '+response.status+').');}
    if(Number(response.headers.get('content-length'))>maximum){await response.body?.cancel();throw new RemoteTemplateError(502,'The source template response exceeds its original bound.');}
    const reader=response.body?.getReader();if(!reader)throw new RemoteTemplateError(502,'The original template source response is missing.');const chunks:Uint8Array[]=[];let length=0;
    try{for(;;){const part=await reader.read();if(part.done)break;length+=part.value.length;if(length>maximum)throw new RemoteTemplateError(502,'The original template response exceeds its original bound.');chunks.push(part.value);}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,length))) as unknown;}
    catch(error){if(error instanceof RemoteTemplateError)throw error;throw new RemoteTemplateError(502,'The original template response was interrupted or invalid.');}
    finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  }
  private async source(id:string){
    const peer=this.peer(id),credentialHash=digest(this.token(peer)),native=await this.routes.routeInfo?.(peer);
    if(native&&(native.status!=='enabled'||native.keyAvailable===false||native.recoveryPending||native.retiredBy))throw new RemoteTemplateError(409,'Restore the original computer identity and route before reading templates.');
    const session=parse(sessionSchema,await this.json(peer,'/remote/api/session',128*1024));
    if(session.assistantChatTaskId!==peer.taskId||session.sharedTemplates!==true)throw new RemoteTemplateError(409,'This original pairing is not bound to the configured assistant or does not share templates.');
    if(digest(this.token(peer))!==credentialHash)throw new RemoteTemplateError(409,'The original pairing credential changed while reading the source identity.');
    const bindingHash=remoteComputerBindingHash(peer),identity=native?.identity??null;
    return {peer,session,bindingHash,credentialHash,identity,selectionHash:digest(['template-source',bindingHash,credentialHash,identity,native?.pairingId??null,session.accountId,session.deviceId,session.pairingId])};
  }
  private async selected(input:z.output<typeof sourceInput>){const current=await this.source(input.computerId);if(current.bindingHash!==input.bindingHash||current.selectionHash!==input.selectionHash)throw new RemoteTemplateError(409,'The originally reviewed computer, pairing or source scope changed.');return current;}
  async catalog(computerId:string){parse(hash,computerId);const source=await this.source(computerId),rows=parseCatalog(await this.json(source.peer,'/remote/api/shared-templates'));
    return {computerId,name:source.peer.name,origin:source.peer.origin,bindingHash:source.bindingHash,selectionHash:source.selectionHash,templates:rows};}
  private async document(input:z.output<typeof sourceInput>){
    const source=await this.selected(input),raw=await this.json(source.peer,'/remote/api/shared-templates/'+input.slug+'?digest='+input.digest),meta=parse(catalogItem,raw);
    const document=raw&&typeof raw==='object'?'document'in raw?(raw as {document:unknown}).document:undefined:undefined;
    if(meta.slug!==input.slug||meta.digest!==input.digest||!meta.canRequestInstall||!document)throw new RemoteTemplateError(409,'The original shared template or its files grant changed.');
    const preview=this.templates.previewDocument(document,meta.scope);if(preview.digest!==input.digest||preview.release!==meta.release)throw new RemoteTemplateError(409,'The original template bytes no longer match the reviewed release digest.');
    if((await this.source(input.computerId)).selectionHash!==input.selectionHash)throw new RemoteTemplateError(409,'The source computer or pairing changed while reading this original template.');
    return {source,document,scope:meta.scope,preview};
  }
  async preview(raw:unknown){const input=parse(sourceInput,raw),source=await this.document(input),current=(await this.templates.list()).find(row=>row.slug===input.targetSlug);
    if(current?.digest!==input.expectedDigest&&current?.digest!==input.digest)throw new RemoteTemplateError(409,'The local target changed. Select its displayed original digest before replacing it.');
    return {...input,source:{name:source.source.peer.name,origin:source.source.peer.origin},template:source.preview,local:current?{slug:current.slug,name:current.name,digest:current.digest,release:current.release}:null};
  }
  private path(id:string){return join(this.directory,'template-library','remote-imports',id+'.json');}
  private async read(id:string){const raw=await readJson<unknown>(this.path(id)).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});return raw===undefined?undefined:parse(importSchema,raw);}
  private public(row:ImportRecord){return {id:row.id,requestId:row.input.requestId,computerId:row.input.computerId,sourceSlug:row.input.slug,targetSlug:row.input.targetSlug,digest:row.input.digest,state:row.state,createdAt:row.createdAt,...(row.completedAt?{completedAt:row.completedAt}:{}),source:{name:row.source.computer,origin:row.source.origin},installed:false};}
  async receipt(workspace:string,request:string){parse(requestId,request);const canonical=(await Workspace.open(workspace,{create:false})).root;if(canonical!==workspace)throw new RemoteTemplateError(409,'The original import project path changed.');const row=await this.read(digest([workspace,request]));if(!row)return null;if(row.workspace!==workspace)throw new RemoteTemplateError(404,'Original template import not found in this project.');return this.public(row);}
  import(raw:unknown,workspace:string){const input=parse(importInput,raw);return this.changes.run(async()=>{
    if((await Workspace.open(workspace,{create:false})).root!==workspace)throw new RemoteTemplateError(409,'Choose the original canonical import project.');
    const id=digest([workspace,input.requestId]),fingerprint=digest([workspace,input]);let row=await this.read(id);
    if(row&&row.fingerprint!==fingerprint)throw new RemoteTemplateError(409,'This original import request already has different fields.');
    if(row?.state==='complete')return this.public(row);
    if(row&&(await this.templates.list()).some(item=>item.slug===input.targetSlug&&item.digest===input.digest)){row.state='complete';row.completedAt=Date.now();await atomicJson(this.path(id),row);return this.public(row);}
    const original=await this.document(input);
    if(row){if(row.source.credentialHash!==original.source.credentialHash||row.source.pairingId!==original.source.session.pairingId||row.source.identity!==original.source.identity)throw new RemoteTemplateError(409,'Restore the original prepared import source before continuing.');}
    else{
      const current=(await this.templates.list()).find(row=>row.slug===input.targetSlug);if(current?.digest!==input.expectedDigest&&current?.digest!==input.digest)throw new RemoteTemplateError(409,'The local template target changed before importing.');
      row={version:1,id,workspace,fingerprint,input,scope:original.scope,document:original.document,source:{computer:original.source.peer.name,origin:original.source.peer.origin,accountId:original.source.session.accountId,deviceId:original.source.session.deviceId,pairingId:original.source.session.pairingId,identity:original.source.identity,credentialHash:original.source.credentialHash},state:'prepared',createdAt:Date.now()};
      await atomicJson(this.path(id),row);
    }
    this.abort.signal.throwIfAborted();await this.templates.importDocument(input.targetSlug,{document:row.document,scope:row.scope as TemplateScope,digest:input.digest,...(input.expectedDigest?{expectedDigest:input.expectedDigest}:{})});
    row.state='complete';row.completedAt=Date.now();await atomicJson(this.path(id),row);return this.public(row);
  });}
  async close(){this.abort.abort();await this.changes.run(async()=>{});}
}
