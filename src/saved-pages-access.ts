import { randomBytes } from 'node:crypto';
import type { IncomingMessage,ServerResponse } from 'node:http';
import { createLocalBrowserSessions } from './local-browser-sessions.js';
import { Workspace } from './workspace.js';
import { SavedPageError,SavedPages,ownerPageActor } from './saved-pages.js';
import { pagesDocument } from './saved-pages-page.js';
import { savedPagePreview } from './saved-page-preview.js';
import type { createPagePreviews } from './page-preview.js';
import type { LocalRuntime } from './runtime.js';
import { artifactList } from './artifacts.js';
import { startPageRevision,readPageRevision,publishPageRevision } from './page-revisions.js';
import type { Organizations } from './organizations.js';
import { z } from 'zod';

export function createSavedPagesAccess(pages:SavedPages,runtime:LocalRuntime,previews:ReturnType<typeof createPagePreviews>,origin:string,readBody:(req:IncomingMessage)=>Promise<Record<string,unknown>>,organizations:Organizations){
  const prefix='/saved-pages',host=new URL(origin).host,sessions=createLocalBrowserSessions();
  async function link(input:unknown){if(typeof input!=='string'||!input)throw new SavedPageError(400,'Select the original project.');return {url:origin+prefix+'#'+sessions.ticket((await Workspace.open(input,{create:false})).root)};}
  async function handle(req:IncomingMessage,res:ServerResponse,url:URL){
    if(url.pathname!==prefix&&!url.pathname.startsWith(prefix+'/'))return false;
    const send=(status:number,value:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));return true;};
    if(req.headers.host!==host||req.headers.origin&&req.headers.origin!==origin||!['GET','HEAD'].includes(req.method??'')&&req.headers.origin!==origin)return send(403,{error:'请使用本机页面管理入口。'});
    if(url.pathname===prefix&&req.method==='GET'){
      const nonce=randomBytes(18).toString('base64url');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
        'Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; frame-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`});res.end(pagesDocument(true,nonce));return true;
    }
    if(url.pathname===prefix+'/session'&&req.method==='POST'){const token=sessions.exchange((await readBody(req)).ticket);return token?send(200,{token}):send(401,{error:'请从工作台重新打开页面管理。'});}
    const workspace=sessions.scope(req.headers.authorization);if(!workspace)return send(401,{error:'请从工作台重新打开页面管理。'});
    if((await Workspace.open(workspace,{create:false})).root!==workspace)throw new SavedPageError(409,'原项目目录已变化。');
    if(url.pathname===prefix+'/state'&&req.method==='GET')return send(200,{workspace,pages:await pages.list(workspace)});
    if(url.pathname===prefix+'/organizations'&&req.method==='GET')return send(200,await organizations.list());
    const organization=/^\/saved-pages\/organizations\/([a-f0-9-]{36})(?:\/pages\/([a-f0-9-]{36}))?$/.exec(url.pathname);
    if(organization){
      const [,organizationId,pageId]=organization;
      const id=pageId??url.searchParams.get('pageId');if(!id)throw new SavedPageError(400,'Choose the original page in this project.');
      const page=await pages.inspect(workspace,id),current=await organizations.view(organizationId!);
      if(req.method==='GET'&&!pageId)return send(200,{id:current.id,name:current.name,revision:current.revision,archived:current.archived,
        departments:current.departments.map(({id,name,parentId})=>({id,name,parentId})),members:current.members.map(({accountId,role})=>({accountId,role})),
        resource:current.resources.find(row=>row.scope==='shared-pages'&&row.id===id)??null,grants:current.grants.filter(row=>row.scope==='shared-pages'&&row.resourceId===id)});
      if(req.method==='POST'&&pageId){
        const base=z.object({revision:z.number().int().positive(),requestId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)}),audience=z.discriminatedUnion('kind',[
          z.object({kind:z.literal('organization')}).strict(),z.object({kind:z.literal('account'),accountId:z.string()}).strict(),z.object({kind:z.literal('department'),departmentId:z.string().uuid(),descendants:z.boolean()}).strict()]);
        const input=z.discriminatedUnion('action',[
          base.extend({action:z.literal('register'),comment:z.boolean(),editData:z.boolean(),files:z.boolean()}).strict(),
          base.extend({action:z.literal('grant'),audience,decision:z.enum(['allow','deny']),comment:z.boolean(),editData:z.boolean(),files:z.boolean()}).strict(),
          base.extend({action:z.literal('revoke'),grantId:z.string().regex(/^[a-f0-9]{64}$/)}).strict(),
          base.extend({action:z.literal('archive'),archived:z.boolean()}).strict(),
        ]).safeParse(await readBody(req));
        if(!input.success)throw new SavedPageError(400,'Provide the selected page access, audience and current organization revision.');
        const value=input.data;
        if((value.action==='register'||value.action==='grant')&&value.editData&&!value.comment)throw new SavedPageError(400,'Data editing requires participant access, which includes comments.');
        if(value.action==='register')return send(200,await organizations.change(organizationId!,{revision:value.revision,requestId:value.requestId,action:'register-resource',resource:{scope:'shared-pages',id:pageId,label:page.title,maximum:{role:value.comment||value.editData?'participant':'viewer',files:value.files,edits:value.editData}}}));
        if(value.action==='grant')return send(200,await organizations.change(organizationId!,{revision:value.revision,requestId:value.requestId,action:'save-grant',scope:'shared-pages',resourceId:pageId,audience:value.audience,decision:value.decision,
          ...(value.decision==='allow'?{access:{role:value.comment||value.editData?'participant':'viewer',files:value.files,edits:value.editData}}:{})}));
        if(value.action==='revoke'){
          if(!current.grants.some(row=>row.id===value.grantId&&row.scope==='shared-pages'&&row.resourceId===pageId))throw new SavedPageError(404,'Original page grant not found.');
          return send(200,await organizations.change(organizationId!,{revision:value.revision,requestId:value.requestId,action:'remove-grant',id:value.grantId}));
        }
        return send(200,await organizations.change(organizationId!,{revision:value.revision,requestId:value.requestId,action:'archive-resource',scope:'shared-pages',resourceId:pageId,archived:value.archived}));
      }
      return send(405,{error:'Method not allowed.'});
    }
    if(url.pathname===prefix+'/deliveries'&&req.method==='GET'){
      const tasks=await runtime.list('all',workspace),rows=[];
      for(const task of tasks){const status=await runtime.status(task.id);if(status.remotePolicy||status.room)continue;
        for(const file of await artifactList(status,true))if(file.state==='verified'&&/\.html?$|\.jsx$/i.test(file.name)&&'sha256'in file&&file.bytes<=256*1024)rows.push({taskId:task.id,taskTitle:task.thread?.title??task.objective,name:file.name,index:file.index,sha256:file.sha256,...('deliveryId'in file?{deliveryId:file.deliveryId}:{})});
      }
      return send(200,rows);
    }
    if(url.pathname===prefix+'/pages'&&req.method==='POST'){
      const input=await readBody(req);if(Object.hasOwn(input,'workspace'))throw new SavedPageError(400,'The original project is fixed by this browser session.');return send(200,await pages.save({...input,workspace}));
    }
    const revision=/^\/saved-pages\/pages\/([a-f0-9-]{36})\/revisions(?:\/([a-f0-9]{64})(?:\/(preview|publish))?)?$/.exec(url.pathname);
    if(revision){
      const [,id,requestId,action]=revision;
      if(req.method==='GET')return send(200,requestId?await readPageRevision(pages,runtime,workspace,id!,requestId):await pages.revisionRequests(workspace,id!));
      if(req.method==='POST'&&!requestId)return send(200,await startPageRevision(pages,runtime,workspace,id!,await readBody(req)));
      if(req.method==='POST'&&requestId&&action==='publish')return send(200,await publishPageRevision(pages,runtime,workspace,id!,requestId,await readBody(req)));
      if(req.method==='POST'&&requestId&&action==='preview'){
        const row=await readPageRevision(pages,runtime,workspace,id!,requestId);if(row.status!=='ready'||!row.output)throw new SavedPageError(409,'The original verified draft is not ready.');
        return send(200,await previews.issue(await runtime.status(row.taskId),row.output.index,row.output.deliveryId));
      }
      return send(405,{error:'Method not allowed.'});
    }
    const match=/^\/saved-pages\/pages\/([a-f0-9-]{36})(?:\/(preview|changes|link|source|data|comments|collaboration|receipts)(?:\/([a-f0-9]{64}))?)?$/.exec(url.pathname);if(!match)return send(404,{error:'未找到原页面入口。'});
    const [,id,action,comment]=match;
    if(req.method==='GET'&&!action)return send(200,await pages.inspect(workspace,id!));
    if(req.method==='GET'&&action==='collaboration'&&!comment)return send(200,await pages.collaboration(id!,ownerPageActor,workspace));
    if(req.method==='POST'&&action==='receipts'&&!comment)return send(200,await pages.requestReceipt(id!,ownerPageActor,await readBody(req),workspace));
    if(req.method==='POST'&&action==='changes')return send(200,await pages.change(workspace,id!,await readBody(req)));
    if(req.method==='POST'&&action==='preview'){const input=await readBody(req);if(Object.keys(input).some(key=>key!=='version')||input.version!==undefined&&!Number.isSafeInteger(input.version))throw new SavedPageError(400,'Choose a saved source version.');return send(200,await savedPagePreview(pages,previews,id!,ownerPageActor,workspace,input.version as number|undefined));}
    if(req.method==='POST'&&action==='link'){const input=await readBody(req);if(Object.keys(input).some(key=>key!=='revision')||!Number.isSafeInteger(input.revision))throw new SavedPageError(400,'Provide the displayed page revision.');return send(200,await pages.link(workspace,id!,Number(input.revision),origin));}
    if(req.method==='GET'&&action==='source')return send(200,await pages.read(workspace,id!,url.searchParams.has('version')?Number(url.searchParams.get('version')):undefined));
    if(action==='comments'){
      if(req.method==='GET'&&!comment)return send(200,await pages.comments(id!,ownerPageActor,workspace));
      if(req.method==='POST')return send(200,comment?await pages.resolveComment(id!,comment,ownerPageActor,await readBody(req),workspace):await pages.comment(id!,ownerPageActor,await readBody(req),workspace));
    }
    if(action==='data'){
      const info=await pages.resource(id!);if(info.workspace!==workspace)throw new SavedPageError(404,'Page not found in this original project.');
      const binding=await pages.dataBinding(id!,ownerPageActor,info.currentVersion,workspace);if(!binding)throw new SavedPageError(409,'Enable data for this page first.');
      if(req.method==='GET')return send(200,{...await pages.readData(id!,info.currentVersion,binding.generation,ownerPageActor,workspace),version:info.currentVersion,generation:binding.generation});
      if(req.method==='POST'){
        const {version,generation,...input}=await readBody(req);if(version!==info.currentVersion||generation!==binding.generation)throw new SavedPageError(409,'The original page version or data scope changed. Reload before writing.');
        return send(200,await pages.writeData(id!,info.currentVersion,binding.generation,ownerPageActor,input,workspace));
      }
    }
    return send(405,{error:'Method not allowed.'});
  }
  return {link,handle};
}
