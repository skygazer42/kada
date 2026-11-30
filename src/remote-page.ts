import { kadaWebTheme } from './web-theme.js';

export const remotePage = String.raw`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Kada</title>
  <link rel="manifest" href="/remote/manifest.webmanifest">
  <style>
    ${kadaWebTheme}
    main { --window-width: 46rem; min-height: calc(100dvh - 2 * var(--window-gutter)); }
    button { min-height: 44px; padding: .55rem .85rem; }
    button:disabled { cursor: wait; }
    header { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    h2 { margin: 0 0 .55rem; font-size: 1.1rem; }
    h3 { margin: 0 0 .3rem; font-size: 1rem; }
    p { margin: 0; }
    section, article { margin-bottom: .75rem; }
    .panel { border: 1px solid var(--line); padding: 1rem; background: var(--surface); border-radius: var(--panel-radius); }
    .controls { display: flex; align-items: end; gap: .5rem; margin-bottom: .75rem; }
    .child-actions { flex-wrap: wrap; }
    #conversation-field { flex: 1; min-width: 0; }
    label { display: block; font-size: .92rem; font-weight: 650; }
    select, input:not([type=file], [type=checkbox], [type=radio]), textarea { display: block; margin-top: .3rem; width: 100%; min-height: 44px; padding: .66rem .75rem; }
    #status, #connection, #voice-status { color: var(--muted); font-size: .9rem; }
    #status { min-height: 1.4rem; margin: .25rem 0 .5rem; overflow-wrap: anywhere; }
    #connection { text-align: right; overflow-wrap: anywhere; }
    #pair { max-width: 31rem; margin: 4vh auto 0; }
    #pair button { margin-top: .7rem; }
    #signout { padding-inline: .7rem; }
    #computers summary { cursor: pointer; overflow-wrap: anywhere; }
    #computer-links { display: flex; flex-wrap: wrap; gap: .5rem 1rem; list-style: none; padding: 0; margin: .5rem 0 0; }
    #computer-links a { display: inline-flex; align-items: center; min-height: 44px; overflow-wrap: anywhere; }
    #messages { display: grid; gap: .6rem; }
    .message { margin: 0; padding: .75rem 1rem; border-radius: 12px; overflow-wrap: anywhere; white-space: pre-wrap; line-height: 1.5; }
    .message-user { background: var(--tint); margin-left: min(8vw, 3rem); }
    .message-assistant { background: #fff; box-shadow: inset 0 0 0 1px var(--line); margin-right: min(8vw, 3rem); }
    .speaker { color: var(--muted); font-size: .78rem; font-weight: 700; }
    .reply-audio { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; margin-top: .45rem; }
    .reply-audio audio { width: min(100%, 21rem); }
    .reply-audio span:empty { display: none; }
    .message-attachments { display: grid; gap: .5rem; margin: .65rem 0 0; padding: 0; list-style: none; }
    .message-attachments li { padding: .6rem; background: #fff; border: 1px solid var(--line); border-radius: var(--control-radius); }
    .attachment-actions { display: flex; flex-wrap: wrap; gap: .35rem; margin-top: .35rem; }
    .attachment-preview img { display: block; max-width: 100%; max-height: 60vh; margin-top: .4rem; }
    .attachment-preview pre { max-height: 40vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
    .task { background: var(--panel); overflow-wrap: anywhere; }
    .task p + p, .task button, .task h3 { margin-top: .55rem; }
    .task ol, .task ul { margin: .3rem 0 0; padding-left: 1.4rem; }
    .task li { margin-top: .3rem; }
    .task li button { text-align: left; max-width: 100%; overflow-wrap: anywhere; }
    #child-questions form + form { margin-top: 1rem; padding-top: 1rem; border-top: 1px solid var(--line); }
    #child-questions label { margin-top: .55rem; }
    #pending-tasks, #work-item-list { display: grid; gap: .4rem; list-style: none; margin: 0; padding: 0; }
    #pending-tasks button, #work-item-list button { width: 100%; text-align: left; overflow-wrap: anywhere; }
    #work-item-list button[aria-expanded=true] { border-color: var(--focus); background: var(--selected); }
    #work-item-detail { margin-top: .8rem; overflow-wrap: anywhere; }
    #work-item-detail li + li { margin-top: .45rem; }
    #work-item-detail p { white-space: pre-wrap; }
    #shared-thread-detail p { white-space: pre-wrap; overflow-wrap: anywhere; }
    #approval-list { display: grid; gap: .8rem; list-style: none; margin: 0; padding: 0; overflow-wrap: anywhere; }
    #approval-list li + li { border-top: 1px solid var(--line); padding-top: .8rem; }
    #approval-list pre { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 16rem; overflow: auto; }
    #approval-list .controls { flex-wrap: wrap; margin: .55rem 0 0; }
    .receipt { margin-top: .5rem; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .4rem; }
    .receipt .pending-message { flex-basis: 100%; overflow-wrap: anywhere; white-space: pre-wrap; }
    #composer { margin-bottom: 1.5rem; }
    textarea { min-height: 6rem; line-height: 1.4; resize: vertical; }
    .queue-editor { width: min(32rem, calc(100vw - 2rem)); max-height: calc(100dvh - 2rem); overflow: auto; }
    .queue-editor label, .queue-editor .controls { margin-top: .75rem; }
    .compose-actions { display: flex; align-items: center; gap: .5rem; margin-top: .7rem; flex-wrap: wrap; }
    #voice-status:not(:empty) { margin-top: .5rem; }
    #file-label { display: flex; align-items: center; min-height: 44px; border: 1px solid var(--line); border-radius: var(--control-radius); padding: .7rem .8rem; cursor: pointer; }
    .visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    #file-label:focus-within { outline: 2px solid var(--focus); outline-offset: 2px; }
    #file-names { flex: 1; min-width: 5rem; color: var(--muted); font-size: .87rem; overflow-wrap: anywhere; }
    @media (max-width: 420px) {
      .panel { padding: .8rem; }
    }
  </style>
  <script src="/remote/app.js" defer></script>
</head>
<body class="kada-desktop kada-controls">
  <main class="kada-window">
    <header class="kada-titlebar"><h1>Kada</h1><p id="connection" hidden></p><button type="button" id="signout" hidden>Sign out</button></header>
    <div class="kada-content">
    <p id="status" role="status" aria-live="polite"></p>
    <section class="panel" id="pair" hidden>
      <h2>Pair this device</h2>
      <form id="pair-form">
        <label for="token">Device pairing token</label>
        <input id="token" type="password" required autocomplete="off" spellcheck="false" autocapitalize="off">
        <button class="primary">Connect</button>
      </form>
    </section>
    <div id="assistant" hidden>
      <details class="panel" id="computers" hidden>
        <summary id="current-computer"></summary>
        <ul id="computer-links"></ul>
      </details>
      <div class="controls">
        <label id="conversation-field" for="conversation">Conversation<select id="conversation"></select></label>
        <button type="button" id="refresh-conversations" aria-label="Refresh conversations">Refresh</button>
        <button type="button" id="new">New chat</button>
        <a href="/remote/pages">共享页面与小应用</a>
        <a href="/remote/templates">模板与安装请求</a>
        <a href="/remote/organizations">组织、部门与权限</a>
      </div>
      <button type="button" id="task-notifications" hidden>Enable task notifications</button>
      <section id="pending-work" class="panel" hidden aria-labelledby="pending-heading">
        <h2 id="pending-heading">Pending work</h2>
        <ul id="pending-tasks"></ul>
      </section>
      <section id="action-approvals" class="panel" hidden aria-labelledby="approval-heading">
        <h2 id="approval-heading">Action approvals</h2>
        <ul id="approval-list"></ul>
      </section>
      <section id="shared-work-items" class="panel" hidden aria-labelledby="work-items-heading">
        <h2 id="work-items-heading">Shared work items</h2>
        <ul id="work-item-list"></ul>
        <div id="work-item-detail" hidden></div>
      </section>
      <section id="shared-threads" class="panel task" hidden aria-labelledby="shared-threads-heading">
        <h2 id="shared-threads-heading">Shared threads</h2>
        <ul id="shared-thread-list"></ul>
        <div id="shared-thread-detail" hidden></div>
      </section>
      <section id="shared-assistant-projects" class="panel" hidden aria-labelledby="shared-assistants-heading">
        <h2 id="shared-assistants-heading">助手配置</h2>
        <ul id="shared-assistant-project-list"></ul>
      </section>
      <section id="shared-rooms" class="panel task" hidden aria-labelledby="shared-rooms-heading">
        <h2 id="shared-rooms-heading">Shared rooms</h2>
        <label for="shared-room">Room</label>
        <select id="shared-room"></select>
        <div id="shared-room-detail" hidden>
          <p id="shared-room-status" role="status"></p>
          <ol id="shared-room-messages" aria-label="Room messages"></ol>
          <button type="button" id="shared-room-older" hidden>Older room messages</button>
          <button type="button" id="shared-room-latest" hidden>Latest room messages</button>
          <form id="shared-room-composer" hidden>
            <label for="shared-room-member">Send to</label>
            <select id="shared-room-member"></select>
            <label for="shared-room-prompt">Room message</label>
            <textarea id="shared-room-prompt" maxlength="8000" rows="2" required></textarea>
            <button type="submit" id="shared-room-send">Send to room</button>
            <p id="shared-room-feedback" role="status"></p>
          </form>
        </div>
      </section>
      <section id="task" class="panel task" hidden aria-label="Task progress"></section>
      <section id="child-questions" class="panel task" hidden aria-label="Child task questions"></section>
      <details id="task-history" class="panel task" hidden>
        <summary>Task history</summary>
        <ol id="task-events"></ol>
      </details>
      <section id="messages" role="log" aria-label="Conversation messages"></section>
      <section id="uncertain" class="panel receipt" hidden aria-label="Message receipt"></section>
      <form id="composer" class="panel">
        <label for="prompt">Message</label>
        <textarea id="prompt" placeholder="What would you like Kada to do?" maxlength="12000"></textarea>
        <div class="compose-actions">
          <label id="file-label" for="files">Attach files<input class="visually-hidden" id="files" type="file" multiple aria-describedby="file-names"></label>
          <span id="file-names">Up to 4 files, 5 MB each</span>
          <button type="button" id="record-voice" aria-describedby="voice-status" hidden>Record voice</button>
          <button type="button" id="cancel-voice" hidden>Cancel recording</button>
          <button class="primary" id="send">Send</button>
        </div>
        <p id="voice-status" role="status"></p>
      </form>
    </div>
    </div>
  </main>
  <dialog id="shared-queue-editor" class="panel queue-editor" aria-labelledby="shared-queue-title">
    <form id="shared-queue-form">
      <h2 id="shared-queue-title">Edit queued work</h2>
      <label>Full requirements<textarea id="shared-queue-message" required maxlength="32000"></textarea></label>
      <label>Estimated cost ceiling (US$)<input id="shared-queue-cost" type="number" min="0" step="any" required></label>
      <label>Time limit (seconds)<input id="shared-queue-duration" type="number" min="0.001" step="0.001" required></label>
      <label>Token limit (empty for no limit)<input id="shared-queue-tokens" type="number" min="1" step="1"></label>
      <p>The original assistant and project stay selected. Execution needs a new brief confirmation.</p>
      <p id="shared-queue-error" role="alert" hidden></p>
      <div class="controls child-actions"><button id="shared-queue-save" class="primary">Save queued work</button><button id="shared-queue-cancel" type="button">Cancel changes</button></div>
    </form>
  </dialog>
</body>
</html>`;

