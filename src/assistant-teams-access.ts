import { randomBytes } from 'node:crypto';
import type { IncomingMessage,ServerResponse } from 'node:http';
import type { LocalRuntime } from './runtime.js';
import { RoomError } from './assistant-rooms.js';
import { Workspace } from './workspace.js';
import { createLocalBrowserSessions } from './local-browser-sessions.js';
import { assistantTeamsPage } from './assistant-teams-page.js';
import { controlTeamRoutine,saveTeamRoutine,teamRoutine,teamRoutines,teamRoutineSources,teamRoutineRequestId } from './team-routines.js';

const prefix='/assistant-teams';
export function createAssistantTeamsAccess(runtime:LocalRuntime,origin:string,readBody:(req:IncomingMessage)=>Promise<Record<string,unknown>>) {
  const host=new URL(origin).host,sessions=createLocalBrowserSessions();
  async function link(workspace:unknown) {
    if(typeof workspace!=='string'||!workspace)throw new RoomError(400,'Choose the original project workspace.');
    return {url:origin+prefix+'?open#'+sessions.ticket((await Workspace.open(workspace,{create:false})).root)};
  }
  async function handle(req:IncomingMessage,res:ServerResponse,url:URL) {
    if(url.pathname!==prefix&&!url.pathname.startsWith(prefix+'/'))return false;
    const send=(status:number,data:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));return true;};
    if(req.headers.host!==host||req.headers.origin&&req.headers.origin!==origin||!['GET','HEAD'].includes(req.method??'')&&req.headers.origin!==origin)return send(403,{error:'请使用本机团队页面地址。'});
    const path=url.pathname;
    if(path===prefix&&req.method==='GET') {
      const nonce=randomBytes(18).toString('base64url');
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
        'Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`});
      res.end(assistantTeamsPage.replace('__TEAMS_NONCE__',nonce));return true;
    }
    if(path===prefix+'/session'&&req.method==='POST') {
      const token=sessions.exchange((await readBody(req)).ticket);return token?send(200,{token}):send(401,{error:'请从 Kada 重新打开团队页面。'});
    }
    const workspace=sessions.scope(req.headers.authorization);
    if(!workspace)return send(401,{error:'请从 Kada 重新打开团队页面。'});
    if((await Workspace.open(workspace,{create:false})).root!==workspace)throw new RoomError(409,'原项目目录已变更。');
    if(path===prefix+'/state'&&req.method==='GET')return send(200,{workspace,teams:(await runtime.listRooms()).filter(team=>team.workspace===workspace),assistants:await runtime.assistants.directory(true)});
    if(path===prefix+'/workflow-models'&&req.method==='GET')return send(200,runtime.workflowModels());
    if(path===prefix+'/workflow-media'&&req.method==='GET')return send(200,runtime.workflowMedia());
    if(path===prefix+'/message-sources'&&req.method==='GET')return send(200,await runtime.workflowMessageSources(workspace));
    if(path===prefix+'/routine-sources'&&req.method==='GET')return send(200,await teamRoutineSources(runtime,workspace));
    if(path===prefix+'/routine-watch-tools'&&req.method==='GET') {
      const offset=Number(url.searchParams.get('offset')??0);if(!Number.isSafeInteger(offset)||offset<0)throw new RoomError(400,'Choose a valid tool catalogue offset.');
      return send(200,await runtime.mcp.watchCatalogue(workspace,offset));
    }
    if(path===prefix+'/teams'&&req.method==='POST')return send(201,await runtime.createBrowserRoom(workspace,await readBody(req)));
    const match=/^\/assistant-teams\/teams\/([a-f0-9-]{36})(?:\/(.*))?$/.exec(path);
    if(!match)return send(404,{error:'未找到团队操作。'});
    const [,id,action]=match,meta=await runtime.metadata(id!);
    if(!meta.room||meta.remotePolicy||meta.workspace!==workspace)throw new RoomError(404,'Team not found in the original project.');
    if(!action&&req.method==='GET') {
      const before=url.searchParams.get('before'),room=await runtime.roomDetails(id!,before===null?undefined:Number(before)),status=await runtime.status(id!);
      const runs=await runtime.roomWorkResults(id!,room.messages.filter(message=>message.role==='user').map(message=>message.requestId));
      const browserRequests=await runtime.roomBrowserQuestions(id!);
      return send(200,{...room,workflows:await runtime.roomWorkflows(id!),status:room.active?status.status==='waiting_user'||browserRequests.length||room.questions.length?'waiting_user':'running':runs.at(-1)?.status??'idle',runs,
        actionApprovals:status.approvals.filter(approval=>approval.member),browserRequests});
    }
    if(!action&&req.method==='PATCH') {
      const {requestId,...input}=await readBody(req);
      if(typeof requestId!=='string'||Object.keys(input).some(key=>!['revision','title','members'].includes(key)))throw new RoomError(400,'Provide the original edit request and team fields.');
      return send(200,await runtime.updateRoom(id!,input,{workspace,requestId}));
    }
    if(action==='work'&&req.method==='POST')return send(200,await runtime.browserRoomWork(workspace,id!,await readBody(req)));
    const stop=/^work\/([A-Za-z0-9_-]{1,120})\/stop$/.exec(action??'');
    if(stop&&req.method==='POST')return send(200,await runtime.stopRoomWork(id!,stop[1]!,await readBody(req),{workspace}));
    const question=/^questions\/([A-Za-z0-9_-]{1,120})\/(\d+)$/.exec(action??'');
    if(question&&req.method==='POST'){const input=await readBody(req);if(Object.keys(input).some(key=>!['requestId','text'].includes(key))||typeof input.requestId!=='string'||typeof input.text!=='string')throw new RoomError(400,'Provide the original question request ID and information answer.');return send(200,await runtime.answerRoomQuestion(id!,question[1]!,question[2]!,input.requestId,input.text));}
    if(action==='routines'&&req.method==='GET')return send(200,await teamRoutines(runtime,workspace,id!));
    if(action==='routines'&&req.method==='POST')return send(201,await saveTeamRoutine(runtime,workspace,id!,await readBody(req)));
    const routineRequest=/^routine-requests\/([A-Za-z0-9_-]{1,100})$/.exec(action??'');
    if(routineRequest&&req.method==='GET')return send(200,{routine:(await teamRoutines(runtime,workspace,id!)).find(rule=>rule.id===teamRoutineRequestId(workspace,id!,routineRequest[1]!))??null});
    const retireCreation=/^routine-requests\/([A-Za-z0-9_-]{1,100})\/retire$/.exec(action??'');
    if(retireCreation&&req.method==='POST'){if(Object.keys(await readBody(req)).length)throw new RoomError(400,'Retiring an original request takes no replacement settings.');return send(200,await runtime.routines.retireOperation(teamRoutineRequestId(workspace,id!,retireCreation[1]!),retireCreation[1]!,true));}
    const routineOperation=/^routines\/([A-Za-z0-9_-]{1,120})\/operations\/([A-Za-z0-9_-]{1,100})$/.exec(action??'');
    if(routineOperation&&req.method==='GET'){await teamRoutine(runtime,workspace,id!,routineOperation[1]!);return send(200,{operation:await runtime.routines.updateOperation(routineOperation[1]!,routineOperation[2]!)??null});}
    const retireUpdate=/^routines\/([A-Za-z0-9_-]{1,120})\/operations\/([A-Za-z0-9_-]{1,100})\/retire$/.exec(action??'');
    if(retireUpdate&&req.method==='POST'){if(Object.keys(await readBody(req)).length)throw new RoomError(400,'Retiring an original request takes no replacement settings.');await teamRoutine(runtime,workspace,id!,retireUpdate[1]!);return send(200,await runtime.routines.retireOperation(retireUpdate[1]!,retireUpdate[2]!));}
    const routine=/^routines\/([A-Za-z0-9_-]{1,120})(?:\/(pause|resume|cancel|run))?$/.exec(action??'');
    if(routine) {
      const routineId=routine[1]!,control=routine[2];
      if(!control&&req.method==='GET')return send(200,{routine:await teamRoutine(runtime,workspace,id!,routineId),history:await runtime.routines.history(routineId,true),watchSource:await runtime.routines.watchSource(routineId),messageSource:await runtime.routines.messageSource(routineId)});
      if(!control&&req.method==='PATCH')return send(200,await saveTeamRoutine(runtime,workspace,id!,await readBody(req),routineId));
      if(control&&req.method==='POST')return send(200,await controlTeamRoutine(runtime,workspace,id!,routineId,control,await readBody(req)));
    }
    if(action==='workflows'&&req.method==='POST') {
      const input=await readBody(req),saved=await runtime.saveBrowserRoomWorkflow(workspace,id!,input);
      return send(input.revision===0?201:200,saved);
    }
    const definition=/^workflows\/([a-z][a-z0-9-]{0,47})$/.exec(action??'');
    if(definition&&req.method==='GET')return send(200,await runtime.browserRoomWorkflow(workspace,id!,definition[1]!));
    const attachment=/^attachments\/(\d+)\/(\d+)$/.exec(action??'');
    if(attachment&&req.method==='GET') {
      const {file,data}=await runtime.readRoomAttachment(id!,Number(attachment[1]),Number(attachment[2]));
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.name),
        'Content-Length':data.byteLength,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(data);return true;
    }
    const workflow=/^workflow-approvals\/([A-Za-z0-9_-]{1,120})\/(approval-\d+)$/.exec(action??'');
    if(workflow&&req.method==='POST') {
      const input=await readBody(req);
      if(Object.keys(input).some(key=>!['decision','digest','notes'].includes(key))||!['approve','reject'].includes(input.decision as string)||typeof input.digest!=='string'||input.notes!==undefined&&typeof input.notes!=='string')throw new RoomError(400,'Provide the original displayed workflow decision.');
      return send(200,await runtime.decideRoomWorkflow(id!,workflow[1]!,workflow[2]!,input.decision as 'approve'|'reject',input.digest,input.notes as string|undefined));
    }
    const approval=/^actions\/(\d+)$/.exec(action??'');
    if(approval&&req.method==='POST') {
      const input=await readBody(req);
      if(Object.keys(input).some(key=>!['decision','digest'].includes(key))||!['allow','deny'].includes(input.decision as string)||typeof input.digest!=='string')throw new RoomError(400,'Provide the original displayed action decision.');
      return send(200,await runtime.decideApproval(id!,approval[1]!,input.decision as 'allow'|'deny',input.digest));
    }
    const browser=/^browser-requests\/([A-Za-z0-9_-]{1,120})\/(\d+)$/.exec(action??'');
    if(browser&&req.method==='POST') {
      const input=await readBody(req);
      if(Object.keys(input).some(key=>key!=='action')||!['takeover','continue','decline'].includes(input.action as string))throw new RoomError(400,'Choose the original protected browser action.');
      await runtime.roomBrowserSignIn(id!,browser[1]!,browser[2]!,input.action as 'takeover'|'continue'|'decline');return send(200,{ok:true});
    }
    return send(404,{error:'未找到团队操作。'});
  }
  return {link,handle};
}
