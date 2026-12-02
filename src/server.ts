import { createServer, type IncomingMessage } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { isAbsolute,join,resolve } from "node:path";
import lockfile from "proper-lockfile";
import { browserProfilePattern, thinkingLevel, type Config } from "./config.js";
import { ComputerBridge } from "./computer.js";
import { attachWindowsDesktopHold } from './windows-desktop-hold.js';
import { CloudComputers,CloudComputerError } from './cloud-computers.js';
import { createCloudComputerAccess } from './cloud-computers-access.js';
import { createCloudDesktopViewer } from './cloud-desktop-viewer.js';
import { SharedCloudDesktops,cloudDesktopGrantSchema } from './shared-cloud-desktops.js';
import { SharedCloudManagement,cloudManagementGrantSchema } from './shared-cloud-management.js';
import { SharedSystemDesktops,systemDesktopGrantSchema } from './shared-system-desktops.js';
import { DesktopOwnershipRecovery } from './desktop-ownership-recovery.js';
import { VERSION } from "./version.js";
import { LocalRuntime, type RuntimeOptions,type ComputerRuntime } from "./runtime.js";
import { AssistantError,assistantProject,assistantDirectoryScope, type AssistantRef, type AssistantCollaboratorRef } from './assistants.js';
import { AssistantPeerError } from './assistant-peer-state.js';
import { RoomError } from './assistant-rooms.js';
import { WorkItemError } from './work-items.js';
import { workflowEditorGrantSchema } from './native-workflow-editors.js';
import { nativeConnectionGrantSchema } from './native-connections.js';
import { persistentCloudModels } from "./models.js";
import { createModelLoginAccess } from "./model-login.js";
import { createDailyBudgetAccess } from "./daily-budget-access.js";
import { createTeachingAccess } from "./teaching-access.js";
import { errorText } from "./util.js";
import { taskView } from "./task-view.js";
import { MemoryMutationError } from "./user-memory.js";
import { createRemoteHandler,quarantineLegacyRemoteTasks } from './remote.js';
import { RemoteDevices } from './remote-devices.js';
import { artifactTarget, openLocalPath } from './artifacts.js';
import { createChartPreviews } from './chart-preview.js';
import { createPagePreviews } from './page-preview.js';
import type { SkillSelection } from './skills.js';
import type { McpDefinition } from './mcp-tools.js';
import type { RoutineInput } from './routines.js';
import { watchGithubIssues } from "./github-routine-events.js";
import { githubWebhook } from './github-webhook.js';
import { eventWebhook } from './event-webhook.js';
import { composioWebhook } from './composio-webhook.js';
import { gmailWatchWebhook } from './gmail-watch-webhook.js';
import { createGmailWatchAccess } from './gmail-watch-access.js';
import { calendarWatchWebhook } from './calendar-watch-webhook.js';
import { createCalendarWatchAccess } from './calendar-watch-access.js';
import { createWorkboardAccess } from './workboard-access.js';
import { createWorkbenchAccess } from './workbench-access.js';
import { createProjectModelAccess } from './project-model-access.js';
import { createProjectMcpAccess } from './project-mcp-access.js';
import { createProjectAssistantsAccess } from './project-assistants-access.js';
import { createAssistantTeamsAccess } from './assistant-teams-access.js';
import { createWorkspaceSnapshotAccess } from './workspace-snapshot-access.js';
import { createMcpConnectionsAccess } from './mcp-connections-access.js';
import { runMcpConnectionAction, type McpConnectionAction } from './mcp-connection-actions.js';
import { TemplateLibrary } from './template-library.js';
import { RemoteTemplateCatalog } from './remote-template-catalog.js';
import { TemplateInstallRequests, type TemplateRequestAccess } from './template-install-requests.js';
import { TemplateVersions } from './template-versions.js';
import { createComputerWorkAccess } from './computer-work-access.js';
import { NativeComputerLinks, NativeComputerLinkError } from './native-computer-links.js';
import { RemoteComputerError } from './remote-computer-work.js';
import { createTemplateInstallAccess } from './template-install-access.js';
import { ShareError } from './ports/openmaus-share/folder-disk.js';
import { Organizations, OrganizationError } from './organizations.js';
import { createOrganizationAccess } from './organization-access.js';
import { createSubscriptionAccess } from './subscription-access.js';
import { BrowserLoginError } from './browser-logins.js';
import { createBrowserLoginAccess } from './browser-logins-access.js';
import { SavedPages, SavedPageError,ownerPageActor } from './saved-pages.js';
import { createSavedPagesAccess } from './saved-pages-access.js';
import { savedPagePreview } from './saved-page-preview.js';
import { startPageRevision,readPageRevision,publishPageRevision } from './page-revisions.js';
import { pageShareTokenFromSlug } from './ports/saved-page-contracts.js';
import { throttleKey, windowCounter } from './ports/page-share-window-counter.js';
import { createVoiceCallAccess } from './voice-call-access.js';
import { NativeMobile } from './native-mobile.js';

async function body(request: IncomingMessage,limit=65_536): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > limit) throw new Error("Request body exceeds its allowed size");
    chunks.push(Buffer.from(chunk));
  }
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Expected a JSON object");
  return parsed as Record<string, unknown>;
}

