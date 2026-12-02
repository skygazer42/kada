import { randomBytes } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { relative } from 'node:path';
import type { EntryId } from '@earendil-works/pi-durable';
import { artifactList, artifactTarget, openLocalPath } from './artifacts.js';
import { createLocalBrowserSessions } from './local-browser-sessions.js';
import { memoryProject } from './memory-sources.js';
import type { createPagePreviews } from './page-preview.js';
import type { LocalRuntime, TaskMeta } from './runtime.js';
import { taskView } from './task-view.js';
import { workbenchPage } from './workbench-page.js';
import { Workspace } from './workspace.js';
import { workQueuePage, type WorkQueueAction } from './task-threads.js';
import { documentContext } from './document-input.js';

const prefix = '/workbench';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const requestPattern = /^[A-Za-z0-9_-]{1,120}$/;
const readable = (task: TaskMeta, project: string) => task.workspace === project && !task.remotePolicy && !task.room;
const viewHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
type Link = (workspace: string) => Promise<{ url: string }>;

async function taskMessage(input: Record<string, unknown>, project: string) {
  if (typeof input.message !== 'string' || !input.message.trim() || input.message.length > 32_000 || input.message.includes('\0')) {
    throw new Error('请输入 32000 字符以内的消息。');
  }
  if (input.reference === undefined) return input.message;
  if (typeof input.reference !== 'string' || !input.reference.trim() || input.reference.length > 4096 || /[\r\n\0]/.test(input.reference)) {
    throw new Error('请输入工作区里的文件路径。');
  }
  const workspace = await Workspace.open(project, { create: false });
  const file = await workspace.path(input.reference);
  if (!(await lstat(file)).isFile()) throw new Error('请选择工作区里的文件。');
  const reference = relative(workspace.root, file);
  const context = await documentContext(workspace, [file]);
  return input.message + '\n\n工作区资料：' + reference + context;
}

