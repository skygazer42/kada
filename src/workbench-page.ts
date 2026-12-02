import { kadaWebTheme } from './web-theme.js';

export const workbenchPage = String.raw`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Kada 工作台</title>
  <style>
    ${kadaWebTheme}
    :root { --preview-width: clamp(320px, 30vw, 420px); }
    body { display: grid; place-items: center; }
    button { border: 0; background: none; }
    h1, h2, p { margin: 0; }
    svg { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.65; stroke-linecap: round; stroke-linejoin: round; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    .app {
      height: min(920px, calc(100dvh - 2 * var(--window-gutter)));
      position: relative; overflow: hidden; display: grid; grid-template-columns: 216px minmax(0, 1fr);
    }
    .app.sidebar-closed { grid-template-columns: minmax(0, 1fr); }
    .sidebar { min-height: 0; display: flex; flex-direction: column; gap: 13px; padding: 17px 11px 13px;
      background: var(--sidebar); border-right: 1px solid var(--line); }
    .sidebar-closed .sidebar { display: none; }
    .brand { display: flex; align-items: center; gap: 8px; padding: 0 7px 9px; font-size: 19px; font-weight: 670; letter-spacing: -.045em; }
    .brand img { width: 32px; height: 32px; }
    .navigation { display: grid; gap: 2px; }
    .nav-button, .thread-button, .file-row, .inbox-row {
      width: 100%; display: flex; align-items: center; text-align: left; gap: 8px;
      min-height: 36px; padding: 6px 9px; border-radius: 7px;
    }
    .nav-button:hover, .thread-button:hover { background: var(--hover); }
    .nav-button[aria-current], .thread-button[aria-current] { background: var(--selected); font-weight: 650; }
    .nav-button small { margin-left: auto; color: var(--muted); }
    .project { min-height: 0; display: flex; flex-direction: column; gap: 5px; border-top: 1px solid var(--line); padding-top: 13px; }
    .project-label { padding: 0 9px; font-size: 13px; color: var(--muted); }
    .project-name { display: flex; align-items: center; gap: 8px; padding: 3px 9px; min-width: 0; font-weight: 620; }
    .project-name span, .thread-button span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .threads { overflow: auto; }
    .thread-button { font-size: 13px; }
    .thread-button svg { color: var(--muted); }
    .main { display: grid; grid-template-rows: 53px minmax(0, 1fr); min-width: 0; min-height: 0; }
    .toolbar { display: grid; grid-template-columns: 82px minmax(0, 1fr) 82px; align-items: center; gap: 6px;
      padding: 0 12px; background: var(--toolbar); border-bottom: 1px solid var(--line); }
    .toolbar h1 { text-align: center; font-size: 15px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .toolbar-end { display: flex; justify-content: flex-end; gap: 3px; }
    .icon-button { width: 34px; height: 34px; display: inline-grid; place-items: center; border-radius: 8px; color: #394959; }
    .icon-button:hover, .subtle:hover { background: var(--hover); }
    .stage { position: relative; min-height: 0; display: grid; grid-template-rows: minmax(0, 1fr) auto; }
    .scroll { overflow: auto; min-width: 0; padding: clamp(16px, 3vw, 36px) 24px 20px; }
    .column, .composer, .form-error { width: min(100%, 770px); margin-inline: auto; }
    .column { display: flex; flex-direction: column; gap: 16px; }
    .message { display: flex; align-items: flex-start; gap: 9px; }
    .message.user { justify-content: flex-end; }
    .message img { width: 26px; height: 26px; margin-top: 3px; flex: none; }
    .message p { max-width: min(90%, 610px); padding: 8px 12px; border-radius: 13px; white-space: pre-wrap; overflow-wrap: anywhere; }
    .message.user p { background: var(--tint); }
    .message.assistant p { padding-inline: 0; }
    .inline-state { align-self: stretch; margin-left: 35px; }
    .delivery { position: relative; }
    .delivery-avatar { position: absolute; left: -35px; top: 1px; width: 26px; height: 26px; }
    .delivery > p { overflow-wrap: anywhere; }
    .delivery details { margin-top: 4px; }
    .status-text { color: var(--muted); font-size: 13px; white-space: pre-line; overflow-wrap: anywhere; }
    .brief { padding: 13px 15px; background: var(--panel); border: 1px solid var(--line); border-radius: var(--panel-radius); }
    .brief h2 { font-size: 15px; margin-bottom: 4px; font-weight: 650; }
    .brief p { overflow-wrap: anywhere; }
    .brief-section { margin-top: 7px; }
    .brief ul { margin: 4px 0; padding-left: 20px; }
    .actions { display: flex; gap: 7px; align-items: center; flex-wrap: wrap; margin-top: 9px; }
    .primary, .subtle { display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      min-height: 34px; padding: 5px 10px; border-radius: 7px; font-weight: 620; }
    .primary { background: var(--primary); color: white; }
    .primary:hover { background: var(--primary-hover); }
    .subtle { color: #394f67; }
    .file-row, .inbox-row { border: 1px solid var(--line); background: var(--panel); }
    .file-row:hover, .inbox-row:hover { background: var(--hover); }
    .file-row { gap: 9px; margin-top: 7px; }
    .file-row span:first-of-type { flex: 1; overflow-wrap: anywhere; }
    .file-row small { white-space: nowrap; color: var(--muted); }
    .empty { margin: clamp(25px, 11vh, 104px) auto 0; text-align: center; padding: 10px; }
    .empty img { width: 65px; height: 65px; margin-bottom: 9px; }
    .empty h2 { font-size: 23px; font-weight: 650; letter-spacing: -.04em; }
    .empty p { color: var(--muted); margin-top: 6px; }
    .composer-area { padding: 1px 24px 22px; }
    .composer { display: flex; align-items: flex-end; gap: 4px; padding: 7px; border: 1px solid #d5dfec;
      background: #fbfdff; border-radius: 14px; box-shadow: 0 3px 11px #365d8010; }
    .composer:focus-within { border-color: #94aac1; }
    .composer textarea { width: 100%; min-width: 0; display: block; min-height: 34px; max-height: 180px; resize: vertical;
      padding: 6px 7px 4px; background: transparent; border: 0; outline-offset: -1px; }
    .composer textarea::placeholder { color: var(--muted); }
    .send { width: 34px; height: 34px; flex: none; display: grid; place-items: center; border-radius: 50%; background: var(--primary); color: white; }
    .send:hover:not(:disabled) { background: var(--primary-hover); }
    .form-error { color: var(--error); font-size: 13px; padding: 4px 4px 8px; overflow-wrap: anywhere; }
    .reference { color: var(--muted); font-size: 13px; padding: 4px 7px; overflow-wrap: anywhere; }
    .quicklook, .modal { padding: 12px; }
    .quicklook { position: absolute; margin: 0; inset: 24px 20px auto auto; width: var(--preview-width); max-height: calc(100% - 44px); z-index: 3; }
    .quicklook:modal, .modal { position: fixed; inset: 0; margin: auto; width: min(440px, calc(100vw - 28px)); max-height: calc(100dvh - 28px); }
    .dialog-bar { display: flex; gap: 5px; justify-content: flex-end; align-items: center; min-height: 36px; margin-bottom: 8px; }
    .dialog-bar h2 { font-weight: 650; font-size: 14px; margin-right: auto; }
    .file-name { color: var(--muted); font-size: 13px; padding: 0 6px 6px; overflow-wrap: anywhere; }
    .preview-content iframe { display: block; border: 0; width: 100%; height: min(38vh, 345px); min-height: 235px; background: white; border-radius: 9px; }
    .preview-content pre { margin: 0; padding: 12px; max-height: 48vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere;
      border-radius: 9px; background: white; font: 13px/1.65 "IBM Plex Mono", "Cascadia Mono", monospace; }
    .preview-content p { padding: 6px; color: var(--muted); }
    .modal label { display: block; margin: 4px 0; }
    .modal input, .modal textarea { width: 100%; border: 1px solid var(--line); border-radius: 8px; padding: 8px; background: white; }
    .modal textarea { min-height: 140px; resize: vertical; }
    .settings { display: grid; gap: 3px; }
    .settings button { justify-content: flex-start; }
    .inbox { overflow: auto; padding: 25px; }
    .inbox-row { flex-direction: column; align-items: flex-start; gap: 3px; overflow-wrap: anywhere; }
    @media (min-width: 1000px) {
      .stage.preview-open .scroll, .stage.preview-open .composer-area { margin-right: calc(var(--preview-width) + 13px); }
    }
    @media (max-width: 900px) {
      .app { grid-template-columns: 172px minmax(0, 1fr); }
    }
    @media (max-width: 680px) {
      body { padding: 0; }
      .app { border: 0; border-radius: 0; width: 100%; height: 100dvh; grid-template-columns: minmax(0, 1fr); }
      .sidebar { position: absolute; z-index: 4; inset: 53px auto 0 0; width: min(255px, 85vw); box-shadow: 16px 0 28px #365d8029; }
      .toolbar { padding-inline: 8px; }
      .scroll, .inbox { padding: 16px 12px; }
      .composer-area { padding: 0 12px 13px; }
      .composer textarea, .modal input { font-size: 16px; }
      .inline-state { margin-left: 0; }
      .delivery-avatar { display: none; }
    }
  </style>
</head>
<body class="kada-desktop">
  <svg hidden aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
    <symbol id="i-pane" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M9 5v14"/></symbol>
    <symbol id="i-add" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol>
    <symbol id="i-inbox" viewBox="0 0 24 24"><path d="M5 5h14l3 8v6H2v-6zM2 13h6l1 3h6l1-3h6"/></symbol>
    <symbol id="i-folder" viewBox="0 0 24 24"><path d="M3 6h6l2 2h10v11H3z"/></symbol>
    <symbol id="i-file" viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/></symbol>
    <symbol id="i-sliders" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/><circle cx="8" cy="7" r="2" fill="white"/><circle cx="15" cy="12" r="2" fill="white"/><circle cx="10" cy="17" r="2" fill="white"/></symbol>
    <symbol id="i-refresh" viewBox="0 0 24 24"><path d="M19.5 10a8 8 0 1 0 .3 4M20 4v6h-6"/></symbol>
    <symbol id="i-clip" viewBox="0 0 24 24"><path d="M20 10l-8.8 8.8a4 4 0 0 1-5.7-5.6l8.8-8.9a2.6 2.6 0 1 1 3.7 3.7l-8.8 8.8a1.1 1.1 0 0 1-1.6-1.6l7.2-7.2"/></symbol>
    <symbol id="i-send" viewBox="0 0 24 24"><path d="M12 19V5m-6 6 6-6 6 6"/></symbol>
    <symbol id="i-close" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></symbol>
  </svg>
  <template id="file-icon"><svg aria-hidden="true"><use href="#i-file"/></svg></template>
  <div class="app kada-window" id="app">
    <aside class="sidebar" id="sidebar" aria-label="工作台导航">
      <div class="brand"><img src="/workbench/icon.svg" alt=""><span>Kada</span></div>
      <nav id="navigation" class="navigation" aria-label="工作台">
        <button type="button" id="new" class="nav-button"><svg aria-hidden="true"><use href="#i-add"/></svg>新对话</button>
        <button type="button" id="inbox" class="nav-button"><svg aria-hidden="true"><use href="#i-inbox"/></svg>收件箱 <small id="count"></small></button>
        <button type="button" id="workboard" class="nav-button"><svg aria-hidden="true"><use href="#i-folder"/></svg>工作看板</button>
      </nav>
      <section class="project">
        <p class="project-label">工作区</p>
        <p class="project-name"><svg aria-hidden="true"><use href="#i-folder"/></svg><span id="project">本机项目</span></p>
        <nav class="threads" id="threads" aria-label="最近会话"></nav>
      </section>
    </aside>
    <main class="main">
      <header class="toolbar">
        <div><button type="button" class="icon-button" id="toggle" aria-label="切换侧栏" aria-controls="sidebar" aria-expanded="true"><svg aria-hidden="true"><use href="#i-pane"/></svg></button></div>
        <h1 id="title">Kada 工作台</h1>
        <div class="toolbar-end">
          <button type="button" class="icon-button" id="refresh" aria-label="刷新"><svg aria-hidden="true"><use href="#i-refresh"/></svg></button>
          <button type="button" class="icon-button" id="settings" aria-label="项目设置"><svg aria-hidden="true"><use href="#i-sliders"/></svg></button>
        </div>
      </header>
      <section id="stage" class="stage" aria-label="会话">
        <div class="scroll" id="scroll"><div class="column" id="column"></div></div>
        <div class="composer-area">
          <p class="form-error" id="error" role="alert" hidden></p>
          <form class="composer" id="compose" hidden>
            <button type="button" class="icon-button" id="attach" aria-label="引用工作区文件"><svg aria-hidden="true"><use href="#i-clip"/></svg></button>
            <label for="message" class="sr-only">消息</label>
            <textarea id="message" rows="1" maxlength="32000" placeholder="给 Kada 发消息…" required></textarea>
            <button type="submit" class="send" id="send" aria-label="发送"><svg aria-hidden="true"><use href="#i-send"/></svg></button>
          </form>
          <p id="reference" class="composer-note reference" hidden></p>
        </div>
        <dialog class="quicklook" id="quicklook" aria-labelledby="quicklook-title">
          <div class="dialog-bar">
            <h2 id="quicklook-title">快速预览</h2>
            <button type="button" class="subtle" id="open-file">打开</button>
            <button type="button" class="icon-button" id="close-quicklook" aria-label="关闭快览"><svg aria-hidden="true"><use href="#i-close"/></svg></button>
          </div>
          <p class="file-name" id="preview-name"></p>
          <div class="preview-content" id="preview-content"></div>
        </dialog>
      </section>
      <section id="notices" class="inbox" hidden aria-label="收件箱"><div class="column" id="inbox-content"></div></section>
    </main>
  </div>
  <dialog class="modal" id="settings-dialog" aria-labelledby="settings-title">
    <div class="dialog-bar"><h2 id="settings-title">项目设置</h2><form method="dialog"><button class="icon-button" aria-label="关闭设置"><svg aria-hidden="true"><use href="#i-close"/></svg></button></form></div>
    <div class="settings">
      <button type="button" class="subtle" data-link="model">模型</button>
      <button type="button" class="subtle" data-link="modelLogin">连接 Pi 模型账号（本机生效）</button>
      <button type="button" class="subtle" data-link="dailyBudget">每日总预算</button>
      <button type="button" class="subtle" data-link="assistants">项目助手</button>
      <button type="button" class="subtle" data-link="teams">项目团队</button>
      <button type="button" class="subtle" data-link="mcp">MCP 工具</button>
        <button type="button" class="subtle" data-link="pages">页面与小应用</button>
        <button type="button" class="subtle" data-link="templates">模板安装</button>
        <button type="button" class="subtle" data-link="computers">跨电脑派工</button>
        <button type="button" class="subtle" data-link="organizations">组织与权限</button>
        <button type="button" class="subtle" data-link="subscriptions">应用事件订阅</button>
        <button type="button" class="subtle" data-link="gmailWatches">Gmail 推送订阅</button>
        <button type="button" class="subtle" data-link="calendarWatches">日历推送订阅</button>
        <button type="button" class="subtle" data-link="logins">网页登录</button>
        <button type="button" class="subtle" data-link="teaching">示范教助手</button>
    </div>
  </dialog>
  <dialog class="modal" id="reference-dialog" aria-labelledby="reference-title">
    <form method="dialog" id="reference-form">
      <div class="dialog-bar"><h2 id="reference-title">引用工作区文件</h2></div>
      <label for="reference-path">相对工作区的路径</label>
      <input id="reference-path" maxlength="4096" placeholder="资料/报价.pdf">
      <div class="actions"><button type="submit" class="primary">确定</button><button type="button" class="subtle" id="reference-cancel">取消</button></div>
    </form>
  </dialog>
  <dialog class="modal" id="queue-edit-dialog" aria-labelledby="queue-edit-title">
    <form id="queue-edit-form">
      <div class="dialog-bar"><h2 id="queue-edit-title">编辑待办</h2></div>
      <label for="queue-edit-message">完整要求</label><textarea id="queue-edit-message" required maxlength="32000" rows="5"></textarea>
      <label for="queue-edit-cost">费用估算上限（US$）</label><input id="queue-edit-cost" type="number" min="0" step="any" required>
      <label for="queue-edit-duration">时限（秒）</label><input id="queue-edit-duration" type="number" min="0.001" step="0.001" required>
      <label for="queue-edit-tokens">Token 上限（留空不限制）</label><input id="queue-edit-tokens" type="number" min="1" step="1">
      <p class="status-text">沿用原助手与项目，执行仍需确认新方案。</p>
      <p id="queue-edit-error" class="status-text" role="alert" hidden></p>
      <div class="actions"><button id="queue-edit-save" type="submit" class="primary">保存待办</button><button id="queue-edit-cancel" type="button" class="subtle">取消修改</button></div>
    </form>
  </dialog>
  <script nonce="__WORKBENCH_NONCE__">
    const route = '/workbench';
    const key = 'kada.workbench';
    const byId = id => document.getElementById(id);
    const field = byId('message');
    const quicklook = byId('quicklook');
    const wide = matchMedia('(min-width: 1000px)');
    const narrow = matchMedia('(max-width: 680px)');
    const statuses = {
      initializing: '正在准备', queued: '已排队', running: '执行中', verifying: '验收中',
      awaiting_confirmation: '等待确认', waiting_user: '等待答复', clarifying: '正在澄清',
      waiting_assistant: '等待协作结果', paused: '已暂停', budget_limited: '已达到预算上限',
      needs_attention: '需要处理', blocked: '执行受阻', failed: '执行失败', cancelled: '已取消',
      completed: '已交付', interrupted: '当前工作已停止'
    };
    const live = new Set(['initializing', 'queued', 'running', 'verifying']);
    let token = sessionStorage.getItem(key);
    let directory;
    let view = 'chat';
    let selected = new URL(location.href).searchParams.get('task');
    let current;
    let older = [];
    let before = null;
    let reference = '';
    let draft;
    let sending = false;
    const decidingApprovals = new Set();
    const decidingQueue = new Set();
    const queueRequests = new Map();
    let queueOffset = 0;
    let queueLoading = false;
    let queueError = '';
    let queueEdit;
    let loading = false;
    let selectionVersion = 0;
    let taskReadVersion = 0;
    let preview;

    function element(tag, text = '', className = '') {
      const node = document.createElement(tag);
      node.textContent = text;
      node.className = className;
      return node;
    }
    function button(text, action, className = 'subtle') {
      const node = element('button', text, className);
      node.type = 'button';
      node.addEventListener('click', action);
      return node;
    }
    function error(message = '') {
      const node = byId('error');
      node.textContent = message;
      node.hidden = !message;
    }
    async function api(path, payload) {
      const headers = token ? { Authorization: 'Bearer ' + token } : {};
      if (payload !== undefined) headers['Content-Type'] = 'application/json';
      const response = await fetch(route + path, {
        method: payload === undefined ? 'GET' : 'POST', headers,
        body: payload === undefined ? undefined : JSON.stringify(payload), signal: AbortSignal.timeout(25000)
      });
      const data = await response.json();
      if (response.status === 401) {
        sessionStorage.removeItem(key);
        token = null;
        byId('compose').hidden = true;
      }
      if (!response.ok) throw new Error(data.error || '请求失败');
      return data;
    }
    const taskPath = id => '/threads/' + encodeURIComponent(id);
    const connectionHint = '在终端运行 npm run harness -- workbench --workspace 路径，然后打开返回的链接。';

    function sidebar(open) {
      byId('app').classList.toggle('sidebar-closed', !open);
      byId('toggle').setAttribute('aria-expanded', String(open));
    }
    function renderSidebar() {
      const project = byId('project');
      project.textContent = directory.workspace.split(/[\\/]/).filter(Boolean).at(-1) || directory.workspace;
      project.title = directory.workspace;
      byId('threads').replaceChildren(...directory.threads.map(thread => {
        const node = button('', () => select(thread.id), 'thread-button');
        node.append(byId('file-icon').content.cloneNode(true), element('span', thread.title));
        node.title = thread.title;
        if (view === 'chat' && thread.id === selected) node.setAttribute('aria-current', 'true');
        return node;
      }));
      byId('count').textContent = directory.inbox.filter(event => !event.readAt).length || '';
      byId('inbox').toggleAttribute('aria-current', view === 'inbox');
    }
    function renderInbox() {
      const brief = directory.brief;
      const card = element('section', '', 'brief');
      card.append(element('h2', brief?.card?.day ? '每日简报 · ' + brief.card.day : '每日简报'));
      if (brief?.enabled && brief.card) {
        for (const row of brief.card.rows) {
          const item = element('article', '', 'inbox-row');
          const title = row.taskId
            ? button(row.title, () => select(row.taskId))
            : element('strong', row.title);
          item.append(title, element('span', row.detail, 'status-text'));
          item.append(button('本日略过', async () => {
            await api('/brief/dismiss', { key: row.key });
            await refreshDirectory();
          }));
          card.append(item);
        }
        for (const reason of brief.card.unavailable) card.append(element('p', reason, 'status-text'));
        if (!brief.card.rows.length) card.append(element('p', '当前没有需要汇总的新事项。', 'status-text'));
      } else {
        card.append(element('p', '开启后汇总本项目原任务、待办、会议与已授权的重要邮件，不额外调用模型。', 'status-text'));
      }

      const form = document.createElement("form");
      const enabled = document.createElement("input");
      enabled.type = "checkbox";
      enabled.checked = brief?.enabled === true;
      const enabledLabel = element('label', '启用此项目每日简报 ');
      enabledLabel.append(enabled);

      const zone = document.createElement("input");
      zone.value = brief?.settings?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
      zone.required = true;
      zone.setAttribute('aria-label', '简报 IANA 时区');
      const time = document.createElement("input");
      time.type = "time";
      time.value = brief?.settings?.morning || '08:00';
      time.required = true;
      time.setAttribute('aria-label', '简报时间');
      const save = element('button', '保存简报设置', 'subtle');
      save.type = "submit";
      form.append(enabledLabel, zone, time, save);
      form.addEventListener("submit", event => {
        event.preventDefault();
        save.disabled = true;
        void api('/brief/settings', {
          enabled: enabled.checked,
          timeZone: zone.value,
          morning: time.value,
        })
          .then(refreshDirectory)
          .catch(failure => error(failure.message))
          .finally(() => save.disabled = false);
      });
      card.append(form);
      const entries = directory.inbox.map(event => {
        const thread = directory.threads.find(item => item.id === event.taskId);
        const title = thread?.title || '任务通知';
        const node = event.taskId ? button('', async () => {
          await select(event.taskId);
          try { await api(taskPath(event.taskId) + '/read', {}); await refreshDirectory(); }
          catch (failure) { error(failure.message); }
        }, 'inbox-row') : element('div', '', 'inbox-row');
        node.append(element('strong', title), element('span', event.detail, 'status-text'));
        return node;
      });
      byId('inbox-content').replaceChildren(card,...(entries.length ? entries : [element('p', '暂无通知', 'status-text')]));
    }
    async function refreshDirectory() {
      directory = await api('/threads');
      renderSidebar();
      if (view === 'inbox') renderInbox();
    }
    function changeView(name) {
      view = name;
      byId('stage').hidden = name !== 'chat';
      byId('notices').hidden = name !== 'inbox';
      byId('title').textContent = name === 'inbox' ? '收件箱' : current?.title || (selected ? '会话' : '新对话');
      if (narrow.matches) sidebar(false);
      if (directory) renderSidebar();
    }
    function empty() {
      const node = element('div', '', 'empty');
      const icon = element('img');
      icon.src = route + '/icon.svg';
      icon.alt = '';
      node.append(icon, element('h2', token ? '今天，想做成什么？' : '打开本机工作台'));
      if (!token) node.append(element('p', connectionHint));
      return node;
    }
    function messageRow(message) {
      const row = element('div', '', 'message ' + message.role);
      if (message.role === 'assistant') {
        const avatar = element('img');
        avatar.src = route + '/icon.svg';
        avatar.alt = 'Kada';
        row.append(avatar);
      } else row.append(element('span', '你', 'sr-only'));
      row.append(element('p', message.text));
      return row;
    }
    function renderBrief(task) {
      const brief = task.brief;
      const card = element('section', '', 'inline-state brief');
      card.append(element('h2', '执行方案'), element('p', brief.outcome));
      if(task.thread?.sourceWorkspace)card.append(element('p','执行目录：'+task.workspace+'；来源项目：'+task.thread.sourceWorkspace+'。'+(task.thread.reportBack?'核验结果回传原聊天。':'未启用自动回传。')+'方案与应用动作在此目标项目确认。','status-text'));
      for (const [label, values] of [
        ['交付物', brief.deliverables], ['输入资料', brief.inputs], ['验收标准', brief.criteria.map(item => item.text)],
        ['执行范围', brief.scope], ['假设', brief.assumptions], ['待补充', brief.questions]
      ]) {
        if (!values.length) continue;
        const list = element('ul');
        list.replaceChildren(...values.map(value => element('li', value)));
        const section = element('div', '', 'brief-section');
        section.append(element('strong', label), list);
        card.append(section);
      }
      const budget = brief.budget;
      const limits = ['US$' + budget.maxEstimatedCostUsd + ' 总费用上限', budget.maxDurationMs / 60000 + ' 分钟'];
      if (budget.maxTotalTokens !== undefined) limits.push(budget.maxTotalTokens + ' token 上限');
      if (task.budget.priceKnown === false) limits.push('当前模型价格未知');
      else limits.push('已用 US$' + task.budget.estimatedCostUsd.toFixed(4));
      card.append(element('p', limits.join(' · '), 'status-text'));
      const commands = brief.criteria.flatMap(item => item.verification ? [item.verification.command] : []);
      if (commands.length) {
        const verification = element('details', '', 'status-text');
        verification.append(element('summary', '核验命令'), ...commands.map(command => element('p', command)));
        card.append(verification);
      }
      if (task.status === 'awaiting_confirmation') {
        const actions = element('div', '', 'actions');
        actions.append(button('确认并开始', () => taskAction(task.id, '/confirm', { revision: brief.revision, digest: task.briefDigest }), 'primary'));
        actions.append(button('调整方案', () => field.focus()));
        card.append(actions);
      }
      return card;
    }
    function renderApprovals(task) {
      const section=element('section','','inline-state');
      const labels={pending:'等待决定',allowed:'已允许一次',dispatching:'正在执行',completed:'已执行',denied:'已拒绝',uncertain:'结果待核对',expired:'已过期',stale:'任务已变化'};
      for(const action of task.approvals || []){
        const card=element('section','','brief');
        card.append(element('h2','应用动作审批'),element('p',(action.source?.name || task.title)+' · '+action.connection+'/'+action.tool));
        card.append(element('pre',JSON.stringify(action.arguments,null,2),'status-text'));
        card.append(element('p',(labels[action.status] || action.status)+' · 有效至 '+new Date(action.expiresAt).toLocaleString(),'status-text'));
        if(action.result)card.append(element('p',action.result,'status-text'));
        if(action.status==='pending'&&!action.decision&&task.control==='active'&&!task.archived){
          const actions=element('div','','actions'),busy=decidingApprovals.has(task.id+':'+action.id);
          for(const [decision,label] of [['allow','允许一次'],['deny','拒绝']]){
            const control=button(label,()=>decideAction(task.id,action,decision),decision==='allow'?'primary':'subtle');control.disabled=busy;actions.append(control);
          }card.append(actions,element('p','仅决定此动作；后续动作需要分别审核。','status-text'));
        }section.append(card);
      }return section;
    }
    async function decideAction(id,action,decision){
      const key=id+':'+action.id,version=selectionVersion;if(decidingApprovals.has(key))return;
      decidingApprovals.add(key);error();renderChat();
      try{await api(taskPath(id)+'/approvals/'+action.id+'/'+decision,{digest:action.digest});await refreshTask(id,version);}
      catch(failure){if(id===selected&&version===selectionVersion)error(failure.message);}
      finally{decidingApprovals.delete(key);if(id===selected&&version===selectionVersion)renderChat();}
    }
    function renderWorkQueue(task) {
      const queue=task.workQueue;if(!queue)return null;const refreshing=queueLoading||queueOffset!==queue.offset;
      const section=element('section','','inline-state');section.setAttribute('aria-label','工作队列');section.setAttribute('aria-busy',String(refreshing));
      section.append(element('h2','工作队列 · '+queue.total+' 项'),element('p','后续工作按顺序准备，执行仍需确认新方案。','status-text'));
      if(queue.current?.canStop){const work=queue.current,busy=decidingQueue.has(task.id+':'+work.id),stop=button(busy?'正在停止…':'停止当前工作',()=>decideQueue(task.id,work,'stop'));stop.disabled=busy||refreshing;section.append(element('p','停止当前工作会保留后续待办；已经发生的效果不会撤销。','status-text'),stop);}
      if(refreshing)section.append(element('p','正在读取队列…','status-text'));
      else if(!queue.items.length)section.append(element('p',queue.total?'此页暂无待办，请返回上一页。':'暂无待办工作。','status-text'));
      const labels={queued:'等待前项完成',blocked:'准备受阻',started:'当前工作'};
      for(const work of queue.items){
        const card=element('section','','brief'),busy=decidingQueue.has(task.id+':'+work.id);
        card.setAttribute('aria-busy',String(busy));card.append(element('h3',work.message.slice(0,120)),element('p',busy?'正在处理决定…':labels[work.status]||work.status,'status-text'));
        const limits=['US$'+work.budget.maxEstimatedCostUsd+' 上限',work.budget.maxDurationMs/60000+' 分钟'];if(work.budget.maxTotalTokens!==undefined)limits.push(work.budget.maxTotalTokens+' token');card.append(element('p','请求预算：'+limits.join(' · '),'status-text'));
        const detail=element('details');detail.append(element('summary','完整要求'),element('pre',work.message,'status-text'));card.append(detail);
        if(work.error)card.append(element('p',work.error,'status-text'));
        const actions=element('div','','actions');
        if(work.canEdit){const edit=button('编辑待办',()=>openQueueEditor(task.id,work));edit.disabled=busy||refreshing;edit.setAttribute('aria-label','编辑待办 '+work.message.slice(0,60));actions.append(edit);}
        for(const [action,label,allowed] of [['up','上移',work.canMoveUp],['down','下移',work.canMoveDown]])if(allowed){const move=button(label,()=>decideQueue(task.id,work,action,queue.orderVersion));move.disabled=busy||refreshing;move.setAttribute('aria-label',label+' '+work.message.slice(0,60));actions.append(move);}
        for(const [action,label,allowed] of [['cancel','取消待办',work.canCancel],['retry','重试准备',work.canRetry]])if(allowed){const control=button(label,()=>decideQueue(task.id,work,action));control.disabled=busy||refreshing;control.setAttribute('aria-label',label+' '+work.message.slice(0,60));actions.append(control);}
        card.append(actions);section.append(card);
      }
      if(queueError){const failure=element('p',queueError,'status-text');failure.setAttribute('role','alert');section.append(failure,button('刷新队列',()=>loadQueuePage(queue.offset)));}
      const pages=element('div','','actions');
      for(const [label,offset] of [['上一页',queue.previousOffset],['下一页',queue.nextOffset]])if(offset!==null){const control=button(label,()=>loadQueuePage(offset));control.disabled=refreshing;pages.append(control);}
      section.append(pages);return section;
    }
    async function loadQueuePage(offset){
      const id=selected,version=selectionVersion,previous=queueOffset;if(queueLoading)return;
      queueOffset=offset;queueLoading=true;queueError='';renderChat();
      try{await refreshTask(id,version);}
      catch(failure){if(id===selected&&version===selectionVersion){queueOffset=previous;queueError=failure.message;}}
      finally{if(id===selected&&version===selectionVersion){queueLoading=false;renderChat();}}
    }
    async function decideQueue(id,work,action,orderVersion){
      const key=id+':'+work.id,version=selectionVersion,offset=queueOffset;if(decidingQueue.has(key))return;let accepted=false;
      const intent=key+':'+work.stateVersion+':'+action+':'+(orderVersion||'');if(!queueRequests.has(intent))queueRequests.set(intent,crypto.randomUUID());
      decidingQueue.add(key);queueError='';renderChat();
      try{await api(taskPath(id)+'/queue/'+work.id+'/'+action,{requestId:queueRequests.get(intent),stateVersion:work.stateVersion,...(orderVersion?{orderVersion}:{})});accepted=true;queueRequests.delete(intent);await refreshTask(id,version);}
      catch(failure){if(id===selected&&version===selectionVersion){if(accepted)queueError='决定已提交，队列读取失败：'+failure.message;else if(offset===queueOffset)queueError=failure.message;if(!accepted)try{await refreshTask(id,version);}catch(refreshFailure){if(id===selected&&version===selectionVersion)queueError=failure.message+'；队列读取失败：'+refreshFailure.message;}}}
      finally{decidingQueue.delete(key);if(id===selected&&version===selectionVersion)renderChat();}
    }
    function openQueueEditor(id,work){
      queueEdit={id,work,selection:selectionVersion,saving:false};byId('queue-edit-message').value=work.message;byId('queue-edit-cost').value=work.budget.maxEstimatedCostUsd;byId('queue-edit-duration').value=work.budget.maxDurationMs/1000;byId('queue-edit-tokens').value=work.budget.maxTotalTokens??'';byId('queue-edit-error').hidden=true;byId('queue-edit-save').disabled=false;byId('queue-edit-cancel').disabled=false;byId('queue-edit-dialog').showModal();
    }
    async function saveQueueEditor(event){
      event.preventDefault();const record=queueEdit;if(!record||record.saving)return;const form=byId('queue-edit-form'),failure=byId('queue-edit-error');failure.hidden=true;
      const budget={maxEstimatedCostUsd:Number(byId('queue-edit-cost').value),maxDurationMs:Math.round(Number(byId('queue-edit-duration').value)*1000),...(byId('queue-edit-tokens').value===''?{}:{maxTotalTokens:Number(byId('queue-edit-tokens').value)})};
      if(!byId('queue-edit-message').value.trim()||!Number.isFinite(budget.maxEstimatedCostUsd)||budget.maxEstimatedCostUsd<=0){failure.textContent='请输入完整要求和大于 0 的费用估算上限。';failure.hidden=false;return;}
      const payload={stateVersion:record.work.stateVersion,message:byId('queue-edit-message').value,budget},fingerprint=JSON.stringify(payload);if(record.request?.fingerprint!==fingerprint)record.request={fingerprint,id:crypto.randomUUID()};record.saving=true;byId('queue-edit-save').disabled=true;byId('queue-edit-cancel').disabled=true;form.setAttribute('aria-busy','true');let saved=false;
      try{await api(taskPath(record.id)+'/queue/'+record.work.id+'/edit',{...payload,requestId:record.request.id});saved=true;if(queueEdit===record)byId('queue-edit-dialog').close();await refreshTask(record.id,record.selection);}
      catch(error){if(!saved&&queueEdit===record){failure.textContent=error.message;failure.hidden=false;}else if(saved&&record.id===selected&&record.selection===selectionVersion){queueError='待办已保存，队列读取失败：'+error.message;renderChat();}}
      finally{record.saving=false;form.setAttribute('aria-busy','false');if(queueEdit===record){byId('queue-edit-save').disabled=false;byId('queue-edit-cancel').disabled=false;}}
    }
    function renderState(task) {
      const state = element('section', '', 'inline-state' + (task.delivery ? ' delivery' : ''));
      const actionWait=task.approvals?.some(action=>action.status==='pending'&&!action.decision)&&!task.userQuestion;
      if (statuses[task.status]) state.append(element('p', task.status==='waiting_user'&&actionWait?'等待动作决定':statuses[task.status], 'status-text'));
      if (task.question && ['waiting_user', 'clarifying'].includes(task.status)&&!actionWait) {
        state.append(element('p', task.question));
        const question = task.userQuestion;
        if (question?.credential) state.append(element('p', '请在本机终端接回会话并处理该请求。', 'status-text'));
        if(question?.browserSignIn)state.append(element('p','请在网页登录中核对原请求、资料与浏览器后，逐次填充或接管回交。','status-text'),button('处理网页登录',()=>openLink('logins')));
        else if (question?.options.length) {
          const options = element('div', '', 'actions');
          for (const option of question.options) options.append(button(option, () => { field.value = option; field.focus(); }));
          state.append(options);
        }
      } else if (task.reason && ['failed', 'blocked', 'paused', 'needs_attention', 'budget_limited', 'interrupted'].includes(task.status)) {
        state.append(element('p', task.reason, 'status-text'));
      }
      if (task.progress.steps.length && live.has(task.status)) {
        const steps = element('ul', '', 'status-text');
        for (const step of task.progress.steps) {
          const label = { pending: '待执行', running: '执行中', done: '完成' }[step.status];
          steps.append(element('li', label + ' · ' + step.title));
        }
        state.append(steps);
      }
      if (['running', 'paused', 'budget_limited'].includes(task.status)) {
        const control = task.status === 'running' ? 'pause' : 'resume';
        if (control === 'resume') {
          const budget = task.resumeBudget;
          const limits = [budget.maxDurationMs / 60000 + ' 分钟'];
          if (budget.maxEstimatedCostUsd !== null) limits.push('US$' + budget.maxEstimatedCostUsd);
          if (budget.maxTotalTokens !== null) limits.push(budget.maxTotalTokens + ' token');
          state.append(element('p', '继续额度 · ' + limits.join(' · '), 'status-text'));
        }
        state.append(button(control === 'pause' ? '暂停' : '继续', () => taskAction(task.id, '/' + control, {})));
        state.append(button('取消任务', () => {
          if (confirm('取消这个任务？')) void taskAction(task.id, '/cancel', {});
        }));
      }
      if (task.delivery) {
        const avatar = element('img', '', 'delivery-avatar');
        avatar.src = route + '/icon.svg';
        avatar.alt = 'Kada';
        state.prepend(avatar);
        state.append(element('p', task.delivery.summary));
        const verification = element('details', '', 'status-text');
        verification.append(element('summary', '验收记录'), element('p', task.delivery.verification));
        state.append(verification);
      }
      for (const file of task.files) {
        if (file.state !== 'verified') {
          state.append(element('p', file.name + ' · 已在验收后变化', 'status-text'));
          continue;
        }
        const item = button('', () => showPreview(task.id, file, item), 'file-row');
        item.append(byId('file-icon').content.cloneNode(true), element('span', (file.deliveryId?'较早交付 · ':'')+file.name), element('small', '快览'));
        state.append(item);
      }
      return state;
    }
    function renderChat(scrollToEnd = false) {
      if (view !== 'chat') return;
      const scroll = byId('scroll');
      const pinned = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 76;
      const column = byId('column');
      const previousScroll = scroll.scrollTop;
      byId('title').textContent = current?.title || (selected ? '会话' : '新对话');
      if (!selected) column.replaceChildren(empty());
      else if (!current) column.replaceChildren(element('p', '正在读取会话…', 'status-text'));
      else {
        const seen = new Set(current.messages.map(message => message.sequence));
        const messages = [...older.filter(message => !seen.has(message.sequence)), ...current.messages];
        column.replaceChildren(...messages.map(messageRow));
        if (before ?? current.before) column.prepend(button('较早的消息', loadEarlier));
        if (current.brief && ['awaiting_confirmation', 'clarifying'].includes(current.status)) column.append(renderBrief(current));
        if(current.approvals?.length)column.append(renderApprovals(current));
        const queue=renderWorkQueue(current);if(queue)column.append(queue);
        const state = renderState(current);
        if (state.childNodes.length) column.append(state);
      }
      const blocked = Boolean(current?.archived || current?.status === 'cancelled' || current?.userQuestion?.credential || current?.userQuestion?.browserSignIn);
      byId('compose').hidden = !token || Boolean(selected && !current);
      field.disabled = blocked;
      byId('attach').disabled = blocked;
      byId('send').disabled = blocked || sending;
      field.placeholder = current?.userQuestion ? '答复 Kada…' : current ? '继续交代…' : '给 Kada 发消息…';
      if (scrollToEnd || pinned) scroll.scrollTop = scroll.scrollHeight;
      else scroll.scrollTop = previousScroll;
    }
    function setReference(value) {
      reference = value;
      const label = byId('reference');
      label.textContent = value ? '已引用 · ' + value : '';
      label.hidden = !value;
    }
    async function select(id) {
      closePreview();
      selected = id;
      current = undefined;
      older = [];
      before = null;
      queueOffset=0;queueLoading=false;queueError='';
      field.value = '';
      draft = undefined;
      setReference('');
      error();
      const version = ++selectionVersion;
      history.replaceState(null, '', route + (id ? '?task=' + encodeURIComponent(id) : ''));
      changeView('chat');
      renderChat(true);
      if (!id) return field.focus();
      try { await refreshTask(id, version, true); }
      catch (failure) {
        if (version !== selectionVersion) return;
        byId('column').replaceChildren(element('p', failure.message, 'status-text'));
      }
    }
    async function refreshTask(id, version, end = false) {
      if(id!==selected||version!==selectionVersion)return;
      const offset=queueOffset,read=++taskReadVersion;
      const currentRead=()=>id===selected&&version===selectionVersion&&offset===queueOffset&&read===taskReadVersion;
      try{
        const next = await api(taskPath(id)+'?queueOffset='+offset);if(!currentRead())return;
        queueLoading=false;
        if (preview && !next.files.some(file => file.index === preview.file.index && file.deliveryId===preview.file.deliveryId && file.sha256 === preview.file.sha256)) closePreview();
        if (JSON.stringify(next) === JSON.stringify(current)) return;
        current = next;renderChat(end);
      }catch(failure){if(!currentRead())return;if(current?.workQueue&&offset!==current.workQueue.offset){queueOffset=current.workQueue.offset;queueLoading=false;queueError=failure.message;renderChat();}throw failure;}
    }
    async function loadEarlier() {
      const id = selected, version = selectionVersion;
      const scroll = byId('scroll'), height = scroll.scrollHeight;
      try {
        const page = await api(taskPath(id) + '?before=' + (before ?? current.before));
        if (version !== selectionVersion) return;
        older = [...page.messages, ...older];
        before = page.before ?? 0;
        renderChat();
        scroll.scrollTop += scroll.scrollHeight - height;
      } catch (failure) { error(failure.message); }
    }
    async function taskAction(id, action, payload) {
      if (sending) return;
      sending = true;
      error();
      const version = selectionVersion;
      try {
        await api(taskPath(id) + action, payload);
        await refreshTask(id, version, true);
        await refreshDirectory();
      } catch (failure) {
        error(failure.message);
        await refreshTask(id, version).catch(() => {});
      } finally {
        sending = false;
        byId('send').disabled = field.disabled;
      }
    }
    async function send(event) {
      event.preventDefault();
      if (sending || !field.value.trim()) return;
      const message = field.value.trim();
      const id = selected;
      const version = selectionVersion;
      const questionId = current?.userQuestion?.id;
      const fingerprint = JSON.stringify([id, message, reference, questionId]);
      if (draft?.fingerprint !== fingerprint) draft = { fingerprint, requestId: crypto.randomUUID() };
      const requestId = draft.requestId;
      const payload = { message, ...(reference ? { reference } : {}), ...(questionId ? { questionId } : {}) };
      sending = true;
      byId('send').disabled = true;
      field.readOnly = true;
      byId('attach').disabled = true;
      error();
      try {
        const receipt = await api(id ? taskPath(id) + '/messages' : '/threads',
          id ? { ...payload, requestId } : { ...payload, id: requestId });
        if (version === selectionVersion) {
          field.value = '';
          draft = undefined;
          setReference('');
          if (id) await refreshTask(id, version, true);
          else await select(receipt.id);
        }
        await refreshDirectory();
      } catch (failure) {
        if (version === selectionVersion) error(failure.message);
      } finally {
        sending = false;
        field.readOnly = false;
        byId('attach').disabled = field.disabled;
        byId('send').disabled = field.disabled;
      }
    }
    function closePreview() {
      if (quicklook.open) quicklook.close();
    }
    const previewPath = record => taskPath(record.id) + '/files/' + record.file.index;
    async function showPreview(id, file, anchor) {
      if (quicklook.open) closePreview();
      const record = { id, file, anchor };
      preview = record;
      byId('preview-name').textContent = file.name;
      byId('open-file').disabled = true;
      const content = byId('preview-content');
      content.replaceChildren(element('p', '正在读取交付…'));
      if (wide.matches) {
        byId('stage').classList.add('preview-open');
        quicklook.show();
      } else quicklook.showModal();
      try {
        const result = await api(previewPath(record) + '/preview', { sha256: file.sha256,deliveryId:file.deliveryId });
        if (preview !== record || !quicklook.open) return;
        if (result.kind === 'page') {
          const frame = element('iframe');
          frame.title = '交付页面';
          frame.setAttribute('sandbox', 'allow-scripts');
          frame.referrerPolicy = 'no-referrer';
          frame.src = result.url;
          content.replaceChildren(frame);
          record.openUrl = result.openUrl;
        } else if (result.kind === 'text') content.replaceChildren(element('pre', result.text));
        else content.replaceChildren(element('p', '使用本机应用打开此交付。'));
        byId('open-file').disabled = false;
      } catch (failure) {
        if (preview === record) content.replaceChildren(element('p', failure.message));
      }
    }
    async function openLink(destination) {
      try {
        const link = await api('/links/' + destination, {});
        location.assign(link.url);
      } catch (failure) {
        if (byId('settings-dialog').open) byId('settings-dialog').close();
        changeView('chat');
        error(failure.message);
      }
    }
    async function refresh() {
      if (!token || loading || sending) return;
      loading = true;
      try {
        await refreshDirectory();
        if (selected && view === 'chat') await refreshTask(selected, selectionVersion);
      } catch (failure) { error(failure.message); }
      finally { loading = false; }
    }
    byId('toggle').addEventListener('click', () => sidebar(byId('app').classList.contains('sidebar-closed')));
    narrow.addEventListener('change', () => sidebar(!narrow.matches));
    wide.addEventListener('change', closePreview);
    sidebar(!narrow.matches);
    byId('new').addEventListener('click', () => select(null));
    byId('inbox').addEventListener('click', () => {
      if (!directory) return;
      closePreview();
      error();
      changeView('inbox');
      renderInbox();
      void api('/brief').then(value=>{directory.brief=value;if(view==='inbox')renderInbox();}).catch(failure=>error(failure.message));
      void refresh();
    });
    byId('refresh').addEventListener('click', refresh);
    byId('workboard').addEventListener('click', () => openLink('workboard'));
    byId('settings').addEventListener('click', () => byId('settings-dialog').showModal());
    for (const item of document.querySelectorAll('[data-link]')) item.addEventListener('click', () => openLink(item.dataset.link));
    byId('attach').addEventListener('click', () => {
      byId('reference-path').value = reference;
      byId('reference-dialog').showModal();
    });
    byId('reference-form').addEventListener('submit', () => setReference(byId('reference-path').value.trim()));
    byId('reference-cancel').addEventListener('click', () => byId('reference-dialog').close());
    byId('queue-edit-form').addEventListener('submit',saveQueueEditor);
    byId('queue-edit-cancel').addEventListener('click',()=>byId('queue-edit-dialog').close());
    byId('queue-edit-dialog').addEventListener('cancel',event=>{if(queueEdit?.saving)event.preventDefault();});
    byId('queue-edit-dialog').addEventListener('close',()=>{if(!byId('queue-edit-dialog').open)queueEdit=undefined;});
    byId('compose').addEventListener('submit', send);
    field.addEventListener('keydown', event => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); byId('compose').requestSubmit(); }
    });
    byId('close-quicklook').addEventListener('click', closePreview);
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && quicklook.open && !quicklook.matches(':modal') &&
          !byId('settings-dialog').open && !byId('reference-dialog').open && !byId('queue-edit-dialog').open) closePreview();
    });
    quicklook.addEventListener('close', () => {
      if (quicklook.open) return;
      const anchor = preview?.anchor;
      preview = undefined;
      byId('stage').classList.remove('preview-open');
      byId('preview-content').replaceChildren();
      if (anchor?.isConnected && view === 'chat') anchor.focus();
    });
    byId('open-file').addEventListener('click', async () => {
      const record = preview;
      if (!record) return;
      if (record.openUrl) {
        window.open(record.openUrl, '_blank', 'noopener,noreferrer');
        return;
      }
      try { await api(previewPath(record) + '/open', { sha256: record.file.sha256,deliveryId:record.file.deliveryId }); }
      catch (failure) { if (preview === record) byId('preview-content').replaceChildren(element('p', failure.message)); }
    });
    let polling = false;
    setInterval(async () => {
      if (!token || document.hidden || polling || sending || queueLoading || view !== 'chat' || !selected || !live.has(current?.status)&&!current?.workQueue?.poll) return;
      polling = true;
      const version = selectionVersion;
      try {
        await refreshTask(selected, version);
        if (version === selectionVersion && !live.has(current?.status)) await refreshDirectory();
      } catch (failure) { if (version === selectionVersion) error(failure.message); }
      finally { polling = false; }
    }, 1500);
    window.addEventListener('focus', refresh);
    async function start() {
      const ticket = location.hash.slice(1);
      if (ticket) {
        token = null;
        sessionStorage.removeItem(key);
        history.replaceState(null, '', route);
        const session = await api('/session', { ticket });
        token = session.token;
        sessionStorage.setItem(key, token);
      }
      if (!token) { selected = null; renderChat(); return; }
      await refreshDirectory();
      await select(selected || directory.threads[0]?.id || null);
    }
    start().catch(failure => {
      selected = null;
      renderChat();
      error(failure.message);
    });
  </script>
</body>
</html>`;