export const remoteScript = String.raw`
"use strict";

const field = (id) => document.getElementById(id);
const pair = field("pair");
const assistant = field("assistant");
const signout = field("signout");
const notifications = field("task-notifications");
const status = field("status");
const conversations = field("conversation");
const pendingWork = field("pending-work");
const pendingTasks = field("pending-tasks");
const approvalsPanel = field("action-approvals");
const approvalList = field("approval-list");
const workItemsPanel = field("shared-work-items");
const workItemList = field("work-item-list");
const workItemDetail = field("work-item-detail");
const sharedThreads = field("shared-threads");
const sharedThreadList = field("shared-thread-list");
const sharedThreadDetail = field("shared-thread-detail");
const assistantProjectsPanel=field('shared-assistant-projects'),assistantProjectList=field('shared-assistant-project-list');
let assistantProjectListVersion=0;
const roomPanel = field("shared-rooms");
const roomPicker = field("shared-room");
const roomDetail = field("shared-room-detail");
const roomStatus = field("shared-room-status");
const roomMessages = field("shared-room-messages");
const roomOlder = field("shared-room-older");
const roomLatest = field("shared-room-latest");
const roomComposer = field("shared-room-composer");
const roomMember = field("shared-room-member");
const roomPrompt = field("shared-room-prompt");
const roomSend = field("shared-room-send");
const roomFeedback = field("shared-room-feedback");
const task = field("task");
const childQuestions = field("child-questions");
const taskHistory = field("task-history");
const taskEvents = field("task-events");
const messages = field("messages");
const uncertain = field("uncertain");
const prompt = field("prompt");
const fileInput = field("files");
const send = field("send");
const recordVoice = field("record-voice");
const cancelVoice = field("cancel-voice");
const voiceStatus = field("voice-status");
const voiceSeconds = 30;
const voiceSampleRate = 16_000;

let token = sessionStorage.getItem("kada-device-token") || "";
let identity = null;
let connectionAttempt = 0;
let conversationId = "";
let pending;
let editor = { draft: undefined, saving: Promise.resolve() };
let voiceCapture;
let replyAudio;
let busy = false;
let canSend = true;
let refreshVersion = 0;
let listVersion = 0;
let approvalVersion = 0;
let approvalSnapshot = "";
const approvalDecisions = new Map();
let workItemsVersion = 0;
let workItemVersion = 0;
let selectedWorkItem = "";
let selectedWorkItemRun = "";
const workItemAnswerForms = new Map();
const workItemControlRequests = new Set();
const workItemEditForms = new Map();
let sharedThreadListVersion = 0;
let sharedThreadVersion = 0;
let sharedThreadListSnapshot = "";
let sharedThreadSnapshot = "";
let selectedSharedThread = "";
let sharedThreadBefore = null;
let sharedThreadAnswer;
const sharedThreadActions = new Map();
let sharedThreadQueueOffset=0,sharedQueueError='',sharedQueueEdit;
const sharedQueueRequests=new Map(),sharedQueueBusy=new Set();
let selectedRoom = "";
let roomBefore = null;
let roomListVersion = 0;
let roomViewVersion = 0;
let roomListSnapshot = "";
let roomMessageSnapshot = "";
let roomMemberSnapshot = "";
let roomView;
const roomDrafts = new Map();
let historyCursor = null;
let shownTask = "";
const childAnswerForms = new Map();
const questionAnswerForms = new Map();
const pendingChildActions = new Map();
let disconnected = false;
let pushSettings;

function bookKey() { return "kada:composer:" + identity.pairingId; }
function selectionKey() { return "kada:conversation:" + identity.pairingId; }

function composerRecords(key = bookKey()) {
  return new Map(JSON.parse(localStorage.getItem(key) || "[]"));
}

async function changeComposer(change, key = bookKey()) {
  if (!navigator.locks) throw new RequestError(409, "This browser cannot safely save or send drafts. Use a browser that supports Web Locks.");
  return navigator.locks.request(key, () => {
    const records = composerRecords(key);
    const result = change(records);
    try {
      if (records.size) localStorage.setItem(key, JSON.stringify([...records]));
      else localStorage.removeItem(key);
    } catch {
      throw new RequestError(409, "Browser storage is full or unavailable. Keep this page open and copy your draft before leaving.");
    }
    return result;
  });
}

function restoreComposer() {
  discardVoice();
  const record = composerRecords().get(conversationId);
  pending = record?.state === "pending" ? record : undefined;
  editor = { draft: record?.state === "draft" ? record : undefined, saving: Promise.resolve() };
  prompt.value = editor.draft?.text ?? "";
  fileInput.value = "";
  selectFiles();
}

async function migratePending(value, candidate) {
  if (sessionStorage.getItem("kada-device-token") !== value || sessionStorage.getItem("kada-composer-pairing")) return;
  const key = ["kada", "pending", candidate.accountId, candidate.deviceId].join(":");
  const legacy = JSON.parse(localStorage.getItem(key) || "[]");
  const saved = JSON.parse(sessionStorage.getItem(key) || "[]");
  if (!legacy.length && !saved.length) return;
  await changeComposer((records) => {
    for (const [id, message] of [...saved, ...legacy.map(([id, messageId]) => [id, { messageId }])]) {
      if (!records.has(id)) records.set(id, { ...message, state: "pending" });
    }
  }, "kada:composer:" + candidate.pairingId);
  sessionStorage.removeItem(key);
  localStorage.removeItem(key);
}

class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function request(path, init = {}, bearer = token) {
  const response = await fetch("/remote/api" + path, {
    ...init,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    headers: { Authorization: "Bearer " + bearer, ...init.headers },
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => ({}));
    throw new RequestError(response.status, failure.error || "The request failed.");
  }
  return response;
}

async function get(path) { return (await request(path)).json(); }

async function post(path, value) {
  return (await request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  })).json();
}

function report(error) {
  disconnected = !(error instanceof RequestError);
  status.textContent = error instanceof RequestError ? error.message : "The connection dropped. Reconnect to check your conversation.";
}

async function refreshPushSettings(device) {
  if (!navigator.serviceWorker || typeof PushManager === "undefined" || typeof Notification === "undefined") return;
  try {
    const settings = await get("/push");
    let subscribed = settings.subscribed;
    if (subscribed) {
      const registration = await navigator.serviceWorker.getRegistration("/remote/");
      subscribed = Boolean(await registration?.pushManager.getSubscription());
    }
    if (identity !== device) return;
    pushSettings = { ...settings, subscribed };
    notifications.hidden = !settings.publicKey;
    notifications.textContent = subscribed ? "Disable task notifications" : "Enable task notifications";
  } catch {
    if (identity === device) notifications.hidden = true;
  }
}

function element(tag, text, container) {
  const node = document.createElement(tag);
  node.textContent = text;
  container.append(node);
  return node;
}

function action(text, container, run) {
  const button = element("button", text, container);
  button.type = "button";
  button.addEventListener("click", async () => {
    button.disabled = true;
    try { await run(); }
    catch (error) { report(error); }
    finally { button.disabled = false; }
  });
  return button;
}

function conversationPath(id = conversationId) { return "/conversations/" + encodeURIComponent(id); }

function addLocalConversation(id, record) {
  const title = record?.state === "draft" ? "Unsent conversation" : record ? "Pending conversation" : "New conversation";
  const option = element("option", title, conversations);
  option.value = id;
  if (!record) option.dataset.emptyConversation = "true";
}

function choose(id) {
  conversationId = id || crypto.randomUUID();
  localStorage.setItem(selectionKey(), conversationId);
  const empty = conversations.querySelector("[data-empty-conversation]");
  if (empty && empty.value !== conversationId) {
    const record = composerRecords().get(empty.value);
    empty.remove();
    if (record) addLocalConversation(empty.value, record);
  }
  conversations.value = conversationId;
  if (!conversations.value) {
    addLocalConversation(conversationId, composerRecords().get(conversationId));
    conversations.value = conversationId;
  }
  resetConversationView();
  restoreComposer();
  refresh().catch(report);
  updateComposer();
}

function resetConversationView() {
  stopReplyAudio();
  refreshVersion++;
  canSend = true;
  historyCursor = null;
  shownTask = "";
  messages.replaceChildren();
  taskEvents.replaceChildren();
  taskHistory.hidden = true;
  taskHistory.open = false;
  task.replaceChildren();
  task.hidden = true;
  childQuestions.replaceChildren();
  childQuestions.hidden = true;
  uncertain.hidden = true;
  uncertain.replaceChildren();
}

async function refreshList() {
  const version = ++listVersion;
  const [rows] = await Promise.all([get("/conversations"), refreshApprovals(), refreshWorkItems(), refreshSharedThreads(), refreshSharedRooms(),refreshAssistantProjects()]);
  if (version !== listVersion || !identity) return;
  conversations.replaceChildren();
  pendingTasks.replaceChildren();
  for (const row of rows) {
    const state = row.task && taskStatusLabel(row.task.status);
    const reason = row.task?.question ?? row.task?.reason;
    const option = element("option", [state, row.title, reason].filter(Boolean).join(" · "), conversations);
    option.value = row.conversationId;
    if (row.task?.group === "pending") {
      const item = element("li", "", pendingTasks);
      action([row.title, state].filter(Boolean).join(" · "), item, () => {
        if (conversationId !== row.conversationId) choose(row.conversationId);
      });
    }
  }
  pendingWork.hidden = !pendingTasks.children.length;
  for (const [id, record] of composerRecords()) {
    if (rows.some((row) => row.conversationId === id)) continue;
    addLocalConversation(id, record);
  }
  const hash = location.hash;
  const link = /^#conversation=([A-Za-z0-9][A-Za-z0-9_-]{0,79})(?:&pairing=([a-f0-9]{64}))?$/.exec(hash);
  const linked = link && (!link[2] || link[2] === identity.pairingId) && rows.find(row => row.conversationId === link[1]);
  if (hash.startsWith("#conversation=")) {
    history.replaceState(history.state, "", location.pathname + location.search);
    if (!linked) status.textContent = "This conversation is unavailable on this device.";
  }
  const selected = linked?.conversationId || conversationId || rows[0]?.conversationId;
  if (!selected) return choose("");
  if (selected !== conversationId) return choose(selected);
  conversations.value = selected;
  if (!conversations.value) {
    addLocalConversation(selected);
    conversations.value = selected;
  }
}

function clearApprovals() {
  approvalVersion++;
  approvalSnapshot = "";
  approvalDecisions.clear();
  approvalList.replaceChildren();
  approvalsPanel.hidden = true;
}

function selectWorkItem(id) {
  selectedWorkItem = id;
  selectedWorkItemRun = "";
  workItemVersion++;
  workItemDetail.replaceChildren();
  workItemDetail.hidden = !id;
  for (const row of workItemList.children) {
    const button = row.children[0];
    button.setAttribute("aria-expanded", String(button.value === id));
  }
}

function clearWorkItems() {
  workItemsVersion++;
  workItemAnswerForms.clear();
  workItemControlRequests.clear();
  workItemEditForms.clear();
  workItemList.replaceChildren();
  workItemsPanel.hidden = true;
  selectWorkItem("");
}

function sharedThreadSelectionKey(device) { return "kada:shared-thread:" + device.pairingId; }
function sharedThreadPath(id) { return "/shared-threads/" + encodeURIComponent(id); }

function selectSharedThread(id) {
  selectedSharedThread = id;
  sharedThreadQueueOffset=0;sharedQueueError='';
  sharedThreadBefore = null;
  sharedThreadAnswer = undefined;
  sharedThreadSnapshot = "";
  sharedThreadVersion++;
  sharedThreadDetail.replaceChildren();
  sharedThreadDetail.hidden = !id;
  for (const row of sharedThreadList.children) {
    const button = row.children[0];
    button.setAttribute("aria-expanded", String(button.value === id));
  }
}

function clearAssistantProjects(){assistantProjectListVersion++;assistantProjectList.replaceChildren();assistantProjectsPanel.hidden=true;}
async function refreshAssistantProjects(){
  const device=identity;if(!device?.assistantSettings)return;
  const version=++assistantProjectListVersion,rows=await get('/assistant-projects');
  if(device!==identity||version!==assistantProjectListVersion)return;
  assistantProjectList.replaceChildren();
  for(const row of rows){const item=element('li','',assistantProjectList),link=element('a',row.project,item);link.href='/remote/assistant-settings?project='+encodeURIComponent(row.id);}
  assistantProjectsPanel.hidden=!rows.length;
}
function clearSharedThreads() {
  sharedThreadListVersion++;
  sharedThreadListSnapshot = "";
  sharedThreadActions.clear();
  sharedQueueRequests.clear();sharedQueueBusy.clear();
  sharedThreadList.replaceChildren();
  sharedThreads.hidden = true;
  selectSharedThread("");
}

async function openSharedThread(id, device) {
  if (device !== identity) return;
  sessionStorage.setItem(sharedThreadSelectionKey(device), id);
  selectSharedThread(id);
  if (id) {
    element("p", "Loading thread…", sharedThreadDetail).setAttribute("role", "status");
    await refreshSharedThread(device);
  }
}

async function refreshSharedThreads() {
  const device = identity;
  if (!device?.sharedThreads) return;
  const version = ++sharedThreadListVersion;
  const current = () => device === identity && version === sharedThreadListVersion;
  let rows;
  try { rows = await get("/shared-threads"); }
  catch (error) {
    if (!current()) return;
    if (error instanceof RequestError && error.status === 401) clearSharedThreads();
    throw error;
  }
  if (!current()) return;
  const saved = sessionStorage.getItem(sharedThreadSelectionKey(device));
  const id = rows.some(row => row.id === saved) ? saved : "";
  if (!id && saved) sessionStorage.removeItem(sharedThreadSelectionKey(device));
  if (id !== selectedSharedThread) selectSharedThread(id);
  const snapshot = JSON.stringify(rows);
  if (snapshot !== sharedThreadListSnapshot) {
    sharedThreadListSnapshot = snapshot;
    sharedThreadList.replaceChildren();
    for (const row of rows) {
      const item = element("li", "", sharedThreadList);
      const label = row.archived ? "Archived" : taskStatusLabel(row.status);
      const button = action(row.title + " · " + label, item, () => {
        if (item.parentNode === sharedThreadList) return openSharedThread(selectedSharedThread === row.id ? "" : row.id, device);
      });
      button.value = row.id;
      button.setAttribute("aria-controls", "shared-thread-detail");
      button.setAttribute("aria-expanded", String(row.id === id));
    }
  }
  sharedThreads.hidden = !rows.length;
  if (id) await refreshSharedThread(device);
}

function roomSelectionKey(device) { return "kada:shared-room:" + device.pairingId; }
function sharedRoomPath(id) { return "/shared-rooms/" + encodeURIComponent(id); }
function roomDraftKey(device, id) { return roomSelectionKey(device) + ":draft:" + id; }

function restoreRoomDraft(device, id) {
  if (!roomDrafts.has(id)) {
    const stored = sessionStorage.getItem(roomDraftKey(device, id));
    roomDrafts.set(id, stored ? JSON.parse(stored) : {});
  }
  return roomDrafts.get(id);
}

function storeRoomDraft(device, id, draft) {
  const { text, memberId, attempt } = draft;
  sessionStorage.setItem(roomDraftKey(device, id), JSON.stringify({ text, memberId, attempt }));
}

function forgetRoomDraft(device, id) {
  roomDrafts.delete(id);
  sessionStorage.removeItem(roomDraftKey(device, id));
}

function selectRoom(id) {
  selectedRoom = id;
  roomBefore = null;
  roomView = undefined;
  roomViewVersion++;
  roomMessageSnapshot = roomMemberSnapshot = "";
  roomPicker.value = id;
  roomMessages.replaceChildren();
  roomMember.replaceChildren();
  roomDetail.hidden = !id;
  roomComposer.hidden = roomOlder.hidden = roomLatest.hidden = true;
  roomStatus.textContent = id ? "Loading room…" : "";
  roomPrompt.value = id ? restoreRoomDraft(identity, id).text || "" : "";
  roomFeedback.textContent = "";
}

function clearSharedRooms() {
  roomListVersion++;
  roomListSnapshot = "";
  roomPanel.hidden = true;
  roomPicker.replaceChildren();
  roomDrafts.clear();
  selectRoom("");
}

async function refreshSharedRooms() {
  const device = identity;
  if (!device?.sharedRooms) return;
  const version = ++roomListVersion;
  const rows = await get("/shared-rooms");
  if (device !== identity || version !== roomListVersion) return;
  const allowed = new Set(rows.map(row => row.id));
  for (const id of roomDrafts.keys()) if (!allowed.has(id)) forgetRoomDraft(device, id);
  const saved = sessionStorage.getItem(roomSelectionKey(device));
  const id = allowed.has(saved) ? saved : "";
  if (saved && !id) {
    sessionStorage.removeItem(roomSelectionKey(device));
    forgetRoomDraft(device, saved);
  }
  const snapshot = JSON.stringify(rows);
  if (snapshot !== roomListSnapshot) {
    roomListSnapshot = snapshot;
    roomPicker.replaceChildren();
    element("option", "Choose a room", roomPicker).value = "";
    for (const row of rows) element("option", row.title, roomPicker).value = row.id;
    roomPicker.value = id;
  }
  roomPanel.hidden = !rows.length;
  if (id !== selectedRoom) selectRoom(id);
  if (id) await refreshSharedRoom();
}

async function refreshSharedRoom() {
  const device = identity, id = selectedRoom, before = roomBefore, version = ++roomViewVersion;
  const current = () => device === identity && id === selectedRoom && before === roomBefore && version === roomViewVersion;
  let view;
  try { view = await get(sharedRoomPath(id) + (before ? "?before=" + before : "")); }
  catch (error) {
    if (!current()) return;
    if (error instanceof RequestError && error.status === 404) {
      forgetRoomDraft(device, id);
      sessionStorage.removeItem(roomSelectionKey(device));
      selectRoom("");
      return;
    }
    throw error;
  }
  if (!current()) return;
  roomView = view;
  const messageSnapshot = JSON.stringify(view.messages);
  if (messageSnapshot !== roomMessageSnapshot) {
    roomMessageSnapshot = messageSnapshot;
    roomMessages.replaceChildren();
    for (const message of view.messages) {
      const item = element("li", "", roomMessages);
      const label = message.role === "user" ? "User to " + message.name :
        message.role === "handoff" ? message.name + " handed off to " + message.toName : message.name;
      element("strong", label, item);
      if (message.text) element("p", message.text, item);
      for (const attachment of message.attachments ?? []) {
        const label = attachment.name + " · " + attachment.bytes + " bytes";
        if (attachment.href) action("Download " + label, item, () => {
          if (device === identity && id === selectedRoom && item.parentNode === roomMessages) return download(attachment, item);
        });
        else element("p", label, item);
      }
      if (["queued", "unanswered", "interrupted", "failed"].includes(message.status)) element("small", taskStatusLabel(message.status), item);
    }
  }
  const memberSnapshot = JSON.stringify(view.members);
  if (memberSnapshot !== roomMemberSnapshot) {
    roomMemberSnapshot = memberSnapshot;
    roomMember.replaceChildren();
    element("option", "Choose an assistant", roomMember).value = "";
    for (const member of view.members) element("option", member.name, roomMember).value = member.id;
    roomMember.value = roomDrafts.get(id)?.memberId || "";
  }
  const active = view.members.find(member => member.id === view.active?.memberId);
  roomStatus.textContent = active ? active.name + " is replying…" : view.control === "active" ? "" : taskStatusLabel(view.control);
  roomOlder.hidden = !view.nextBefore;
  roomLatest.hidden = !before;
  roomComposer.hidden = !view.canSend;
  roomSend.disabled = !view.canSend || !!roomDrafts.get(id)?.sending;
}

roomPicker.addEventListener("change", async () => {
  const id = roomPicker.value;
  if (!identity) return;
  sessionStorage.setItem(roomSelectionKey(identity), id);
  selectRoom(id);
  if (id) try { await refreshSharedRoom(); } catch (error) { report(error); }
});

for (const button of [roomOlder, roomLatest]) button.addEventListener("click", async () => {
  if (!roomView) return;
  roomBefore = button === roomOlder ? roomView.nextBefore : null;
  try { await refreshSharedRoom(); } catch (error) { report(error); }
});

function saveRoomDraft() {
  const draft = restoreRoomDraft(identity, selectedRoom);
  draft.text = roomPrompt.value;
  draft.memberId = roomMember.value;
  storeRoomDraft(identity, selectedRoom, draft);
  return draft;
}

roomPrompt.addEventListener("input", saveRoomDraft);
roomMember.addEventListener("change", saveRoomDraft);
roomComposer.addEventListener("submit", async event => {
  event.preventDefault();
  const device = identity, id = selectedRoom, view = roomView;
  if (!device || !id || !view?.canSend) return;
  const draft = saveRoomDraft();
  if (draft.sending || !draft.text.trim() || !view.members.some(member => member.id === draft.memberId)) return;
  const { text, memberId } = draft;
  if (draft.attempt?.text !== text || draft.attempt?.memberId !== memberId) draft.attempt = { text, memberId, id: crypto.randomUUID() };
  storeRoomDraft(device, id, draft);
  draft.sending = true;
  roomSend.disabled = true;
  roomFeedback.textContent = "Sending…";
  const current = () => device === identity && id === selectedRoom;
  try {
    await post(sharedRoomPath(id) + "/messages", { memberId, message: text, requestId: draft.attempt.id, roomRevision: view.revision });
    delete draft.attempt;
    if (draft.text === text && draft.memberId === memberId) draft.text = "";
    if (device === identity && roomDrafts.get(id) === draft) storeRoomDraft(device, id, draft);
    if (current()) {
      roomPrompt.value = draft.text;
      roomFeedback.textContent = "";
      roomBefore = null;
      try { await refreshSharedRoom(); } catch (error) { report(error); }
    }
  } catch (error) {
    if (current()) roomFeedback.textContent = error instanceof RequestError ? error.message : "Connection lost. Send again to check the original message.";
  } finally {
    draft.sending = false;
    if (current()) roomSend.disabled = !roomView?.canSend;
  }
});

async function refreshSharedThread(device) {
  const id = selectedSharedThread;
  const before = sharedThreadBefore;
  const queueOffset=sharedThreadQueueOffset;
  const version = ++sharedThreadVersion;
  const current = () => device === identity && id === selectedSharedThread && version === sharedThreadVersion&&queueOffset===sharedThreadQueueOffset;
  let view;
  const query=new URLSearchParams();if(before)query.set('before',before);if(queueOffset)query.set('queueOffset',queueOffset);
  try { view = await get(sharedThreadPath(id) + (query.size ? "?" + query : "")); }
  catch (error) {
    if (!current()) return;
    if (error instanceof RequestError && error.status === 401) clearSharedThreads();
    if (error instanceof RequestError && error.status === 404) {
      await openSharedThread("", device);
      await refreshSharedThreads();
      return;
    }
    throw error;
  }
  if (!current()) return;
  const snapshot = JSON.stringify([before,queueOffset,view]);
  if (snapshot === sharedThreadSnapshot) return;
  sharedThreadSnapshot = snapshot;
  sharedThreadDetail.replaceChildren();
  const title = element("h3", view.title, sharedThreadDetail);
  const shown = () => device === identity && id === selectedSharedThread && before === sharedThreadBefore && queueOffset===sharedThreadQueueOffset&&title.parentNode === sharedThreadDetail;
  presentSharedThreadControls(view, device, id, shown);
  presentSharedThreadQueue(view.workQueue,device,id,shown);
  if (view.summary) element("p", view.summary, sharedThreadDetail);
  for (const artifact of view.artifacts) {
    const item = element("div", "", sharedThreadDetail);
    if(artifact.unavailable){element('p',artifact.name+' · Original verified file unavailable',item);continue;}
    action((artifact.deliveryId?'Earlier: ':'')+artifact.name, item, () => {
      if (shown()) return download(artifact, item);
    });
  }
  if (view.notes.length) {
    element("h4", "Notes", sharedThreadDetail);
    for (const note of view.notes) {
      const row = element("div", "", sharedThreadDetail);
      if (note.sourceTaskId) action(note.sourceTitle || "Open sending thread", row, () => {
        if (shown()) return openSharedThread(note.sourceTaskId, device);
      });
      element("p", note.message, row);
    }
  }
  if (view.question) {
    const panel = element("div", "", sharedThreadDetail);
    element("p", view.question.text, panel);
    if (view.canReply) {
      const key = id + ":" + view.question.id;
      if (sharedThreadAnswer?.key !== key) sharedThreadAnswer = { key, text: "", pending: null, busy: false };
      const draft = sharedThreadAnswer;
      const choices = element("div", "", panel);
      choices.className = "controls";
      const label = element("label", "Your answer", panel);
      const input = element("textarea", "", label);
      input.value = draft.text;
      input.maxLength = 32000;
      input.addEventListener("input", () => { draft.text = input.value; });
      for (const option of view.question.options) action(option, choices, () => {
        input.value = option;
        draft.text = option;
        input.focus();
      });
      const submit = action("Send answer", panel, async () => {
        if (!shown() || draft.busy || !input.value.trim()) return;
        const answer = input.value.trim();
        if (draft.pending?.answer !== answer) draft.pending = { questionId: view.question.id, requestId: crypto.randomUUID(), answer };
        draft.busy = true;
        try {
          await post(sharedThreadPath(id) + "/answers", draft.pending);
          if (device === identity && selectedSharedThread === id) {
            sharedThreadAnswer = undefined;
            await refreshSharedThread(device);
          }
        } catch (error) {
          if (device === identity && selectedSharedThread === id && error instanceof RequestError && [403, 404, 409].includes(error.status)) {
            await refreshSharedThreads();
          }
          throw error;
        } finally {
          draft.busy = false;
          draft.button.disabled = false;
        }
      });
      draft.button = submit;
      submit.disabled = draft.busy;
    } else sharedThreadAnswer = undefined;
  } else sharedThreadAnswer = undefined;
  if (view.messages.length) {
    element("h4", "Messages", sharedThreadDetail);
    for (const message of view.messages) element("p", (message.role === "user" ? "You" : "Kada") + "\n" + message.text, sharedThreadDetail);
  }
  const page = element("div", "", sharedThreadDetail);
  page.className = "controls";
  const showPage = async cursor => {
    if (!shown()) return;
    sharedThreadBefore = cursor;
    try { await refreshSharedThread(device); }
    catch (error) {
      if (device === identity && selectedSharedThread === id && sharedThreadBefore === cursor) sharedThreadBefore = before;
      throw error;
    }
  };
  if (view.before) action("Older messages", page, () => showPage(view.before));
  if (before) action("Newest messages", page, () => showPage(null));
}

function presentSharedThreadControls(view, device, id, shown) {
  const brief = view.brief;
  if (!brief && !view.controls?.length) return;
  if (brief) {
    element("h4", "Task brief · Revision " + brief.revision, sharedThreadDetail);
    element("p", brief.outcome, sharedThreadDetail);
    for (const [label, values] of [["Deliverables", brief.deliverables], ["Inputs", brief.inputs], ["Scope", brief.scope], ["Assumptions", brief.assumptions], ["Additional checks", brief.checks]]) {
      if (!values?.length) continue;
      element("h4", label, sharedThreadDetail);
      const list = element("ul", "", sharedThreadDetail);
      for (const value of values) element("li", value, list);
    }
    element("h4", "Acceptance criteria", sharedThreadDetail);
    const criteria = element("ul", "", sharedThreadDetail);
    for (const criterion of brief.criteria) {
      const item = element("li", criterion.text + " · " + criterion.method, criteria);
      if (criterion.verification) {
        element("p", "Command " + criterion.verification.command, item);
        element("p", "Inputs " + criterion.verification.inputs.join(", "), item);
        element("p", "Outputs " + criterion.verification.outputs.join(", "), item);
      }
    }
    const budget = brief.budget;
    const limits = [budget.maxDurationMs / 1000 + " seconds", "$" + budget.maxEstimatedCostUsd];
    if (budget.maxTotalTokens !== undefined) limits.push(budget.maxTotalTokens + " tokens");
    element("p", "Budget · " + limits.join(" · "), sharedThreadDetail);
    element("p", "Tokens used in preparation · " + brief.usedTokens, sharedThreadDetail);
    if (brief.priceKnown === false) element("p", "Model pricing is unavailable. Time and token limits apply.", sharedThreadDetail);
  }
  const controls = element("div", "", sharedThreadDetail);
  controls.className = "controls";
  const key = device.pairingId + ":" + id;
  const selected = () => device === identity && selectedSharedThread === id;
  const addAction = (label, path, payload) => {
    const button = action(label, controls, async () => {
      if (!shown() || sharedThreadActions.has(key) || payload.action === "cancel" && !confirm("Cancel this task?")) return;
      const operation = Symbol();
      sharedThreadActions.set(key, operation);
      for (const control of controls.children) control.disabled = true;
      try { await post(sharedThreadPath(id) + path, payload); }
      catch (error) { if (selected()) report(error); }
      finally {
        if (sharedThreadActions.get(key) === operation) sharedThreadActions.delete(key);
        if (selected()) {
          sharedThreadSnapshot = "";
          await refreshSharedThreads();
        }
      }
    });
    button.disabled = sharedThreadActions.has(key);
    return button;
  };
  if (brief) addAction("Confirm this brief", "/confirm", { revision: brief.revision, digest: view.briefDigest }).classList.add("primary");
  const labels = { pause: "Pause", continue: "Continue", cancel: "Cancel task" };
  for (const control of view.controls ?? []) addAction(labels[control], "/control", { action: control, version: view.controlVersion });
}

function presentSharedThreadQueue(queue,device,id,shown){
  if(!queue)return;const panel=element('section','',sharedThreadDetail);panel.setAttribute('aria-label','Work queue');element('h4','Work queue · '+queue.total,panel);element('p','Each assignment needs its own brief confirmation. Stopping keeps later work; existing effects are not rolled back.',panel);
  const controls=parent=>{const row=element('div','',parent);row.className='controls child-actions';return row;};
  const add=(label,parent,work,decision)=>{const row=controls(parent),button=action(label,row,()=>decideSharedQueue(device,id,work,decision,queue.orderVersion,shown,row));button.disabled=sharedQueueBusy.has(device.pairingId+':'+id+':'+work.id);};
  if(queue.current?.canStop)add('Stop current work',panel,queue.current,'stop');
  if(!queue.items.length)element('p',queue.total?'No queued work on this page.':'No pending work.',panel);
  for(const work of queue.items){const item=element('article','',panel);element('h4',work.message.slice(0,120),item);element('p',({queued:'Waiting for earlier work',blocked:'Preparation blocked',started:'Current assignment'})[work.status]||work.status,item);element('p','Requested budget · $'+work.budget.maxEstimatedCostUsd+' · '+work.budget.maxDurationMs/1000+' seconds'+(work.budget.maxTotalTokens===undefined?'':' · '+work.budget.maxTotalTokens+' tokens'),item);const full=element('details','',item);element('summary','Full requirements',full);element('p',work.message,full);if(work.error)element('p',work.error,item);if(work.messageRedacted)element('p','Protected values are hidden. Edit these requirements on the host.',item);
    const row=controls(item);if(work.canEdit){const edit=action('Edit queued work',row,()=>{if(shown())openSharedQueueEditor(device,id,work);});edit.disabled=sharedQueueBusy.has(device.pairingId+':'+id+':'+work.id);}
    for(const [decision,label,allowed] of [['up','Move up',work.canMoveUp],['down','Move down',work.canMoveDown],['cancel','Cancel queued work',work.canCancel],['retry','Retry preparation',work.canRetry]])if(allowed){const button=action(label,row,()=>decideSharedQueue(device,id,work,decision,queue.orderVersion,shown,row));button.disabled=sharedQueueBusy.has(device.pairingId+':'+id+':'+work.id);}
  }
  if(sharedQueueError){const failure=element('p',sharedQueueError,panel);failure.setAttribute('role','alert');}
  const pages=controls(panel);for(const [label,offset] of [['Previous queue page',queue.previousOffset],['Next queue page',queue.nextOffset]])if(offset!==null)action(label,pages,async()=>{if(!shown())return;const previous=sharedThreadQueueOffset;sharedThreadQueueOffset=offset;try{await refreshSharedThread(device);}catch(error){if(device===identity&&id===selectedSharedThread&&sharedThreadQueueOffset===offset)sharedThreadQueueOffset=previous;throw error;}});
}
async function decideSharedQueue(device,id,work,decision,orderVersion,shown,controls){
  const key=device.pairingId+':'+id+':'+work.id;if(!shown()||sharedQueueBusy.has(key))return;const move=decision==='up'||decision==='down',intent=key+':'+work.stateVersion+':'+decision+':'+(move?orderVersion:'');if(!sharedQueueRequests.has(intent))sharedQueueRequests.set(intent,crypto.randomUUID());sharedQueueBusy.add(key);sharedQueueError='';for(const button of controls.querySelectorAll('button'))button.disabled=true;let accepted=false;
  try{await post(sharedThreadPath(id)+'/queue/'+work.id+'/'+decision,{requestId:sharedQueueRequests.get(intent),stateVersion:work.stateVersion,...(move?{orderVersion}:{})});accepted=true;sharedQueueRequests.delete(intent);}
  catch(error){if(device===identity&&id===selectedSharedThread){sharedQueueError=error.message;report(error);}}
  finally{sharedQueueBusy.delete(key);for(const button of controls.querySelectorAll('button'))button.disabled=false;if(device===identity&&id===selectedSharedThread){sharedThreadSnapshot='';try{await refreshSharedThread(device);}catch(error){sharedQueueError=(accepted?'Decision saved; refresh failed: ':'')+error.message;report(error);}}}
}
function openSharedQueueEditor(device,id,work){
  const record={device,id,work,saving:false,saved:false};sharedQueueEdit=record;field('shared-queue-message').value=work.message;field('shared-queue-cost').value=work.budget.maxEstimatedCostUsd;field('shared-queue-duration').value=work.budget.maxDurationMs/1000;field('shared-queue-tokens').value=work.budget.maxTotalTokens??'';field('shared-queue-error').hidden=true;for(const input of field('shared-queue-form').querySelectorAll('input,textarea,button'))input.disabled=false;field('shared-queue-save').textContent='Save queued work';field('shared-queue-cancel').textContent='Cancel changes';field('shared-queue-editor').showModal();
}
field('shared-queue-form').addEventListener('submit',async event=>{
  event.preventDefault();const record=sharedQueueEdit;if(!record||record.saving)return;const failure=field('shared-queue-error');failure.hidden=true;if(record.device!==identity||record.id!==selectedSharedThread){failure.textContent='Device or thread selection changed. Reopen the original item.';failure.hidden=false;return;}
  const budget={maxEstimatedCostUsd:Number(field('shared-queue-cost').value),maxDurationMs:Math.round(Number(field('shared-queue-duration').value)*1000),...(field('shared-queue-tokens').value===''?{}:{maxTotalTokens:Number(field('shared-queue-tokens').value)})},payload={stateVersion:record.work.stateVersion,message:field('shared-queue-message').value,budget};if(!payload.message.trim()||!Number.isFinite(budget.maxEstimatedCostUsd)||budget.maxEstimatedCostUsd<=0){failure.textContent='Enter complete requirements and a positive cost ceiling.';failure.hidden=false;return;}const hash=JSON.stringify(payload);if(record.request?.hash!==hash)record.request={hash,id:crypto.randomUUID()};record.saving=true;field('shared-queue-form').setAttribute('aria-busy','true');field('shared-queue-save').disabled=true;field('shared-queue-cancel').disabled=true;
  try{if(!record.saved){await post(sharedThreadPath(record.id)+'/queue/'+record.work.id+'/edit',{...payload,requestId:record.request.id});record.saved=true;for(const input of field('shared-queue-form').querySelectorAll('input,textarea'))input.disabled=true;}sharedThreadSnapshot='';await refreshSharedThread(record.device);if(sharedQueueEdit===record)field('shared-queue-editor').close();}
  catch(error){if(sharedQueueEdit===record){failure.textContent=(record.saved?'Saved. Refresh failed: ':'')+error.message;failure.hidden=false;}}
  finally{record.saving=false;field('shared-queue-form').setAttribute('aria-busy','false');if(sharedQueueEdit===record){field('shared-queue-save').disabled=false;field('shared-queue-cancel').disabled=false;if(record.saved){field('shared-queue-save').textContent='Refresh saved work';field('shared-queue-cancel').textContent='Close';}}}
});
field('shared-queue-cancel').addEventListener('click',()=>{if(!sharedQueueEdit?.saving)field('shared-queue-editor').close();});
field('shared-queue-editor').addEventListener('cancel',event=>{if(sharedQueueEdit?.saving)event.preventDefault();});
field('shared-queue-editor').addEventListener('close',()=>{sharedQueueEdit=undefined;});

function workItemState(item) {
  return { open: "To do", parked: "On hold", done: "Done" }[item.status] + (item.archived ? " · Archived" : "");
}

function workItemPlanning(item) {
  const parts = ["Priority: " + item.priority];
  if (item.dueDate) parts.push("Due " + item.dueDate + " (" + item.timeZone + ")");
  else if (item.dueAt) parts.push("Due " + new Date(item.dueAt).toLocaleString("en-US", { timeZone: item.timeZone, timeZoneName: "short" }) + " (" + item.timeZone + ")");
  if (item.overdue) parts.push("Overdue");
  return parts.join(" · ");
}

async function refreshWorkItems() {
  const device = identity;
  if (!device?.workItems) return;
  const version = ++workItemsVersion;
  const current = () => device === identity && version === workItemsVersion;
  let rows;
  try {
    rows = await get("/work-items");
  } catch (error) {
    if (!current()) return;
    clearWorkItems();
    report(error);
    return;
  }
  if (!current()) return;
  const allowed = new Set(rows.map(row => row.id));
  for (const id of workItemEditForms.keys()) if (!allowed.has(id)) workItemEditForms.delete(id);
  const selected = rows.some(row => row.id === selectedWorkItem) ? selectedWorkItem : "";
  workItemList.replaceChildren();
  for (const row of rows) {
    const item = element("li", "", workItemList);
    const button = action(row.title + " · Revision " + row.revision, item, async () => {
      if (device !== identity || item.parentNode !== workItemList) return;
      const id = selectedWorkItem === row.id ? "" : row.id;
      selectWorkItem(id);
      if (id) {
        element("p", "Loading work item…", workItemDetail).setAttribute("role", "status");
        await refreshWorkItem(id, device);
      }
    });
    button.value = row.id;
    button.setAttribute("aria-controls", "work-item-detail");
    button.setAttribute("aria-expanded", String(row.id === selected));
    element("p", workItemState(row), item);
    element("p", workItemPlanning(row), item);
  }
  workItemsPanel.hidden = !rows.length;
  if (selected) await refreshWorkItem(selected, device);
  else selectWorkItem("");
}

async function refreshWorkItem(id, device) {
  const version = ++workItemVersion;
  const current = () => device === identity && id === selectedWorkItem && version === workItemVersion;
  let workItem;
  try {
    workItem = await get("/work-items/" + encodeURIComponent(id));
  } catch (error) {
    if (!current()) return;
    if (error instanceof RequestError && error.status === 401) clearWorkItems();
    else if (error instanceof RequestError && error.status === 404) {
      selectWorkItem("");
      await refreshWorkItems();
    } else {
      selectWorkItem("");
      report(error);
    }
    return;
  }
  if (!current()) return;
  workItemDetail.replaceChildren();
  element("h3", workItem.title + " · Revision " + workItem.revision, workItemDetail);
  element("p", "Todo: " + workItemState(workItem), workItemDetail);
  element("p", workItemPlanning(workItem), workItemDetail);
  element("p", workItem.objective, workItemDetail);
  if (workItem.canEdit) {
    const edit = element("div", "", workItemDetail);
    renderWorkItemEdit(edit, workItem, device);
  } else workItemEditForms.delete(id);
  if (!workItem.runs.some(run => run.id === selectedWorkItemRun)) selectedWorkItemRun = "";
  if (!workItem.runs.length) {
    element("p", "No runs yet.", workItemDetail);
    return;
  }
  const runs = element("ul", "", workItemDetail);
  let selectedPanel;
  for (const run of workItem.runs) {
    const row = element("li", "", runs);
    const panelId = "work-item-run-" + run.id;
    const button = action(taskStatusLabel(run.status) + " · Revision " + run.revision, row, async () => {
      if (!current() || runs.parentNode !== workItemDetail) return;
      selectedWorkItemRun = selectedWorkItemRun === run.id ? "" : run.id;
      for (const entry of runs.children) {
        const [control, panel] = [entry.children[0], entry.children[entry.children.length - 1]];
        control.setAttribute("aria-expanded", String(control.value === selectedWorkItemRun));
        panel.hidden = control.value !== selectedWorkItemRun;
        panel.replaceChildren();
      }
      if (selectedWorkItemRun) await refreshWorkItemRun(id, run.id, panel, current);
    });
    button.value = run.id;
    button.setAttribute("aria-controls", panelId);
    button.setAttribute("aria-expanded", String(run.id === selectedWorkItemRun));
    for (const note of new Set([run.question, run.reason, run.summary])) {
      if (note) element("p", note, row);
    }
    const panel = element("div", "", row);
    panel.id = panelId;
    panel.hidden = run.id !== selectedWorkItemRun;
    if (!panel.hidden) selectedPanel = panel;
  }
  if (selectedPanel) await refreshWorkItemRun(id, selectedWorkItemRun, selectedPanel, current);
}

function renderWorkItemEdit(host, item, device) {
  const id = item.id;
  const current = () => device === identity && id === selectedWorkItem && host.parentNode === workItemDetail;
  let draft = workItemEditForms.get(id);
  const open = () => {
    draft = { revision: item.revision, title: item.title, objective: item.objective, status: item.status,
      priority: item.priority, deadline: item.dueDate || item.dueAt || "", zone: item.timeZone };
    workItemEditForms.set(id, draft);
    renderWorkItemEdit(host, item, device);
  };
  host.replaceChildren();
  if (!draft) { action("Edit work item", host, open); return; }
  const form = element("form", "", host);
  const controls = [];
  const input = (key, label, tag, max) => {
    const control = element(tag, "", element("label", label, form));
    control.value = draft[key];
    control.required = key !== "deadline";
    control.maxLength = max;
    controls.push(control);
    control.addEventListener("input", () => { draft[key] = control.value; });
  };
  const select = (key, label, choices) => {
    const control = element("select", "", element("label", label, form));
    for (const [value, text] of choices) element("option", text, control).value = value;
    control.value = draft[key];
    controls.push(control);
    control.addEventListener("change", () => { draft[key] = control.value; });
  };
  input("title", "Work item title", "input", 120);
  input("objective", "Work item description", "textarea", 32000);
  select("status", "Status", [["open", "Open"], ["parked", "Parked"], ["done", "Done"]]);
  select("priority", "Priority", [["low", "Low"], ["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]]);
  input("deadline", "Deadline (date or ISO time)", "input", 80);
  input("zone", "Time zone", "input", 128);
  const save = element("button", "Save work item", form);
  save.type = "submit";
  save.disabled = !!draft.saving;
  action("Cancel edit", form, () => {
    if (draft.saving) return;
    workItemEditForms.delete(id);
    renderWorkItemEdit(host, item, device);
  });
  if (draft.revision !== item.revision) action("Load current fields", form, () => { if (!draft.saving) open(); });
  const setSaving = value => {
    draft.saving = save.disabled = value;
    for (const control of controls) control.disabled = value;
  };
  setSaving(!!draft.saving);
  const feedback = element("p", draft.feedback || "", form);
  feedback.setAttribute("role", "status");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!current() || draft.saving) return;
    const deadline = draft.deadline.trim(), dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(deadline);
    const fields = { revision: draft.revision, title: draft.title, objective: draft.objective, status: draft.status,
      priority: draft.priority, dueDate: dateOnly ? deadline : null, dueAt: deadline && !dateOnly ? deadline : null, timeZone: draft.zone };
    const fingerprint = JSON.stringify(fields);
    if (draft.fingerprint !== fingerprint) {
      draft.fingerprint = fingerprint;
      draft.requestId = crypto.randomUUID();
    }
    setSaving(true);
    feedback.textContent = "Saving…";
    let refresh = false;
    try {
      await request("/work-items/" + encodeURIComponent(id), {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, requestId: draft.requestId }),
      });
      if (workItemEditForms.get(id) === draft) workItemEditForms.delete(id);
      refresh = true;
    } catch (error) {
      if (current()) {
        draft.feedback = error instanceof RequestError ? error.message : "Connection lost. Save again to check the original edit.";
        feedback.textContent = draft.feedback;
        refresh = error instanceof RequestError && [403, 404, 409].includes(error.status);
      }
    } finally {
      setSaving(false);
    }
    if (current() && refresh) await refreshWorkItems();
  });
}

async function refreshWorkItemRun(workItemId, runId, panel, currentWorkItem) {
  const status = element("p", "Loading run…", panel);
  status.setAttribute("role", "status");
  const current = () => currentWorkItem() && selectedWorkItemRun === runId && status.parentNode === panel;
  let run;
  try {
    const path = "/work-items/" + encodeURIComponent(workItemId) + "/runs/" + encodeURIComponent(runId);
    run = await get(path);
  } catch (error) {
    if (!current()) return;
    if (error instanceof RequestError && error.status === 401) clearWorkItems();
    else if (error instanceof RequestError && error.status === 404) {
      selectedWorkItemRun = "";
      await refreshWorkItems();
    } else status.textContent = "Could not load this run. Close it and try again.";
    return;
  }
  if (!current()) return;
  panel.replaceChildren();
  element("p", run.objective, panel);
  for (const note of new Set([run.question, run.reason, run.summary])) {
    if (note) element("p", note, panel);
  }
  presentSteps(run.steps, panel);
  if (run.controls?.length) {
    const controls = element("div", "", panel);
    controls.className = "controls";
    const labels = { pause: "Pause", continue: "Continue", cancel: "Cancel task" };
    const device = identity;
    const selected = () => device === identity && selectedWorkItem === workItemId && selectedWorkItemRun === runId;
    for (const control of run.controls) {
      const button = action(labels[control], controls, async () => {
        if (device !== identity || !currentWorkItem() || selectedWorkItemRun !== runId || workItemControlRequests.has(runId) ||
          control === "cancel" && !confirm("Cancel this task?")) return;
        workItemControlRequests.add(runId);
        for (const button of controls.children) button.disabled = true;
        try {
          await post("/work-items/" + encodeURIComponent(workItemId) + "/runs/" + encodeURIComponent(runId) + "/control", { action: control, version: run.controlVersion });
        } catch (error) {
          if (selected()) report(error);
        } finally {
          if (device === identity) {
            workItemControlRequests.delete(runId);
            if (selected()) await refreshWorkItems();
          }
        }
      });
      button.disabled = workItemControlRequests.has(runId);
    }
  }
  const answerKeys = new Set();
  for (const question of run.childQuestions) {
    const entry = element("p", "", panel);
    element("strong", question.name, entry);
    element("span", " · " + question.text, entry);
    if (question.childId !== undefined && question.questionId !== undefined) {
      const key = runId + ":" + question.childId + ":" + question.questionId;
      const form = workItemAnswerForms.get(key)?.form ?? workItemAnswerForm(workItemId, run, question);
      workItemAnswerForms.set(key, { form });
      answerKeys.add(key);
      panel.append(form);
    }
  }
  if (run.answerVersion) {
    if (run.userQuestion?.credential) {
      element("p", "Provide this credential on the host computer.", panel);
    } else {
    const previous = workItemAnswerForms.get(runId);
    const form = previous?.version === run.answerVersion ? previous.form : workItemAnswerForm(workItemId, run);
    workItemAnswerForms.set(runId, { version: run.answerVersion, form });
    answerKeys.add(runId);
    panel.append(form);
    }
  }
  if (run.status !== "paused") for (const key of workItemAnswerForms.keys()) {
    if ((key === runId || key.startsWith(runId + ":")) && !answerKeys.has(key)) workItemAnswerForms.delete(key);
  }
}

function workItemAnswerForm(workItemId, run, child) {
  const device = identity;
  const key = child ? run.id + ":" + child.childId + ":" + child.questionId : run.id;
  const form = document.createElement("form");
  const label = element("label", child ? "Answer " + child.name : "Answer this run", form);
  const input = element("textarea", "", form);
  input.id = "work-item-answer-" + key;
  input.required = true;
  input.maxLength = child ? 4000 : 32000;
  label.htmlFor = input.id;
  const submit = element("button", "Send answer", form);
  submit.type = "submit";
  const feedback = element("p", "", form);
  feedback.setAttribute("role", "status");
  const question = child ?? run.userQuestion;
  const options = [];
  if (question?.detail) element("p", question.detail, form);
  let pending;
  const sendAnswer = async () => {
    if (identity !== device || selectedWorkItem !== workItemId || selectedWorkItemRun !== run.id ||
      workItemAnswerForms.get(key)?.form !== form || submit.disabled || !form.parentNode) return;
    if (!input.value.trim()) { feedback.textContent = "Enter your answer."; return; }
    pending ??= { requestId: crypto.randomUUID(), answer: input.value,
      ...(child ? { childId: child.childId, questionId: child.questionId } : { version: run.answerVersion }) };
    submit.disabled = true;
    options.forEach(button => button.disabled = true);
    input.readOnly = true;
    feedback.textContent = "Sending answer…";
    try {
      await post("/work-items/" + encodeURIComponent(workItemId) + "/runs/" + encodeURIComponent(run.id) + (child ? "/child-answers" : "/answers"), pending);
    } catch (error) {
      if (identity !== device) return;
      if (error instanceof RequestError && error.status < 500) {
        feedback.textContent = error.message;
        if ([401, 403, 404, 409].includes(error.status)) {
          submit.textContent = "Refresh required";
          return;
        }
        input.readOnly = false;
        options.forEach(button => button.disabled = false);
        pending = undefined;
        submit.textContent = "Send answer";
      } else {
        feedback.textContent = "Could not confirm delivery. Retry to check your answer.";
        submit.textContent = "Retry answer";
      }
      submit.disabled = false;
      return;
    }
    if (identity !== device) return;
    feedback.textContent = "Answer received.";
    try { await refreshWorkItems(); }
    catch (error) { if (identity === device) report(error); }
  };
  for (const option of question?.options ?? []) {
    const button = action(option, form, () => { input.value = option; return sendAnswer(); }); button.type = "button"; options.push(button);
  }
  form.addEventListener("submit", event => { event.preventDefault(); return sendAnswer(); });
  return form;
}

async function refreshApprovals() {
  const device = identity;
  if (!device?.actionApprovals) return;
  const version = ++approvalVersion;
  const current = () => device === identity && version === approvalVersion;
  try {
    const rows = await get("/action-approvals");
    if (!current()) return;
    const visible = rows.filter(row => row.status === "pending" || row.status === "expired")
      .map(row => ({ ...row, expired: row.status === "expired" || Date.now() >= row.expiresAt }));
    const snapshot = JSON.stringify(visible);
    if (snapshot === approvalSnapshot) return;
    approvalSnapshot = snapshot;
    approvalList.replaceChildren();
    for (const row of visible) presentApproval(row, device);
    approvalsPanel.hidden = !visible.length;
  } catch (error) {
    if (current()) report(error);
  }
}

function presentApproval(approval, device) {
  const row = element("li", "", approvalList);
  const label = approval.connection + " / " + approval.tool;
  element("h3", label, row);
  element("p", "Task " + approval.taskId + " · Action " + approval.approvalId, row);
  element("p", (approval.expired ? "Expired " : "Expires ") + new Date(approval.expiresAt).toLocaleString(), row);
  element("pre", approval.argumentsPreview, row);
  const controls = element("div", "", row);
  controls.className = "controls";
  const path = "/action-approvals/" + encodeURIComponent(approval.taskId) + "/" + encodeURIComponent(approval.approvalId);
  async function decide(decision) {
    if (identity !== device || row.parentNode !== approvalList || approvalDecisions.has(path)) return;
    if (decision === "allow") {
      if (Date.now() >= approval.expiresAt) return refreshApprovals();
      if (!confirm("Allow this " + label + " action once?")) return;
    }
    const pending = { controls };
    approvalDecisions.set(path, pending);
    for (const button of controls.children) button.disabled = true;
    try {
      await post(path, { decision, digest: approval.digest });
      if (identity !== device) return;
      status.textContent = decision === "allow" ? "Action approved." : "Action denied.";
      await refreshApprovals();
      if (identity === device) await refresh();
    } catch (error) {
      if (identity !== device) return;
      if (error instanceof RequestError && (error.status === 404 || error.status === 409)) await refreshApprovals();
      if (identity === device) report(error);
    } finally {
      if (identity === device) {
        approvalDecisions.delete(path);
        for (const button of pending.controls.children) button.disabled = false;
      }
    }
  }
  if (!approval.expired) action("Allow once", controls, () => decide("allow"));
  action("Deny", controls, () => decide("deny"));
  const pending = approvalDecisions.get(path);
  if (pending) {
    pending.controls = controls;
    for (const button of controls.children) button.disabled = true;
  }
}

function updateComposer() {
  send.disabled = !canSend || busy || Boolean(pending);
  fileInput.disabled = send.disabled;
  prompt.readOnly = send.disabled;
  updateVoiceControls();
}

function updateVoiceControls() {
  recordVoice.hidden = !identity?.voiceInput || !navigator.mediaDevices?.getUserMedia ||
    typeof MediaRecorder === "undefined" || typeof OfflineAudioContext === "undefined";
  recordVoice.disabled = voiceCapture ? !voiceCapture.finish : send.disabled;
  recordVoice.textContent = voiceCapture?.finish ? "Stop and transcribe" : "Record voice";
  cancelVoice.hidden = !voiceCapture;
  cancelVoice.textContent = voiceCapture?.uploading ? "Discard transcript" : "Cancel recording";
}

function discardVoice() {
  voiceCapture?.controller.abort();
  voiceCapture = undefined;
  voiceStatus.textContent = "";
  updateVoiceControls();
}

function recordClip(stream, capture) {
  const recorder = new MediaRecorder(stream);
  const chunks = [];
  let timer;
  const signal = capture.controller.signal;
  const finish = capture.finish = () => {
    if (recorder.state === "recording") recorder.stop();
  };
  return new Promise((resolve, reject) => {
    recorder.addEventListener("dataavailable", event => chunks.push(event.data));
    recorder.addEventListener("stop", () => resolve(new Blob(chunks)), { once: true });
    recorder.addEventListener("error", event => reject(event.error), { once: true });
    signal.addEventListener("abort", finish, { once: true });
    recorder.start();
    timer = setTimeout(finish, voiceSeconds * 1000);
    voiceStatus.textContent = "Recording for up to 30 seconds. SiliconFlow will transcribe the audio.";
    updateVoiceControls();
  }).finally(() => {
    clearTimeout(timer);
    signal.removeEventListener("abort", finish);
    capture.finish = undefined;
  });
}

async function encodeVoiceClip(recording) {
  if (!recording.size) throw new RequestError(400, "No audio was recorded. Try a longer recording.");
  const decoder = new OfflineAudioContext(1, 1, voiceSampleRate);
  const decoded = await decoder.decodeAudioData(await recording.arrayBuffer());
  const samples = decoded.getChannelData(0).subarray(0, voiceSampleRate * voiceSeconds);
  const dataSize = samples.length * 2;
  const wave = new DataView(new ArrayBuffer(44 + dataSize));
  wave.setUint32(0, 0x52494646); // RIFF
  wave.setUint32(4, 36 + dataSize, true);
  wave.setUint32(8, 0x57415645); // WAVE
  wave.setUint32(12, 0x666d7420); // fmt
  wave.setUint32(16, 16, true);
  wave.setUint16(20, 1, true);
  wave.setUint16(22, 1, true);
  wave.setUint32(24, voiceSampleRate, true);
  wave.setUint32(28, voiceSampleRate * 2, true);
  wave.setUint16(32, 2, true);
  wave.setUint16(34, 16, true);
  wave.setUint32(36, 0x64617461); // data
  wave.setUint32(40, dataSize, true);
  samples.forEach((sample, index) => {
    const amplitude = Math.max(-1, Math.min(1, sample));
    wave.setInt16(44 + index * 2, amplitude * (amplitude < 0 ? 32768 : 32767), true);
  });
  return new Blob([wave.buffer], { type: "audio/wav" });
}

recordVoice.addEventListener("click", async () => {
  if (voiceCapture?.finish) { voiceCapture.finish(); return; }
  if (recordVoice.hidden || recordVoice.disabled || voiceCapture) return;
  stopReplyAudio();
  const capture = voiceCapture = { controller: new AbortController(), text: prompt.value };
  const { signal } = capture.controller;
  voiceStatus.textContent = "Waiting for microphone access…";
  updateVoiceControls();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
    let recording;
    try {
      if (signal.aborted) return;
      recording = await recordClip(stream, capture);
    } finally { stream.getTracks().forEach(track => track.stop()); }
    if (signal.aborted) return;
    capture.uploading = true;
    voiceStatus.textContent = "Transcribing with SiliconFlow…";
    updateVoiceControls();
    const wave = await encodeVoiceClip(recording);
    if (signal.aborted) return;
    const response = await request("/transcriptions", {
      method: "POST", headers: { "Content-Type": wave.type }, body: wave, signal,
    });
    const { text } = await response.json();
    if (signal.aborted) return;
    if (prompt.value !== capture.text || send.disabled) {
      throw new RequestError(409, "The draft changed during recording. Record again to add a transcript.");
    }
    const next = capture.text + (capture.text && !/\s$/.test(capture.text) ? " " : "") + text;
    if (next.length > 12_000) throw new RequestError(400, "The transcript will not fit in this draft.");
    prompt.value = next;
    await saveDraft();
    if (voiceCapture === capture && !editor.error) voiceStatus.textContent = "Transcript added to your draft.";
  } catch (error) {
    if (!signal.aborted) voiceStatus.textContent = error instanceof RequestError ? error.message :
      error?.name === "NotAllowedError" ? "Allow microphone access to record a message." :
      "Could not record or transcribe the audio. Try again.";
  } finally {
    if (voiceCapture === capture) {
      voiceCapture = undefined;
      updateVoiceControls();
    }
  }
});

cancelVoice.addEventListener("click", discardVoice);
window.addEventListener("pagehide", () => { discardVoice(); stopReplyAudio(); });

function stopReplyAudio() {
  const playback = replyAudio;
  if (!playback) return;
  replyAudio = undefined;
  playback.controller.abort();
  playback.notice.textContent = "";
  if (playback.audio) {
    playback.audio.pause();
    playback.audio.remove();
    URL.revokeObjectURL(playback.audio.src);
    playback.button.hidden = false;
  }
}

function presentReplyAudio(article, id, entryId) {
  const controls = element("div", "", article);
  controls.className = "reply-audio";
  const notice = element("span", "", controls);
  notice.setAttribute("role", "status");
  let requestId = "phone-reply-" + entryId;
  const button = action("Prepare audio", controls, async () => {
    if (voiceCapture) {
      notice.textContent = "Finish the recording first.";
      return;
    }
    stopReplyAudio();
    const playback = replyAudio = { controller: new AbortController(), notice, button };
    const { signal } = playback.controller;
    notice.textContent = "Preparing audio with SiliconFlow…";
    try {
      const response = await request(conversationPath(id) + "/voice-speech", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entryId, requestId }), signal,
      });
      const wave = await response.blob();
      if (signal.aborted) return;
      const audio = document.createElement("audio");
      audio.controls = true;
      audio.preload = "metadata";
      audio.setAttribute("aria-label", "Assistant reply audio");
      audio.src = URL.createObjectURL(wave);
      playback.audio = audio;
      controls.append(audio);
      button.hidden = true;
      notice.textContent = "Audio ready.";
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof RequestError && error.status === 409) requestId = crypto.randomUUID();
      notice.textContent = error instanceof RequestError ? error.message : "The audio request failed. Try again.";
    }
  });
}

function displayReceipt(receipt, checked = false) {
  const id = conversationId;
  const message = pending;
  const canRetry = Boolean(checked && receipt.state === "unknown" && message?.attachmentIds);
  const key = id + "/" + message?.messageId + "/" + receipt.state + "/" + canRetry;
  if (!uncertain.hidden && uncertain.dataset.receipt === key) return;
  uncertain.dataset.receipt = key;
  uncertain.hidden = false;
  uncertain.replaceChildren();
  const copy = {
    unknown: "Delivery is uncertain.",
    interrupted: "The original message was interrupted.",
    accepted: "The message was received and is starting.",
  }[receipt.state] || "The message reached the original conversation.";
  element("span", copy, uncertain);
  if (message?.text) element("p", message.text, uncertain).classList.add("pending-message");
  const attachments = message?.attachmentIds?.length;
  if (attachments) element("span", attachments + (attachments === 1 ? " attachment" : " attachments"), uncertain);
  if (receipt.state === "unknown" || receipt.state === "accepted") {
    action("Check delivery", uncertain, async () => { await checkReceipt(); });
  }
  if (canRetry) {
    action("Retry send", uncertain, async () => {
      if (busy || !canSend || conversationId !== id || pending !== message) return;
      await whileSending(async () => {
        if ((await checkReceipt())?.state === "unknown" && pending?.messageId === message.messageId &&
          composerRecords().get(id)?.messageId === message.messageId) await sendPending(id, message);
      });
    }).classList.add("primary");
  }
  if (receipt.state === "unknown" || receipt.state === "interrupted") {
    action(message?.attachmentIds ? "Discard pending message" : "Dismiss", uncertain, async () => {
      if (busy || conversationId !== id || pending !== message) return;
      await settlePending(message);
    });
  }
}

async function settlePending(message, restore = false) {
  const id = conversationId;
  const device = identity;
  const restored = restore && message.text ? { state: "draft", messageId: crypto.randomUUID(), text: message.text } : undefined;
  const changed = await changeComposer((records) => {
    const current = records.get(id);
    if (current?.state !== "pending" || current.messageId !== message.messageId) return false;
    if (restored) records.set(id, restored);
    else records.delete(id);
    return true;
  });
  if (device !== identity || id !== conversationId || pending !== message) return;
  if (changed && restored) {
    editor.draft = restored;
    prompt.value = restored.text;
  }
  pending = undefined;
  uncertain.hidden = true;
  updateComposer();
}

async function checkReceipt() {
  const id = conversationId;
  const device = identity;
  const record = composerRecords().get(id);
  if (record?.state === "pending" && pending?.messageId !== record.messageId) {
    pending = record;
    if (editor.draft?.messageId === record.messageId && prompt.value === record.text) { editor.draft = undefined; prompt.value = ""; }
    updateComposer();
  } else if (record?.state !== "pending" && pending) {
    pending = undefined;
    updateComposer();
  }
  const message = pending;
  if (!message) {
    uncertain.hidden = true;
    return;
  }
  const receipt = await get(conversationPath(id) + "?messageId=" + encodeURIComponent(message.messageId));
  if (device !== identity || id !== conversationId || pending !== message) return;
  if (receipt.state === "submitted") {
    await settlePending(message);
    if (device !== identity || id !== conversationId) return;
    await refreshList();
    return;
  }
  displayReceipt(receipt, true);
  return receipt;
}

async function download(artifact, container) {
  const href = artifact.href.replace(/^\/remote\/api/, "");
  const response = await request(href);
  if (artifact.kind === "directory") {
    const directory = await response.json();
    const list = document.createElement("ul");
    for (const file of directory.files) {
      const row = element("li", "", list);
      action(file.path, row, () => download({ ...file, name: file.path.split(/[\\/]/).at(-1) }, row));
    }
    if (!directory.files.length) element("li", "Empty directory", list);
    container.querySelector("ul")?.remove();
    container.append(list);
    return;
  }
  const hrefBlob = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = hrefBlob;
  link.download = artifact.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(hrefBlob), 1000);
}

function presentAttachments(attachments, article) {
  const list = element("ul", "", article);
  list.className = "message-attachments";
  for (const attachment of attachments) {
    const card = element("li", "", list);
    element("p", attachment.name, card);
    const controls = element("div", "", card);
    controls.className = "attachment-actions";
    const image = ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(attachment.type);
    const text = attachment.type.startsWith("text/") || attachment.type === "application/json";
    if (image || text) {
      const preview = element("div", "", card);
      preview.className = "attachment-preview";
      const button = action("Preview", controls, async () => {
        if (preview.children.length) {
          preview.replaceChildren();
          button.textContent = "Preview";
          button.setAttribute("aria-expanded", "false");
          return;
        }
        const response = await request(attachment.href.replace(/^\/remote\/api/, ""));
        const blob = await response.blob();
        if (image) {
          const picture = element("img", "", preview);
          const href = URL.createObjectURL(new Blob([blob], { type: attachment.type }));
          picture.alt = attachment.name;
          picture.addEventListener("load", () => URL.revokeObjectURL(href), { once: true });
          picture.addEventListener("error", () => {
            URL.revokeObjectURL(href);
            preview.replaceChildren();
            element("p", "The image preview could not be opened.", preview);
          }, { once: true });
          picture.src = href;
        } else {
          const limit = 64 * 1024;
          element("pre", await blob.slice(0, limit).text(), preview);
          if (blob.size > limit) element("p", "Preview shows the first 64 KiB. Download to open the full file.", preview);
        }
        button.textContent = "Hide preview";
        button.setAttribute("aria-expanded", "true");
      });
      button.setAttribute("aria-expanded", "false");
    }
    action("Download", controls, () => download(attachment, card));
  }
}

function taskStatusLabel(status) {
  const labels = {
    pending: "Pending", queued: "Queued", running: "Running", working: "Working", clarifying: "Clarifying", awaiting_confirmation: "Ready for confirmation",
    submitted: "Submitted", verifying: "Verifying", completed: "Completed",
    waiting_user: "Waiting for you", blocked: "Blocked", needs_attention: "Needs attention",
    failed: "Failed", paused: "Paused", cancelled: "Cancelled", interrupted: "Current work stopped", budget_limited: "Budget limit reached", answered: "Answered",
  };
  return labels[status] || String(status || "Task").replace(/_/g, " ");
}

function presentSteps(items, parent) {
  if (!items?.length) return;
  const steps = element("ol", "", parent);
  for (const step of items) {
    const state = step.status === "done" ? "Done" : step.status === "running" ? "In progress" : "Pending";
    element("li", step.title + " · " + state, steps);
  }
}

function childAnswerForm(id, question) {
  const device = identity;
  const { childId, questionId, name, text } = question;
  const form = document.createElement("form");
  element("h3", name, form);
  const questionText = element("p", text, form);
  questionText.id = "child-question-" + childId + "-" + questionId;
  const label = element("label", "Answer", form);
  const input = element("textarea", "", form);
  input.id = questionText.id + "-answer";
  input.maxLength = 4000;
  input.required = true;
  input.setAttribute("aria-describedby", questionText.id);
  label.htmlFor = input.id;
  const submit = element("button", "Send answer", form);
  submit.type = "submit";
  const feedback = element("p", "", form);
  feedback.setAttribute("role", "status");
  if (question.detail) element("p", question.detail, form);
  const options = [];
  let pending;
  const sendAnswer = async () => {
    if (device !== identity || id !== conversationId || submit.disabled || form.parentNode !== childQuestions) return;
    const answer = input.value.trim();
    if (!answer) {
      feedback.textContent = "Enter your answer.";
      return;
    }
    pending ??= { childId, questionId, requestId: crypto.randomUUID(), answer };
    submit.disabled = true;
    options.forEach(button => button.disabled = true);
    input.readOnly = true;
    feedback.textContent = "";
    try { await post(conversationPath(id) + "/child-answers", pending); }
    catch (error) {
      if (device !== identity) return;
      if (error instanceof RequestError && error.status < 500) {
        feedback.textContent = error.message;
        input.readOnly = false;
        options.forEach(button => button.disabled = false);
        pending = undefined;
        submit.textContent = "Send answer";
      } else {
        feedback.textContent = "Could not confirm delivery. Retry to check your answer.";
        submit.textContent = "Retry answer";
      }
      submit.disabled = false;
      return;
    }
    feedback.textContent = "Answer received.";
    if (device !== identity || id !== conversationId) return;
    try {
      await refresh();
      if (device === identity && id === conversationId) await refreshList();
    } catch (error) {
      if (device === identity && id === conversationId) report(error);
    }
  };
  for (const option of question.options ?? []) {
    const button = action(option, form, () => { input.value = option; return sendAnswer(); }); button.type = "button"; options.push(button);
  }
  form.addEventListener("submit", event => { event.preventDefault(); return sendAnswer(); });
  return form;
}

function presentChildQuestions(questions, id) {
  const forms = childAnswerForms.get(id) ?? new Map();
  const current = new Set(questions.map(({ childId, questionId }) => childId + ":" + questionId));
  for (const [key, form] of forms) {
    if (!current.has(key)) {
      form.remove();
      forms.delete(key);
    }
  }
  for (const question of questions) {
    const key = question.childId + ":" + question.questionId;
    const form = forms.get(key) ?? childAnswerForm(id, question);
    forms.set(key, form);
    if (form.parentNode !== childQuestions) childQuestions.append(form);
  }
  if (forms.size) childAnswerForms.set(id, forms);
  else childAnswerForms.delete(id);
  childQuestions.hidden = !forms.size;
}

function presentChildActions(view, id) {
  const stops = view.stoppableChildren ?? [];
  const tools = view.interruptibleChildTools ?? [];
  if (!stops.length && !tools.length) return;
  const device = identity;
  const controls = element("div", "", task);
  controls.className = "controls child-actions";
  const current = () => device === identity && id === conversationId;
  function add(label, route, payload, confirmation) {
    const key = device.pairingId + ":" + id + ":" + route + ":" + payload.childId + ":" + (payload.toolTaskId ?? "");
    const button = action(label, controls, async () => {
      if (!current() || controls.parentNode !== task || pendingChildActions.has(key)) return;
      if (confirmation && !confirm(confirmation)) return;
      const pending = { button };
      pendingChildActions.set(key, pending);
      try {
        const receipt = await post(conversationPath(id) + route, payload);
        if (current()) await refresh();
        if (device === identity) await refreshList();
        if (current() && route === "/child-interrupt") {
          status.textContent = receipt.pending ? "The tool is still stopping. Check its status shortly." : "Tool interrupted.";
        }
      } catch (error) {
        if (!current()) return;
        if (route === "/child-interrupt" && error instanceof RequestError && error.status === 409) {
          try { await refresh(); }
          catch (refreshError) {
            if (current()) report(refreshError);
            return;
          }
        }
        if (current()) report(error);
      } finally {
        pendingChildActions.delete(key);
        pending.button.disabled = false;
      }
    });
    const pending = pendingChildActions.get(key);
    if (pending) {
      pending.button = button;
      button.disabled = true;
    }
  }
  for (const { childId, name } of stops) add("Stop " + name, "/child-stop", { childId }, "Stop " + name + "?");
  for (const { childId, childName, toolTaskId, toolName } of tools) {
    add("Interrupt " + toolName + " in " + childName, "/child-interrupt", { childId, toolTaskId });
  }
}

function questionAnswerForm(id, question) {
  const device = identity;
  const form = document.createElement("form");
  element("p", question.text, form);
  if (question.detail) element("p", question.detail, form);
  const choices = element("div", "", form);
  const label = element("label", "Other answer", form);
  const input = element("textarea", "", form);
  input.id = "question-answer-" + question.id; input.maxLength = 32000; label.htmlFor = input.id;
  const submit = element("button", "Send answer", form); submit.type = "submit";
  const feedback = element("p", "", form); feedback.setAttribute("role", "status");
  let pending;
  const buttons = [];
  const sendAnswer = async value => {
    if (device !== identity || id !== conversationId || submit.disabled || !form.parentNode) return;
    if (!pending && !value.trim()) { feedback.textContent = "Enter your answer."; return; }
    pending ??= { questionId: question.id, requestId: crypto.randomUUID(), answer: value };
    submit.disabled = true; input.readOnly = true; buttons.forEach(button => button.disabled = true);
    feedback.textContent = "Sending answer…";
    try { await post(conversationPath(id) + "/question-answers", pending); }
    catch (error) {
      if (device !== identity || id !== conversationId) return;
      if (error instanceof RequestError && error.status < 500) {
        feedback.textContent = error.message;
        if ([401, 403, 404, 409].includes(error.status)) { submit.textContent = "Refresh required"; return; }
        pending = undefined; input.readOnly = false; buttons.forEach(button => button.disabled = false);
        submit.textContent = "Send answer";
      } else { feedback.textContent = "Could not confirm delivery. Retry this answer."; submit.textContent = "Retry answer"; }
      submit.disabled = false; return;
    }
    feedback.textContent = "Answer received.";
    if (device === identity && id === conversationId) await refresh();
    if (device === identity) await refreshList();
  };
  for (const option of question.options) {
    const button = action(option, choices, () => sendAnswer(option)); button.type = "button"; buttons.push(button);
  }
  form.addEventListener("submit", event => { event.preventDefault(); return sendAnswer(input.value); });
  return form;
}

function presentTask(view, id) {
  canSend = view?.status !== "paused" && view?.status !== "cancelled";
  updateComposer();
  task.replaceChildren();
  task.hidden = !view;
  if (!view) return;
  element("h2", taskStatusLabel(view.status), task);
  if (view.userQuestion?.credential) element("p", "Provide this credential on the host computer.", task);
  else if (view.userQuestion && ["waiting_user", "clarifying"].includes(view.status)) {
    const key = identity.pairingId + ":" + id + ":" + view.userQuestion.id;
    const prefix = identity.pairingId + ":" + id + ":";
    for (const [old, form] of questionAnswerForms) if (old.startsWith(prefix) && old !== key) { form.remove(); questionAnswerForms.delete(old); }
    const form = questionAnswerForms.get(key) ?? questionAnswerForm(id, view.userQuestion);
    questionAnswerForms.set(key, form); task.append(form);
  } else if (view.question) element("p", view.question, task);
  if (view.reason && view.reason !== view.question) element("p", view.reason, task);
  presentSteps(view.progress?.steps, task);
  if (view.progress?.tools?.length) {
    element("p", "Running " + [...new Set(view.progress.tools.map((tool) => tool.name))].join(", "), task);
  }
  if (view.status === "awaiting_confirmation" && view.brief && view.briefDigest) {
    const brief = view.brief;
    if (brief.outcome) element("p", brief.outcome, task);
    const sections = [
      ["Deliverables", brief.deliverables], ["Inputs", brief.inputs], ["Scope", brief.scope],
      ["Assumptions", brief.assumptions], ["Questions", brief.questions],
      ["Acceptance criteria", brief.criteria?.map((criterion) => typeof criterion === "string" ? criterion : criterion.text)],
    ];
    for (const [label, values] of sections) {
      if (!values?.length) continue;
      element("h3", label, task);
      const list = element("ul", "", task);
      for (const item of values) element("li", item, list);
    }
    if (brief.budget) {
      const limits = [];
      if (typeof brief.budget.maxDurationMs === "number") limits.push(Math.ceil(brief.budget.maxDurationMs / 60000) + " min");
      if (typeof brief.budget.maxEstimatedCostUsd === "number") limits.push("$" + brief.budget.maxEstimatedCostUsd);
      if (limits.length) element("p", "Budget · " + limits.join(" · "), task);
      if (typeof view.budget?.totalTokens === 'number') element('p','Tokens used so far: '+view.budget.totalTokens,task);
      if (view.budget?.priceKnown === false) element('p','Model pricing is unavailable. The monetary cap cannot be measured; token and time limits apply.',task);
    }
    action("Confirm this brief", task, async () => {
      await post(conversationPath(id) + "/confirm", { revision: view.brief.revision, digest: view.briefDigest });
      await refresh();
    }).classList.add("primary");
  }
  if (view.controls?.length) {
    const controls = element("div", "", task);
    controls.className = "controls";
    const labels = { pause: "Pause", continue: "Continue", cancel: "Cancel task" };
    let updating = false;
    for (const control of view.controls) {
      action(labels[control], controls, async () => {
        if (updating || id !== conversationId || control === "cancel" && !confirm("Cancel this task?")) return;
        updating = true;
        const device = identity;
        try {
          await post(conversationPath(id) + "/control", { action: control, version: view.controlVersion });
          if (device === identity && id === conversationId) await refresh();
          if (device === identity) await refreshList();
        } catch (error) {
          if (device !== identity || id !== conversationId) return;
          if (error instanceof RequestError && error.status === 409) await refresh();
          if (device === identity && id === conversationId) report(error);
        } finally { updating = false; }
      });
    }
  }
  presentChildActions(view, id);
  if (view.delivery) {
    if (view.delivery.summary) element("p", view.delivery.summary, task);
    if (view.delivery.verification) element("p", view.delivery.verification, task);
    if (view.delivery.artifacts.length) {
      const artifacts = element("ul", "", task);
      for (const artifact of view.delivery.artifacts) {
        const row = element("li", "", artifacts);
        action((artifact.kind === "directory" ? "Open " : "Download ") + artifact.name, row, () => download(artifact, row));
      }
    }
  }
}

async function refresh() {
  if (!identity || !conversationId) return;
  const version = ++refreshVersion;
  const id = conversationId;
  const current = () => version === refreshVersion;
  const path = conversationPath(id);
  let after = historyCursor;
  let view;
  try {
    await checkReceipt();
    if (!current()) return;
    view = await get(after === null ? path : path + "?after=" + after).catch((error) => {
      if (!current() || after === null || !(error instanceof RequestError) || error.status !== 400) throw error;
      after = null;
      return get(path);
    });
  } catch (error) {
    if (!current()) return;
    if (error instanceof RequestError && error.status === 404) {
      if (disconnected) status.textContent = "";
      disconnected = false;
      return;
    }
    throw error;
  }
  if (!current()) return;
  if (disconnected) status.textContent = "";
  disconnected = false;
  if (after === null && historyCursor !== null) {
    stopReplyAudio();
    messages.replaceChildren();
    taskEvents.replaceChildren();
    taskHistory.hidden = true;
  }
  for (const message of view.messages) {
    const fromUser = message.role === "user";
    const article = element("article", "", messages);
    article.className = "message " + (fromUser ? "message-user" : "message-assistant");
    element("p", fromUser ? "You" : "Kada", article).classList.add("speaker");
    if (message.text) element("p", message.text, article);
    if (message.attachments?.length) presentAttachments(message.attachments, article);
    if (!fromUser && message.text && identity.voiceOutput) presentReplyAudio(article, id, message.sequence);
  }
  for (const event of view.progressEvents || []) {
    const row = element("li", event.label + " · ", taskEvents);
    const occurred = new Date(event.timestamp);
    const time = element("time", occurred.toLocaleString(), row);
    time.dateTime = occurred.toISOString();
    taskHistory.hidden = false;
  }
  historyCursor = view.cursor;
  const taskSnapshot = JSON.stringify(view.task);
  if (taskSnapshot !== shownTask) {
    shownTask = taskSnapshot;
    presentTask(view.task, id);
    presentChildQuestions(view.task?.childQuestions ?? [], id);
  }
}

function showComputers(device) {
  const computers = device.computers ?? [];
  const peers = computers.filter(computer => computer.origin !== location.origin);
  const links = field("computer-links");
  links.replaceChildren();
  field("computers").hidden = !peers.length;
  if (!peers.length) return;
  const current = computers.find(computer => computer.origin === location.origin);
  field("current-computer").textContent = "Computer · " + (current?.name ?? location.host);
  for (const computer of peers) {
    const link = element("a", computer.name, element("li", undefined, links));
    link.href = computer.origin + "/remote";
    link.rel = "noreferrer";
    link.addEventListener("click", async event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const draft = editor;
      let saving;
      do {
        saving = draft.saving;
        await saving;
      } while (saving !== draft.saving);
      if (identity !== device || editor !== draft || draft.error) return;
      if (busy) {
        status.textContent = "Wait for this message to finish sending before switching computers.";
      } else if (fileInput.files.length) {
        status.textContent = "Send or remove the selected files before switching computers.";
      } else {
        location.assign(link.href);
      }
    });
  }
}

async function connect(value) {
  const attempt = ++connectionAttempt;
  let candidate;
  try {
    candidate = await (await request("/session", {}, value)).json();
    if (attempt !== connectionAttempt) return;
    await migratePending(value, candidate);
  } catch (error) {
    if (attempt !== connectionAttempt) return;
    if (error instanceof RequestError && error.status === 401 && sessionStorage.getItem("kada-device-token") === value) {
      sessionStorage.removeItem("kada-device-token");
    }
    throw error;
  }
  if (attempt !== connectionAttempt) return;
  const sameSession = sessionStorage.getItem("kada-device-token") === value;
  token = value;
  identity = candidate;
  childAnswerForms.clear();
  questionAnswerForms.clear();
  pushSettings = undefined;
  notifications.hidden = true;
  sessionStorage.setItem("kada-device-token", token);
  sessionStorage.setItem("kada-composer-pairing", identity.pairingId);
  const oldSelection = sameSession && localStorage.getItem(["kada", "conversation", identity.accountId, identity.deviceId].join(":"));
  conversationId = localStorage.getItem(selectionKey()) || oldSelection || composerRecords().keys().next().value || "";
  if (conversationId) localStorage.setItem(selectionKey(), conversationId);
  listVersion++;
  conversations.replaceChildren();
  pendingTasks.replaceChildren();
  pendingWork.hidden = true;
  clearApprovals();
  clearWorkItems();
  clearSharedThreads();
  clearSharedRooms();
  clearAssistantProjects();
  resetConversationView();
  restoreComposer();
  if (pending) displayReceipt({ state: "unknown" });
  showComputers(identity);
  field("connection").textContent = identity.deviceId;
  field("connection").hidden = false;
  pair.hidden = true;
  assistant.hidden = false;
  signout.hidden = false;
  status.textContent = "";
  updateComposer();
  await refreshList();
  await refresh();
  await refreshPushSettings(candidate);
}

function selectFiles() {
  const selected = [...fileInput.files];
  field("file-names").textContent = selected.length ? selected.map((file) => file.name).join(", ") : "Up to 4 files, 5 MB each";
}

async function upload(file, path) {
  const bytes = await file.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  const sha = [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const mime = ({
    json: "application/json", csv: "text/csv", md: "text/markdown", tsv: "text/tab-separated-values",
  })[file.name.split(".").at(-1)?.toLowerCase()] || file.type || "application/octet-stream";
  const known = ["application/json", "application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp",
    "text/plain", "text/csv", "text/markdown", "text/tab-separated-values"];
  const response = await request(path + "/uploads", {
    method: "POST",
    headers: {
      "Content-Type": known.includes(mime) ? mime : "application/octet-stream",
      "X-Kada-Filename": encodeURIComponent(file.name),
      "X-Kada-Sha256": sha,
    },
    body: bytes,
  });
  return (await response.json()).id;
}

field("pair-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const entered = field("token");
  const value = entered.value.trim();
  entered.value = "";
  try { await connect(value); }
  catch (error) { report(error); entered.focus(); }
});

notifications.addEventListener("click", async () => {
  const device = identity;
  const bearer = token;
  const settings = pushSettings;
  if (!device || !settings?.publicKey || notifications.disabled || signout.disabled) return;
  notifications.disabled = true;
  signout.disabled = true;
  try {
    if (settings.subscribed) {
      await request("/push", { method: "DELETE" }, bearer);
    } else {
      if (await Notification.requestPermission() !== "granted") {
        throw new RequestError(409, "Allow notifications in your browser to enable task updates.");
      }
      const registration = await navigator.serviceWorker.register("/remote/sw.js", { scope: "/remote/" });
      const worker = registration.installing ?? registration.waiting;
      if (!registration.active && worker) await new Promise((resolve, reject) => {
        const changed = () => {
          if (worker.state !== "activated" && worker.state !== "redundant") return;
          worker.removeEventListener("statechange", changed);
          if (worker.state === "activated") resolve();
          else reject(new RequestError(409, "The notification worker could not start."));
        };
        worker.addEventListener("statechange", changed);
        changed();
      });
      if (identity !== device) return;
      const subscription = await registration.pushManager.getSubscription() ??
        await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: settings.publicKey });
      if (identity !== device) return;
      await request("/push", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription),
      }, bearer);
    }
    await refreshPushSettings(device);
    if (identity === device) {
      if (status.textContent === notifications.dataset.error) status.textContent = "";
      delete notifications.dataset.error;
    }
  } catch (error) {
    if (identity === device) {
      report(error);
      notifications.dataset.error = status.textContent;
    }
  } finally { notifications.disabled = false; signout.disabled = false; }
});

signout.addEventListener("click", async () => {
  if (signout.disabled) return;
  const bearer = token;
  signout.disabled = true;
  sessionStorage.removeItem("kada-device-token");
  identity = null;
  discardVoice();
  stopReplyAudio();
  clearApprovals();
  clearWorkItems();
  clearSharedThreads();
  clearSharedRooms();
  clearAssistantProjects();
  childAnswerForms.clear();
  questionAnswerForms.clear();
  try {
    if (pushSettings?.publicKey) {
      await request("/push", { method: "DELETE", signal: AbortSignal.timeout(3_000) }, bearer);
    }
  } catch {
    // Keep sign-out local even when the daemon cannot receive the unsubscribe.
  } finally { location.reload(); }
});

conversations.addEventListener("change", () => choose(conversations.value));
field("new").addEventListener("click", () => { choose(""); prompt.focus(); });
field("refresh-conversations").addEventListener("click", () => refreshList().catch(report));
let returning = false;
async function refreshOnReturn() {
  if (!identity || document.hidden || returning || busy) return;
  returning = true;
  try { await refreshList(); }
  catch (error) { report(error); }
  finally { returning = false; }
}
document.addEventListener("visibilitychange", refreshOnReturn);
window.addEventListener("focus", refreshOnReturn);
window.addEventListener("hashchange", () => {
  if (identity && location.hash.startsWith("#conversation=")) refreshList().catch(report);
});
fileInput.addEventListener("change", selectFiles);

function saveDraft() {
  if (!identity || !conversationId) return;
  const text = prompt.value;
  const id = conversationId;
  const key = bookKey();
  const selected = editor;
  selected.saving = selected.saving.then(async () => {
    const previous = selected.draft;
    const next = text ? { state: "draft", messageId: previous?.messageId ?? crypto.randomUUID(), text } : undefined;
    await changeComposer((records) => {
      const record = records.get(id);
      if (record?.messageId !== previous?.messageId || record?.text !== previous?.text || record?.state === "pending") {
        throw new RequestError(409, "This draft changed in another tab. Copy your edits and reopen this conversation.");
      }
      if (next) records.set(id, next);
      else records.delete(id);
    }, key);
    selected.draft = next;
    if (selected === editor && selected.error === status.textContent) status.textContent = "";
    selected.error = undefined;
  }).catch((error) => {
    if (selected !== editor) return;
    report(error);
    selected.error = status.textContent;
  });
  return selected.saving;
}

prompt.addEventListener("input", saveDraft);

async function whileSending(run) {
  busy = true;
  conversations.disabled = true;
  field("new").disabled = true;
  updateComposer();
  try { await run(); }
  catch (error) { report(error); }
  finally {
    busy = false;
    conversations.disabled = false;
    field("new").disabled = false;
    updateComposer();
  }
}

async function sendPending(id, message) {
  status.textContent = "Sending…";
  let receipt;
  const { messageId, text, attachmentIds } = message;
  try { receipt = await post(conversationPath(id) + "/messages", { messageId, text, attachmentIds }); }
  catch (error) {
    if (error instanceof RequestError && error.status < 500 && error.status !== 401) {
      await settlePending(message, true);
      if (attachmentIds.length) {
        throw new RequestError(error.status, error.message + " Attach the files again to send this message.");
      }
    } else {
      displayReceipt({ state: "unknown" });
    }
    throw error;
  }
  status.textContent = "";
  if (receipt.state === "submitted") {
    await settlePending(message);
  } else {
    displayReceipt(receipt);
  }
  await refreshList();
  await refresh();
}

field("composer").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (send.disabled) return;
  const text = prompt.value;
  const selected = [...fileInput.files];
  if (!text.trim() && !selected.length) return;
  if (selected.length > 4 || selected.some((file) => file.size > 5 * 1024 * 1024)) {
    status.textContent = "Choose up to four files, each 5 MB or smaller.";
    return;
  }
  discardVoice();
  const id = conversationId;
  await whileSending(async () => {
    await editor.saving;
    const messageId = editor.draft?.messageId;
    const current = composerRecords().get(id);
    if (current?.state === "pending") { await checkReceipt(); return; }
    if (text && (current?.messageId !== messageId || current?.text !== text)) {
      throw new RequestError(409, "This draft changed in another tab. Copy your edits and reopen this conversation.");
    }
    if (selected.length) status.textContent = "Uploading attachments…";
    const attachmentIds = [];
    for (const file of selected) attachmentIds.push(await upload(file, conversationPath(id)));
    const message = { state: "pending", messageId: messageId ?? crypto.randomUUID(), text, attachmentIds };
    const claimed = await changeComposer((records) => {
      const record = records.get(id);
      if (record?.state === "pending" || record?.messageId !== messageId || record?.text !== (text || undefined)) return false;
      records.set(id, message);
      return true;
    });
    if (!claimed) {
      if (composerRecords().get(id)?.state === "pending") await checkReceipt();
      else throw new RequestError(409, "This draft changed in another tab. Copy your edits and reopen this conversation.");
      return;
    }
    pending = message;
    editor.draft = undefined;
    prompt.value = "";
    fileInput.value = "";
    selectFiles();
    await sendPending(id, message);
  });
});

let polling = false;
setInterval(async () => {
  if (!identity || polling || document.hidden || busy) return;
  const device = identity;
  polling = true;
  try { await refresh(); if (selectedSharedThread) await refreshSharedThreads(); await refreshSharedRooms();await refreshAssistantProjects(); }
  catch (error) {
    if (device !== identity) return;
    if (error instanceof RequestError && error.status === 401) {
      identity = null;
      clearApprovals();
      clearWorkItems();
      clearSharedThreads();
      clearSharedRooms();
      clearAssistantProjects();
      childAnswerForms.clear();
      questionAnswerForms.clear();
      sessionStorage.removeItem("kada-device-token");
      assistant.hidden = true;
      pair.hidden = false;
      signout.hidden = true;
      field("connection").hidden = true;
    }
    report(error);
  }
  finally { polling = false; }
}, 1500);

if (token) connect(token).catch((error) => { pair.hidden = false; report(error); });
else pair.hidden = false;
`;