export function createWorkbenchAccess(runtime: LocalRuntime, origin: string,
  readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>, links: Readonly<Record<string, Link>>,
  issuePage: ReturnType<typeof createPagePreviews>['issue']) {
  const host = new URL(origin).host;
  const sessions = createLocalBrowserSessions();
  const findTask = (id: string) => runtime.metadata(id).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  });

  async function link(input: unknown) {
    if (typeof input !== 'string' || !input.trim()) throw new Error('请选择本机工作区。');
    const workspace = await Workspace.open(input, { create: false });
    if (!(await lstat(workspace.root)).isDirectory()) throw new Error('工作区必须是文件夹。');
    return { url: origin + prefix + '?open#' + sessions.ticket(workspace.root) };
  }

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const path = url.pathname;
    if (path !== prefix && !path.startsWith(prefix + '/')) return false;
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { ...viewHeaders, 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
      return true;
    };
    if (req.headers.host !== host || req.headers.origin && req.headers.origin !== origin) return send(403, { error: '请从 Kada 打开本机工作台。' });
    if (path === prefix && req.method === 'GET') {
      const nonce = randomBytes(18).toString('base64url');
      res.writeHead(200, { ...viewHeaders, 'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; frame-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'` });
      res.end(workbenchPage.replace('__WORKBENCH_NONCE__', nonce));
      return true;
    }
    if (path === prefix + '/icon.svg' && req.method === 'GET') {
      const asset = await readFile(new URL('../docs/brand/kada-icon.svg', import.meta.url));
      res.writeHead(200, { ...viewHeaders, 'Content-Type': 'image/svg+xml', 'Content-Security-Policy': "default-src 'none'" });
      res.end(asset);
      return true;
    }
    if (path === prefix + '/session' && req.method === 'POST') {
      const { ticket } = await readBody(req);
      const token = sessions.exchange(ticket);
      return token ? send(200, { token }) : send(401, { error: '工作台链接已过期，请从 Kada 重新打开。' });
    }
    const project = sessions.scope(req.headers.authorization);
    if (!project) return send(401, { error: '请从 Kada 打开工作台。' });
    if ((await Workspace.open(project, { create: false })).root !== project) return send(409, { error: '工作区位置已变化，请重新打开。' });
    if (path === prefix + '/brief' && req.method === 'GET') {
      return send(200, await runtime.dailyBrief.refresh(project, true));
    }
    if (path === prefix + '/brief/settings' && req.method === 'POST') {
      return send(200, await runtime.dailyBrief.settings(project, await readBody(req)));
    }
    if (path === prefix + '/brief/dismiss' && req.method === 'POST') {
      const input = await readBody(req);
      if (Object.keys(input).length !== 1 || typeof input.key !== 'string') {
        return send(400, { error: '请选择原简报事项。' });
      }
      return send(200, await runtime.dailyBrief.dismiss(project, input.key));
    }

    if (path === prefix + '/threads' && req.method === 'GET') {
      const rows = await runtime.list('all', project);
      const threads = rows.map(row => ({ id: row.id, title: row.thread?.title ?? row.objective, status: row.status, group: row.group, createdAt: row.createdAt }));
      return send(200, {
        workspace: project,
        project: await memoryProject(project),
        threads,
        inbox: await runtime.notifications(project),
        brief: await runtime.dailyBrief.refresh(project),
      });
    }
    if (path === prefix + '/threads' && req.method === 'POST') {
      const input = await readBody(req);
      if (typeof input.id !== 'string' || !uuid.test(input.id)) return send(400, { error: '缺少新会话 ID。' });
      const existing = await findTask(input.id);
      if (existing && !readable(existing, project)) return send(404, { error: '在当前工作区找不到此会话。' });
      const task = await runtime.create(await taskMessage(input, project), project, [], { id: input.id, prepare: true, chat: true });
      return send(201, { id: task.id });
    }
    const destination = /^\/workbench\/links\/([a-z]+)$/.exec(path)?.[1];
    if (req.method === 'POST' && destination && Object.hasOwn(links, destination)) {
      return send(200, await links[destination]!(project));
    }

    const route = /^\/workbench\/threads\/([a-f0-9-]{36})(?:\/(messages|confirm|read|pause|resume|cancel|queue\/(?:initial|work-\d+)\/(?:cancel|retry|edit|up|down|stop)|approvals\/(?:[a-f0-9-]{36}:)?\d+\/(?:allow|deny)|files\/(\d+)\/(preview|open)))?$/.exec(path);
    if (!route || !uuid.test(route[1]!)) return send(404, { error: '当前工作台没有该入口。' });
    const [, id, action, index, fileAction] = route;
    const meta = await findTask(id!);
    if (!meta || !readable(meta, project)) return send(404, { error: '在当前工作区找不到此会话。' });
    if (!action && req.method === 'GET') {
      const cursor = url.searchParams.get('before');
      const before = cursor === null ? undefined : Number(cursor);
      if (before !== undefined && (!Number.isSafeInteger(before) || before <= 0)) return send(400, { error: '无效的历史记录位置。' });
      const history = await runtime.sharedThreadMessages(meta.id, before as EntryId | undefined);
      const messages = history.messages.filter(message => message.role !== 'user' || !message.text.startsWith('USER_CONFIRMED_BRIEF '));
      if (before !== undefined) return send(200, { messages, before: history.before });
      const status = await runtime.status(meta.id);
      const queueOffset=Number(url.searchParams.get('queueOffset')??0);
      if(!Number.isSafeInteger(queueOffset)||queueOffset<0)return send(400,{error:'无效的队列分页位置。'});
      const { brief, briefDigest, budget, resumeBudget, question, userQuestion, reason, progress, delivery } = taskView(status);
      const files = (await artifactList(status,true)).filter(file=>'deliveryId' in file||status.status==='completed').map(file => {
        const { index: fileIndex, name, state } = file;
        const identity='deliveryId' in file?{deliveryId:file.deliveryId}:{};
        return state === 'verified' ? { index: fileIndex, name, state,...identity, sha256: file.sha256 } : { index: fileIndex, name, state,...identity };
      });
      return send(200, { id: status.id, title: status.thread?.title ?? status.objective, status: status.status,workspace:status.workspace,thread:status.thread,
        brief, briefDigest, budget, resumeBudget, question, userQuestion, reason, progress,
        delivery: delivery ? { summary: delivery.summary, verification: delivery.verification } : null,
        approvals:(await runtime.approvals(meta.id)).filter(action=>!action.member),control:status.control,
        workQueue:status.workThreadContinuations?workQueuePage(status,status.workQueue,queueOffset,status.goal):null,
        files, before: history.before, messages, archived: Boolean(meta.thread?.archivedAt) });
    }
    if (req.method !== 'POST' || !action) return send(405, { error: '当前请求不支持该操作。' });
    const input = await readBody(req);
    const queue=/^queue\/(initial|work-\d+)\/(cancel|retry|edit|up|down|stop)$/.exec(action);
    if(queue){
      const fields=['requestId','stateVersion',...(queue[2]==='edit'?['message','budget']:queue[2]==='up'||queue[2]==='down'?['orderVersion']:[])];
      if(Object.keys(input).some(key=>!fields.includes(key))||typeof input.requestId!=='string'||!requestPattern.test(input.requestId)||typeof input.stateVersion!=='string'||!/^[a-f0-9]{64}$/.test(input.stateVersion))return send(400,{error:'请核对当前待办及状态版本。'});
      return send(200,await runtime.decideOwnerWorkQueue(meta.id,queue[1]!,queue[2] as WorkQueueAction,input,project));
    }
    const approval=/^approvals\/((?:[a-f0-9-]{36}:)?\d+)\/(allow|deny)$/.exec(action);
    if(approval){
      if(Object.keys(input).some(key=>key!=='digest')||typeof input.digest!=='string'||!/^[a-f0-9]{64}$/.test(input.digest))return send(400,{error:'请核对当前动作参数与摘要。'});
      const original=(await runtime.approvals(meta.id)).find(item=>item.id===approval[1]&&!item.member);
      if(!original)return send(404,{error:'当前工作区会话没有这项动作审批。'});
      await runtime.decideApproval(meta.id,original.id,approval[2] as 'allow'|'deny',input.digest);
      return send(200,{ok:true});
    }
    switch (action) {
      case 'messages': {
        const { questionId, requestId } = input;
        if (typeof requestId !== 'string' || !requestPattern.test(requestId)) return send(400, { error: '缺少消息请求 ID。' });
        if (questionId !== undefined && (typeof questionId !== 'string' || !/^\d{1,20}$/.test(questionId))) {
          return send(400, { error: '请重新读取当前待答问题。' });
        }
        const message = await taskMessage(input, project);
        if (typeof questionId === 'string') {
          const question = (await runtime.status(meta.id)).userQuestion;
          if (question?.credential || question?.browserSignIn) return send(409, { error: '请在本机终端处理这项请求。' });
          await runtime.answerQuestion(meta.id, questionId, requestId, message);
        } else await runtime.followUp(meta.id, message, requestId);
        break;
      }
      case 'confirm':
        if (typeof input.revision !== 'number' || !Number.isSafeInteger(input.revision) || typeof input.digest !== 'string') {
          return send(400, { error: '请确认当前显示的方案版本。' });
        }
        await runtime.confirm(meta.id, input.revision, input.digest);
        break;
      case 'pause': await runtime.pause(meta.id); break;
      case 'resume': await runtime.resume(meta.id); break;
      case 'cancel': await runtime.cancel(meta.id); break;
      case 'read': await runtime.readTaskNotifications(meta.id); break;
      default: {
        const status = await runtime.status(meta.id);
        if(input.deliveryId!==undefined&&(typeof input.deliveryId!=='string'||!/^[A-Za-z0-9_-]{1,120}$/.test(input.deliveryId)))return send(400,{error:'请选择原交付文件。'});
        const artifact = await artifactTarget(status, Number(index),input.deliveryId as string|undefined);
        if (artifact.sha256 !== input.sha256) return send(409, { error: '文件版本已变化，请重新查看交付。' });
        if (fileAction === 'open') {
          await openLocalPath(artifact.path, artifact.kind);
          break;
        }
        if (artifact.kind === 'file' && /\.html?$/i.test(artifact.name)) {
          const preview = await issuePage(status, artifact.index,input.deliveryId as string|undefined);
          return send(200, { kind: 'page', url: preview.url + '/document', openUrl: preview.url });
        }
        if (artifact.kind === 'file' && /\.(txt|md|csv|json)$/i.test(artifact.name) && artifact.bytes <= 1_048_576) {
          const snapshot = await (await Workspace.open(artifact.workspace, { create: false })).readSnapshot(artifact.path);
          if (snapshot.file.sha256 !== artifact.sha256) return send(409, { error: '文件已在验收后变化。' });
          return send(200, { kind: 'text', text: snapshot.text });
        }
        return send(200, { kind: 'file' });
      }
    }
    return send(200, { ok: true });
  }
  return { link, handle };
}
