import { kadaWebTheme } from './web-theme.js';

function assistantsPage(shared:boolean){return String.raw`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>项目助手 · Kada</title>
  <style>
    ${kadaWebTheme}
    main { --window-width: 760px; }
    label { display:block; font-weight:650; }
    input:not([type=checkbox]), select, textarea { display:block; width:100%; margin:5px 0 12px; }
    textarea { min-height:4rem; resize:vertical; }
    #instructions { min-height:8rem; }
    #editor { margin-top:16px; }
    fieldset { margin:0; padding:0; border:0; min-inline-size:0; }
    .actions { display:flex; flex-wrap:wrap; gap:8px; margin:8px 0 12px; }
    #status { color:var(--muted); overflow-wrap:anywhere; }
    #status:empty { margin:0; }
    #status.error { color:var(--error); }
  </style>
</head>
<body class="kada-desktop kada-controls">
<main class="kada-window kada-sheet">
  <header class="kada-titlebar"><h1>项目助手</h1><p id="project"></p><a id="portal" href="/remote" hidden>返回手机入口</a></header>
  <div class="kada-content">
  <section id="settings" hidden>
    <label for="roles">助手</label>
    <select id="roles"></select>
    <button id="refresh" type="button">重新读取</button>
    <p id="blocked-settings" hidden>此配置包含本机保护值，请在本机编辑。</p>
    <form id="editor">
      <fieldset id="fields">
        <label for="name">名称</label><input id="name" required maxlength="80">
        <label for="description">说明</label><textarea id="description" maxlength="1000"></textarea>
        <label for="instructions">指令</label><textarea id="instructions" required maxlength="16000"></textarea>
        <label for="model">模型</label><select id="model"></select>
        <label for="thinking-level">推理级别</label><select id="thinking-level"></select>
        <label for="browser-profile">默认浏览器配置</label><select id="browser-profile"></select>
        <label for="memoryScope">记忆范围</label>
        <select id="memoryScope"><option value="shared">共享项目记忆</option><option value="isolated">此助手的私有记忆</option></select>
        <label for="tools">允许的工具（每行一个）</label><textarea id="tools" spellcheck="false"></textarea>
        <label for="skill-mode">Skills</label>
        <select id="skill-mode"><option value="project">使用项目默认 Skills</option><option value="assigned">选择固定版本</option></select>
        <div id="skill-selection" hidden>
          <label for="skills">固定的 Skills（可多选，留空表示不选）</label><select id="skills" multiple size="5"></select>
        </div>
        <label id="archive" hidden><input id="archived" type="checkbox"> 归档此助手</label>
        <div class="actions"><button id="save" class="primary" type="submit">保存助手</button></div>
      </fieldset>
    </form>
    <div id="launch" hidden>
      <label id="command-label" for="command">在 Kada 目录运行以开始新会话</label>
      <input id="command" readonly>
      <button id="copy" type="button">复制命令</button>
    </div>
  </section>
  <p id="status" role="status" aria-live="polite"></p>
  </div>
</main>
<script nonce="__ASSISTANTS_NONCE__">
const field = id => document.getElementById(id);
const roles = field('roles'), models = field('model'), status = field('status');
const shared = ${JSON.stringify(shared)};
const sharedProject = new URLSearchParams(location.search).get('project');
const key = shared ? 'kada-device-token' : 'kada-project-assistants-session';
const requestRoot = shared ? '/remote/api/assistant-projects/' + encodeURIComponent(sharedProject ?? '') : '/project-assistants';
field('portal').hidden = !shared;
let token, current, catalog = [], skillCatalog = [], browserProfiles = [], defaultModel, pending, workspaceArgument;
function option(select, value, label) {
  const item = document.createElement('option');
  item.value = value;
  item.textContent = label;
  select.append(item);
}
function report(text, error = false) {
  status.textContent = text;
  status.classList.toggle('error', error);
}
async function request(path, method = 'GET', body) {
  const response = await fetch(requestRoot + '/' + path, {
    method, headers: { ...(token ? { Authorization:'Bearer ' + token } : {}), ...(body ? { 'Content-Type':'application/json' } : {}) },
    ...(body ? { body:JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (response.status === 401 && sessionStorage.getItem(key) === token) sessionStorage.removeItem(key);
  if (shared && [401,403,404].includes(response.status)) field('settings').hidden = true;
  if (!response.ok) throw new Error(result.error);
  return result;
}
async function perform(work) {
  const controls = [roles, field('refresh'), field('fields'), field('copy')];
  controls.forEach(element => { element.disabled = true; });
  report('');
  try { await work(); }
  catch (error) { report(error.message, true); }
  finally { controls.forEach(element => { element.disabled = false; }); }
}
function render(role) {
  current = role;
  pending = undefined;
  const blocked = shared && role?.editingBlocked === true;
  field('editor').hidden = blocked;
  field('blocked-settings').hidden = !blocked;
  for (const id of ['name','description','instructions']) field(id).value = role?.[id] ?? '';
  field('tools').value = role?.tools.join('\n') ?? '';
  field('memoryScope').value = role?.memoryScope ?? 'shared';
  const browser = field('browser-profile');
  browser.replaceChildren();
  option(browser, '', '使用默认浏览器');
  for (const profile of browserProfiles) option(browser, profile.name, profile.name + (profile.connected ? '' : '（未连接）'));
  if (role?.browserProfile && !browserProfiles.some(profile => profile.name === role.browserProfile)) {
    option(browser, role.browserProfile, role.browserProfile + '（暂不可用）');
  }
  browser.value = role?.browserProfile ?? '';
  field('skill-mode').value = role?.skills === undefined ? 'project' : 'assigned';
  field('skill-selection').hidden = field('skill-mode').value !== 'assigned';
  const selectedSkills = new Set((role?.skills ?? []).map(skill => skill.name + '@' + skill.version));
  const availableSkills = skillCatalog.filter(skill => skill.enabled && !skill.issue)
    .flatMap(skill => skill.versions.map(version => ({ name: skill.name, version })));
  for (const skill of role?.skills ?? []) {
    if (!availableSkills.some(item => item.name === skill.name && item.version === skill.version)) availableSkills.push({ ...skill, unavailable: true });
  }
  field('skills').replaceChildren();
  for (const skill of availableSkills) {
    const value = skill.name + '@' + skill.version;
    option(field('skills'), value, skill.name + ' · ' + skill.version.slice(0, 12) + (skill.unavailable ? '（暂不可用）' : ''));
    field('skills').lastElementChild.selected = selectedSkills.has(value);
  }
  field('archive').hidden = !role;
  field('archived').checked = role?.archived ?? false;
  field('launch').hidden = shared || !role || role.archived;
  field('command').value = role ? 'npm run harness -- chat --assistant ' + role.id + '@' + role.revision + ' --workspace ' + workspaceArgument : '';
  const selected = role?.model ? JSON.stringify(role.model) : '';
  models.replaceChildren();
  option(models, '', '使用项目默认模型');
  for (const { provider, modelId, name } of catalog) option(models, JSON.stringify({ provider, modelId }), name + ' · ' + provider);
  if (selected && !Array.from(models.options).some(item => item.value === selected)) option(models, selected, role.model.modelId + ' · 当前目录不可用');
  models.value = selected;
  renderThinking(role?.thinkingLevel ?? '');
}
function renderThinking(selected = field('thinking-level').value) {
  const model = models.value ? JSON.parse(models.value) : defaultModel;
  const levels = catalog.find(item => item.provider === model?.provider && item.modelId === model?.modelId)?.thinkingLevels ?? [];
  const select = field('thinking-level');
  select.replaceChildren();
  option(select, '', '使用 Pi 默认');
  for (const level of levels) option(select, level, level);
  if (selected && !levels.includes(selected)) option(select, selected, selected + '（当前模型不支持）');
  select.value = selected;
}
models.addEventListener('change', () => renderThinking());
async function refresh(preferred, saved) {
  const state = await request('state');
  const chosen = preferred ?? state.roles[0]?.id ?? '';
  const role = chosen ? saved ?? await request('roles/' + encodeURIComponent(chosen)) : undefined;
  field('project').textContent = state.project;
  workspaceArgument = "'" + state.project.replaceAll("'", state.windows ? "''" : "'\\''") + "'";
  field('command-label').textContent = state.windows ? '在 Kada 目录的 PowerShell 中运行' : '在 Kada 目录运行以开始新会话';
  catalog = state.models;
  defaultModel = state.defaultModel;
  skillCatalog = state.skills;
  browserProfiles = state.browserProfiles;
  roles.replaceChildren();
  option(roles, '', '新建助手');
  for (const row of state.roles) option(roles, row.id, row.name + (row.archived ? '（已归档）' : ''));
  roles.value = chosen;
  render(role);
  field('settings').hidden = false;
}
roles.addEventListener('change', () => void perform(async () => {
  const selected = roles.value;
  try { render(selected ? await request('roles/' + encodeURIComponent(selected)) : undefined); }
  catch (error) { roles.value = current?.id ?? ''; throw error; }
}));
field('refresh').addEventListener('click', () => void perform(async () => {
  await refresh(roles.value);
  report('已读取项目助手。');
}));
field('skill-mode').addEventListener('change', () => {
  field('skill-selection').hidden = field('skill-mode').value !== 'assigned';
});
field('editor').addEventListener('submit', event => {
  event.preventDefault();
  void perform(async () => {
    const path = current ? 'roles/' + encodeURIComponent(current.id) : 'roles';
    const method = current ? 'PATCH' : 'POST';
    const model = models.value ? JSON.parse(models.value) : null;
    const memoryScope = field('memoryScope').value;
    const browserProfile = field('browser-profile').value || null;
    const thinkingLevel = field('thinking-level').value || null;
    const skills = field('skill-mode').value === 'project' ? null : Array.from(field('skills').selectedOptions).map(option => {
      const [name, version] = option.value.split('@');
      return { name, version };
    });
    const body = {
      name:field('name').value, description:field('description').value, instructions:field('instructions').value,
      tools:field('tools').value.split(/\r?\n/).map(name => name.trim()).filter(Boolean),
      ...(!current || JSON.stringify(model) !== JSON.stringify(current.model) ? { model } : {}),
      ...(memoryScope !== (current?.memoryScope ?? 'shared') ? { memoryScope } : {}),
      ...(browserProfile !== (current?.browserProfile ?? null) ? { browserProfile } : {}),
      ...(thinkingLevel !== (current?.thinkingLevel ?? null) ? { thinkingLevel } : {}),
      ...(JSON.stringify(skills) !== JSON.stringify(current?.skills ?? null) ? { skills } : {}),
      ...(current ? { revision:current.revision, archived:field('archived').checked } : {}),
    };
    const signature = JSON.stringify([path, body]);
    if (pending?.signature !== signature) pending = { signature, id:crypto.randomUUID() };
    const saved = await request(path, method, { ...body, requestId:pending.id });
    await refresh(saved.id, shared ? undefined : saved);
    report('已保存助手，修订 ' + current.revision + '。');
  });
});
field('copy').addEventListener('click', () => void perform(async () => {
  await navigator.clipboard.writeText(field('command').value);
  report('已复制命令。');
}));
async function open() {
  if (shared) {
    if (!sharedProject || !/^[a-f0-9]{64}$/.test(sharedProject)) throw new Error('请从手机入口选择已授权项目。');
    token = sessionStorage.getItem(key);
    if (!token) throw new Error('请先返回手机入口配对设备。');
    await refresh(); return;
  }
  const ticket = location.hash.slice(1);
  if (ticket) {
    history.replaceState(null, '', location.pathname);
    token = (await request('session', 'POST', { ticket })).token;
    sessionStorage.setItem(key, token);
  } else token = sessionStorage.getItem(key);
  if (!token) throw new Error('请从 Kada 的 assistants browser 命令打开项目设置。');
  await refresh();
}
open().catch(error => report(error.message, true));
</script>
</body>
</html>`;}
export const projectAssistantsPage=assistantsPage(false);
export const sharedProjectAssistantsPage=assistantsPage(true);