export async function serve(config: Config, options?: RuntimeOptions) {
  await mkdir(config.dataDir, { recursive: true, mode: 0o700 });
  const release = await lockfile.lock(config.dataDir, { stale: 5000, update: 1000, retries: { retries: 6, minTimeout: 1000, maxTimeout: 1000 } });
  const computer = new ComputerBridge();
  const browserProfiles = new Map<string, ComputerBridge>();
  const runtimeProfiles=new Map<string,ComputerRuntime>(config.browserProfiles?[]:options?.browserProfiles??[]);
  const closeComputers = () => Promise.all([computer.close(), ...[...browserProfiles.values()].map(profile => profile.close())]);
  const desktopOwnershipRecovery=new DesktopOwnershipRecovery({isConnected:session=>[computer,...browserProfiles.values()].some(bridge=>{const status=bridge.status(),ownership=status.localProcessOwnership;return ownership?.session===session&&ownership.state!=='released'||status.connected&&bridge.browserSession()===session;})});
  let runtime: LocalRuntime | undefined;
  const templates = new TemplateLibrary(config.dataDir);
  const organizations = new Organizations(config.dataDir, async (scope, id) => {
    if (!runtime) throw new OrganizationError(503, 'The local runtime is not ready.');
    if(scope==='shared-pages'){const page=await savedPages.resource(id);return {version:page.currentVersion,workspace:page.workspace};}
    if (scope === 'shared-templates') { await templates.read(id); return; }
    if (scope === 'shared-work-items') { const item=await runtime.workItems.get(id);return {workspace:item.workspace}; }
    const meta = await runtime.metadata(id);
    if (meta.remotePolicy || (scope === 'shared-rooms' ? !meta.room : !!meta.room)) throw new OrganizationError(400, 'Register an original local resource of the selected type.');
    return {workspace:meta.workspace};
  });
  const devices = new RemoteDevices(config.dataDir, organizations);
  const nativeMobile=new NativeMobile(config.dataDir,config.nativeMobile,config.remoteOrigin??`http://127.0.0.1:${config.port}`,config.port,devices);
  const nativeComputerLinks=new NativeComputerLinks(config.dataDir,config.remoteComputers??[],()=>nativeMobile.candidates(),{retireComputerIdentity:async(computerId,recoveryId)=>{if(!runtime)throw new NativeComputerLinkError(503,'The original work registry is not ready.','binding');return runtime.remoteComputerWork.retireComputerIdentity(computerId,recoveryId);}});
  const remoteTemplateCatalog=new RemoteTemplateCatalog(config.dataDir,config.remoteComputers??[],templates,{request:async(peer,path,value,signal)=>await nativeComputerLinks.request(peer,path,value,signal)??await options?.remoteComputerRequest?.(peer,path,value,signal),routeInfo:async peer=>await nativeComputerLinks.routeInfo(peer)??await options?.remoteComputerRouteInfo?.(peer)});
  const cloudComputers=new CloudComputers(config.dataDir,config.cloudComputers??[],{desktopChanged:(profile,bridge)=>{
    if(bridge){if(Object.hasOwn(config.browserProfiles??{},profile)||runtimeProfiles.has(profile)&&runtimeProfiles.get(profile)!==browserProfiles.get(profile))throw new CloudComputerError(409,'The original cloud desktop profile name is already owned by another driver.');browserProfiles.set(profile,bridge);runtimeProfiles.set(profile,bridge);}
    else{const original=browserProfiles.get(profile);if(original&&runtimeProfiles.get(profile)===original)runtimeProfiles.delete(profile);browserProfiles.delete(profile);}
  }});
  const cloudViewerControl=async(profile:string,driver:string,action:'takeover'|'return',controlOwner?:string)=>{if(!runtime)throw new CloudComputerError(503,'The original runtime is not ready.');return runtime.computerControl(action,profile,driver,controlOwner);};
  const cloudDesktopViewer=createCloudDesktopViewer(cloudComputers,`http://127.0.0.1:${config.port}`,body,cloudViewerControl);
  const pairedCloudViewer=config.remoteOrigin?.startsWith('https://')?createCloudDesktopViewer(cloudComputers,config.remoteOrigin,body,cloudViewerControl,'/remote/cloud-desktop/viewer'):undefined;
  const sharedCloudDesktops=pairedCloudViewer?new SharedCloudDesktops(cloudComputers,pairedCloudViewer,devices,()=>ready):undefined;
  const sharedCloudManagement=new SharedCloudManagement(cloudComputers,devices,()=>ready);
  const systemDesktopSource=(profile:string|null)=>profile===null?computer:browserProfiles.get(profile);
  const sharedSystemDesktops=new SharedSystemDesktops(config.dataDir,devices,systemDesktopSource,async(profile,driver,action,viewId)=>{if(!runtime)throw new CloudComputerError(503,'The original runtime is not ready.');return runtime.computerControl(action,profile??undefined,driver,viewId);},()=>ready,proof=>nativeMobile.signDesktopHostProof(proof));
  const cloudComputerBrowser=createCloudComputerAccess(cloudComputers,`http://127.0.0.1:${config.port}`,body,cloudViewerControl,cloudDesktopViewer);
  let remote: ReturnType<typeof createRemoteHandler>;
  let workboard: ReturnType<typeof createWorkboardAccess>;
  let workbench: ReturnType<typeof createWorkbenchAccess>;
  let projectModels: ReturnType<typeof createProjectModelAccess>;
  let projectMcp: ReturnType<typeof createProjectMcpAccess>;
  let projectAssistants: ReturnType<typeof createProjectAssistantsAccess>;
  let assistantTeams:ReturnType<typeof createAssistantTeamsAccess>;
  let snapshotsBrowser: ReturnType<typeof createWorkspaceSnapshotAccess>;
  let mcpConnections: ReturnType<typeof createMcpConnectionsAccess>;
  let voiceCalls:ReturnType<typeof createVoiceCallAccess>;
  let pagesBrowser:ReturnType<typeof createSavedPagesAccess>;
  let templateRequests: TemplateInstallRequests;
  let templateVersions: TemplateVersions;
  let templateBrowser: ReturnType<typeof createTemplateInstallAccess>;
  let computerWorkBrowser: ReturnType<typeof createComputerWorkAccess>;
  let organizationBrowser: ReturnType<typeof createOrganizationAccess>;
  let subscriptionBrowser: ReturnType<typeof createSubscriptionAccess>;
  let gmailWatchBrowser:ReturnType<typeof createGmailWatchAccess>;
  let calendarWatchBrowser:ReturnType<typeof createCalendarWatchAccess>;
  let browserLoginBrowser:ReturnType<typeof createBrowserLoginAccess>;
  let modelLogins: ReturnType<typeof createModelLoginAccess>;
  let dailyBudgetBrowser: ReturnType<typeof createDailyBudgetAccess>;
  let teachingBrowser: ReturnType<typeof createTeachingAccess>;
  let pushRun: Promise<void> | undefined;
  let pushTimer: NodeJS.Timeout | undefined;
  const githubAbort = new AbortController();
  let githubRun: Promise<void> | undefined;
  let token: string;
  const tokenFile = join(config.dataDir, "token");
  try { token = (await readFile(tokenFile, "utf8")).trim(); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") { await release(); throw error; }
    token = randomBytes(32).toString("hex");
    await writeFile(tokenFile, token + "\n", { mode: 0o600 });
  }
  if (!/^[a-f0-9]{64}$/.test(token)) { await release(); throw new Error("Invalid daemon token file"); }
  let ready = false;
  const chartPreviews = createChartPreviews(`http://127.0.0.1:${config.port}`);
  const pagePreviews=createPagePreviews(`http://127.0.0.1:${config.port}`,{embedded:true});
  const savedPages=new SavedPages(config.dataDir,id=>{if(!runtime)throw new SavedPageError(503,'The local runtime is not ready.');return runtime.status(id);},token);
  const sharedPageReads=windowCounter(60_000);
  const server = createServer(async (req, res) => {
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(data));
    };
    try {
      if (!ready || !runtime) return send(503, { error: "Runtime is starting" });
      const url = new URL(req.url ?? "/", `http://127.0.0.1:${config.port}`);
      if(await nativeMobile.handle(req,res,url,body))return;
      if(pairedCloudViewer&&await pairedCloudViewer.handle(req,res,url))return;
      if (chartPreviews.handle(req, res, url)) return;
      if(await pagePreviews.handle(req,res,url))return;
      const sharedPage=/^\/p\/([A-Za-z0-9_-]{43,104})$/.exec(url.pathname);
      if(sharedPage){
        if(req.method!=='GET'||req.headers.host!==new URL(`http://127.0.0.1:${config.port}`).host)return send(404,{error:'Shared page unavailable.'});
        if(sharedPageReads(throttleKey(req.socket.remoteAddress))>120){res.setHeader('Retry-After','60');return send(429,{error:'Too many page requests.'});}
        const shareToken=pageShareTokenFromSlug(sharedPage[1]!);if(!shareToken)return send(404,{error:'Shared page unavailable.'});
        let source:Awaited<ReturnType<SavedPages['shared']>>;
        try{source=await savedPages.shared(shareToken);}catch{return send(404,{error:'Shared page unavailable.'});}
        const preview=await savedPagePreview(savedPages,pagePreviews,source.id,{kind:'link',token:shareToken},undefined,source.version);
        res.writeHead(302,{'Location':preview.url,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'});res.end();return;
      }
      if (url.pathname === "/health" && req.method === "GET") return send(200, { status: "ok", version: VERSION, capabilities: ["ordinary-chat", "desktop-workbench", "workbench-approvals", "workbench-queue", "workbench-queue-edit", "workbench-work-stop", "work-memory-view",'assistant-settings','project-model-page','project-mcp-page','mcp-connections-page','workspace-snapshot-page','named-assistants','project-assistants-page','assistant-teams-page','assistant-memory','assistant-collaboration','assistant-directory','assistant-directory-refresh','assistant-channel-binding','assistant-rooms','voice-notes','chart-preview','page-preview','local-threads','thread-reports','thread-models','thinking-levels','task-handoff','remote-web','routines','routine-assistants','browser-profiles','member-browser','room-browser','workflow-approvals','workflow-triggers','workflow-message-triggers','room-questions','room-work-stops','template-library','template-install','template-components','template-install-requests','template-versions','template-version-browser','organizations','organization-sharing','organization-browser','saved-browser-logins','app-event-subscriptions','app-event-subscriptions-browser','gmail-watches','calendar-watches','saved-pages','remote-computer-work','computer-delivery-outbox','computer-work-browser','native-computer-routing','native-client-management','http-computer','cloud-computers','cloud-desktop','cloud-desktop-work','cloud-desktop-viewer','cloud-desktop-recovery','realtime-voice','native-mobile','page-data','page-collaboration','saved-pages-browser'] });
      const composioHook=await composioWebhook(req,url.pathname,config.appEventComposio,runtime.appEventSubscriptions);
      if(composioHook)return send(composioHook.status,composioHook.data);
      const gmailHook=await gmailWatchWebhook(req,url.pathname,config.gmailWatches??[],runtime.gmailWatches);
      if(gmailHook)return send(gmailHook.status,gmailHook.data);
      const calendarHook=await calendarWatchWebhook(req,url.pathname,config.calendarWatches??[],runtime.calendarWatches);
      if(calendarHook)return send(calendarHook.status,calendarHook.data);
      const eventHook=await eventWebhook(req,url.pathname,config.eventWebhooks??[],runtime.routines);
      if(eventHook)return send(eventHook.status,eventHook.data);
      const hook = await githubWebhook(req, url.pathname, config.githubWebhooks ?? [], runtime.routines);
      if (hook) return send(hook.status, hook.data);
      if (modelLogins && await modelLogins.handle(req, res, url)) return;
      if (dailyBudgetBrowser && await dailyBudgetBrowser.handle(req, res, url)) return;
      if (teachingBrowser && await teachingBrowser.handle(req, res, url)) return;
      if (await remote(req,res)) return;
      if (await workbench.handle(req, res, url)) return;
      if (await workboard.handle(req, res, url)) return;
      if (await projectModels.handle(req, res, url)) return;
      if (await projectMcp.handle(req, res, url)) return;
      if (await snapshotsBrowser.handle(req, res, url)) return;
      if (await mcpConnections.handle(req, res, url)) return;
      if (await projectAssistants.handle(req, res, url)) return;
      if(await assistantTeams.handle(req,res,url))return;
      if(await voiceCalls.handle(req,res,url))return;
      if(await pagesBrowser.handle(req,res,url))return;
      if(await templateBrowser.handle(req,res,url))return;
      if(await computerWorkBrowser.handle(req,res,url))return;
      if(await cloudDesktopViewer.handle(req,res,url))return;
      if(await cloudComputerBrowser.handle(req,res,url))return;
      if(await organizationBrowser.handle(req,res,url))return;
      if(await subscriptionBrowser.handle(req,res,url))return;
      if(await gmailWatchBrowser.handle(req,res,url))return;
      if(await calendarWatchBrowser.handle(req,res,url))return;
      if(await browserLoginBrowser.handle(req,res,url))return;
      if (url.pathname === '/v1/settings/mcp/oauth/callback' && req.method === 'GET') {
        if (req.headers.host !== new URL(`http://127.0.0.1:${config.port}`).host) return send(403, { error: 'Use the local OAuth callback address.' });
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
        await runtime.mcp.finishLogin(url.searchParams.get('state') ?? '', url.searchParams.get('code') ?? '', url.searchParams.has('error'));
        return send(200, { message: 'MCP account authorized. Return to Kada, test this connection and enable its tools.' });
      }
      const supplied = Buffer.from(req.headers.authorization?.replace(/^Bearer /, "") ?? "");
      const expected = Buffer.from(token);
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return send(401, { error: "Unauthorized" });
      if (req.headers.origin && req.headers.origin !== `http://127.0.0.1:${config.port}`) return send(403, { error: "Cross-origin requests are not allowed" });
      if(url.pathname==='/v1/native-mobile'&&req.method==='GET')return send(200,await nativeMobile.status());
      if(url.pathname==='/v1/native-mobile/discovered'&&req.method==='GET')return send(200,nativeMobile.candidates());
      if(url.pathname==='/v1/native-mobile/offers'&&req.method==='POST')return send(200,await nativeMobile.offer(await body(req)));
      if(url.pathname==='/v1/native-mobile/clients'&&req.method==='GET')return send(200,await nativeMobile.roster());
      if(url.pathname==='/v1/native-mobile/clients/control'&&req.method==='POST')return send(200,await nativeMobile.clientControl(await body(req)));
      if(url.pathname==='/v1/native-mobile/clients/approve'&&req.method==='POST')return send(200,await nativeMobile.approveClient(await body(req)));
      if(url.pathname==='/v1/native-mobile/pairings/revoke'&&req.method==='POST')return send(200,await nativeMobile.revokePairing(await body(req)));
      if(url.pathname==='/v1/computers/roster'&&req.method==='GET')return send(200,{routes:await nativeComputerLinks.roster(),local:await nativeMobile.roster(),discovery:nativeMobile.candidates()});
      const voiceCallLink=/^\/v1\/tasks\/([a-f0-9-]{36})\/voice-call-link$/.exec(url.pathname);
      if(voiceCallLink&&req.method==='POST')return send(200,await voiceCalls.link(voiceCallLink[1]!));
      if(url.pathname==='/v1/computers'&&req.method==='GET')return send(200,await runtime.remoteComputerWork.catalog());
      if(url.pathname==='/v1/cloud-computers/browser-link'&&req.method==='POST')return send(200,await cloudComputerBrowser.link((await body(req)).workspace));
      if(url.pathname==='/v1/cloud-computers'&&req.method==='GET'){const state=await cloudComputers.state(url.searchParams.get('workspace')??'');return send(200,{...state,viewers:cloudDesktopViewer.state(state.workspace)});}
      const cloudAction=/^\/v1\/cloud-computers\/(preview|apply)$/.exec(url.pathname);
      if(cloudAction&&req.method==='POST'){const {workspace,...input}=await body(req);if(typeof workspace!=='string')throw new CloudComputerError(400,'Choose the original project.');return send(200,cloudAction[1]==='preview'?await cloudComputers.preview(workspace,input):await cloudComputers.apply(workspace,input));}
      const cloudResume=/^\/v1\/cloud-computers\/operations\/([a-f0-9]{64})\/resume$/.exec(url.pathname);
      if(cloudResume&&req.method==='POST')return send(200,await cloudComputers.resume(url.searchParams.get('workspace')??'',cloudResume[1]!));
      const cloudRefresh=/^\/v1\/cloud-computers\/providers\/([a-z][a-z0-9_-]{0,31})\/refresh$/.exec(url.pathname);
      if(cloudRefresh&&req.method==='POST')return send(200,await cloudComputers.refresh(url.searchParams.get('workspace')??'',cloudRefresh[1]!));
      const cloudDesktop=/^\/v1\/cloud-computers\/providers\/([a-z][a-z0-9_-]{0,31})\/desktop$/.exec(url.pathname);
      if(cloudDesktop&&req.method==='POST')return send(200,await cloudComputers.desktop(url.searchParams.get('workspace')??'',cloudDesktop[1]!,await body(req)));
      const cloudWork=/^\/v1\/cloud-computers\/work\/([a-f0-9]{64})\/status$/.exec(url.pathname);
      if(cloudWork&&req.method==='POST')return send(200,await cloudComputers.workStatus(url.searchParams.get('workspace')??'',cloudWork[1]!));
      const cloudViewer=/^\/v1\/cloud-computers\/providers\/([a-z][a-z0-9_-]{0,31})\/viewer-link$/.exec(url.pathname);
      if(cloudViewer&&req.method==='POST')return send(200,await cloudDesktopViewer.open(url.searchParams.get('workspace')??'',cloudViewer[1]!,await body(req),()=>ready));
      const cloudInventory=/^\/v1\/cloud-computers\/providers\/([a-z][a-z0-9_-]{0,31})\/inventory$/.exec(url.pathname);
      if(cloudInventory&&req.method==='GET')return send(200,await cloudComputers.inventory(url.searchParams.get('workspace')??'',cloudInventory[1]!));
      const cloudRecoveryRoute=/^\/v1\/cloud-computers\/recovery\/(preview|apply)$/.exec(url.pathname);
      if(cloudRecoveryRoute&&req.method==='POST'){const {workspace,...input}=await body(req);if(typeof workspace!=='string')throw new CloudComputerError(400,'Choose the original recovery project.');return send(200,cloudRecoveryRoute[1]==='preview'?await cloudComputers.recoveryPreview(workspace,input):await cloudComputers.recoveryApply(workspace,input));}
      const recoverCloud=/^\/v1\/cloud-computers\/recoveries\/([a-f0-9]{64})\/(resume|stop)$/.exec(url.pathname);
      if(recoverCloud&&req.method==='POST')return send(200,recoverCloud[2]==='resume'?await cloudComputers.recoveryResume(url.searchParams.get('workspace')??'',recoverCloud[1]!):await cloudComputers.recoveryStop(url.searchParams.get('workspace')??'',recoverCloud[1]!));
      if(url.pathname==='/v1/computers/native-links'&&req.method==='GET')return send(200,await nativeComputerLinks.list());
      if(url.pathname==='/v1/computer-recoveries'&&req.method==='GET')return send(200,await nativeComputerLinks.recoveries());
      const prepareNativeRecovery=/^\/v1\/computer-links\/([a-f0-9]{64})\/recoveries$/.exec(url.pathname);if(prepareNativeRecovery&&req.method==='POST')return send(200,await nativeComputerLinks.prepareRecovery(prepareNativeRecovery[1]!,await body(req)));
      const applyNativeRecovery=/^\/v1\/computer-recoveries\/([a-f0-9]{64})\/(apply|stop)$/.exec(url.pathname);if(applyNativeRecovery&&req.method==='POST')return send(200,applyNativeRecovery[2]==='apply'?await nativeComputerLinks.applyRecovery(applyNativeRecovery[1]!):await nativeComputerLinks.stopRecovery(applyNativeRecovery[1]!));
      const prepareNativeKey=/^\/v1\/computer-links\/([a-f0-9]{64})\/key-changes$/.exec(url.pathname);if(prepareNativeKey&&req.method==='POST')return send(200,await nativeComputerLinks.prepareKeyChange(prepareNativeKey[1]!,await body(req)));
      const changeNativeKey=/^\/v1\/computer-key-changes\/([a-f0-9]{64})\/(apply|stop)$/.exec(url.pathname);if(changeNativeKey&&req.method==='POST')return send(200,changeNativeKey[2]==='apply'?await nativeComputerLinks.applyKeyChange(changeNativeKey[1]!):await nativeComputerLinks.stopKeyChange(changeNativeKey[1]!));
      const nativeComputerEnroll=/^\/v1\/computers\/([a-f0-9]{64})\/native-enroll$/.exec(url.pathname);
      if(nativeComputerEnroll&&req.method==='POST')return send(200,await nativeComputerLinks.enroll(nativeComputerEnroll[1]!,await body(req)));
      const nativeComputerControl=/^\/v1\/computer-links\/([a-f0-9]{64})\/control$/.exec(url.pathname);
      if(nativeComputerControl&&req.method==='POST')return send(200,await nativeComputerLinks.control(nativeComputerControl[1]!,await body(req)));
      if(url.pathname==='/v1/computers/browser-link'&&req.method==='POST')return send(200,await computerWorkBrowser.link((await body(req)).workspace));
      const selectedComputer=/^\/v1\/computers\/([a-f0-9]{64})$/.exec(url.pathname);
      if(selectedComputer&&req.method==='GET')return send(200,await runtime.remoteComputerWork.describe(selectedComputer[1]!));
      if(url.pathname==='/v1/computer-work'){
        const workspace=url.searchParams.get('workspace')??'';
        if(req.method==='GET')return send(200,await runtime.remoteComputerWork.list(workspace,undefined,true));
        if(req.method==='POST')return send(200,await runtime.remoteComputerWork.dispatch(await body(req),{workspace}));
        return send(405,{error:'Method not allowed'});
      }
      const computerWork=/^\/v1\/computer-work\/([a-f0-9]{64})(?:\/(collect|delivery))?$/.exec(url.pathname);
      if(computerWork){
        const workspace=url.searchParams.get('workspace')??'';
        const scope=await runtime.remoteComputerWork.scopeForOwner(computerWork[1]!,workspace);
        if(req.method==='GET'&&!computerWork[2])return send(200,await runtime.remoteComputerWork.refresh(computerWork[1]!,workspace,scope.sourceTaskId));
        if(req.method==='POST'&&computerWork[2]==='delivery')return send(200,await runtime.remoteComputerWork.deliveryControl(computerWork[1]!,workspace,await body(req),scope.sourceTaskId));
        if(req.method==='POST'&&computerWork[2]==='collect')return send(200,await runtime.remoteComputerWork.collect(computerWork[1]!,workspace,await body(req),scope.sourceTaskId));
        return send(405,{error:'Method not allowed'});
      }
      if(url.pathname==='/v1/pages/browser-link'&&req.method==='POST')return send(200,await pagesBrowser.link((await body(req)).workspace));
      if(url.pathname==='/v1/pages'){
        if(req.method==='GET')return send(200,await savedPages.list(url.searchParams.get('workspace')??''));
        if(req.method==='POST')return send(200,await savedPages.save(await body(req)));
        return send(405,{error:'Method not allowed'});
      }
      const pageRevision=/^\/v1\/pages\/([a-f0-9-]{36})\/revisions(?:\/([a-f0-9]{64})(?:\/(publish|preview))?)?$/.exec(url.pathname);
      if(pageRevision){
        const [,id,revisionId,action]=pageRevision,workspace=url.searchParams.get('workspace')??'';
        if(req.method==='GET')return send(200,revisionId?await readPageRevision(savedPages,runtime,workspace,id!,revisionId):await savedPages.revisionRequests(workspace,id!));
        if(req.method==='POST'&&!revisionId)return send(200,await startPageRevision(savedPages,runtime,workspace,id!,await body(req)));
        if(req.method==='POST'&&revisionId&&action==='publish')return send(200,await publishPageRevision(savedPages,runtime,workspace,id!,revisionId,await body(req)));
        if(req.method==='POST'&&revisionId&&action==='preview'){
          const row=await readPageRevision(savedPages,runtime,workspace,id!,revisionId);if(row.status!=='ready'||!row.output)throw new SavedPageError(409,'The original verified draft is not ready.');
          return send(200,await pagePreviews.issue(await runtime.status(row.taskId),row.output.index,row.output.deliveryId));
        }
        return send(405,{error:'Method not allowed.'});
      }
      const savedPage=/^\/v1\/pages\/([a-f0-9-]{36})(?:\/(source|preview|link|changes|comments|data|collaboration)(?:\/([a-f0-9]{64}))?)?$/.exec(url.pathname);
      if(savedPage){
        const [,id,action]=savedPage,workspace=url.searchParams.get('workspace')??'';
        if(req.method==='GET'&&!action)return send(200,await savedPages.inspect(workspace,id!));
        if(req.method==='GET'&&action==='collaboration')return send(200,await savedPages.collaboration(id!,ownerPageActor,workspace));
        if(req.method==='GET'&&action==='source')return send(200,await savedPages.read(workspace,id!,url.searchParams.has('version')?Number(url.searchParams.get('version')):undefined));
        if(req.method==='POST'&&action==='changes')return send(200,await savedPages.change(workspace,id!,await body(req)));
        if(action==='comments'){
          if(req.method==='GET'&&!savedPage[3])return send(200,await savedPages.comments(id!,ownerPageActor,workspace));
          if(req.method==='POST')return send(200,savedPage[3]?await savedPages.resolveComment(id!,savedPage[3],ownerPageActor,await body(req),workspace):await savedPages.comment(id!,ownerPageActor,await body(req),workspace));
        }
        if(action==='data'){
          const page=await savedPages.view(id!,ownerPageActor,workspace),binding=await savedPages.dataBinding(id!,ownerPageActor,page.currentVersion,workspace);if(!binding)throw new SavedPageError(409,'Enable data for this page first.');
          if(req.method==='GET')return send(200,{...await savedPages.readData(id!,page.currentVersion,binding.generation,ownerPageActor,workspace),version:page.currentVersion,generation:binding.generation});
          if(req.method==='POST'){const {version,generation,...data}=await body(req,820000);if(version!==page.currentVersion||generation!==binding.generation)throw new SavedPageError(409,'The page version or data scope changed.');return send(200,await savedPages.writeData(id!,page.currentVersion,binding.generation,ownerPageActor,data,workspace));}
        }
        if(req.method==='POST'&&action==='link'){
          const input=await body(req);if(Object.keys(input).some(key=>key!=='revision')||!Number.isSafeInteger(input.revision))throw new SavedPageError(400,'Provide the displayed page revision.');
          return send(200,await savedPages.link(workspace,id!,Number(input.revision),`http://127.0.0.1:${config.port}`));
        }
        if(req.method==='POST'&&action==='preview'){
          const input=await body(req);if(Object.keys(input).some(key=>key!=='version')||input.version!==undefined&&!Number.isSafeInteger(input.version))throw new SavedPageError(400,'Choose an original saved version.');
          return send(200,await savedPagePreview(savedPages,pagePreviews,id!,ownerPageActor,workspace,input.version as number|undefined));
        }
        return send(405,{error:'Method not allowed'});
      }
      if (url.pathname === '/v1/app-event-subscriptions') {
        if (req.method === 'GET') return send(200, await runtime.appEventSubscriptions.list());
        if (req.method === 'POST') return send(200, await runtime.appEventSubscriptions.save(await body(req).catch(() => { throw new Error('Invalid app-event subscription settings.'); })));
      }
      if(url.pathname==='/v1/gmail-watches'){
        if(req.method==='GET'){const workspace=url.searchParams.get('workspace');if(!workspace)throw new Error('Choose the original Gmail watch project.');return send(200,await runtime.gmailWatches.list(workspace));}
        if(req.method==='POST'){const {workspace,...input}=await body(req);if(typeof workspace!=='string')throw new Error('Choose the original Gmail watch project.');return send(200,await runtime.gmailWatches.save(workspace,input));}
      }
      if(url.pathname==='/v1/gmail-watches/browser'&&req.method==='POST')return send(200,await gmailWatchBrowser.link((await body(req)).workspace));
      if(url.pathname==='/v1/calendar-watches'){
        if(req.method==='GET'){const workspace=url.searchParams.get('workspace');if(!workspace)throw new Error('Choose the original calendar watch project.');return send(200,await runtime.calendarWatches.list(workspace));}
        if(req.method==='POST'){const {workspace,...input}=await body(req);if(typeof workspace!=='string')throw new Error('Choose the original calendar watch project.');return send(200,await runtime.calendarWatches.save(workspace,input));}
      }
      if(url.pathname==='/v1/calendar-watches/browser'&&req.method==='POST')return send(200,await calendarWatchBrowser.link((await body(req)).workspace));
      const calendarWatchOperation=/^\/v1\/calendar-watch-operations\/([A-Za-z0-9_-]{1,120})$/.exec(url.pathname);
      if(calendarWatchOperation&&req.method==='GET'){const workspace=url.searchParams.get('workspace');if(!workspace)throw new Error('Choose the original calendar watch project.');return send(200,await runtime.calendarWatches.operation(workspace,calendarWatchOperation[1]!));}
      const calendarWatch=/^\/v1\/calendar-watches\/([a-f0-9-]{36})\/(enabled|renew|stop)$/.exec(url.pathname);
      if(calendarWatch&&req.method==='POST'){const {workspace,...input}=await body(req);if(typeof workspace!=='string')throw new Error('Choose the original calendar watch project.');return send(200,calendarWatch[2]==='enabled'?await runtime.calendarWatches.setEnabled(workspace,calendarWatch[1]!,input):calendarWatch[2]==='renew'?await runtime.calendarWatches.renew(workspace,calendarWatch[1]!,input):await runtime.calendarWatches.stop(workspace,calendarWatch[1]!,input));}
      const gmailWatchOperation=/^\/v1\/gmail-watch-operations\/([A-Za-z0-9_-]{1,120})$/.exec(url.pathname);
      if(gmailWatchOperation&&req.method==='GET'){const workspace=url.searchParams.get('workspace');if(!workspace)throw new Error('Choose the original Gmail watch project.');return send(200,await runtime.gmailWatches.operation(workspace,gmailWatchOperation[1]!));}
      const gmailWatch=/^\/v1\/gmail-watches\/([a-f0-9-]{36})\/(enabled|renew|stop)$/.exec(url.pathname);
      if(gmailWatch&&req.method==='POST'){
        const {workspace,...input}=await body(req);if(typeof workspace!=='string')throw new Error('Choose the original Gmail watch project.');
        return send(200,await (gmailWatch[2]==='enabled'?runtime.gmailWatches.setEnabled(workspace,gmailWatch[1]!,input):gmailWatch[2]==='renew'?runtime.gmailWatches.renew(workspace,gmailWatch[1]!,input):runtime.gmailWatches.stop(workspace,gmailWatch[1]!,input)));
      }
      if (url.pathname === '/v1/app-event-subscriptions/browser-link' && req.method === 'POST') return send(200, await subscriptionBrowser.link((await body(req)).workspace));
      const subscriptionOperation = /^\/v1\/app-event-subscriptions\/operations\/([A-Za-z0-9_-]{1,120})$/.exec(url.pathname);
      if (subscriptionOperation && req.method === 'GET') return send(200, await runtime.appEventSubscriptions.operation(subscriptionOperation[1]));
      if (url.pathname === '/v1/app-event-subscriptions/catalog' && req.method === 'GET') return send(200, await runtime.appEventSubscriptions.catalog((url.searchParams.get('apps') ?? '').split(',')));
      if (url.pathname === '/v1/app-event-subscriptions/inventory' && req.method === 'GET') return send(200, await runtime.appEventSubscriptions.inventory());
      if (url.pathname === '/v1/app-event-subscriptions/sync' && req.method === 'POST') {
        if (Object.keys(await body(req)).length) throw new Error('Subscription synchronization takes no replacement settings.');
        await runtime.appEventSubscriptions.synchronize(); return send(200, await runtime.appEventSubscriptions.list());
      }
      const appSubscription = /^\/v1\/app-event-subscriptions\/([a-f0-9-]{36})(?:\/(adopt|enabled))?$/.exec(url.pathname);
      if (appSubscription) {
        if (req.method === 'GET' && !appSubscription[2]) return send(200, await runtime.appEventSubscriptions.inspect(appSubscription[1]!));
        if (req.method === 'DELETE' && !appSubscription[2]) return send(200, await runtime.appEventSubscriptions.remove(appSubscription[1]!, await body(req)));
        if (req.method === 'POST' && appSubscription[2] === 'adopt') return send(200, await runtime.appEventSubscriptions.adopt(appSubscription[1]!, await body(req)));
        if (req.method === 'POST' && appSubscription[2] === 'enabled') return send(200, await runtime.appEventSubscriptions.setEnabled(appSubscription[1]!, await body(req)));
        return send(405, { error: 'Method not allowed' });
      }
      if (url.pathname === '/v1/organizations/browser-link' && req.method === 'POST') return send(200, await organizationBrowser.link((await body(req)).workspace));
      const organizationOperation = /^\/v1\/organizations(?:\/([a-f0-9-]{36}))?\/operations\/([A-Za-z0-9_-]{1,100})$/.exec(url.pathname);
      if (organizationOperation && req.method === 'GET') return send(200, await organizations.operation(organizationOperation[1] ?? null, organizationOperation[2]));
      const organizationAccess = /^\/v1\/organizations\/([a-f0-9-]{36})\/access\/([A-Za-z0-9][A-Za-z0-9_-]{0,79})$/.exec(url.pathname);
      if (organizationAccess && req.method === 'GET') return send(200, await organizations.accessFor(organizationAccess[1]!, organizationAccess[2]!));
      if (url.pathname === '/v1/organizations') {
        if (req.method === 'GET') return send(200, await organizations.list());
        if (req.method === 'POST') return send(201, await organizations.create(await body(req)));
      }
      const organization = /^\/v1\/organizations\/([a-f0-9-]{36})(?:\/(changes))?$/.exec(url.pathname);
      if (organization) {
        if (req.method === 'GET' && !organization[2]) return send(200, await organizations.view(organization[1]!));
        if (req.method === 'POST' && organization[2] === 'changes') return send(200, await organizations.change(organization[1]!, await body(req)));
        return send(405, { error: 'Method not allowed' });
      }
      if (url.pathname === '/v1/templates' && req.method === 'GET') return send(200, await templates.list());
      if(url.pathname==='/v1/template-sources'&&req.method==='GET')return send(200,remoteTemplateCatalog.sources());
      const remoteCatalog=/^\/v1\/template-sources\/([a-f0-9]{64})\/catalog$/.exec(url.pathname);if(remoteCatalog&&req.method==='GET')return send(200,await remoteTemplateCatalog.catalog(remoteCatalog[1]!));
      if(url.pathname==='/v1/template-imports/preview'&&req.method==='POST'){const {workspace,...input}=await body(req);if(typeof workspace!=='string')throw new ShareError('Choose the original import project.');return send(200,await remoteTemplateCatalog.preview(input));}
      if(url.pathname==='/v1/template-imports'&&req.method==='POST'){const {workspace,...input}=await body(req);if(typeof workspace!=='string')throw new ShareError('Choose the original import project.');return send(200,await remoteTemplateCatalog.import(input,workspace));}
      const remoteImport=/^\/v1\/template-imports\/([A-Za-z0-9_-]{1,100})$/.exec(url.pathname);if(remoteImport&&req.method==='GET'){const workspace=url.searchParams.get('workspace');if(!workspace)throw new ShareError('Choose the original import project.');return send(200,await remoteTemplateCatalog.receipt(workspace,remoteImport[1]!));}
      if (url.pathname === '/v1/template-presets' && req.method === 'GET') return send(200, await templates.presets());
      if (url.pathname === '/v1/template-installs' && req.method === 'GET') return send(200, await templates.installation(url.searchParams.get('workspace'), url.searchParams.get('requestId')));
      if (url.pathname === '/v1/template-installations' && req.method === 'GET') { const workspace = url.searchParams.get('workspace'); if (!workspace) throw new ShareError('Choose the original project.'); return send(200, await templates.installed(workspace)); }
      if (url.pathname === '/v1/template-install-requests' && req.method === 'GET') {
        const workspace = url.searchParams.get('workspace'); if (!workspace) throw new ShareError('Choose the original project.');
        return send(200, await templateRequests.list(workspace));
      }
      if (url.pathname === '/v1/template-install-requests/link' && req.method === 'POST') {
        if (req.headers.host !== `127.0.0.1:${config.port}`) return send(403, { error: 'Use the local installation address.' });
        return send(200, await templateBrowser.link((await body(req)).workspace));
      }
      const templateVersion = /^\/v1\/template-versions\/([A-Za-z0-9_-]{1,100})(?:\/(preview|apply|cancel|additions)|\/operations\/([a-f0-9]{64}))?$/.exec(url.pathname);
      if (templateVersion) {
        const [, installation, action, operation] = templateVersion;
        if (req.method === 'GET' && !action) {
          const workspace = url.searchParams.get('workspace'); if (!workspace) throw new ShareError('Choose the original installation project.');
          return send(200, operation ? await templateVersions.operation(workspace, installation!, operation) : await templateVersions.history(workspace, installation!));
        }
        if (req.method === 'POST' && action) {
          const { workspace, ...value } = await body(req, 1_100_000); if (typeof workspace !== 'string') throw new ShareError('Choose the original installation project.');
          return send(200, action==='additions'?await templateVersions.additionOptions(workspace,installation!,value):action === 'preview' ? await templateVersions.preview(workspace, installation!, value)
            : action === 'apply' ? await templateVersions.apply(workspace, installation!, value) : await templateVersions.cancel(workspace, installation!, value));
        }
        return send(405, { error: 'Method not allowed' });
      }
      const templateRequest = /^\/v1\/template-install-requests\/([a-f0-9]{64})(?:\/(decision))?$/.exec(url.pathname);
      if (templateRequest) {
        if (req.method === 'GET' && !templateRequest[2]) {
          const workspace = url.searchParams.get('workspace'); if (!workspace) throw new ShareError('Choose the original project.');
          return send(200, await templateRequests.read(workspace, templateRequest[1]!));
        }
        if (req.method === 'POST' && templateRequest[2] === 'decision') {
          const { workspace, ...decision } = await body(req, 1_100_000);
          if (typeof workspace !== 'string') throw new ShareError('Choose the original installation project.');
          return send(200, await templateRequests.decide(workspace, templateRequest[1]!, decision));
        }
        return send(405, { error: 'Method not allowed' });
      }
      if (url.pathname === '/v1/templates/preview' && req.method === 'POST') {
        const input = await body(req);
        if (Object.keys(input).some(key => key !== 'folder')) throw new Error('Provide only the chosen source template folder.');
        return send(200, templates.preview(input.folder));
      }
      const template = /^\/v1\/templates\/([a-z0-9][a-z0-9-]{0,47})(?:\/(export|install))?$/.exec(url.pathname);
      if (template) {
        const slug = template[1]!;
        if (req.method === 'GET' && !template[2]) return send(200, await templates.read(slug));
        if (req.method === 'PUT' && !template[2]) return send(200, await templates.add(slug, await body(req)));
        if (req.method === 'DELETE' && !template[2]) return send(200, await templates.remove(slug, await body(req)));
        if (req.method === 'POST' && template[2] === 'export') return send(200, await templates.export(slug, await body(req)));
        if (req.method === 'POST' && template[2] === 'install') return send(200, await templates.install(slug, await body(req), runtime));
      }
      if (url.pathname === '/v1/workbench/link' && req.method === 'POST') {
        if (req.headers.host !== `127.0.0.1:${config.port}`) return send(403, { error: 'Use the local workbench address.' });
        return send(201, await workbench.link((await body(req)).workspace));
      }
      if (url.pathname === '/v1/computer/profiles' && req.method === 'GET') return send(200, runtime.computerProfiles());
      if(url.pathname==='/v1/computer/ownership/preview'&&req.method==='POST'){const input=await body(req);if(Object.keys(input).some(key=>key!=='session')||typeof input.session!=='string')throw new CloudComputerError(400,'Select the displayed original local desktop session.');return send(200,await desktopOwnershipRecovery.preview(input.session));}
      if(url.pathname==='/v1/computer/ownership/apply'&&req.method==='POST')return send(200,await desktopOwnershipRecovery.apply(await body(req) as Parameters<DesktopOwnershipRecovery['apply']>[0]));
      const computerProfile = url.searchParams.get('profile') ?? undefined;
      if (url.pathname === '/v1/computer' && req.method === 'GET') return send(200, runtime.computerStatus(computerProfile));
      if (['/v1/computer/takeover','/v1/computer/return'].includes(url.pathname) && req.method === 'POST') {
        return send(200, await runtime.computerControl(url.pathname.endsWith('/takeover') ? 'takeover' : 'return', computerProfile));
      }
      if (url.pathname === "/v1/environment" && req.method === "GET") return send(200, await runtime.localSetup());
      if (url.pathname === "/v1/environment/memory" && req.method === "GET") {
        return send(200, await runtime.localMemory(url.searchParams.get("workspace") ?? undefined, url.searchParams.get("assistant") ?? undefined));
      }
      if (url.pathname === "/v1/settings/memory/capture") {
        if (req.method === "GET") return send(200, await runtime.memoryCapture(url.searchParams.get("workspace") ?? ""));
        if (req.method === "PUT") {
          const { workspace, enabled } = await body(req);
          if (typeof workspace !== "string" || typeof enabled !== "boolean") throw new MemoryMutationError(400, "Provide a workspace path and a boolean enabled setting.");
          return send(200, await runtime.memoryCapture(workspace, enabled));
        }
      }
      if (url.pathname === "/v1/settings/memory/review") {
        if (req.method === "GET") return send(200, await runtime.memoryReview(url.searchParams.get("workspace") ?? ""));
        if (req.method === "PUT") {
          const { workspace, enabled } = await body(req);
          if (typeof workspace !== "string" || typeof enabled !== "boolean") throw new MemoryMutationError(400, "Provide a workspace path and a boolean enabled setting.");
          return send(200, await runtime.memoryReview(workspace, enabled));
        }
      }
      if (url.pathname === "/v1/environment/memory/candidates" && req.method === "GET") {
        return send(200, await runtime.memoryCandidates(url.searchParams.get("workspace") ?? "", undefined, undefined, url.searchParams.get("assistant") ?? undefined));
      }
      const candidate = /^\/v1\/environment\/memory\/candidates\/([a-f0-9]{24})\/(accept|reject)$/.exec(url.pathname);
      if (candidate && req.method === "POST") {
        return send(200, await runtime.memoryCandidates(url.searchParams.get("workspace") ?? "", candidate[1]!, candidate[2] as "accept" | "reject", url.searchParams.get("assistant") ?? undefined));
      }
      const memory = /^\/v1\/environment\/memory\/([^/]+)(?:\/(forget))?$/.exec(url.pathname);
      if (memory && ((!memory[2] && req.method === "PATCH") || (memory[2] === "forget" && req.method === "POST"))) {
        const input = await body(req);
        if (typeof input.expectedRevision !== "string" || typeof input.requestId !== "string" || (req.method === "PATCH" && typeof input.text !== "string")) throw new MemoryMutationError(400, "Supply expectedRevision, requestId and correction text.");
        return send(200, await runtime.changeMemory(decodeURIComponent(memory[1]!), { action: memory[2] === "forget" ? "forget" : "correct", expectedRevision: input.expectedRevision, requestId: input.requestId, ...(typeof input.text === "string" ? { text: input.text } : {}) }, url.searchParams.get("workspace") ?? undefined, url.searchParams.get("assistant") ?? undefined));
      }
      if (url.pathname === "/v1/environment/refresh" && req.method === "POST") return send(200, await runtime.localSetup(true));
      if (url.pathname === "/v1/settings/models/login-link" && req.method === "POST") {
        const input = await body(req);
        if (
          Object.keys(input).some(key => key !== "provider") ||
          input.provider !== undefined && typeof input.provider !== "string"
        ) {
          throw new Error("Choose only an original Pi provider.");
        }
        return send(200, modelLogins.create(input.provider as string | undefined));
      }
      if (url.pathname === "/v1/settings/daily-budget/link" && req.method === "POST") {
        return send(200, dailyBudgetBrowser.link());
      }
      if (url.pathname === "/v1/settings/daily-budget") {
        if (req.method === "GET") return send(200, await runtime.dailyBudget.state());
        if (req.method === "PUT") return send(200, await runtime.dailyBudget.save(await body(req)));
      }
      if (url.pathname === "/v1/teaching/link" && req.method === "POST") {
        const input = await body(req);
        if (typeof input.workspace !== "string" || Object.keys(input).some(key => key !== "workspace")) {
          throw new Error("Choose the original teaching project.");
        }
        return send(200, await teachingBrowser.link(input.workspace));
      }
      if (url.pathname === "/v1/brief") {
        const workspace = url.searchParams.get("workspace");
        if (!workspace) throw new Error("Choose the original project briefing.");
        const { Workspace } = await import("./workspace.js");
        const project = (await Workspace.open(workspace, { create: false })).root;
        if (req.method === "GET") return send(200, await runtime.dailyBrief.refresh(project, true));
        if (req.method === "PUT") return send(200, await runtime.dailyBrief.settings(project, await body(req)));
      }
      if (url.pathname === '/v1/settings/models/link' && req.method === 'POST') {
        const { workspace } = await body(req);
        if (typeof workspace !== 'string') return send(400, { error: 'Provide the project workspace.' });
        return send(201, await projectModels.link(workspace));
      }
      if (url.pathname === '/v1/settings/models') {
        const workspace = url.searchParams.get('workspace') ?? undefined;
        if (req.method === 'GET') return send(200, await runtime.providers.list(config.model, workspace));
        if (req.method === 'DELETE') {
          if (!workspace) throw new Error('Provide the current workspace.');
          await runtime.providers.clear(workspace);
          return send(200, { model: await runtime.providers.selected(config.model, workspace) });
        }
      }
      if (['/v1/settings/models/check','/v1/settings/models/select'].includes(url.pathname) && req.method === 'POST') {
        const input = await body(req);
        if (typeof input.provider !== 'string' || typeof input.modelId !== 'string') throw new Error('Provide provider and modelId.');
        const ref = {provider:input.provider,modelId:input.modelId};
        if (url.pathname.endsWith('/check')) return send(200, await runtime.providers.check(ref));
        if (input.workspace !== undefined && typeof input.workspace !== 'string') throw new Error('Provide a workspace path.');
        return send(200, await runtime.providers.select(ref, input.workspace));
      }
      if (url.pathname === '/v1/settings/skills' && req.method === 'GET') {
        const workspace = url.searchParams.get('workspace');
        if (!workspace) throw new Error('Provide the current workspace.');
        return send(200,await runtime.skillCatalog(workspace));
      }
      if (url.pathname === '/v1/settings/skills' && req.method === 'PATCH') {
        const input = await body(req);
        if (typeof input.workspace !== 'string' || typeof input.name !== 'string' || typeof input.enabled !== 'boolean') throw new Error('Provide workspace, name and enabled.');
        return send(200,await runtime.setSkillEnabled(input.workspace,input.name,input.enabled));
      }
      if (url.pathname === '/v1/settings/skills/rollback' && req.method === 'POST') {
        const input = await body(req);
        if (typeof input.name !== 'string' || typeof input.version !== 'string') throw new Error('Provide name and version.');
        return send(200,await runtime.rollbackSkill({name:input.name,version:input.version}));
      }
      if (url.pathname === '/v1/settings/skills/import' && req.method === 'POST') {
        const { workspace, path, version } = await body(req);
        if (typeof workspace !== 'string' || typeof path !== 'string' ||
          version !== undefined && (typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version))) {
          throw new Error('Provide a workspace, a Skill directory and the current version for an update.');
        }
        return send(200, await runtime.importSkill(workspace, path, version));
      }
      if (url.pathname === '/v1/settings/skills/publish' && req.method === 'POST') {
        const { workspace, path, version } = await body(req);
        if (typeof workspace !== 'string' || typeof path !== 'string' ||
          version !== undefined && (typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version))) {
          throw new Error('Provide a project workspace, Skill directory and the current published version for an update.');
        }
        return send(200, await runtime.publishSkill(workspace, path, version));
      }
      if (url.pathname === '/v1/settings/skills/export' && req.method === 'POST') {
        const { workspace, path, name, version } = await body(req);
        if (typeof workspace !== 'string' || typeof path !== 'string' || typeof name !== 'string' || typeof version !== 'string') {
          throw new Error('Provide workspace, destination, Skill name and version.');
        }
        return send(200, await runtime.exportSkill(workspace, { name, version }, path));
      }
      if (url.pathname === '/v1/settings/mcp/connections-link' && req.method === 'POST') return send(201, mcpConnections.link());
      if (url.pathname === '/v1/settings/mcp/link' && req.method === 'POST') {
        const { workspace } = await body(req);
        if (typeof workspace !== 'string') return send(400, { error: 'Provide the project workspace.' });
        return send(201, await projectMcp.link(workspace));
      }
      if (url.pathname === '/v1/settings/mcp') {
        if (req.method === 'GET') return send(200,await runtime.mcp.list());
        if (req.method === 'POST') return send(201,await runtime.mcp.configure(await body(req) as McpDefinition));
      }
      if (url.pathname === '/v1/settings/mcp/project') {
        if (req.method === 'GET') {
          const workspace = url.searchParams.get('workspace');
          if (!workspace) throw new Error('Provide the current workspace.');
          return send(200, { tools: await runtime.mcp.projectTools(workspace) });
        }
        if (req.method === 'PUT') {
          const { workspace, tools } = await body(req);
          if (typeof workspace !== 'string') throw new Error('Provide a workspace path.');
          return send(200, { tools: await runtime.mcp.setProjectTools(workspace, tools) });
        }
      }
      const mcp = /^\/v1\/settings\/mcp\/([^/]+)\/(test|enable|disable|approval|login|logout)$/.exec(url.pathname);
      if (mcp && req.method === 'POST') {
        const id = decodeURIComponent(mcp[1]!);
        return send(200, await runMcpConnectionAction(runtime.mcp, id, mcp[2] as McpConnectionAction, () => body(req),
          `http://127.0.0.1:${config.port}/v1/settings/mcp/oauth/callback`));
      }
      if (url.pathname === '/v1/assistants/browser-link' && req.method === 'POST') {
        return send(201, await projectAssistants.link((await body(req)).workspace));
      }
      if (url.pathname === '/v1/assistants') {
        if (req.method === 'GET') return send(200, await runtime.assistants.list(url.searchParams.get('workspace')));
        if (req.method === 'POST') return send(201, await runtime.assistants.create(await body(req)));
        return send(405, { error: 'Use GET or POST for assistant definitions.' });
      }
      const assistant = /^\/v1\/assistants\/([a-f0-9-]{36})$/.exec(url.pathname);
      if (assistant) {
        if (req.method === 'GET') return send(200, await runtime.assistants.get(assistant[1]!));
        if (req.method === 'PATCH') return send(200, await runtime.assistants.update(assistant[1]!, await body(req)));
        return send(405, { error: 'Use GET or PATCH for an assistant definition.' });
      }
      if (url.pathname === '/v1/work-items') {
        if (req.method === 'GET') return send(200, await runtime.workItems.list(url.searchParams.get('workspace')));
        if (req.method === 'POST') return send(201, await runtime.workItems.create(await body(req)));
      }
      if (url.pathname === '/v1/work-items/board') {
        const workspace = url.searchParams.get('workspace');
        if (!workspace) throw new Error('Provide the project workspace.');
        if (req.method === 'GET') return send(200, await runtime.workItems.board(workspace));
        if (req.method === 'PATCH') return send(200, await runtime.workItems.editBoard(workspace, await body(req)));
        return send(405, { error: 'Method not allowed' });
      }
      if (url.pathname === '/v1/work-items/board-link' && req.method === 'POST') {
        const { workspace, manageSharing } = await body(req);
        if (typeof workspace !== 'string') throw new Error('Provide the project workspace.');
        if (manageSharing !== undefined && typeof manageSharing !== 'boolean') throw new Error('Provide a boolean for managing sharing.');
        return send(201, await workboard.link(workspace, manageSharing === true));
      }
      if (url.pathname === '/v1/work-items/calendar-source' || url.pathname === '/v1/work-items/calendar') {
        const workspace = url.searchParams.get('workspace');
        if (!workspace) return send(400, { error: 'Provide the project workspace.' });
        if (url.pathname.endsWith('/calendar')) {
          if (req.method === 'GET') return send(200, await runtime.calendars.month(workspace, url.searchParams.get('month') ?? ''));
        } else {
          if (req.method === 'GET') return send(200, await runtime.calendars.source(workspace));
          if (req.method === 'PUT') return send(200, await runtime.calendars.setSource(workspace, await body(req)));
          if (req.method === 'DELETE') return send(200, await runtime.calendars.clearSource(workspace));
        }
        return send(405, { error: 'Method not allowed' });
      }
      const workItem = /^\/v1\/work-items\/([a-f0-9-]{36})(?:\/(runs|(?:un)?share(?:-(?:replies|controls|edits|starts))?))?$/.exec(url.pathname);
      if (workItem) {
        const id = workItem[1]!;
        if (workItem[2] === 'runs') {
          if (req.method === 'GET') return send(200, await runtime.workItems.runs(id));
          if (req.method === 'POST') return send(201, await runtime.workItems.run(id, await body(req)));
        } else if (workItem[2] && req.method === 'POST') {
          const { accountId, deviceId } = await body(req);
          if (typeof accountId !== 'string' || typeof deviceId !== 'string') throw new Error('Provide accountId and deviceId.');
          const shared = workItem[2].startsWith('share');
          if (shared) await runtime.workItems.get(id);
          const access = workItem[2].split('-')[1] as 'replies' | 'controls' | 'edits' | 'starts' | undefined;
          return send(200, await devices.setSharedWorkItem(accountId, deviceId, id, shared, access));
        } else if (!workItem[2] && req.method === 'PATCH') return send(200, await runtime.workItems.update(id, await body(req)));
      }
      if (url.pathname === '/v1/routines') {
        if (req.method === 'GET') return send(200,await runtime.routines.list());
        if (req.method === 'POST') return send(201,await runtime.routines.create(await body(req) as RoutineInput));
      }
      const occurrenceHistory=/^\/v1\/routines\/([^/]+)\/occurrences$/.exec(url.pathname);
      if (occurrenceHistory && req.method === 'GET') {
        return send(200, await runtime.routines.history(decodeURIComponent(occurrenceHistory[1]!), url.searchParams.get('includeTaskStatus') === 'true'));
      }
      const routineControl = /^\/v1\/routines\/([^/]+)\/(pause|resume)$/.exec(url.pathname);
      if (routineControl && req.method === 'POST') {
        const id = decodeURIComponent(routineControl[1]!);
        return send(200, routineControl[2] === 'pause' ? await runtime.routines.pause(id) : await runtime.routines.resume(id));
      }
      const manualRoutine = /^\/v1\/routines\/([^/]+)\/run$/.exec(url.pathname);
      if (manualRoutine && req.method === 'POST') {
        const { requestId } = await body(req);
        if (typeof requestId !== 'string') throw new Error('Provide a routine request ID.');
        return send(202, await runtime.routines.runNow(decodeURIComponent(manualRoutine[1]!), requestId));
      }
      const routineEvent = /^\/v1\/routines\/([^/]+)\/events$/.exec(url.pathname);
      if (routineEvent && req.method === 'POST') {
        const revision = url.searchParams.get('revision');
        const result = await runtime.routines.receiveEvent(decodeURIComponent(routineEvent[1]!), await body(req), revision === null ? undefined : Number(revision));
        return send(result.outcome === 'accepted' ? 202 : 200, result);
      }
      const routine = /^\/v1\/routines\/([^/]+)$/.exec(url.pathname);
      if (routine) {
        if (req.method === 'PATCH') return send(200,await runtime.routines.update(decodeURIComponent(routine[1]!),await body(req) as RoutineInput));
        if (req.method === 'DELETE') return send(200,await runtime.routines.cancel(decodeURIComponent(routine[1]!)));
      }
      if (url.pathname === '/v1/remote/devices') {
        if (req.method === 'GET') return send(200,await devices.list());
        if (req.method === 'POST') {
          const input = await body(req);
          if (typeof input.accountId !== 'string' || typeof input.deviceId !== 'string') throw new Error('Provide accountId and deviceId.');
          return send(201,await devices.pair(input.accountId,input.deviceId));
        }
      }
      const device = /^\/v1\/remote\/devices\/([^/]+)\/([^/]+)$/.exec(url.pathname);
      if (device && req.method === 'DELETE') return send(200,await devices.revoke(decodeURIComponent(device[1]!),decodeURIComponent(device[2]!)));
      if(url.pathname==='/v1/remote/assistant-chat'&&req.method==='POST'){
        const input=await body(req);
        if(Object.keys(input).some(key=>!['accountId','deviceId','taskId'].includes(key))||typeof input.accountId!=='string'||typeof input.deviceId!=='string'||input.taskId!==null&&typeof input.taskId!=='string')throw new Error('Provide the paired account/device and original chat ID, or null to unbind.');
        if(typeof input.taskId==='string')await runtime.namedAssistantChat(input.taskId);
        return send(200,await devices.bindAssistantChat(input.accountId,input.deviceId,input.taskId as string|null));
      }
      const assistantShare=/^\/v1\/remote\/((?:un)?share)-assistant-settings$/.exec(url.pathname);
      if(assistantShare&&req.method==='POST'){
        const input=await body(req);
        if(Object.keys(input).some(key=>!['workspace','accountId','deviceId'].includes(key))||typeof input.workspace!=='string'||!isAbsolute(input.workspace)||typeof input.accountId!=='string'||typeof input.deviceId!=='string')throw new AssistantError(400,'Provide the original project and paired account/device.');
        const shared=assistantShare[1]==='share',project=shared?await assistantProject(input.workspace):resolve(input.workspace);
        return send(200,await devices.setSharedAssistantProject(input.accountId,input.deviceId,project,shared));
      }
      const teamShare=/^\/v1\/remote\/((?:un)?share)-team-settings$/.exec(url.pathname);
      if(teamShare&&req.method==='POST'){
        const input=await body(req);
        if(Object.keys(input).some(key=>!['workspace','accountId','deviceId'].includes(key))||typeof input.workspace!=='string'||!isAbsolute(input.workspace)||typeof input.accountId!=='string'||typeof input.deviceId!=='string')throw new RoomError(400,'Provide the original team project and paired account/device.');
        const shared=teamShare[1]==='share',project=shared?await assistantProject(input.workspace):resolve(input.workspace);
        return send(200,await devices.setSharedTeamProject(input.accountId,input.deviceId,project,shared));
      }
      const projectSettingsShare=/^\/v1\/remote\/((?:un)?share)-project-settings$/.exec(url.pathname);
      const workPlanningShare=/^\/v1\/remote\/((?:un)?share)-work-planning$/.exec(url.pathname);
      if(url.pathname==='/v1/remote/connection-grants'&&req.method==='POST'){const input=await body(req);if(Object.keys(input).some(key=>!['accountId','deviceId'].includes(key))||typeof input.accountId!=='string'||typeof input.deviceId!=='string')throw new RoomError(400,'Choose the original paired account and device.');return send(200,await devices.connectionGrants(input.accountId,input.deviceId));}
      const connectionShare=/^\/v1\/remote\/((?:un)?share)-connection$/.exec(url.pathname);
      if(connectionShare&&req.method==='POST'){
        const {accountId,deviceId,...raw}=await body(req);if(typeof accountId!=='string'||typeof deviceId!=='string')throw new RoomError(400,'Choose the original paired account and device.');
        const input=nativeConnectionGrantSchema.omit({binding:true}).extend({grantId:nativeConnectionGrantSchema.shape.grantId.optional()}).strict().parse(raw),shared=connectionShare[1]==='share';
        const prior=(await devices.connectionGrants(accountId,deviceId)).find(row=>row.connectionId===input.connectionId);
        const current=shared?await runtime.mcp.nativeConnectionIdentity(input.connectionId):undefined;
        if(shared&&(!current||input.tools.some(name=>!current.tools.includes(name))))throw new RoomError(409,'Choose an existing HTTP/SSE connection and only currently discovered tool names. An empty tool list permits account setup only.');
        if(!shared&&!prior)return send(200,{shared:false});
        return send(200,await devices.setSharedConnection(accountId,deviceId,{...input,binding:current?.binding??prior!.binding},shared));
      }
      const workflowGrantList=/^\/v1\/remote\/workflow-(editor|runner|schedule)-grants$/.exec(url.pathname);
      if(workflowGrantList&&req.method==='POST'){const input=await body(req);if(Object.keys(input).some(key=>!['accountId','deviceId'].includes(key))||typeof input.accountId!=='string'||typeof input.deviceId!=='string')throw new RoomError(400,'Choose the original paired account and device.');return send(200,await devices.workflowEditorGrants(input.accountId,input.deviceId,workflowGrantList[1] as 'editor'|'runner'|'schedule'));}
      const workflowEditorShare=/^\/v1\/remote\/((?:un)?share)-workflow-(editor|runner|schedule)$/.exec(url.pathname);
      if(workflowEditorShare&&req.method==='POST'){
        const {accountId,deviceId,...raw}=await body(req);if(typeof accountId!=='string'||typeof deviceId!=='string')throw new RoomError(400,'Choose the original paired account and device.');
        const input=workflowEditorGrantSchema.omit({grantId:true}).extend({grantId:workflowEditorGrantSchema.shape.grantId.optional()}).strict().parse(raw),shared=workflowEditorShare[1]==='share';
        if(shared){const meta=await runtime.metadata(input.roomId);if(!meta.room||meta.remotePolicy||meta.consultation||meta.thread?.archivedAt||meta.workspace!==input.workspace||(meta.roomRevision??1)!==input.revision)throw new RoomError(409,'Choose the original team, project and current revision for this editor.');}
        return send(200,await devices.setSharedWorkflowEditor(accountId,deviceId,input,shared,workflowEditorShare[2] as 'editor'|'runner'|'schedule'));
      }
      if(workPlanningShare&&req.method==='POST'){
        const input=await body(req);
        if(Object.keys(input).some(key=>!['workspace','accountId','deviceId'].includes(key))||typeof input.workspace!=='string'||!isAbsolute(input.workspace)||typeof input.accountId!=='string'||typeof input.deviceId!=='string')throw new WorkItemError(400,'Provide the original project and paired account/device for work planning.');
        const shared=workPlanningShare[1]==='share',project=shared?await assistantProject(input.workspace):resolve(input.workspace);
        return send(200,await devices.setSharedWorkProject(input.accountId,input.deviceId,project,shared));
      }
      if(projectSettingsShare&&req.method==='POST'){
        const input=await body(req);
        if(Object.keys(input).some(key=>!['workspace','accountId','deviceId'].includes(key))||typeof input.workspace!=='string'||!isAbsolute(input.workspace)||typeof input.accountId!=='string'||typeof input.deviceId!=='string')throw new AssistantError(400,'Provide the original project and paired account/device for configuration access.');
        const shared=projectSettingsShare[1]==='share',project=shared?await assistantProject(input.workspace):resolve(input.workspace);
        return send(200,await devices.setSharedProjectSettings(input.accountId,input.deviceId,project,shared));
      }
      const desktopShare=/^\/v1\/remote\/((?:un)?share)-cloud-desktop$/.exec(url.pathname);
      if(desktopShare&&req.method==='POST'){
        const {accountId,deviceId,...raw}=await body(req);if(typeof accountId!=='string'||typeof deviceId!=='string')throw new Error('Choose the original paired account and device.');
        const parsed=cloudDesktopGrantSchema.omit({grantId:true}).extend({grantId:cloudDesktopGrantSchema.shape.grantId.optional()}).strict().safeParse(raw);if(!parsed.success)throw new Error('Choose the exact original project/provider/machine/revision and displayed grant generation for withdrawal.');
        const shared=desktopShare[1]==='share';if(shared)await cloudComputers.viewerTarget(parsed.data.workspace,parsed.data.provider,{machineId:parsed.data.machineId,revision:parsed.data.revision});
        return send(200,await devices.setSharedCloudDesktop(accountId,deviceId,parsed.data,shared));
      }
      if(url.pathname==='/v1/remote/cloud-desktop-grants'&&req.method==='POST'){const input=await body(req);if(Object.keys(input).some(key=>!['accountId','deviceId'].includes(key))||typeof input.accountId!=='string'||typeof input.deviceId!=='string')throw new Error('Choose the original paired account and device.');return send(200,await devices.cloudDesktopGrants(input.accountId,input.deviceId));}
      const managementShare=/^\/v1\/remote\/((?:un)?share)-cloud-management$/.exec(url.pathname);
      if(managementShare&&req.method==='POST'){
        const {accountId,deviceId,...raw}=await body(req);if(typeof accountId!=='string'||typeof deviceId!=='string')throw new CloudComputerError(400,'Choose the original paired account and device.');
        const parsed=cloudManagementGrantSchema.omit({grantId:true,bindingKey:true}).extend({grantId:cloudManagementGrantSchema.shape.grantId.optional(),bindingKey:cloudManagementGrantSchema.shape.bindingKey.optional()}).strict().safeParse(raw);
        if(!parsed.success)throw new CloudComputerError(400,'Choose the original cloud project/provider, explicit capabilities and displayed grant generation for withdrawal.');
        if(managementShare[1]==='share'){
          const binding=await cloudComputers.managementBinding(parsed.data.workspace,parsed.data.provider);if(parsed.data.bindingKey&&parsed.data.bindingKey!==binding.bindingKey)throw new CloudComputerError(409,'The displayed original cloud provider configuration or credential changed.');
          return send(200,await devices.setSharedCloudManagement(accountId,deviceId,{...parsed.data,bindingKey:binding.bindingKey},true));
        }
        const grant=(await devices.cloudManagementGrants(accountId,deviceId)).find(row=>row.grantId===parsed.data.grantId&&row.workspace===parsed.data.workspace&&row.provider===parsed.data.provider);
        if(!grant)throw new CloudComputerError(409,'Choose the current displayed original cloud management grant before withdrawing it.');
        return send(200,await devices.setSharedCloudManagement(accountId,deviceId,grant,false));
      }
      if(url.pathname==='/v1/remote/cloud-management-grants'&&req.method==='POST'){const input=await body(req);if(Object.keys(input).some(key=>!['accountId','deviceId'].includes(key))||typeof input.accountId!=='string'||typeof input.deviceId!=='string')throw new CloudComputerError(400,'Choose the original paired account and device.');return send(200,await devices.cloudManagementGrants(input.accountId,input.deviceId));}
      const systemDesktopShare=/^\/v1\/remote\/((?:un)?share)-system-desktop$/.exec(url.pathname);
      if(systemDesktopShare&&req.method==='POST'){
        const {accountId,deviceId,...raw}=await body(req);if(typeof accountId!=='string'||typeof deviceId!=='string')throw new CloudComputerError(400,'Choose the original paired account and device.');
        const input=systemDesktopGrantSchema.omit({grantId:true}).extend({grantId:systemDesktopGrantSchema.shape.grantId.optional()}).strict().safeParse(raw);if(!input.success)throw new CloudComputerError(400,'Choose the exact original system profile/driver/device/session and displayed grant ID for withdrawal.');
        const shared=systemDesktopShare[1]==='share';if(shared){const bridge=systemDesktopSource(input.data.profile),status=bridge?.status();if(!status?.connected||status.kind!=='windows-desktop'||status.deviceId!==input.data.deviceId||status.sessionId!==input.data.sessionId||bridge?.browserKey()!==input.data.driverKey)throw new CloudComputerError(409,'The displayed original Windows desktop profile or driver changed.');}
        return send(200,await devices.setSharedSystemDesktop(accountId,deviceId,input.data,shared));
      }
      if(url.pathname==='/v1/remote/system-desktop-grants'&&req.method==='POST'){const input=await body(req);if(Object.keys(input).some(key=>!['accountId','deviceId'].includes(key))||typeof input.accountId!=='string'||typeof input.deviceId!=='string')throw new CloudComputerError(400,'Choose the original paired account and device.');return send(200,await devices.systemDesktopGrants(input.accountId,input.deviceId));}
      const threadShare = /^\/v1\/tasks\/([a-f0-9-]{36})\/((?:un)?share-thread(?:-replies|-controls|-files|-queue)?)$/.exec(url.pathname);
      if (threadShare && req.method === 'POST') {
        const [, id, action] = threadShare;
        const { accountId, deviceId } = await body(req);
        if (typeof accountId !== 'string' || typeof deviceId !== 'string') throw new Error('Provide the paired account and device IDs.');
        const shared = action!.startsWith('share-');
        if (shared) {
          const task = await runtime.metadata(id!);
          if (task.remotePolicy) return send(409, { error: 'Share an original local thread from the host.' });
          if (task.room) return send(409, { error: 'Assistant rooms are available from the local host.' });
          if(action!.endsWith('-queue'))await runtime.ownerWorkQueue(id!);
        }
        const access = action!.endsWith('-queue')?'queue':action!.endsWith('-files')?'files':action!.endsWith('-controls') ? 'controls' : action!.endsWith('-replies') ? 'replies' : 'view';
        return send(200, await devices.setSharedThread(accountId, deviceId, id!, shared, access));
      }
      const mailbox = /^\/v1\/gmail\/(source|search|message|attachments|attachment)$/.exec(url.pathname)?.[1];
      if (mailbox) {
        const workspace = url.searchParams.get('workspace');
        if (!workspace) return send(400, { error: 'Provide the project workspace.' });
        if (mailbox === 'source') {
          if (req.method === 'GET') return send(200, await runtime.gmail.source(workspace));
          if (req.method === 'PUT') return send(200, await runtime.gmail.setSource(workspace, await body(req)));
          if (req.method === 'DELETE') return send(200, await runtime.gmail.clearSource(workspace));
        } else if (req.method === 'POST') {
          const input = await body(req);
          if (mailbox === 'search') return send(200,await runtime.gmail.search(workspace,input));
          if (mailbox === 'attachments') return send(200,await runtime.gmail.attachments(workspace,input));
          if (mailbox === 'attachment') return send(200,await runtime.gmail.download(workspace,input));
          return send(200,await runtime.gmail.message(workspace,input));
        }
        return send(405, { error: 'Method not allowed' });
      }
      if (url.pathname === '/v1/notifications' && req.method === 'GET') return send(200,await runtime.notifications());
      const notification = /^\/v1\/notifications\/([a-f0-9]{64})\/read$/.exec(url.pathname);
      if (notification && req.method === 'POST') return send(200,await runtime.readNotification(notification[1]!));
      const taskNotification = /^\/v1\/tasks\/([a-f0-9-]{36})\/notifications\/read$/.exec(url.pathname);
      if (taskNotification && req.method === 'POST') return send(200,await runtime.readTaskNotifications(taskNotification[1]!));
      const workQueueRoute=/^\/v1\/tasks\/([a-f0-9-]{36})\/work-queue(?:\/(initial|work-\d+)\/(cancel|retry|edit|up|down|stop))?$/.exec(url.pathname);
      if(workQueueRoute){
        if(!workQueueRoute[2]&&req.method==='GET')return send(200,await runtime.ownerWorkQueue(workQueueRoute[1]!,Number(url.searchParams.get('offset')??0)));
        if(workQueueRoute[2]&&req.method==='POST')return send(200,await runtime.decideOwnerWorkQueue(workQueueRoute[1]!,workQueueRoute[2],workQueueRoute[3] as Parameters<LocalRuntime['decideOwnerWorkQueue']>[2],await body(req)));
        return send(405,{error:'Method not allowed'});
      }
      const artifacts = /^\/v1\/tasks\/([a-f0-9-]{36})\/artifacts(?:\/(\d+)\/(open|chart|page))?$/.exec(url.pathname);
      if (artifacts) {
        if (artifacts[2] === undefined && req.method === 'GET') return send(200,await runtime.artifacts(artifacts[1]!));
        if (artifacts[2] !== undefined && req.method === 'POST') {
          if (artifacts[3] === 'chart') return send(200, await chartPreviews.issue(await runtime.status(artifacts[1]!), Number(artifacts[2])));
          if(artifacts[3]==='page')return send(200,await pagePreviews.issue(await runtime.status(artifacts[1]!),Number(artifacts[2])));
          const input = await body(req);
          if (input.reveal !== undefined && typeof input.reveal !== 'boolean') throw new Error('reveal must be a boolean.');
          const artifact = await artifactTarget(await runtime.status(artifacts[1]!),Number(artifacts[2]));
          await openLocalPath(artifact.path,artifact.kind,input.reveal === true);
          return send(200,{ok:true,path:artifact.path});
        }
      }
      const capture = /^\/v1\/tasks\/([a-f0-9-]{36})\/skills\/capture$/.exec(url.pathname);
      if (capture && req.method === 'POST') {
        const input = await body(req);
        if (typeof input.path !== 'string') throw new Error('Provide the verified Skill directory.');
        return send(200,await runtime.captureSkill(capture[1]!,input.path));
      }
      if (url.pathname === "/v1/tasks" && req.method === "GET") return send(200, await runtime.list(url.searchParams.get('filter') ?? 'all'));
      const voice = /^\/v1\/tasks\/([a-f0-9-]{36})\/voice-notes(?:\/([A-Za-z0-9_-]{1,120})(\/send)?)?$/.exec(url.pathname);
      if (voice) {
        const [, taskId, requestId, submit] = voice;
        if (!requestId && req.method === 'POST') return send(200, await runtime.transcribeVoice(taskId!, await body(req)));
        if (requestId && !submit && req.method === 'GET') return send(200, await runtime.voiceNote(taskId!, requestId));
        if (requestId && submit && req.method === 'POST') return send(200, await runtime.sendVoiceNote(taskId!, requestId));
        return send(405, { error: 'Method not allowed' });
      }
      const speech = /^\/v1\/tasks\/([a-f0-9-]{36})\/voice-speech(?:\/([A-Za-z0-9_-]{1,120})\/play)?$/.exec(url.pathname);
      if (speech) {
        const [, taskId, requestId] = speech;
        if (!requestId && req.method === 'POST') {
          const input = await body(req);
          if (typeof input.requestId !== 'string') throw new Error('Provide a speech request ID.');
          return send(200, await runtime.renderVoiceReply(taskId!, input.requestId));
        }
        if (requestId && req.method === 'POST') {
          const file = await runtime.voiceReplyFile(taskId!, requestId);
          await openLocalPath(file.path, 'file');
          return send(200, { file });
        }
        return send(405, { error: 'Method not allowed' });
      }
      if (url.pathname === '/v1/assistant-rooms') {
        if (req.method === 'GET') return send(200, await runtime.listRooms());
        if (req.method === 'POST') return send(201, await runtime.createRoom(await body(req)));
        return send(405, { error: 'Method not allowed' });
      }
      if(url.pathname==='/v1/assistant-rooms/browser-link'&&req.method==='POST')return send(201,await assistantTeams.link((await body(req)).workspace));
      const roomStop=/^\/v1\/assistant-rooms\/([a-f0-9-]{36})\/turns\/([A-Za-z0-9_-]{1,120})\/stop$/.exec(url.pathname);
      if(roomStop)return req.method==='POST'?send(200,await runtime.stopRoomWork(roomStop[1]!,roomStop[2]!,await body(req))):send(405,{error:'Method not allowed'});
      const roomQuestions=/^\/v1\/assistant-rooms\/([a-f0-9-]{36})\/questions$/.exec(url.pathname);
      if(roomQuestions)return req.method==='GET'?send(200,await runtime.roomQuestions(roomQuestions[1]!)):send(405,{error:'Method not allowed'});
      const roomAnswer=/^\/v1\/assistant-rooms\/([a-f0-9-]{36})\/turns\/([A-Za-z0-9_-]{1,120})\/questions\/(\d+)\/answer$/.exec(url.pathname);
      if(roomAnswer){if(req.method!=='POST')return send(405,{error:'Method not allowed'});const input=await body(req);if(Object.keys(input).some(key=>!['requestId','text'].includes(key))||typeof input.requestId!=='string'||typeof input.text!=='string')throw new RoomError(400,'Provide only the original question request ID and information answer.');return send(200,await runtime.answerRoomQuestion(roomAnswer[1]!,roomAnswer[2]!,roomAnswer[3]!,input.requestId,input.text));}
      const workflowApprovals=/^\/v1\/assistant-rooms\/([a-f0-9-]{36})\/workflow-approvals$/.exec(url.pathname);
      if(workflowApprovals)return req.method==='GET'?send(200,await runtime.roomWorkflowApprovals(workflowApprovals[1]!)):send(405,{error:'Method not allowed'});
      const workflowDecision=/^\/v1\/assistant-rooms\/([a-f0-9-]{36})\/turns\/([A-Za-z0-9_-]{1,120})\/workflow-approvals\/(approval-\d+)$/.exec(url.pathname);
      if(workflowDecision) {
        if(req.method!=='POST')return send(405,{error:'Method not allowed'});
        const input=await body(req);
        if(Object.keys(input).some(key=>!['decision','digest','notes'].includes(key))||typeof input.digest!=='string'||!['approve','reject'].includes(input.decision as string)||input.notes!==undefined&&typeof input.notes!=='string')throw new RoomError(400,'Provide only the displayed workflow decision, digest and optional notes.');
        return send(200,await runtime.decideRoomWorkflow(workflowDecision[1]!,workflowDecision[2]!,workflowDecision[3]!,input.decision as 'approve'|'reject',input.digest,input.notes as string|undefined));
      }
      const roomBrowserRequests = /^\/v1\/assistant-rooms\/([a-f0-9-]{36})\/browser-requests$/.exec(url.pathname);
      if (roomBrowserRequests) return req.method === 'GET' ? send(200, await runtime.roomBrowserQuestions(roomBrowserRequests[1]!)) : send(405, { error: 'Method not allowed' });
      const roomSignIn = /^\/v1\/assistant-rooms\/([a-f0-9-]{36})\/turns\/([A-Za-z0-9_-]{1,120})\/questions\/(\d+)\/browser-sign-in$/.exec(url.pathname);
      if (roomSignIn) {
        if (req.method !== 'POST') return send(405, { error: 'Method not allowed' });
        const input = await body(req);
        if (Object.keys(input).some(key => key !== 'action') || !['takeover', 'continue', 'decline'].includes(input.action as string)) throw new RoomError(400, 'Provide only a protected browser action: takeover, continue or decline.');
        await runtime.roomBrowserSignIn(roomSignIn[1]!, roomSignIn[2]!, roomSignIn[3]!, input.action as 'takeover' | 'continue' | 'decline');
        return send(200, { status: 'ok' });
      }
      const accountShare = /^\/v1\/(assistant-rooms|tasks|work-items)\/([a-f0-9-]{36})\/accounts(?:\/([A-Za-z0-9][A-Za-z0-9_-]{0,79}))?$/.exec(url.pathname);
      if (accountShare) {
        const [, resource, id, accountId] = accountShare;
        const scope = resource === 'work-items' ? 'shared-work-items' : resource === 'assistant-rooms' ? 'shared-rooms' : 'shared-threads';
        if (scope === 'shared-work-items') await runtime.workItems.get(id!);
        else {
          const meta = await runtime.metadata(id!).catch(error => {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
          });
          if (scope === 'shared-rooms' ? !meta?.room : !meta || meta.room || meta.remotePolicy) {
            return send(404, { error: 'The requested local room or thread was not found.' });
          }
        }
        if (!accountId && req.method === 'GET') return send(200, await devices.accountGrants(scope, id!));
        if (accountId && (req.method === 'PUT' || req.method === 'DELETE')) {
          return send(200, await devices.setAccountGrant(scope, id!, accountId, req.method === 'PUT' ? await body(req) : null));
        }
        return send(405, { error: 'Method not allowed' });
      }
      const roomFile = /^\/v1\/assistant-rooms\/([a-f0-9-]{36})\/messages\/(\d+)\/attachments\/(\d+)$/.exec(url.pathname);
      if (roomFile && req.method === 'GET') {
        return send(200, await runtime.roomAttachment(roomFile[1]!, Number(roomFile[2]), Number(roomFile[3])));
      }
      const room = /^\/v1\/assistant-rooms\/([a-f0-9-]{36})(?:\/(messages|(?:un)?share(?:-replies|-files)?))?$/.exec(url.pathname);
      if (room) {
        const [, id, action] = room;
        if (!action && req.method === 'GET') {
          const before = url.searchParams.get('before');
          return send(200, await runtime.roomDetails(id!, before === null ? undefined : Number(before)));
        }
        if (!action && req.method === 'PATCH') return send(200, await runtime.updateRoom(id!, await body(req)));
        if (action === 'messages' && req.method === 'POST') return send(200, await runtime.sendRoomMessage(id!, await body(req)));
        if (action && action !== 'messages' && req.method === 'POST') {
          if (!(await runtime.metadata(id!)).room) return send(404, { error: 'Assistant room not found.' });
          const { accountId, deviceId } = await body(req);
          if (typeof accountId !== 'string' || typeof deviceId !== 'string') throw new Error('Provide the paired account and device IDs.');
          const access = action.endsWith('-files') ? 'files' : action.endsWith('-replies') ? 'replies' : 'view';
          return send(200, await devices.setSharedThread(accountId, deviceId, id!, action.startsWith('share'), access));
        }
        return send(405, { error: 'Method not allowed' });
      }
      if (url.pathname === "/v1/tasks" && req.method === "POST") {
        const input = await body(req);
        if (typeof input.objective !== "string" || (input.workspace !== undefined && typeof input.workspace !== "string")) throw new Error("Expected objective and optional workspace strings");
        if (input.confirmed !== undefined && typeof input.confirmed !== "boolean") throw new Error("confirmed must be a boolean");
        if (input.mode !== undefined && input.mode !== "chat") throw new Error("mode must be chat when supplied");
        if (input.mode === "chat" && input.confirmed === true) throw new Error("An ordinary conversation cannot preconfirm a task");
        return send(201, await runtime.create(input.objective, input.workspace, input.acceptance, { prepare: input.confirmed !== true, chat: input.mode === "chat",skills:input.skills as SkillSelection[]|undefined,
          assistant: input.assistant as AssistantRef | undefined, collaborators: input.collaborators as AssistantCollaboratorRef[] | undefined,
          assistantDirectory:assistantDirectoryScope(input.assistantDirectory),
          thinkingLevel: thinkingLevel(input.thinkingLevel),
          browserProfile: input.browserProfile as string | undefined }));
      }
      const directoryRoute=/^\/v1\/tasks\/([a-f0-9-]{36})\/assistant-directory$/.exec(url.pathname);
      if(directoryRoute){
        if(req.method==='GET')return send(200,await runtime.taskAssistantDirectory(directoryRoute[1]!));
        if(req.method==='POST')return send(200,await runtime.refreshTaskAssistantDirectory(directoryRoute[1]!,await body(req)));
        return send(405,{error:'Method not allowed'});
      }
      const threadPlanRoute=/^\/v1\/tasks\/([a-f0-9-]{36})\/thread-plans(?:\/([a-f0-9-]{36}))?$/.exec(url.pathname);
      if(threadPlanRoute){
        const [,sourceId,targetId]=threadPlanRoute;
        if(!targetId&&req.method==='GET')return send(200,await runtime.threadPlans(sourceId!));
        if(targetId&&req.method==='POST'){
          const input=await body(req);
          if(Object.keys(input).some(key=>!['revision','digest'].includes(key))||!Number.isSafeInteger(input.revision)||(input.revision as number)<1||typeof input.digest!=='string'||!/^[a-f0-9]{64}$/.test(input.digest))throw new Error('Expected only positive revision and original brief digest.');
          await runtime.confirmThreadPlan(sourceId!,targetId,input.revision as number,input.digest);return send(200,{ok:true});
        }
        return send(405,{error:'Method not allowed'});
      }
      const threadRoute = /^\/v1\/tasks\/([a-f0-9-]{36})\/(threads?)$/.exec(url.pathname);
      if (threadRoute) {
        const [, taskId, route] = threadRoute;
        if (route === 'threads' && req.method === 'POST') return send(201, await runtime.startThread(taskId!, await body(req)));
        if (route === 'thread' && req.method === 'PATCH') return send(200, await runtime.editThread(taskId!, await body(req)));
        return send(405, { error: 'Method not allowed' });
      }
      const modelProposal = /^\/v1\/tasks\/([a-f0-9-]{36})\/model-proposals(?:\/([1-9]\d{0,19}))?$/.exec(url.pathname);
      if (modelProposal) {
        const [, taskId, id] = modelProposal;
        if (!id && req.method === 'GET') return send(200, await runtime.projectModelProposals(taskId!));
        if (id && req.method === 'POST') {
          const { decision } = await body(req);
          if (decision !== 'apply' && decision !== 'decline') throw new Error('Choose apply or decline.');
          return send(200, await runtime.decideProjectModel(taskId!, id, decision));
        }
        return send(405, { error: 'Method not allowed' });
      }
      const mcpProposal = /^\/v1\/tasks\/([a-f0-9-]{36})\/mcp-proposals(?:\/([1-9]\d{0,19}))?$/.exec(url.pathname);
      if (mcpProposal) {
        const [, taskId, id] = mcpProposal;
        if (!id && req.method === 'GET') return send(200, await runtime.mcpSettingsProposals(taskId!));
        if (id && req.method === 'POST') {
          const { decision } = await body(req);
          if (decision !== 'apply' && decision !== 'decline') throw new Error('Choose apply or decline.');
          return send(200, await runtime.decideMcpProposal(taskId!, id, decision));
        }
        return send(405, { error: 'Method not allowed' });
      }
      const snapshotLink = /^\/v1\/tasks\/([a-f0-9-]{36})\/snapshots\/link$/.exec(url.pathname);
      if (snapshotLink && req.method === 'POST') return send(201, await snapshotsBrowser.link(snapshotLink[1]!));
      const snapshotRoute = /^\/v1\/tasks\/([a-f0-9-]{36})\/snapshots(?:\/([a-f0-9-]{36})\/(preview|restore))?$/.exec(url.pathname);
      if (snapshotRoute) {
        const [, taskId, snapshotId, operation] = snapshotRoute;
        if (!operation && req.method === 'GET') return send(200, await runtime.workspaceSnapshots(taskId!));
        if (!operation && req.method === 'POST') {
          const { label } = await body(req);
          if (typeof label !== 'string') throw new Error('Provide a snapshot label.');
          return send(201, await runtime.saveWorkspaceSnapshot(taskId!, label));
        }
        if (operation === 'preview' && req.method === 'GET') return send(200, await runtime.previewWorkspaceRestore(taskId!, snapshotId!));
        if (operation === 'restore' && req.method === 'POST') {
          const { version } = await body(req);
          if (typeof version !== 'string') throw new Error('Provide the displayed preview version.');
          return send(200, await runtime.restoreWorkspace(taskId!, snapshotId!, version));
        }
        return send(405, { error: 'Method not allowed' });
      }
      const assistantSignIn = /^\/v1\/tasks\/([a-f0-9-]{36})\/assistant-work\/(assign-(?:[a-f0-9-]{36}-)?\d+)\/questions\/(\d+)\/browser-sign-in$/.exec(url.pathname);
      if (assistantSignIn) {
        if (req.method !== 'POST') return send(405, { error: 'Method not allowed' });
        const input = await body(req);
        if (Object.keys(input).some(key => key !== 'action') || !['takeover', 'continue', 'decline'].includes(input.action as string)) throw new AssistantPeerError(400, 'Provide only a protected browser action: takeover, continue or decline.');
        await runtime.assistantBrowserSignIn(assistantSignIn[1]!, assistantSignIn[2]!, assistantSignIn[3]!, input.action as 'takeover' | 'continue' | 'decline');
        return send(200, { status: 'ok' });
      }
      const assistantWork = /^\/v1\/tasks\/([a-f0-9-]{36})\/assistant-work(?:\/(assign-(?:[a-f0-9-]{36}-)?\d+)(?:\/(stop|guide|questions\/(\d+)\/answer))?)?$/.exec(url.pathname);
      if (assistantWork) {
        const [, taskId, id, action, questionId] = assistantWork;
        if (!action && req.method === 'GET') {
          return send(200, id ? await runtime.assistantResult(taskId!, id) : (await runtime.status(taskId!)).assistantWork);
        }
        if (!id || !action || req.method !== 'POST') return send(405, { error: 'Method not allowed' });
        const input = await body(req);
        if (typeof input.requestId !== 'string') throw new Error('Provide the original request ID.');
        if (action === 'stop') {
          if (typeof input.version !== 'string' || !/^[a-f0-9]{64}$/.test(input.version)) throw new Error('Provide the displayed work version.');
          return send(200, await runtime.stopAssignedAssistant(taskId!, id, input.version, input.requestId));
        }
        const text = questionId ? input.answer : input.text;
        if (typeof text !== 'string') throw new Error('Provide the answer or guidance as text.');
        return send(200, await runtime.inputAssistantWork(taskId!, {
          id, requestId: input.requestId, text, ...(questionId ? { questionId } : {}),
        }, questionId ? 'answer' : 'guidance'));
      }
      const childControl = /^\/v1\/tasks\/([a-f0-9-]{36})\/delegations\/(\d+)\/(stop|interrupt)$/.exec(url.pathname);
      if (childControl && req.method === "POST") {
        const [, task, child, action] = childControl;
        if (action === "stop") return send(200, await runtime.stopChild(task!, Number(child)));
        const { toolTaskId } = await body(req);
        if (toolTaskId !== undefined && typeof toolTaskId !== "number") throw new Error("Provide a valid tool task ID.");
        return send(200, await runtime.interruptChild(task!, Number(child), { toolTaskId }));
      }
      const childAnswer = /^\/v1\/tasks\/([a-f0-9-]{36})\/delegations\/(\d+)\/questions\/(\d+)\/answer$/.exec(url.pathname);
      if (childAnswer && req.method === "POST") {
        const { requestId, answer } = await body(req);
        if (typeof requestId !== "string" || typeof answer !== "string") throw new Error("Provide requestId and answer strings.");
        return send(200, await runtime.answerChildQuestion(childAnswer[1]!, Number(childAnswer[2]), childAnswer[3]!, requestId, answer));
      }
      const approvalRoute = /^\/v1\/tasks\/([a-f0-9-]{36})\/approvals(?:\/((?:[a-f0-9-]{36}:)?\d+)\/(allow|deny|share|unshare))?$/.exec(url.pathname);
      if (approvalRoute) {
        if (req.method === 'GET' && !approvalRoute[2]) return send(200, await runtime.approvals(approvalRoute[1]!));
        if (req.method === 'POST' && approvalRoute[2]) {
          const { digest, accountId, deviceId } = await body(req);
          if (typeof digest !== 'string') throw new Error('Provide the displayed action digest.');
          if (approvalRoute[3] === 'share' || approvalRoute[3] === 'unshare') {
            if(approvalRoute[2].includes(':'))return send(403,{error:'Member actions require the original local owner decision.'});
            if (typeof accountId !== 'string' || typeof deviceId !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) {
              throw new Error('Provide the account, device and displayed action digest.');
            }
            const taskId = approvalRoute[1]!, approvalId = approvalRoute[2];
            const shared = approvalRoute[3] === 'share';
            if (shared && !await runtime.sharedApproval(taskId, approvalId, digest)) {
              return send(409, { error: 'This action is no longer available to share.' });
            }
            return send(200, await devices.setSharedApproval(accountId, deviceId, { taskId, approvalId, digest }, shared));
          }
          return send(200, await runtime.decideApproval(approvalRoute[1]!, approvalRoute[2], approvalRoute[3] as 'allow' | 'deny', digest));
        }
      }
      const questionAnswer = /^\/v1\/tasks\/([a-f0-9-]{36})\/questions\/(\d+)\/answer$/.exec(url.pathname);
      if (questionAnswer && req.method === 'POST') {
        const { requestId, answer } = await body(req);
        if (typeof requestId !== 'string' || typeof answer !== 'string') throw new Error('Provide requestId and answer strings.');
        await runtime.answerQuestion(questionAnswer[1]!, questionAnswer[2]!, requestId, answer);
        return send(200, { requestId });
      }
      const savedLoginFill = /^\/v1\/tasks\/([a-f0-9-]{36})\/browser-sign-in\/(\d+)\/fill$/.exec(url.pathname);
      if (savedLoginFill && req.method === 'POST') return send(200, await runtime.fillBrowserLogin(savedLoginFill[1]!, savedLoginFill[2]!, await body(req).catch(() => { throw new Error('Invalid saved login fill metadata.'); })));
      const taskLogins=/^\/v1\/tasks\/([a-f0-9-]{36})\/browser-logins(?:\/(fill|receipt))?$/.exec(url.pathname);
      if(taskLogins){if(req.method==='GET'&&!taskLogins[2])return send(200,await runtime.browserLoginTargets(taskLogins[1]!));if(req.method==='POST'&&taskLogins[2]){const input=await body(req);if(Object.keys(input).some(key=>!['target',taskLogins[2]==='fill'?'login':'requestId'].includes(key)))throw new BrowserLoginError(400,'Use the exact original login target and public fill metadata only.');if(taskLogins[2]==='receipt'){if(typeof input.requestId!=='string')throw new BrowserLoginError(400,'Provide the original fill request ID.');return send(200,await runtime.browserLoginTargetReceipt(taskLogins[1]!,input.target,input.requestId));}if(!input.login||typeof input.login!=='object'||Array.isArray(input.login))throw new BrowserLoginError(400,'Choose the original saved login name/revision/request.');return send(200,await runtime.fillBrowserLoginTarget(taskLogins[1]!,input.target,input.login as Record<string,unknown>));}return send(405,{error:'Method not allowed'});}
      const signIn = /^\/v1\/tasks\/([a-f0-9-]{36})\/browser-sign-in\/(\d+)$/.exec(url.pathname);
      if (signIn && req.method === 'POST') {
        const input = await body(req);
        if (Object.keys(input).length !== 1 || input.action !== 'takeover' && input.action !== 'continue' && input.action !== 'decline') {
          return send(400, { error: 'Choose takeover, continue or decline. Enter login details in the browser.' });
        }
        await runtime.browserSignIn(signIn[1]!, signIn[2]!, input.action);
        return send(200, { ok: true });
      }
      const credentialInput = /^\/v1\/tasks\/([a-f0-9-]{36})\/credentials\/(\d+)$/.exec(url.pathname);
      if (credentialInput && req.method === 'POST') {
        const input = await body(req).catch(() => { throw new Error('Invalid protected credential input.'); });
        if (!((Object.keys(input).length === 1 && typeof input.value === 'string') || (Object.keys(input).length === 1 && input.decline === true))) throw new Error('Provide a protected credential value or decline.');
        await runtime.provideCredential(credentialInput[1]!, credentialInput[2]!, typeof input.value === 'string' ? input.value : undefined);
        return send(200, { accepted: true });
      }
      if (url.pathname === '/v1/credentials') {
        const project = await runtime.credentialScope(url.searchParams.get('workspace'));
        if (req.method === 'GET') return send(200, await runtime.credentials.list(project));
        if (req.method === 'DELETE') {
          const input = await body(req);
          if (typeof input.name !== 'string' || typeof input.revision !== 'number') throw new Error('Provide credential name and displayed revision.');
          await runtime.credentials.remove(project, input.name, input.revision); return send(200, { removed: true });
        }
      }
      if (url.pathname === '/v1/browser-logins') {
        const project = await runtime.credentialScope(url.searchParams.get('workspace'));
        if (req.method === 'GET') return send(200, await runtime.browserLogins.list(project));
        if (req.method === 'POST') return send(200, await runtime.browserLogins.save(project, await body(req).catch(() => { throw new Error('Invalid protected browser login input.'); })));
        if (req.method === 'DELETE') return send(200, await runtime.browserLogins.remove(project, await body(req)));
        return send(405, { error: 'Method not allowed' });
      }
      if(url.pathname==='/v1/browser-logins/browser-link'&&req.method==='POST')return send(200,await browserLoginBrowser.link((await body(req)).workspace));
      const loginReceipt = /^\/v1\/browser-logins\/receipts\/([A-Za-z0-9_-]{1,120})$/.exec(url.pathname);
      if (loginReceipt && req.method === 'GET') return send(200, await runtime.browserLogins.receipt(await runtime.credentialScope(url.searchParams.get('workspace')), loginReceipt[1]!));
      const match = /^\/v1\/tasks\/([a-f0-9-]{36})(?:\/(pause|resume|cancel|messages|confirm|view|memory))?$/.exec(url.pathname);
      if (!match) return send(404, { error: "Not found" });
      const id = match[1]!;
      if (match[2] === "memory" && req.method === "GET") return send(200, await runtime.taskMemory(id));
      if (match[2] === "view" && req.method === "GET") return send(200, taskView(await runtime.status(id)));
      if (!match[2] && req.method === "GET") return send(200, await runtime.status(id));
      if (req.method !== "POST") return send(405, { error: "Method not allowed" });
      const input = await body(req);
      switch (match[2]) {
        case "pause": await runtime.pause(id); break;
        case "resume": await runtime.resume(id); break;
        case "cancel": await runtime.cancel(id); break;
        case "confirm":
          if (!Number.isSafeInteger(input.revision) || typeof input.digest !== "string") throw new Error("Confirm requires the displayed brief revision and digest");
          await runtime.confirm(id, input.revision as number, input.digest); break;
        case "messages":
          if (Object.hasOwn(input, 'assistant') || Object.hasOwn(input, 'collaborators')) {
            throw new AssistantError(409, 'An existing task keeps its original assistant selection. Select roles for a new task.');
          }
          if (typeof input.message !== "string" || (input.requestId !== undefined && typeof input.requestId !== "string")) throw new Error("Expected message and optional requestId strings");
          await runtime.followUp(id, input.message, input.requestId); break;
        default: return send(404, { error: "Not found" });
      }
      return send(200, { ok: true });
    } catch (error) {
      const details = error && typeof error === 'object' ? error as {status?:unknown;code?:unknown} : {};
      const status = typeof details.status === 'number' && details.status >= 400 && details.status < 600 ? details.status : details.code === 'ENOENT' ? 404 : 400;
      send(status, { error: errorText(error), ...(error instanceof MemoryMutationError && error.current ? { current: error.current } : {}) });
    }
  });
  try {
    const extensions = config.computer ? [await computer.connect(config.computer)] : [];
    if(config.computer)await attachWindowsDesktopHold(config.dataDir,config.computer,computer);
    const named = Object.entries(config.browserProfiles ?? {});
    const sessions = new Set<string>();
    if (named.length && computer.browserKey()) {
      const session = computer.browserSession();
      if (!session) throw new Error('The default browser must identify its fixed session before adding named profiles.');
      sessions.add(session);
    }
    for (const [name, driver] of named) {
      if (!browserProfilePattern.test(name)) throw new Error('Invalid browser profile name.');
      const profile = new ComputerBridge(true);
      browserProfiles.set(name, profile);
      runtimeProfiles.set(name,profile);
      try { await profile.connect(driver); }
      catch {
        await profile.close();
        console.warn('Browser profile ' + name + ' is unavailable at startup.');
        continue;
      }
      await attachWindowsDesktopHold(config.dataDir,driver,profile);
      const session = profile.browserSession();
      if (!session) throw new Error('Browser profile ' + name + ' must identify a fixed browser session.');
      if (sessions.has(session)) throw new Error('Browser profiles cannot use the same browser session.');
      sessions.add(session);
    }
    for(const entry of await cloudComputers.restoreDesktops())console.warn('Cloud desktop '+entry.profile+' is unavailable: '+entry.problem);
    const models = options?.models ?? await persistentCloudModels();
    runtime = new LocalRuntime(config, { ...options, models,pages:savedPages, extensions: [...extensions, ...(options?.extensions ?? [])],
      nativeRoutineAdmission:(origin,workspace,revision,messageId)=>devices.workflowScheduleAdmission(origin,workspace,revision,messageId),
      remoteComputerRequest:async(peer,path,body,signal)=>{try{return await nativeComputerLinks.request(peer,path,body,signal)??await options?.remoteComputerRequest?.(peer,path,body,signal);}
        catch(error){if(error instanceof NativeComputerLinkError)throw new RemoteComputerError(error.status,error.message,error.kind);throw error;}},
      remoteComputerRouteInfo:async peer=>await nativeComputerLinks.routeInfo(peer)??await options?.remoteComputerRouteInfo?.(peer),
      computer: config.computer ? computer : options?.computer, browserProfiles:runtimeProfiles });
    workboard = createWorkboardAccess(runtime.workItems, runtime.calendars, devices, `http://127.0.0.1:${config.port}`, body);
    projectModels = createProjectModelAccess(runtime.providers, config.model, `http://127.0.0.1:${config.port}`, body);
    projectMcp = createProjectMcpAccess(runtime.mcp, { gmail:runtime.gmail, calendar:runtime.calendars },
      `http://127.0.0.1:${config.port}`, body);
    snapshotsBrowser = createWorkspaceSnapshotAccess(runtime, `http://127.0.0.1:${config.port}`, body);
    mcpConnections = createMcpConnectionsAccess(runtime.mcp, `http://127.0.0.1:${config.port}`, body);
    projectAssistants = createProjectAssistantsAccess(runtime.assistants, models, `http://127.0.0.1:${config.port}`, body,
      workspace => runtime!.skillCatalog(workspace), workspace => runtime!.computerProfiles(workspace).map(({ name, connected }) => ({ name, connected })),
      workspace => runtime!.providers.selected(config.model, workspace));
    assistantTeams=createAssistantTeamsAccess(runtime,`http://127.0.0.1:${config.port}`,body);
    voiceCalls=createVoiceCallAccess(runtime,`http://127.0.0.1:${config.port}`,body);
    pagesBrowser=createSavedPagesAccess(savedPages,runtime,pagePreviews,`http://127.0.0.1:${config.port}`,req=>body(req,820000),organizations);
    const templateAccess: TemplateRequestAccess = async (peer, slug, expected, work) => {
      const admitted = await devices.withPairedDevice(peer.tokenHash, async device => {
        if (device.accountId !== peer.accountId || device.deviceId !== peer.deviceId) throw new ShareError('The original requesting device changed.', 403);
        if (!device.sharedTemplates?.some(grant => grant.slug === slug && grant.files === true)) throw new ShareError('A current template files grant is required for installation requests.', 403);
        const source = await templates.read(slug);
        if (expected !== undefined && source.digest !== expected) throw new ShareError('The original requested template version changed or was withdrawn.', 409);
        return { value: await work(source) };
      });
      if (!admitted) throw new ShareError('The original installation requester is no longer paired.', 401);
      return admitted.value;
    };
    templateRequests = new TemplateInstallRequests(config.dataDir, templates, runtime, templateAccess);
    templateVersions = new TemplateVersions(config.dataDir, templates, runtime);
    templateBrowser = createTemplateInstallAccess(templateRequests, templateVersions, templates, runtime, `http://127.0.0.1:${config.port}`, req => body(req, 1_100_000),remoteTemplateCatalog);
    computerWorkBrowser = createComputerWorkAccess(runtime.remoteComputerWork,nativeComputerLinks, `http://127.0.0.1:${config.port}`, body,cloudComputerBrowser.link,nativeMobile);
    organizationBrowser = createOrganizationAccess(organizations, runtime, devices, templates, savedPages, `http://127.0.0.1:${config.port}`, body);
    subscriptionBrowser = createSubscriptionAccess(runtime, `http://127.0.0.1:${config.port}`, body);
    gmailWatchBrowser=createGmailWatchAccess(runtime,`http://127.0.0.1:${config.port}`,body);
    calendarWatchBrowser=createCalendarWatchAccess(runtime,`http://127.0.0.1:${config.port}`,body);
    browserLoginBrowser=createBrowserLoginAccess(runtime,`http://127.0.0.1:${config.port}`,req=>body(req,16_384));
    modelLogins = createModelLoginAccess(
      models,
      `http://127.0.0.1:${config.port}`,
      config.remoteOrigin,
      req => body(req, 16_384),
    );
    dailyBudgetBrowser = createDailyBudgetAccess(runtime.dailyBudget, `http://127.0.0.1:${config.port}`, body);
    teachingBrowser = createTeachingAccess(
      runtime.teaching,
      `http://127.0.0.1:${config.port}`,
      req => body(req, 32_768),
    );
    workbench = createWorkbenchAccess(runtime, `http://127.0.0.1:${config.port}`, body, {
      workboard: workboard.link,
      model: projectModels.link,
      modelLogin: async () => modelLogins.create(),
      dailyBudget: async () => dailyBudgetBrowser.link(),
      teaching: teachingBrowser.link,
      assistants: projectAssistants.link,
      teams: assistantTeams.link,
      mcp: projectMcp.link,
      pages: pagesBrowser.link,
      templates: templateBrowser.link,
      computers: computerWorkBrowser.link,
      organizations: organizationBrowser.link,
      subscriptions: subscriptionBrowser.link,
      gmailWatches: gmailWatchBrowser.link,
      calendarWatches: calendarWatchBrowser.link,
      logins: browserLoginBrowser.link,
    }, pagePreviews.issue);
    remote = createRemoteHandler(runtime,{directory:join(config.dataDir,'remote'),origin:config.remoteOrigin ?? `http://127.0.0.1:${config.port}`,
      computers:config.remoteComputers,devices:()=>devices.credentials(),sharedDevices:devices,nativeClients:nativeMobile,assistantSettings:projectAssistants.settings,organizations,templates,templateRequests,pages:savedPages,cloudDesktops:sharedCloudDesktops,cloudManagement:sharedCloudManagement,systemDesktops:sharedSystemDesktops,...(config.nativeMobile?.pushRelayOrigin?{nativePush:{relayOrigin:config.nativeMobile.pushRelayOrigin,computerId:String((await nativeMobile.status()).id)}}:{}),push:config.remotePush && Boolean(config.remoteOrigin)});
    cloudDesktopViewer.attach(server);
    pairedCloudViewer?.attach(server);
    await nativeMobile.attach(server);
    server.on('upgrade',(request,socket)=>{const path=URL.parse(request.url??'/',`http://127.0.0.1:${config.port}`)?.pathname;if(path!==cloudDesktopViewer.channel&&(!pairedCloudViewer||path!==pairedCloudViewer.channel)&&!(config.nativeMobile&&path==='/native/channel'))socket.destroy();});
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(config.port, "127.0.0.1", resolve); });
    await quarantineLegacyRemoteTasks(runtime,join(config.dataDir,'remote'));
    await runtime.recover();
    await runtime.localSetup();
    ready = true;
    if (config.remotePush && config.remoteOrigin || config.nativeMobile?.pushRelayOrigin) {
      pushTimer = setInterval(() => {
        if (pushRun) return;
        pushRun = remote.pollPush()?.catch(() => console.error("Could not check remote push updates."))
          .finally(() => { pushRun = undefined; });
      }, 5000);
      pushTimer.unref();
    }
    if (config.githubIssuePolling?.length) {
      githubRun = watchGithubIssues(config.dataDir, config.githubIssuePolling, runtime.routines, githubAbort.signal, config.githubIssueTokenEnv)
        .catch(error => console.error("GitHub issue watcher stopped. " + errorText(error)));
    }
  } catch (error) {
    server.close();
    await nativeComputerLinks.close();
    await cloudDesktopViewer.close();
    sharedCloudDesktops?.close();sharedCloudManagement.close();sharedSystemDesktops.close();await pairedCloudViewer?.close();
    await cloudComputers.close();
    await runtime?.close();
    await nativeMobile.close();
    await closeComputers();
    await release();
    throw error;
  }
  let closing = false;
  return {
    runtime,
    async close() {
      if (closing) return;
      closing = true;
      ready = false;
      clearInterval(pushTimer);
      modelLogins?.close();
      githubAbort.abort();
      await remoteTemplateCatalog.close();
      await nativeComputerLinks.close();
      await cloudDesktopViewer.close();
      sharedCloudDesktops?.close();sharedCloudManagement.close();sharedSystemDesktops.close();await pairedCloudViewer?.close();
      await cloudComputers.close();
      await nativeMobile.close();
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
      try { await Promise.all([pushRun, githubRun]); await runtime!.close(); await closeComputers(); } finally { await release(); }
    },
  };
}
