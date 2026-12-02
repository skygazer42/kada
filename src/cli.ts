import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { browserProfilePattern, loadConfig, thinkingLevel as parseThinkingLevel, type Config } from "./config.js";
import { cloudModels } from "./models.js";
import { errorText } from "./util.js";
import { createClient, type TaskMeta, type TaskStatus } from "./client.js";
import { loadEnvFile } from "node:process";
import { readFile } from "node:fs/promises";
import { assistantText, briefText, usageText, verificationText } from "./presentation.js";
import { assistantRef,assistantDirectoryScope } from './assistants.js';
import type { Routine } from "./routines.js";
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';

async function browserLoginPassword(fromStdin: boolean): Promise<string> {
  if (fromStdin) {
    if (process.stdin.isTTY) throw new Error('Use --password-stdin only with a private pipe; otherwise use the hidden terminal prompt.');
    const chunks: Buffer[] = []; let bytes = 0;
    for await (const chunk of process.stdin) { bytes += chunk.length; if (bytes > 4096) throw new Error('Password input exceeds the login field limit.'); chunks.push(Buffer.from(chunk)); }
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)).replace(/\r?\n$/, '');
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Use an interactive terminal for hidden password input, or explicitly provide --password-stdin.');
  const display = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const editor = createInterface({ input: process.stdin, output: display, terminal: true, historySize: 0 });
  process.stdout.write('网页登录密码（无回显）> ');
  return new Promise((resolve, reject) => {
    const closed = () => { process.stdout.write('\n'); reject(new Error('Protected password input cancelled.')); };
    editor.once('close', closed);
    editor.once('SIGINT', () => editor.close());
    editor.once('line', value => { editor.off('close', closed); editor.close(); process.stdout.write('\n'); resolve(value); });
  });
}

try { loadEnvFile(".env"); }
catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }

const args = parseArgs({ allowPositionals: true, options: {
  'password-stdin': { type: 'boolean', default: false },
  'browser-profile': { type: 'string' },
  thinking: { type: 'string' },
  'assistant-directory':{type:'string'},
  'manage-sharing': { type: 'boolean' },
  config: { type: "string" }, workspace: { type: "string" }, acceptance: { type: "string" }, skills:{type:'string'}, assistant:{type:'string'}, collaborator:{type:'string',multiple:true}, "room-file":{type:'string',multiple:true}, filter:{type:'string'}, detach: { type: "boolean", default: false }, yes: { type: "boolean", default: false }, refresh: { type: "boolean", default: false }, help: { type: "boolean" }, "task-status": { type: "boolean" },
} });
const [command = "chat", id, ...rest] = args.positionals;
const browserProfile = args.values['browser-profile'];
const thinkingLevel = parseThinkingLevel(args.values.thinking);
const directoryScope=assistantDirectoryScope(args.values['assistant-directory']);
if(directoryScope&&(!['run','chat'].includes(command)||command==='chat'&&id||args.values.collaborator))throw new Error('助手目录仅用于新 chat/run，不能混用 --collaborator 或绑定旧会话。');
if (thinkingLevel !== undefined && (!['run', 'chat'].includes(command) || command === 'chat' && id)) throw new Error('推理级别仅用于新 chat/run。');
if (browserProfile !== undefined && (!browserProfilePattern.test(browserProfile) || !['run', 'chat', 'computer'].includes(command))) {
  throw new Error('Use --browser-profile with run, chat or computer and a configured profile name.');
}
if (args.values['room-file'] && (command !== 'rooms' || id !== 'send')) throw new Error('Use --room-file with rooms send.');
if (args.values['manage-sharing'] && (command !== 'work-items' || id !== 'board-link')) {
  throw new Error('Use --manage-sharing with work-items board-link.');
}
const config = await loadConfig(args.values.config);
const client = createClient(config);
const { request } = client;
function parseAssistant(value: string) {
  const match = /^([a-f0-9-]{36})@([1-9]\d*)$/.exec(value);
  if (!match) throw new Error('Choose ID@REVISION from the project assistant list.');
  return assistantRef({ id: match[1], revision: Number(match[2]) });
}
const selectedAssistant = () => args.values.assistant === undefined ? undefined : parseAssistant(args.values.assistant);
function parseScopedAssistant(value: string) {
  const separator = value.indexOf('=');
  if (separator < 0) return parseAssistant(value);
  const path = value.slice(separator + 1);
  if (!path.trim()) throw new Error('请指定同事的项目工作目录。');
  return { ...parseAssistant(value.slice(0, separator)), workspace: resolve(path) };
}
const selectedCollaborators = () => args.values.collaborator?.map(parseScopedAssistant);

try {
  if (args.values.help || command === "help") {
    console.log(`Kada\n\n  npm run chat                             Chat in the terminal; starts/reuses the daemon\n  npm run harness -- chat [task-id]         Start chat or reconnect to a task\n  npm run dev                              Start only the local daemon\n  npm run demo                             Run the explicit offline simulation\n  npm run discover                         Inspect discovered local Agents/Skills/plugins\n  npm run discover -- --refresh             Refresh local discovery metadata\n  npm run harness -- models [provider]      List the installed Pi model catalog\n  npm run harness -- run "goal" --detach    Create a background task\n  npm run harness -- run "goal" --workspace /absolute/path\n  npm run harness -- status [task-id]       Inspect tasks, workers and usage\n  npm run harness -- pause <task-id>\n  npm run harness -- resume <task-id>       Resume with another configured task budget\n  npm run harness -- cancel <task-id>\n  npm run harness -- follow-up <task-id> "message"\n\nrun also accepts --acceptance <checks.json>. All commands accept --config <file>. Configure cloud model credentials through environment variables.`);
    console.log("\n默认 run 先准备待确认说明；在 chat 中 /attach 后确认。只有已有明确授权时使用 run --yes 或聊天 /run，沿用配置预算直接执行。");
    console.log('新 chat/run 可用 --thinking off|minimal|low|medium|high|xhigh|max 覆盖本次推理级别；以该模型实际支持集合为准。');
    console.log("\n记忆审阅与事件入口（npm run harness -- …）\n  memory capture|review [on|off] --workspace 路径\n  memory candidates|accept 候选ID|reject 候选ID --workspace 路径\n  routines event 规则ID event.json\n  routines github-sync 规则ID");
    console.log(`\n个人助手入口（npm run harness -- …）：\n  memory list|edit ID 内容|forget ID|used 任务ID\n  tasks --filter pending|running|delivered\n  inbox [read 通知ID]\n  files 任务ID | files open 任务ID 编号\n  model list [provider] [--workspace 路径] | model check provider modelId\n  model select provider modelId [--workspace 路径] | model clear --workspace 路径\n  skills list|enable 名称|disable 名称 --workspace 路径\n  skills rollback 名称 版本 | skills capture 任务ID 目录\n  mcp list|add 配置.json|test ID|enable ID revision 工具…|disable ID\n  routines list|history ID [--task-status]|add 规则.json|update ID 规则.json\n  routines run ID [请求ID] | routines pause|resume|cancel ID\n  remote list|pair 账户ID 设备ID|revoke 账户ID 设备ID\n  computer status|takeover|return\n\nrun --skills 名称,名称@版本 可固定所选方法。空字符串表示不选方法。`);
    console.log("\nMCP 动作审批与工作项（npm run harness -- …）\n  mcp approval 连接ID revision 工具名…\n  work-items list [--workspace 路径] | work-items add 文件.json\n  work-items edit 工作项ID 文件.json | work-items runs 工作项ID\n  work-items run 工作项ID 修订 [请求ID] [--yes]\n在 chat 中用 /approvals 查看动作，再用 /allow 动作ID 或 /deny 动作ID 答复。");
    console.log("\n手机工作项权限（本机授权）\n  work-items share|unshare 工作项ID 账户ID 设备ID\n  work-items share-replies|unshare-replies 工作项ID 账户ID 设备ID\n  work-items share-controls|unshare-controls 工作项ID 账户ID 设备ID\n  work-items share-edits|unshare-edits 工作项ID 账户ID 设备ID\n  work-items share-starts|unshare-starts 工作项ID 账户ID 设备ID\n先分享查看，再分别授予答复、控制、编辑或启动权限；确认执行还需要控制权限。撤回查看会同时撤回这些权限。");
    console.log('  work-items accounts 工作项ID\n  work-items grant-account 工作项ID 账户ID viewer|participant [edits] [controls]\n  work-items revoke-account 工作项ID 账户ID');
    console.log("\n手机共享会话（本机授权）\n  remote share-thread|unshare-thread 会话ID 账户ID 设备ID\n  remote share-thread-replies|unshare-thread-replies 会话ID 账户ID 设备ID\n  remote share-thread-controls|unshare-thread-controls 会话ID 账户ID 设备ID\n  remote share-thread-queue|unshare-thread-queue 会话ID 账户ID 设备ID（编辑预算、排序、取消/重试和停止当前；执行确认需单独 controls）");
    console.log('  remote thread-accounts 会话ID\n  remote grant-thread-account 会话ID 账户ID viewer|participant [files] [controls]\n  remote revoke-thread-account 会话ID 账户ID\n  remote bind-assistant-chat 账户ID 设备ID 原具名会话ID\n  remote unbind-assistant-chat 账户ID 设备ID\n  remote share-thread-files|unshare-thread-files 会话ID 账户ID 设备ID');
    console.log('  remote share-assistant-settings|unshare-assistant-settings 项目绝对路径 账户ID 设备ID（管理该项目的助手配置）');
    console.log('  remote share-team-settings|unshare-team-settings 项目绝对路径 账户ID 设备ID（单独授权同项目团队定义；不授予消息、文件或派工）');
    console.log('  remote share-project-settings|unshare-project-settings 项目绝对路径 账户ID 设备ID（单独授权原默认模型和已启用 MCP 工具范围；不开放凭据、探测或连接启停）');
    console.log('  remote connection-grants 账户ID 设备ID\n  remote share-connection|unshare-connection 账户ID 设备ID TARGET.json\nTARGET 为 connectionId、tools 明确允许的工具名，替换或撤回另含原 grantId。仅分享原 HTTP/SSE 连接的 OAuth、读取目录和显式启用；tools:[] 只允许连接账号。手机授权回调需要原 HTTPS 门户；不会开放 stdio、连接定义、模型密钥或跳过写操作审批。');
    console.log('  remote workflow-schedule-grants 账户ID 设备ID\n  remote share-workflow-schedule|unshare-workflow-schedule 账户ID 设备ID TARGET.json\nTARGET 固定 roomId/workspace/revision，撤回或替换需原 grantId。手机 管理 → 流程自动运行 复用原定时任务和事件受理；启动、编辑和自动运行分别授权。接收流程提醒和回看结果仍需原 workflow-runner 授权，文件仍需独立 files 授权。');
    console.log('  remote cloud-desktop-grants 账户ID 设备ID\n  remote share-cloud-desktop|unshare-cloud-desktop 账户ID 设备ID TARGET.json\nTARGET 固定 workspace/provider/machineId/revision，撤回另含原 grantId。只分享已连接原云桌面接管，不授予云创建/启停/删除/文件/终端。手机“管理 → 云桌面接管”复用原 noVNC，画面需原 HTTPS/WebSocket 直达；原生请求可用中继，但画面没有透明中继。');
    console.log('  remote cloud-management-grants 账户ID 设备ID\n  remote share-cloud-management|unshare-cloud-management 账户ID 设备ID TARGET.json\nTARGET 固定 workspace/provider/capabilities（lifecycle、terminal、files、recovery 的明确子集），撤回需原 grantId。恢复需独立 recovery 权限，旧授权不自动扩展。管理与看屏独立授权；终端和文件沿原记录执行，不自动启用 Pi 工具或替换云电脑。');
    console.log('  remote system-desktop-grants 账户ID 设备ID\n  remote share-system-desktop|unshare-system-desktop 账户ID 设备ID TARGET.json\nTARGET 固定 profile（null为原默认桌面）、driverKey、deviceId、sessionId；撤回另含原grantId。只分享现有已连接Windows profile的手机截图与UI接管，不授予文件/shell/审批或启用新驱动。');
    console.log('Gmail 原生推送：gmail-watches browser | list | save PLAN.json | enable/disable ID REVISION REQUEST_ID | renew/stop ID PLAN.json | operation REQUEST_ID，均带 --workspace 原项目。gmailWatches 显式配置原邮箱、OAuth accessTokenEnv、已设 Pub/Sub topic/subscription、callbackOrigin 和推送服务账户；不会创建云资源。登记/续期/停止须明确 acknowledgeMailboxWatch:true，影响该邮箱账户级 watch；暂停只关本机投递。');
    console.log('日历原生推送：calendar-watches browser | list | save PLAN.json | enable/disable ID REVISION REQUEST_ID | renew/stop ID PLAN.json | operation REQUEST_ID，带 --workspace 原项目。calendarWatches 显式配置 id/account/calendarId/accessTokenEnv/callbackSecretEnv/callbackOrigin/channelMinutes?；实际日历 ID 不用 primary 别名。登记/续期/停止需 acknowledgeChannelLifecycle:true，仅管理本机原通知通道；不修改日程、自动 OAuth 或创建云端基础设施。');
    console.log('组织与部门：organizations browser | list | create CONFIG.json | inspect 组织ID | change 组织ID CHANGE.json | access 组织ID 账户ID | operation 组织ID 请求ID | create-operation 请求ID。组织变更携带当前 revision 和稳定 requestId；登记资源及权限上限仅限本机 owner。聊天渠道用 /organizations 查看所属组织，用 /join 组织ID 邀请ID 接受绑定当前账户的邀请。');
    console.log('网页登录资料：logins browser | list | save METADATA.json [--password-stdin] | remove 名称 修订 | fill 任务ID 登录问题ID REQUEST.json | receipt 请求ID。METADATA.json 只放 name/origin/browserProfile/username/expectedRevision/requestId；密码由无回显终端或明确的私有 stdin 提供。targets TASK 列出主会话/原成员/群组登录问题；target-fill TASK TARGET.json REQUEST.json 与 target-receipt TASK TARGET.json REQUEST_ID 只传公开原目标/资料修订。HTTPS 需 adapter 明确 --login-origin，默认仍为原本地测试页。填充不自动回答登录已完成。');
    console.log('应用事件订阅：subscriptions browser | list | catalog 应用名[,应用名] | inventory | save CONFIG.json | inspect ID | sync | enable/disable ID 修订 请求ID | remove ID 修订 请求ID | adopt ID REVIEW.json | operation 请求ID。catalog 返回原服务事件目录及实际连接账户 ID/别名/状态，新来源选择有效精确 ID。普通本地主会话可经 app_events_catalog / app_subscriptions_info / app_subscription_save / app_subscription_control 接回此会话原生规则；保存不立即执行。appEventBroker 配置现有服务 HTTPS origin 与 tokenEnv；或显式 appEventComposio:{tokenEnv,webhookSecretEnv,userId,accountIds,callbackOrigin} 直连自己的 Composio 项目，在该项目配置 callbackOrigin+/hooks/composio 和对应签名密钥。两种来源互斥，凭据仍只在环境变量。事件沿原 webhook 类型规则和已批准修订受理；登记未知或已有未接管远端触发器须核对原清单，不盲目重建。');
    console.log('跨电脑派工：computers list | inspect 电脑ID | jobs | send WORK.json | result 工作ID | collect 工作ID FILE.json。云电脑：computers cloud | cloud-browser | cloud-preview PLAN.json | cloud-apply PLAN.json | cloud-continue OP_ID | cloud-refresh PROVIDER | cloud-desktop PROVIDER CHANGE.json | cloud-work WORK_ID | cloud-viewer PROVIDER VIEW.json | cloud-inventory PROVIDER | cloud-recovery-preview PLAN.json | cloud-recovery-apply PLAN.json | cloud-recovery-continue ID | cloud-recovery-stop ID。恢复 apply JSON 带 input/revision/previewDigest/requestId；旧创建不换 key 重发。VIEW.json 指定 machineId/revision/requestId，先接管原电脑再获取本机一次性画面链接。桌面 CHANGE.json 为 enabled/revision/machineId，可另行明确 capabilities:"workspace" 授予云终端与文件，连接后 chat --browser-profile 配置名沿原 Pi 电脑桥执行。cloudComputers 显式配置 Boat 的 id/name/provider/tokenEnv/api；创建和启停可能计费，删除原云电脑会移除磁盘。原生手机：computers native | discover | pair-native 账户ID 设备ID；名册和 key：computers roster | native-clients | native-client-control CHANGE.json | revoke-native-pair PAIR.json | native-key-prepare LINK_ID CHANGE.json | native-key-apply CHANGE_ID | native-key-stop CHANGE_ID。key 控制带 requestId/key/pairingId/revision/action，整配对撤销带 accountId/deviceId/pairingId。身份恢复：computers approve-native-client APPROVAL.json | native-recoveries | native-recovery-prepare LINK_ID PLAN.json | native-recovery-apply ID | native-recovery-stop ID。PLAN.json 带 revision/requestId/kind；recover-client 固定原配对，replace-host 另带 host/accountId/deviceId，必须先重新配对并配置全新 bearer。先在接收端批准计划公钥，再采用；更换主机隔离全部旧派工，不搬运旧工作。更换加密 key 不改变配对 bearer 或原任务权限；先显式配置 nativeMobile:{name,discovery?,relayOrigin?,relayTokenEnv?,pushRelayOrigin?}，默认关闭。pair-native 生成两分钟原生配对链接，不扩大原答复/确认/文件权限。--workspace 指定本机来源项目。remoteComputers 条目可增加 assistant:{taskId,tokenEnv}，目标机先用 remote bind-assistant-chat 绑定同一具名会话并分别授予答复和文件权限。WORK.json 携带 computerId/bindingHash/selectionHash/requestId/message；FILE.json 携带 artifact/destination。不自动批准目标任务，不自动启动云资源。HTTP 电脑驱动可用 computer:{transport:"http",url,tokenEnv?,tools,observationTools?} 连接现成 MCP 端点。');
    console.log('实时通话：voice call 原本机会话ID。需显式配置 realtimeVoice:{provider?:"openai"|"gemini",tokenEnv,model,voice,transcribeModel,maxDurationMinutes?}；返回一次性本机通话页，点击开始才请求麦克风并连接已配置的 OpenAI Realtime 或 Gemini Live。长期 key 留在 daemon，浏览器仅拿短期通话凭据。语音指令进入原 Pi 会话，审批、登录和额度仍用原界面。');
    console.log('G02 Windows 通用桌面：computer 或 browserProfiles.名称 增加 desktop:{driver:"windows-mcp",deviceId:"原设备",sessionId:"原交互会话"}，连接已安装驱动的绝对 command/args 或原 HTTP MCP url/tokenEnv。明确 tools 可选 Screenshot/Snapshot/App/Click/Type/Scroll/Move/Shortcut/Wait/WaitFor；保持 Windows-MCP balanced/strict 原生人工控制。新 chat/run 用 --browser-profile 名称，computer status|takeover|return --browser-profile 名称 沿原控制入口；人工持有在重启保留。默认关闭，不安装、不请求系统权限；原角色必须明确选择新的 computer 工具范围。');
    console.log('流程图片：显式配置 workflowImages:{tokenEnv,imageModel,baseUrl?,estimatedCostUsd}，在原团队画布选择“生成图片”。每次访问均在原流程审批页核对提示词、原模型与本机费用估算后单独批准；沿原 Pi 总预算和文件交付。估算不等于供应商账单或消费上限，未知派发不自动重试。');
    console.log('流程视频：显式 workflowFal:{tokenEnv,baseUrl?,videoModel?,estimatedVideoCostUsd?,imageModel?,estimatedImageCostUsd?}，每个已启用模型须有自己的每次费用估算。图片只选 workflowImages 或 Fal imageModel 其中一个；视频可与独立 workflowImages 共存。Fal 沿原逐次审批和 job checkpoint 查询/恢复，不重复提交；停止本机流程不表示供应商工作已取消或退款。');
    console.log('保存页面：pages browser | list | save CONFIG.json | inspect ID | source ID [版本] | preview ID [版本] | change ID CHANGE.json | link ID 修订 | comments ID | comment ID COMMENT.json | resolve ID 评论ID CHANGE.json | data ID | write-data ID DATA.json | revisions ID | revise ID REQUEST.json | draft ID 修订ID | preview-draft ID 修订ID | publish-draft ID 修订ID PUBLISH.json。所有命令用 --workspace 选择原项目。保存只复制原任务已核验的 HTML/JSX 文件，CONFIG.json 携带 requestId/id?/revision/workspace/title/source:{taskId,index,deliveryId?,sha256}。change 显式改 title/archived/visibility（private|people|link）和 dataPolicy:{enabled,publicRead,participantWrite}，link 仅取当前已开启链接；分享为本机可达的持有者链接，不能当作互联网发布。');
    console.log('work-items edit 的 JSON 可带 revision、title/objective、status（open/parked/done）、archived（布尔值）、priority（low/normal/high/urgent）、dueDate（YYYY-MM-DD）或 dueAt（带 UTC 偏移的 ISO 时刻）及 timeZone（IANA）。截止用 null 清空，切换种类须清空旧字段。保存、完成或设截止不启动/取消原运行，也不创建提醒。');
    console.log('workbench --workspace 路径　获取本机桌面工作台链接。');
    console.log('新 chat/run 可用 --assistant-directory project|registered 固定当前项目或所有已登记项目的助手目录；不混用 --collaborator，确认后按需派活。');
    console.log('work-items board-link --workspace 路径获取本机浏览器看板链接，--manage-sharing 打开账户授权管理。board 查看 JSON，edit-board 编辑.json 使用原看板版本。');
    console.log('\n应用 API 凭据（仅本机 owner）\n  credentials list --workspace 路径\n  credentials remove 名称 修订 --workspace 路径\n在 chat 中按原问题用 /credential 问题ID 无回显输入，或 /decline-credential 问题ID 拒绝；不要在聊天或命令参数中填写值。');
    console.log('\n命名助手（仅本机 owner，npm run harness -- …）\n  assistants list --workspace 路径\n  assistants add 定义.json | assistants show ID | assistants edit ID 修改.json\n  chat --assistant ID@修订 [--workspace 路径]\n  run "目标" --assistant ID@修订 [--workspace 路径]\n角色工具名单仅收窄原权限；新工作选明确版本，接回已有任务保留原角色。');
    console.log('\n工作区快照（本机）\n  snapshots save 任务ID "快照名称"\n  snapshots list 任务ID\n  snapshots preview 任务ID 快照ID\n  snapshots restore 任务ID 快照ID 预览版本');
    console.log('\nrun 或 chat 接受可重复的 --collaborator ID@修订。跨项目协作使用 --collaborator "ID@修订=接收项目目录"。确认任务后，主助手可向选定的同事派活。用 /assistant-work 查看工作，/reply-assistant 答复，/guide-assistant 补充说明，/stop-assistant 停止原工作。成员浏览器问题使用 /sign-in-assistant、/signed-in-assistant 或 /decline-sign-in-assistant，后接工作 ID 和问题 ID。');
    console.log('\n本机助手群组\n  rooms list | rooms show 群组ID [历史游标]\n  rooms add "群组名称" 助手ID@修订 助手ID@修订 […] --workspace 路径\n  跨项目成员可填写 "助手ID@修订=成员项目目录"\n  rooms edit 群组ID 修改.json\n  rooms send 群组ID 助手ID "消息" [请求ID] [--room-file 路径]');
    console.log('  rooms share|unshare 群组ID 账户ID 设备ID\n  rooms share-replies|unshare-replies 群组ID 账户ID 设备ID\n  rooms share-files|unshare-files 群组ID 账户ID 设备ID');
    console.log('  rooms accounts 群组ID\n  rooms grant-account 群组ID 账户ID viewer|participant [files]\n  rooms revoke-account 群组ID 账户ID');
    console.log('  rooms file 群组ID 消息ID 附件编号');
    console.log('  rooms browser-requests 群组ID\n  rooms sign-in|signed-in|decline-sign-in 群组ID 回合ID 问题ID');
    console.log('  rooms workflow-approvals 群组ID\n  rooms approve-workflow|reject-workflow 群组ID 回合ID 决策ID SHA256 [备注]');
    console.log('  rooms questions 群组ID\n  rooms answer-question 群组ID 回合ID 问题ID "信息答复" 请求ID');
    console.log('  rooms stop-work 群组ID 回合ID controlVersion 请求ID　只停止选定工作；版本见 rooms show');
    console.log('  rooms browser --workspace 路径　打开本机项目团队管理与派活。');
    console.log('\n本机语音\n  voice transcribe 会话ID 工作区内WAV [请求ID]\n  voice show 会话ID 请求ID\n  voice send 会话ID 请求ID\n  voice render 会话ID [请求ID]\n  voice play 会话ID 请求ID');
    console.log('\n跨电脑模板\n  templates sources\n  templates source-catalog 电脑ID\n  templates import-preview 计划.json --workspace 路径\n  templates import-source 计划.json --workspace 路径\n  templates import-receipt 原请求ID --workspace 路径\n先选原电脑/发布摘要/本机目录，再明确导入；安装仍由原组件安装操作决定。');
    console.log('files chart 任务ID 编号　为已验收的 .chart.json 生成本机预览。');
    console.log('files page 任务ID 编号　为已验收的自包含 HTML 或 JSX 页面生成隔离本机预览；终端聊天用 /preview 编号。用 Pi 原生 write/edit 修改后重新提交验收，预览不开放网络或应用权限。');
    console.log('computer profiles 查看浏览器配置。run、chat 和 computer 可用 --browser-profile 名称选择。');
    console.log('computer ownership-preview 原session　仅读准确保留锁预览。\ncomputer ownership-apply REVIEW.json　提交完整review和主人明确acknowledgement；须先独立确认原实例停止/驱动输入释放。只隔离准确原锁并保留回执，不执行驱动、不自动重连。默认桌面因保留锁无法启动时，先用未启用该驱动的本机配置启动原后台再使用恢复入口。');
    console.log('skills import|publish 目录 [当前版本] --workspace 路径\nskills export 名称 版本 目标目录 --workspace 路径');
    console.log('model browser --workspace 路径　生成本机项目模型设置链接。');
    console.log('assistants browser --workspace 路径　生成本机项目助手设置链接。');
    console.log('mcp browser --workspace 路径　生成本机项目 MCP 工具设置链接。');
    console.log('mcp connections　生成本机 MCP 连接管理链接。');
    console.log('snapshots browser 任务ID　生成对应工作区的本机快照链接。');
    console.log("\n例行任务 precheck 支持 command 参数数组、mcp: { id, revision, tool, arguments } 和 gmail: { query }。Gmail 规则按消息 ID 去重，可触发本机通知或任务。应用预检要求项目已启用、声明只读且无需单次审批。");
    console.log("循环项目任务可选 activity: { withinMinutes, minIntervalMinutes }，只在近期有本地项目用户请求且已满运行间隔时自动检查。默认关闭；routines run 为用户手动要求，不受活动门槛限制，仍遵守预算、预检和防重叠。");
    console.log("循环项目任务可选 accountBackoff: true；明确的模型账户拒绝后，按 5 分钟倍增至 24 小时跳过自动运行。routines list/history 可查 accountCooldown。手动运行仍遵守原预检、预算和防重叠，原任务完成后下一次检查清除降频；Pi 保留单次请求重试。");
    console.log("\nMCP 账户登录（HTTP 定义中设置 oauth: true）\n  mcp login 连接ID\n打开返回的 authorizationUrl，完成后运行 mcp test，再按返回修订 enable 工具。mcp logout 连接ID 清除本机凭据并停用工具；服务端授权需在对应应用撤销。");
    console.log("预注册客户端可将 oauth 配为 { clientId, issuer, clientSecretEnv?, scope? }。clientSecretEnv 是 daemon 环境变量名；不在配置中填入 secret。issuer 必须与服务发现的授权服务器一致。");
    console.log("\nGitHub Issue Webhook：daemon 配置 githubWebhooks: [{ routineId, secretEnv }]，入口 POST /hooks/github/规则ID；JSON 原始正文按 X-Hub-Signature-256 验签。默认关闭，外部代理只转发该 Webhook 路径。");
    console.log("GitHub PR Webhook 使用同一配置，规则类型为 pull_request.opened、pull_request.reopened、pull_request.synchronize、pull_request.closed 或 pull_request.ready_for_review。原任务保留仓库、编号、headSha/baseSha 及 draft/merged；可按这些标量精确匹配。");
    console.log('签名应用事件：daemon 配置 eventWebhooks: [{ id, routineId, revision, type, secretEnv, eventIdPath: "/delivery/id", fields: { recordId: "/record/id" } }]；原规则 event.source 为 webhook，type 和 revision 必须匹配。POST /hooks/events/入口ID，未压缩 JSON 原始字节用 secretEnv 指向的密钥生成 X-Kada-Signature-256: sha256=<HMAC-SHA256 hex>。只传选中标量，工作流可读 event.webhook.data.recordId；规则编辑后明确更新绑定修订。密钥不放 URL、配置正文或聊天；不自动建立订阅或公网代理。');
    console.log("Telegram 私聊入口用 telegram 配置指定用户和令牌环境变量，再运行 npm run harness -- telegram。");
    console.log("Discord 私信入口用 discord 配置指定用户和令牌环境变量，再运行 npm run harness -- discord。");
    console.log("Slack 私聊入口用 slack 配置指定用户和令牌环境变量，再运行 npm run harness -- slack。");
    console.log("Teams 私聊入口用 teams 配置指定应用、组织、用户和令牌环境变量，再运行 npm run harness -- teams。");
    console.log('飞书、钉钉、企业微信私聊分别运行 npm run harness -- feishu|dingtalk|wecom；对应配置含 appId、userId、secretEnv、pairingTokenEnv。appId 分别为飞书 App ID、钉钉 Client ID、企业微信 Bot ID。密钥只通过环境变量提供。用 remote bind-assistant-chat 接回具名助手原会话；确认和问题答复使用原消息末尾的 /confirm 或 /answer 指令。');
  } else if (command === "chat") {
    const assistant = selectedAssistant(), collaborators = selectedCollaborators();
    if (id && (assistant || collaborators || browserProfile)) throw new Error('仅新会话可以选择助手、同事和浏览器。');
    const { ensureDaemon } = await import("./daemon.js");
    const { runChat } = await import("./chat.js");
    const daemon = await ensureDaemon(config, args.values.config);
    console.log(daemon.started ? `已启动后台服务（PID ${daemon.pid}），退出聊天后任务仍可继续。` : "已连接本地后台服务。");
    await runChat(createClient(config), { taskId: id, workspace: args.values.workspace ? resolve(args.values.workspace) : assistant || collaborators || directoryScope ? process.cwd() : undefined,
      assistant, collaborators, browserProfile, thinkingLevel,assistantDirectory:directoryScope });
  } else if (command === "telegram" || command === "discord" || command === "slack" || command === "teams" || command === 'feishu' || command === 'dingtalk' || command === 'wecom') {
    const { ensureDaemon } = await import("./daemon.js");
    if (!config[command]) throw new Error("Configure " + command + " before starting the connector.");
    const run = command === "telegram" ? (await import("./telegram.js")).runTelegram
      : command === "discord" ? (await import("./discord.js")).runDiscord
      : command === "slack" ? (await import("./slack.js")).runSlack
      : command === 'teams' ? (await import("./teams.js")).runTeams
      : (settings: Config, signal: AbortSignal) => import('./domestic-channels.js').then(module => module.runDomesticChannel(settings, command, signal));
    await ensureDaemon(config, args.values.config);
    const controller = new AbortController();
    const stop = () => controller.abort();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    try { await run(config, controller.signal); }
    finally { process.off("SIGINT", stop); process.off("SIGTERM", stop); }
  } else if (command === "serve") {
    const { serve } = await import("./server.js");
    const server = await serve(config);
    console.log(`Kada: http://127.0.0.1:${config.port}\nState: ${config.dataDir}\nCloud model: ${config.model ? `${config.model.provider}/${config.model.modelId}` : "not configured"}`);
    const stop = () => { void server.close().then(() => process.exit(0), error => { console.error(errorText(error)); process.exit(1); }); };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  } else if (command === "memory") {
    const { ensureDaemon } = await import("./daemon.js");
    await ensureDaemon(config, args.values.config);
    const workspace = args.values.workspace ? resolve(args.values.workspace) : process.cwd();
    const memoryAssistantId = selectedAssistant()?.id;
    if (memoryAssistantId && !await client.healthy("assistant-memory")) throw new Error("请重启到支持助手私有记忆的后台版本。");
    if (id === "capture" || id === "review") {
      if (memoryAssistantId) throw new Error("记忆记录与复核设置以整个项目为范围。");
      const setting = rest[0];
      if (rest.length > 1 || (setting !== undefined && setting !== "on" && setting !== "off")) {
        throw new Error("Use memory capture|review [on|off] --workspace PATH.");
      }
      const path = "/v1/settings/memory/" + id;
      const state = setting === undefined
        ? await request(path + "?workspace=" + encodeURIComponent(workspace))
        : await request(path, "PUT", { workspace, enabled: setting === "on" });
      console.log(JSON.stringify(state, null, 2));
    } else if (["candidates", "accept", "reject"].includes(id ?? "")) {
      const path = "/v1/environment/memory/candidates";
      const query = "?" + new URLSearchParams({ workspace, ...(memoryAssistantId ? { assistant: memoryAssistantId } : {}) });
      if (id !== "candidates" && (!rest[0] || !/^[a-f0-9]{24}$/.test(rest[0]))) throw new Error("Provide the displayed memory candidate ID.");
      console.log(JSON.stringify(id === "candidates" ? await request(path + query)
        : await request(path + "/" + rest[0] + "/" + id + query, "POST", {}), null, 2));
    } else {
      const { ChatSession } = await import("./chat.js");
      const session = new ChatSession(client, event => console.log(event.text), workspace);
      if (id === "used") {
        if (!rest[0]) throw new Error("Provide a task ID after memory used.");
        await session.attach(rest[0]);
        await session.handle("/memory used");
      } else await session.handle("/memory " + [id ?? "list", ...rest].join(" "), memoryAssistantId);
    }
  } else if (command === 'workbench') {
    if (id) throw new Error('Use workbench --workspace PATH.');
    const { ensureDaemon } = await import('./daemon.js');
    await ensureDaemon(config, args.values.config);
    if (!await client.healthy('workbench-work-stop')) throw new Error('请重启到支持当前工作停止的后台版本。');
    const workspace = resolve(args.values.workspace ?? process.cwd());
    console.log(JSON.stringify(await request('/v1/workbench/link', 'POST', { workspace }), null, 2));
  } else if (command === "models") {
    const models = cloudModels().getModels(id);
    console.log(models.map(m => `${m.provider}/${m.id}`).join("\n"));
  } else if ([
    'daily-budget', 'brief', 'teaching', 'model', 'skills', 'mcp', 'routines', 'remote', 'inbox', 'files',
    'computer', 'tasks', 'work-items', 'credentials', 'assistants', 'rooms', 'voice', 'snapshots', 'gmail',
    'gmail-watches', 'calendar-watches', 'templates', 'organizations', 'logins', 'subscriptions', 'pages', 'computers',
  ].includes(command)) {
    const { ensureDaemon } = await import('./daemon.js');
    await ensureDaemon(config, args.values.config);
    const action = id ?? 'list';
    const workspace = args.values.workspace ? resolve(args.values.workspace) : process.cwd();
    const segment = (value: string | undefined) => {
      if (!value) throw new Error('Missing argument; run help for command syntax.');
      return encodeURIComponent(value);
    };
    const json = async (file: string | undefined) => {
      if (!file) throw new Error('Provide a JSON configuration file.');
      return JSON.parse(await readFile(file,'utf8'));
    };
    let result: unknown;
    if (command === 'daily-budget') {
      if (action === 'list' || action === 'state') {
        result = await request('/v1/settings/daily-budget');
      } else if (action === 'browser') {
        result = await request('/v1/settings/daily-budget/link', 'POST', {});
      } else if (action === 'save' && rest.length === 1) {
        result = await request('/v1/settings/daily-budget', 'PUT', await json(rest[0]));
      } else {
        throw new Error('Use daily-budget state, browser or save CONFIG.json.');
      }
    } else if (command === 'brief') {
      const path = '/v1/brief?workspace=' + encodeURIComponent(workspace);
      if (action === 'list' || action === 'state') {
        result = await request(path);
      } else if (action === 'save' && rest.length === 1) {
        result = await request(path, 'PUT', await json(rest[0]));
      } else {
        throw new Error('Use brief state or save CONFIG.json --workspace PATH.');
      }
    } else if (command === 'teaching') {
      if (action !== 'browser' || rest.length) throw new Error('Use teaching browser --workspace PATH.');
      result = await request('/v1/teaching/link', 'POST', { workspace });
    }
    else if(command==='computers'){
      const query='?workspace='+encodeURIComponent(workspace);
      if(action==='list'&&!rest.length)result=await request('/v1/computers');
      else if(action==='cloud'&&!rest.length)result=await request('/v1/cloud-computers'+query);
      else if(action==='cloud-browser'&&!rest.length)result=await request('/v1/cloud-computers/browser-link','POST',{workspace});
      else if((action==='cloud-preview'||action==='cloud-apply')&&rest.length===1)result=await request('/v1/cloud-computers/'+(action==='cloud-preview'?'preview':'apply'),'POST',{...await json(rest[0]),workspace});
      else if(action==='cloud-continue'&&rest.length===1)result=await request('/v1/cloud-computers/operations/'+segment(rest[0])+'/resume'+query,'POST',{});
      else if(action==='cloud-refresh'&&rest.length===1)result=await request('/v1/cloud-computers/providers/'+segment(rest[0])+'/refresh'+query,'POST',{});
      else if(action==='cloud-desktop'&&rest.length===2)result=await request('/v1/cloud-computers/providers/'+segment(rest[0])+'/desktop'+query,'POST',await json(rest[1]));
      else if(action==='cloud-work'&&rest.length===1)result=await request('/v1/cloud-computers/work/'+segment(rest[0])+'/status'+query,'POST',{});
      else if(action==='cloud-viewer'&&rest.length===2)result=await request('/v1/cloud-computers/providers/'+segment(rest[0])+'/viewer-link'+query,'POST',await json(rest[1]));
      else if(action==='cloud-inventory'&&rest.length===1)result=await request('/v1/cloud-computers/providers/'+segment(rest[0])+'/inventory'+query);
      else if((action==='cloud-recovery-preview'||action==='cloud-recovery-apply')&&rest.length===1)result=await request('/v1/cloud-computers/recovery/'+(action==='cloud-recovery-preview'?'preview':'apply'),'POST',{...await json(rest[0]),workspace});
      else if((action==='cloud-recovery-continue'||action==='cloud-recovery-stop')&&rest.length===1)result=await request('/v1/cloud-computers/recoveries/'+segment(rest[0])+'/'+(action==='cloud-recovery-continue'?'resume':'stop')+query,'POST',{});
      else if(action==='browser'&&!rest.length)result=await request('/v1/computers/browser-link','POST',{workspace});
      else if(action==='native'&&!rest.length)result=await request('/v1/native-mobile');
      else if(action==='native-links'&&!rest.length)result=await request('/v1/computers/native-links');
      else if(action==='roster'&&!rest.length)result=await request('/v1/computers/roster');
      else if(action==='native-clients'&&!rest.length)result=await request('/v1/native-mobile/clients');
      else if(action==='native-client-control'&&rest.length===1)result=await request('/v1/native-mobile/clients/control','POST',await json(rest[0]));
      else if(action==='approve-native-client'&&rest.length===1)result=await request('/v1/native-mobile/clients/approve','POST',await json(rest[0]));
      else if(action==='native-recoveries'&&!rest.length)result=await request('/v1/computer-recoveries');
      else if(action==='native-recovery-prepare'&&rest.length===2)result=await request('/v1/computer-links/'+segment(rest[0])+'/recoveries','POST',await json(rest[1]));
      else if((action==='native-recovery-apply'||action==='native-recovery-stop')&&rest.length===1)result=await request('/v1/computer-recoveries/'+segment(rest[0])+'/'+(action==='native-recovery-apply'?'apply':'stop'),'POST',{});
      else if(action==='revoke-native-pair'&&rest.length===1)result=await request('/v1/native-mobile/pairings/revoke','POST',await json(rest[0]));
      else if(action==='native-key-prepare'&&rest.length===2)result=await request('/v1/computer-links/'+segment(rest[0])+'/key-changes','POST',await json(rest[1]));
      else if((action==='native-key-apply'||action==='native-key-stop')&&rest.length===1)result=await request('/v1/computer-key-changes/'+segment(rest[0])+'/'+(action==='native-key-apply'?'apply':'stop'),'POST',{});
      else if(action==='enroll-native'&&rest.length===2)result=await request('/v1/computers/'+segment(rest[0])+'/native-enroll','POST',await json(rest[1]));
      else if(action==='native-control'&&rest.length===2)result=await request('/v1/computer-links/'+segment(rest[0])+'/control','POST',await json(rest[1]));
      else if(action==='discover'&&!rest.length)result=await request('/v1/native-mobile/discovered');
      else if(action==='pair-native'&&rest.length===2)result=await request('/v1/native-mobile/offers','POST',{accountId:rest[0],deviceId:rest[1]});
      else if(action==='inspect'&&rest.length===1)result=await request('/v1/computers/'+segment(rest[0]));
      else if(action==='jobs'&&!rest.length)result=await request('/v1/computer-work'+query);
      else if(action==='send'&&rest.length===1)result=await request('/v1/computer-work'+query,'POST',await json(rest[0]));
      else if(action==='result'&&rest.length===1)result=await request('/v1/computer-work/'+segment(rest[0])+query);
      else if((action==='resume-delivery'||action==='stop-delivery')&&rest.length===1)result=await request('/v1/computer-work/'+segment(rest[0])+'/delivery'+query,'POST',{action:action==='resume-delivery'?'resume':'stop'});
      else if(action==='collect'&&rest.length===2)result=await request('/v1/computer-work/'+segment(rest[0])+'/collect'+query,'POST',await json(rest[1]));
      else throw new Error('Use computers list, browser, cloud, cloud-browser, cloud-preview PLAN.json, cloud-apply PLAN.json, cloud-continue OP_ID, cloud-refresh PROVIDER, cloud-desktop PROVIDER CHANGE.json, cloud-work WORK_ID, cloud-viewer PROVIDER VIEW.json, cloud-inventory PROVIDER, cloud-recovery-preview PLAN.json, cloud-recovery-apply PLAN.json, cloud-recovery-continue ID, cloud-recovery-stop ID, native-links, roster, native-clients, native-client-control CHANGE.json, revoke-native-pair PAIR.json, native-key-prepare LINK_ID CHANGE.json, native-key-apply CHANGE_ID, native-key-stop CHANGE_ID, enroll-native COMPUTER_ID BINDING.json, native-control LINK_ID CHANGE.json, inspect ID, jobs, send WORK.json, result WORK_ID, resume-delivery WORK_ID, stop-delivery WORK_ID, or collect WORK_ID FILE.json.');
    }else if (command === 'pages') {
      if(!await client.healthy('saved-pages'))throw new Error('Restart the daemon with saved-page support.');
      const query='?workspace='+encodeURIComponent(workspace),path='/v1/pages';
      if(action==='list'&&!rest.length)result=await request(path+query);
      else if(action==='browser'&&!rest.length)result=await request(path+'/browser-link','POST',{workspace});
      else if(action==='save'&&rest.length===1)result=await request(path,'POST',await json(rest[0]));
      else if(action==='inspect'&&rest.length===1)result=await request(path+'/'+segment(rest[0])+query);
      else if(action==='source'&&(rest.length===1||rest.length===2))result=await request(path+'/'+segment(rest[0])+'/source'+query+(rest[1]?'&version='+encodeURIComponent(rest[1]):''));
      else if(action==='preview'&&(rest.length===1||rest.length===2))result=await request(path+'/'+segment(rest[0])+'/preview'+query,'POST',rest[1]?{version:Number(rest[1])}:{});
      else if(action==='change'&&rest.length===2)result=await request(path+'/'+segment(rest[0])+'/changes'+query,'POST',await json(rest[1]));
      else if(action==='link'&&rest.length===2)result=await request(path+'/'+segment(rest[0])+'/link'+query,'POST',{revision:Number(rest[1])});
      else if(action==='comments'&&rest.length===1)result=await request(path+'/'+segment(rest[0])+'/comments'+query);
      else if(action==='comment'&&rest.length===2)result=await request(path+'/'+segment(rest[0])+'/comments'+query,'POST',await json(rest[1]));
      else if(action==='resolve'&&rest.length===3)result=await request(path+'/'+segment(rest[0])+'/comments/'+segment(rest[1])+query,'POST',await json(rest[2]));
      else if(action==='data'&&rest.length===1)result=await request(path+'/'+segment(rest[0])+'/data'+query);
      else if(action==='write-data'&&rest.length===2)result=await request(path+'/'+segment(rest[0])+'/data'+query,'POST',await json(rest[1]));
      else if(action==='revisions'&&rest.length===1)result=await request(path+'/'+segment(rest[0])+'/revisions'+query);
      else if(action==='revise'&&rest.length===2)result=await request(path+'/'+segment(rest[0])+'/revisions'+query,'POST',await json(rest[1]));
      else if(action==='draft'&&rest.length===2)result=await request(path+'/'+segment(rest[0])+'/revisions/'+segment(rest[1])+query);
      else if(action==='preview-draft'&&rest.length===2)result=await request(path+'/'+segment(rest[0])+'/revisions/'+segment(rest[1])+'/preview'+query,'POST',{});
      else if(action==='publish-draft'&&rest.length===3)result=await request(path+'/'+segment(rest[0])+'/revisions/'+segment(rest[1])+'/publish'+query,'POST',await json(rest[2]));
      else throw new Error('Use pages list, save CONFIG.json, inspect ID, source ID [VERSION], preview ID [VERSION], change ID CHANGE.json, or link ID REVISION; pages browser opens the page/data/organization/review manager.');
    } else if(command==='gmail-watches'||command==='calendar-watches'){
      if(!await client.healthy(command))throw new Error('Restart the original daemon with '+command+' support.');
      const path='/v1/'+command,query='?'+new URLSearchParams({workspace});
      if(action==='list'&&!rest.length)result=await request(path+query);
      else if(action==='browser'&&!rest.length)result=await request(path+'/browser','POST',{workspace});
      else if(action==='save'&&rest.length===1)result=await request(path,'POST',{...await json(rest[0]),workspace});
      else if(['enable','disable'].includes(action)&&rest.length===3)result=await request(path+'/'+segment(rest[0])+'/enabled','POST',{workspace,revision:Number(rest[1]),requestId:rest[2],enabled:action==='enable'});
      else if(['renew','stop'].includes(action)&&rest.length===2)result=await request(path+'/'+segment(rest[0])+'/'+action,'POST',{...await json(rest[1]),workspace});
      else if(action==='operation'&&rest.length===1)result=await request('/v1/'+(command==='gmail-watches'?'gmail':'calendar')+'-watch-operations/'+segment(rest[0])+query);
      else throw new Error('Use '+command+' browser, list, save PLAN.json, enable/disable ID REVISION REQUEST_ID, renew/stop ID PLAN.json, or operation REQUEST_ID with the original --workspace.');
    } else if (command === 'subscriptions') {
      if (!await client.healthy('app-event-subscriptions')) throw new Error('Restart the daemon with app-event subscription support.');
      const path = '/v1/app-event-subscriptions';
      if (action === 'list' && !rest.length) result = await request(path);
      else if (action === 'browser' && !rest.length) result = await request(path + '/browser-link', 'POST', { workspace });
      else if (action === 'inspect' && rest.length === 1) result = await request(path + '/' + segment(rest[0]));
      else if (action === 'catalog' && rest.length === 1) result = await request(path + '/catalog?apps=' + encodeURIComponent(rest[0]!));
      else if (action === 'inventory' && !rest.length) result = await request(path + '/inventory');
      else if (action === 'save' && rest.length === 1) result = await request(path, 'POST', await json(rest[0]));
      else if (action === 'remove' && rest.length === 3) result = await request(path + '/' + segment(rest[0]), 'DELETE', { revision: Number(rest[1]), requestId: rest[2] });
      else if (['enable', 'disable'].includes(action) && rest.length === 3) result = await request(path + '/' + segment(rest[0]) + '/enabled', 'POST', { revision: Number(rest[1]), requestId: rest[2], enabled: action === 'enable' });
      else if (action === 'operation' && rest.length === 1) result = await request(path + '/operations/' + segment(rest[0]));
      else if (action === 'adopt' && rest.length === 2) result = await request(path + '/' + segment(rest[0]) + '/adopt', 'POST', await json(rest[1]));
      else if (action === 'sync' && !rest.length) result = await request(path + '/sync', 'POST', {});
      else throw new Error('Use subscriptions browser, list, inspect ID, catalog APP[,APP], inventory, save CONFIG.json, enable/disable ID REVISION REQUEST_ID, remove ID REVISION REQUEST_ID, adopt ID REVIEW.json, operation REQUEST_ID, or sync.');
    } else if (command === 'logins') {
      if (!await client.healthy('saved-browser-logins')) throw new Error('Restart the daemon with saved browser login support.');
      const path = '/v1/browser-logins?workspace=' + encodeURIComponent(workspace);
      if(action==='browser'&&!rest.length)result=await request('/v1/browser-logins/browser-link','POST',{workspace});
      else if (action === 'list' && !rest.length) result = await request(path);
      else if (action === 'save' && rest.length === 1) {
        let config: Record<string, unknown>;
        try { config = await json(rest[0]); } catch { throw new Error('Provide valid login metadata JSON without a password field.'); }
        if (!config || typeof config !== 'object' || Array.isArray(config) || Object.keys(config).some(key => !['name', 'origin', 'browserProfile', 'username', 'expectedRevision', 'requestId'].includes(key))) throw new Error('Login configuration contains unsupported fields. Enter the password only through protected input.');
        result = await request(path, 'POST', { ...config, password: await browserLoginPassword(args.values['password-stdin'] === true) });
      } else if (action === 'remove' && rest.length === 2) result = await request(path, 'DELETE', { name: rest[0], revision: Number(rest[1]) });
      else if (action === 'receipt' && rest.length === 1) result = await request('/v1/browser-logins/receipts/' + segment(rest[0]) + '?workspace=' + encodeURIComponent(workspace));
      else if (action === 'fill' && rest.length === 3) result = await request('/v1/tasks/' + segment(rest[0]) + '/browser-sign-in/' + segment(rest[1]) + '/fill', 'POST', await json(rest[2]));
      else if(action==='targets'&&rest.length===1)result=await request('/v1/tasks/'+segment(rest[0])+'/browser-logins');
      else if(action==='target-fill'&&rest.length===3)result=await request('/v1/tasks/'+segment(rest[0])+'/browser-logins/fill','POST',{target:await json(rest[1]),login:await json(rest[2])});
      else if(action==='target-receipt'&&rest.length===3)result=await request('/v1/tasks/'+segment(rest[0])+'/browser-logins/receipt','POST',{target:await json(rest[1]),requestId:rest[2]});
      else throw new Error('Use logins browser, list, save METADATA.json [--password-stdin], remove NAME REVISION, fill TASK QUESTION REQUEST.json, receipt REQUEST_ID, targets TASK, target-fill TASK TARGET.json REQUEST.json, or target-receipt TASK TARGET.json REQUEST_ID.');
    } else if (command === 'organizations') {
      if (!await client.healthy('organizations')) throw new Error('Restart the daemon with organization support.');
      if (action === 'list' && !rest.length) result = await request('/v1/organizations');
      else if (action === 'browser' && !rest.length) result = await request('/v1/organizations/browser-link', 'POST', { workspace });
      else if (action === 'create' && rest.length === 1) result = await request('/v1/organizations', 'POST', await json(rest[0]));
      else if (action === 'inspect' && rest.length === 1) result = await request('/v1/organizations/' + segment(rest[0]));
      else if (action === 'change' && rest.length === 2) result = await request('/v1/organizations/' + segment(rest[0]) + '/changes', 'POST', await json(rest[1]));
      else if (action === 'access' && rest.length === 2) result = await request('/v1/organizations/' + segment(rest[0]) + '/access/' + segment(rest[1]));
      else if (action === 'operation' && rest.length === 2) result = await request('/v1/organizations/' + segment(rest[0]) + '/operations/' + segment(rest[1]));
      else if (action === 'create-operation' && rest.length === 1) result = await request('/v1/organizations/operations/' + segment(rest[0]));
      else throw new Error('Use organizations browser, list, create CONFIG.json, inspect ID, change ID CHANGE.json, access ID ACCOUNT, operation ID REQUEST_ID, or create-operation REQUEST_ID.');
    } else if (command === 'templates') {
      if (!await client.healthy('template-library')) throw new Error('Restart the daemon with template-library support.');
      if ((action === 'install' || action === 'installation') && !await client.healthy('template-install')) throw new Error('Restart the daemon with template-install support.');
      if (action === 'presets' && !await client.healthy('template-components')) throw new Error('Restart the daemon with template component support.');
      if (['requests', 'request', 'decide', 'browser'].includes(action ?? '') && !await client.healthy('template-install-requests')) throw new Error('Restart the daemon with template installation request support.');
      if ((action === 'installed' || action?.startsWith('version-')) && !await client.healthy('template-versions')) throw new Error('Restart the daemon with template version support.');
      const path = '/v1/templates';
      if (action === 'list' && !rest.length) result = await request(path);
      else if(action==='sources'&&!rest.length)result=await request('/v1/template-sources');
      else if(action==='source-catalog'&&rest.length===1)result=await request('/v1/template-sources/'+segment(rest[0])+'/catalog');
      else if((action==='import-preview'||action==='import-source')&&rest.length===1)result=await request('/v1/template-imports'+(action==='import-preview'?'/preview':''),'POST',{workspace,...await json(rest[0])});
      else if(action==='import-receipt'&&rest.length===1)result=await request('/v1/template-imports/'+segment(rest[0])+'?'+new URLSearchParams({workspace}));
      else if (action === 'presets' && !rest.length) result = await request('/v1/template-presets');
      else if (action === 'installed' && !rest.length) result = await request('/v1/template-installations?' + new URLSearchParams({ workspace }));
      else if (action === 'requests' && !rest.length) result = await request('/v1/template-install-requests?' + new URLSearchParams({ workspace }));
      else if (action === 'request' && rest.length === 1) result = await request('/v1/template-install-requests/' + segment(rest[0]) + '?' + new URLSearchParams({ workspace }));
      else if (action === 'decide' && rest.length === 2) result = await request('/v1/template-install-requests/' + segment(rest[0]) + '/decision', 'POST', { workspace, ...await json(rest[1]) });
      else if (action === 'browser' && !rest.length) result = await request('/v1/template-install-requests/link', 'POST', { workspace });
      else if (action === 'version-history' && rest.length === 1) result = await request('/v1/template-versions/' + segment(rest[0]) + '?' + new URLSearchParams({ workspace }));
      else if (action === 'version-operation' && rest.length === 2) result = await request('/v1/template-versions/' + segment(rest[0]) + '/operations/' + segment(rest[1]) + '?' + new URLSearchParams({ workspace }));
      else if (['version-preview', 'version-apply', 'version-cancel'].includes(action ?? '') && rest.length === 2) result = await request('/v1/template-versions/' + segment(rest[0]) + '/' + action!.slice('version-'.length), 'POST', { workspace, ...await json(rest[1]) });
      else if (action === 'preview' && rest.length === 1) result = await request(path + '/preview', 'POST', { folder: resolve(rest[0]!) });
      else if (action === 'inspect' && rest.length === 1) result = await request(path + '/' + segment(rest[0]));
      else if (action === 'add' && rest.length === 2) result = await request(path + '/' + segment(rest[0]), 'PUT', await json(rest[1]));
      else if (action === 'remove' && rest.length === 2) result = await request(path + '/' + segment(rest[0]), 'DELETE', { digest: rest[1] });
      else if (action === 'export' && rest.length === 2) result = await request(path + '/' + segment(rest[0]) + '/export', 'POST', { workspace, ...await json(rest[1]) });
      else if (action === 'install' && rest.length === 2) result = await request(path + '/' + segment(rest[0]) + '/install', 'POST', { workspace, ...await json(rest[1]) });
      else if (action === 'installation' && rest.length === 1) result = await request('/v1/template-installs?' + new URLSearchParams({ workspace, requestId: rest[0]! }));
      else throw new Error('Use templates list, sources, source-catalog COMPUTER_ID, import-preview|import-source PLAN.json, import-receipt REQUEST_ID, presets, requests, request ID, decide ID DECISION.json, browser, version-history INSTALL_ID, version-operation INSTALL_ID OP_ID, version-preview|version-apply|version-cancel INSTALL_ID PLAN.json, preview FOLDER, inspect SLUG, add SLUG CHANGE.json, remove SLUG DIGEST, export SLUG CHANGE.json, install SLUG PLAN.json, or installation REQUEST_ID.');
    } else if (command === 'assistants') {
      if (!await client.healthy('named-assistants')) throw new Error('后台尚不支持命名助手；请重启到当前版本。');
      const path = '/v1/assistants';
      if (action === 'list') result = await request(path + '?workspace=' + encodeURIComponent(workspace));
      else if (action === 'browser') {
        if (!await client.healthy('project-assistants-page')) throw new Error('请重启到支持项目助手设置页面的后台版本。');
        result = await request(path + '/browser-link', 'POST', { workspace });
      }
      else if (action === 'show') result = await request(path + '/' + segment(rest[0]));
      else if(action==='task-directory'&&rest.length===1)result=await request('/v1/tasks/'+segment(rest[0])+'/assistant-directory');
      else if(action==='refresh-task'&&rest.length===2){
        if(!await client.healthy('assistant-directory-refresh'))throw new Error('请连接支持会话内助手名单刷新的后台版本。');
        result=await request('/v1/tasks/'+segment(rest[0])+'/assistant-directory','POST',await json(rest[1]));
      }
      else if (action === 'add') {
        const input = await json(rest[0]); result = await request(path, 'POST', { ...input, workspace: input.workspace ?? workspace });
      } else if (action === 'edit') result = await request(path + '/' + segment(rest[0]), 'PATCH', await json(rest[1]));
      else throw new Error('Use assistants list, browser, add FILE.json, show ID, edit ID FILE.json, task-directory TASK or refresh-task TASK CHANGE.json.');
    }
    else if (command === 'rooms') {
      if (!await client.healthy('assistant-rooms')) throw new Error('请重启到支持助手群组的后台版本。');
      const path = '/v1/assistant-rooms';
      const [roomOrTitle, memberId, message, requestId] = rest;
      if (action === 'list' && rest.length === 0) result = await request(path);
      else if(action==='browser'&&rest.length===0) {
        if(!await client.healthy('assistant-teams-page'))throw new Error('请重启到支持项目团队页面的后台版本。');
        result=await request(path+'/browser-link','POST',{workspace});
      }
      else if(action==='workflow-approvals'&&roomOrTitle&&rest.length===1) {
        if(!await client.healthy('workflow-approvals'))throw new Error('请重启到支持流程人工决策的后台版本。');
        result=await request(path+'/'+segment(roomOrTitle)+'/workflow-approvals');
      } else if(['approve-workflow','reject-workflow'].includes(action)&&(rest.length===4||rest.length===5)) {
        if(!await client.healthy('workflow-approvals'))throw new Error('请重启到支持流程人工决策的后台版本。');
        result=await request(path+'/'+segment(roomOrTitle)+'/turns/'+segment(memberId)+'/workflow-approvals/'+segment(message),'POST',
          {decision:action==='approve-workflow'?'approve':'reject',digest:requestId,...(rest[4]===undefined?{}:{notes:rest[4]})});
      }
      else if (action === 'browser-requests' && roomOrTitle && rest.length === 1) {
        if (!await client.healthy('room-browser')) throw new Error('请重启到支持群组浏览器接管的后台版本。');
        result = await request(path + '/' + segment(roomOrTitle) + '/browser-requests');
      } else if (['sign-in', 'signed-in', 'decline-sign-in'].includes(action) && rest.length === 3) {
        if (!await client.healthy('room-browser')) throw new Error('请重启到支持群组浏览器接管的后台版本。');
        result = await request(path + '/' + segment(roomOrTitle) + '/turns/' + segment(memberId) + '/questions/' + segment(message) + '/browser-sign-in', 'POST',
          { action: action === 'sign-in' ? 'takeover' : action === 'signed-in' ? 'continue' : 'decline' });
      }
      else if(action==='questions'&&roomOrTitle&&rest.length===1){if(!await client.healthy('room-questions'))throw new Error('请重启到支持团队成员问答的后台版本。');result=await request(path+'/'+segment(roomOrTitle)+'/questions');}
      else if(action==='answer-question'&&rest.length===5){if(!await client.healthy('room-questions'))throw new Error('请重启到支持团队成员问答的后台版本。');result=await request(path+'/'+segment(roomOrTitle)+'/turns/'+segment(memberId)+'/questions/'+segment(message)+'/answer','POST',{requestId:rest[4],text:requestId});}
      else if(action==='stop-work'&&rest.length===4){if(!await client.healthy('room-work-stops'))throw new Error('请重启到支持停止单次团队工作的后台版本。');result=await request(path+'/'+segment(roomOrTitle)+'/turns/'+segment(memberId)+'/stop','POST',{version:message,requestId});}
      else if (action === 'add' && roomOrTitle && rest.length >= 3) {
        result = await request(path, 'POST', { workspace, title: roomOrTitle, members: rest.slice(1).map(parseScopedAssistant) });
      } else if (action === 'show' && roomOrTitle && rest.length <= 2) {
        result = await request(path + '/' + segment(roomOrTitle) + (memberId === undefined ? '' : '?before=' + segment(memberId)));
      } else if (action === 'edit' && roomOrTitle && rest.length === 2) {
        result = await request(path + '/' + segment(roomOrTitle), 'PATCH', await json(memberId));
      } else if (action === 'send' && roomOrTitle && memberId && message && rest.length <= 4) {
        result = await request(path + '/' + segment(roomOrTitle) + '/messages', 'POST', { memberId, message,
          requestId: requestId ?? randomUUID(), files: args.values['room-file'] });
      } else if (action === 'file' && rest.length === 3) {
        result = await request(path + '/' + segment(roomOrTitle) + '/messages/' + segment(memberId) + '/attachments/' + segment(message));
      } else if (action === 'accounts' && rest.length === 1) {
        result = await request(path + '/' + segment(roomOrTitle) + '/accounts');
      } else if (action === 'grant-account' && (message === 'viewer' || message === 'participant') &&
        (rest.length === 3 || rest.length === 4 && requestId === 'files')) {
        result = await request(path + '/' + segment(roomOrTitle) + '/accounts/' + segment(memberId), 'PUT',
          { role: message, files: requestId === 'files' });
      } else if (action === 'revoke-account' && rest.length === 2) {
        result = await request(path + '/' + segment(roomOrTitle) + '/accounts/' + segment(memberId), 'DELETE');
      } else if (/^(?:un)?share(?:-replies|-files)?$/.test(action) && rest.length === 3) {
        result = await request(path + '/' + segment(roomOrTitle) + '/' + action, 'POST', { accountId: memberId, deviceId: message });
      } else throw new Error('Use rooms list, add, show, edit, send, questions, answer-question, file, share or unshare. See help for arguments.');
    }
    else if (command === 'voice') {
      const [taskId, sourceOrRequest, requestId] = rest;
      const taskPath = '/v1/tasks/' + segment(taskId), path = taskPath + '/voice-notes';
      if(action==='call'&&rest.length===1)result=await request(taskPath+'/voice-call-link','POST',{});
      else if (action === 'transcribe' && sourceOrRequest && rest.length <= 3) {
        result = await request(path, 'POST', { file: sourceOrRequest, requestId: requestId ?? randomUUID() });
      } else if (action === 'show' && rest.length === 2) {
        result = await request(path + '/' + segment(sourceOrRequest));
      } else if (action === 'send' && rest.length === 2) {
        result = await request(path + '/' + segment(sourceOrRequest) + '/send', 'POST', {});
      } else if (action === 'render' && rest.length <= 2) {
        result = await request(taskPath + '/voice-speech', 'POST', { requestId: sourceOrRequest ?? randomUUID() });
      } else if (action === 'play' && rest.length === 2) {
        result = await request(taskPath + '/voice-speech/' + segment(sourceOrRequest) + '/play', 'POST', {});
      } else throw new Error('Use voice transcribe, show, send, render or play. See help for arguments.');
    }
    else if (command === 'credentials') {
      const path = '/v1/credentials?workspace=' + encodeURIComponent(workspace);
      if (action === 'list') result = await request(path);
      else if (action === 'remove') result = await request(path, 'DELETE', { name: rest[0], revision: Number(rest[1]) });
      else throw new Error('Use credentials list or credentials remove NAME REVISION --workspace PATH.');
    }
    else if (command === 'tasks') result = await request('/v1/tasks?filter='+encodeURIComponent(args.values.filter ?? 'all'));
    else if (command === 'snapshots') {
      const [taskId, value, version] = rest;
      const path = '/v1/tasks/' + segment(taskId) + '/snapshots';
      if (id === 'list' && rest.length === 1) result = await request(path);
      else if (id === 'browser' && rest.length === 1) {
        if (!await client.healthy('workspace-snapshot-page')) throw new Error('请重启到支持工作区快照页面的后台版本。');
        result = await request(path + '/link', 'POST', {});
      }
      else if (id === 'save' && value && rest.length === 2) result = await request(path, 'POST', { label: value });
      else if (id === 'preview' && rest.length === 2) result = await request(path + '/' + segment(value) + '/preview');
      else if (id === 'restore' && version && rest.length === 3) result = await request(path + '/' + segment(value) + '/restore', 'POST', { version });
      else throw new Error('Use snapshots list, browser, save, preview or restore. See help for arguments.');
    }
    else if (command === 'work-items') {
      const path = '/v1/work-items';
      if (action === 'list') result = await request(path + '?workspace=' + encodeURIComponent(workspace));
      else if (action === 'board') result = await request(path + '/board?workspace=' + encodeURIComponent(workspace));
      else if (action === 'board-link') result = await request(path + '/board-link', 'POST', {
        workspace, ...(args.values['manage-sharing'] ? { manageSharing: true } : {}),
      });
      else if (action === 'calendar') {
        if (!rest[0] || rest.length !== 1) throw new Error('Use work-items calendar YYYY-MM.');
        result = await request(path + '/calendar?' + new URLSearchParams({ workspace, month: rest[0] }));
      }
      else if (action === 'calendar-source') {
        const calendar = path + '/calendar-source?' + new URLSearchParams({ workspace });
        if (rest.length > 1) throw new Error('Use work-items calendar-source [SOURCE.json].');
        result = rest.length ? await request(calendar, 'PUT', await json(rest[0])) : await request(calendar);
      }
      else if (action === 'calendar-clear') result = await request(path + '/calendar-source?' + new URLSearchParams({ workspace }), 'DELETE');
      else if (action === 'edit-board') result = await request(path + '/board?workspace=' + encodeURIComponent(workspace), 'PATCH', await json(rest[0]));
      else if (action === 'add') result = await request(path, 'POST', await json(rest[0]));
      else if (action === 'edit') result = await request(path + '/' + segment(rest[0]), 'PATCH', await json(rest[1]));
      else if (action === 'runs') result = await request(path + '/' + segment(rest[0]) + '/runs');
      else if (action === 'run') result = await request(path + '/' + segment(rest[0]) + '/runs', 'POST', {
        revision: Number(rest[1]), requestId: rest[2] ?? randomUUID(), confirmed: args.values.yes,
      });
      else if (action === 'accounts' && rest.length === 1) {
        result = await request(path + '/' + segment(rest[0]) + '/accounts');
      } else if (action === 'grant-account') {
        const [id, accountId, role, ...permissions] = rest;
        if ((role !== 'viewer' && role !== 'participant') || permissions.length > 2 ||
          permissions.some(permission => permission !== 'edits' && permission !== 'controls')) {
          throw new Error('Use work-items grant-account ITEM ACCOUNT viewer|participant [edits] [controls].');
        }
        result = await request(path + '/' + segment(id) + '/accounts/' + segment(accountId), 'PUT', {
          role, edits: permissions.includes('edits'), controls: permissions.includes('controls'),
        });
      } else if (action === 'revoke-account' && rest.length === 2) {
        result = await request(path + '/' + segment(rest[0]) + '/accounts/' + segment(rest[1]), 'DELETE');
      } else if (/^(?:un)?share(?:-(?:replies|controls|edits|starts))?$/.test(action)) {
        const [id, accountId, deviceId] = rest;
        if (rest.length !== 3) throw new Error('Use work-items ' + action + ' <work-item-id> <account-id> <device-id>.');
        result = await request(path + '/' + segment(id) + '/' + action, 'POST', { accountId, deviceId });
      }
      else throw new Error('Use work-items list, board, board-link, edit-board, calendar, calendar-source, calendar-clear, add, edit, runs, run, share or unshare.');
    }
    else if (command === 'gmail') {
      const query = '?' + new URLSearchParams({ workspace });
      const source = '/v1/gmail/source' + query;
      if (action === 'source' && rest.length <= 1) result = rest.length ? await request(source, 'PUT', await json(rest[0])) : await request(source);
      else if (action === 'clear' && !rest.length) result = await request(source, 'DELETE');
      else if (action === 'search' && rest[0] && rest.length <= 2) {
        result = await request('/v1/gmail/search' + query, 'POST', { query: rest[0], pageToken: rest[1] });
      } else if (action === 'read' && rest[0] && (rest.length === 1 || rest.length === 3)) {
        result = await request('/v1/gmail/message' + query, 'POST', {
          id: rest[0], ...(rest[1] === undefined ? {} : { offset: Number(rest[1]), sha256: rest[2] }),
        });
      } else if (action === 'attachments' && rest[0] && rest.length === 1) {
        result = await request('/v1/gmail/attachments' + query,'POST',{id:rest[0]});
      } else if (action === 'download' && rest[0] && rest[1] && rest[2] && rest.length <= 4) {
        result = await request('/v1/gmail/attachment' + query,'POST',{
          id:rest[0],attachmentId:rest[1],path:rest[2],...(rest[3] === undefined ? {} : {index:Number(rest[3])}),
        });
      } else throw new Error('Use gmail source [SOURCE.json], search QUERY [PAGE_TOKEN], read ID [OFFSET SHA256], attachments ID, download ID ATTACHMENT_ID PATH [INDEX] or clear.');
    }
    else if (command === 'inbox') result = action === 'read' ? await request('/v1/notifications/'+segment(rest[0])+'/read','POST',{}) : await request('/v1/notifications');
    else if (command === 'model') {
      const project = args.values.workspace ? workspace : undefined;
      const modelsPath = '/v1/settings/models';
      const scopedPath = project ? modelsPath + '?workspace=' + encodeURIComponent(project) : modelsPath;
      if (action === 'list') {
        const providers = await request<{id:string}[]>(scopedPath);
        result = rest[0] ? providers.filter(provider => provider.id === rest[0]) : providers;
      } else if (action === 'check' || action === 'select') {
        if (!rest[0] || !rest[1]) throw new Error('Provide provider and modelId.');
        result = await request(modelsPath + '/' + action, 'POST', {
          provider: rest[0], modelId: rest[1], ...(action === 'select' && project ? { workspace: project } : {}),
        });
      } else if (action === 'clear') {
        if (!project) throw new Error('Provide --workspace to clear a project default.');
        result = await request(scopedPath, 'DELETE');
      } else if(action==='login-link'){if(rest.length>1)throw new Error('Use model login-link [PROVIDER].');result=await request('/v1/settings/models/login-link','POST',rest[0]?{provider:rest[0]}:{});
      } else if(action==='login-link'){if(rest.length>1)throw new Error('Use model login-link [PROVIDER].');result=await request('/v1/settings/models/login-link','POST',rest[0]?{provider:rest[0]}:{});}
      else if (action === 'browser') {
        if (!project) throw new Error('Provide --workspace for local project model settings.');
        if (!await client.healthy('project-model-page')) throw new Error('请重启到支持项目模型设置页的后台版本。');
        result = await request(modelsPath + '/link', 'POST', { workspace: project });
      } else throw new Error('Use model list, check, select, clear or browser.');
    } else if (command === 'skills') {
      if (action === 'list') result = await request('/v1/settings/skills?workspace='+encodeURIComponent(workspace));
      else if (action === 'enable' || action === 'disable') {
        if (!rest[0]) throw new Error('Provide a Skill name.');
        result = await request('/v1/settings/skills','PATCH',{workspace,name:rest[0],enabled:action === 'enable'});
      } else if (action === 'rollback') result = await request('/v1/settings/skills/rollback','POST',{name:rest[0],version:rest[1]});
      else if (action === 'capture') result = await request('/v1/tasks/'+segment(rest[0])+'/skills/capture','POST',{path:rest[1]});
      else if (action === 'import' && rest[0] && rest.length <= 2) result = await request('/v1/settings/skills/import', 'POST', { workspace, path: rest[0], version: rest[1] });
      else if (action === 'publish' && rest[0] && rest.length <= 2) result = await request('/v1/settings/skills/publish', 'POST', { workspace, path: rest[0], version: rest[1] });
      else if (action === 'export' && rest.length === 3) result = await request('/v1/settings/skills/export', 'POST', { workspace, name: rest[0], version: rest[1], path: rest[2] });
      else throw new Error('Use skills list, enable, disable, capture, rollback, import or export.');
    } else if (command === 'mcp') {
      if (action === 'list') result = await request('/v1/settings/mcp');
      else if (action === 'connections' && !rest.length) {
        if (!await client.healthy('mcp-connections-page')) throw new Error('请重启到支持 MCP 连接管理页面的后台版本。');
        result = await request('/v1/settings/mcp/connections-link', 'POST', {});
      }
      else if (action === 'add') result = await request('/v1/settings/mcp','POST',await json(rest[0]));
      else if (action === 'browser') {
        if (!args.values.workspace) throw new Error('Provide --workspace for local project MCP settings.');
        if (!await client.healthy('project-mcp-page')) throw new Error('请重启到支持项目 MCP 工具设置页的后台版本。');
        result = await request('/v1/settings/mcp/link', 'POST', { workspace });
      }
      else if (['project', 'project-set', 'project-clear'].includes(action)) {
        if (!args.values.workspace) throw new Error('Provide --workspace for project MCP settings.');
        const projectPath = '/v1/settings/mcp/project';
        result = action === 'project'
          ? await request(projectPath + '?workspace=' + encodeURIComponent(workspace))
          : await request(projectPath, 'PUT', { workspace, tools: action === 'project-clear' ? null : await json(rest[0]) });
      } else if (['test','enable','disable','approval','login','logout'].includes(action)) result = await request('/v1/settings/mcp/'+segment(rest[0])+'/'+action,'POST',['enable','approval'].includes(action) ? {revision:rest[1],tools:rest.slice(2)} : {});
      else throw new Error('Use mcp list, connections, add, test, enable, disable, approval, login, logout, project, project-set, project-clear or browser.');
    } else if (command === 'routines') {
      if (action === 'list') result = await request('/v1/routines');
      else if (action === 'history') result = await request('/v1/routines/'+segment(rest[0])+'/occurrences'+(args.values['task-status'] ? '?includeTaskStatus=true' : ''));
      else if (action === 'add' || action === 'update') {
        const input = await json(rest[action === 'add' ? 0 : 1]);
        if (input.assistant !== undefined && !await client.healthy('routine-assistants')) throw new Error('请重启到支持命名助手执行例行任务的后台版本。');
        result = action === 'add' ? await request('/v1/routines', 'POST', input)
          : await request('/v1/routines/' + segment(rest[0]), 'PATCH', input);
      }
      else if (action === 'run') result = await request('/v1/routines/'+segment(rest[0])+'/run','POST',{requestId:rest[1] ?? randomUUID()});
      else if (action === 'event') result = await request('/v1/routines/'+segment(rest[0])+'/events','POST',await json(rest[1]));
      else if (action === 'github-sync') {
        const routineId = rest[0];
        if (!routineId || rest.length !== 1) throw new Error('Use routines github-sync <routine-id>.');
        const rule = (await request<Routine[]>('/v1/routines')).find(item => item.id === routineId);
        const { githubIssueRepository, syncGithubRoutineEvents } = await import('./github-routine-events.js');
        const repository = githubIssueRepository(rule);
        if (!rule || !repository) {
          throw new Error('Select an active github/issues.opened routine with a lowercase repository filter.');
        }
        result = await syncGithubRoutineEvents({
          dataDir: config.dataDir, routineId, repository, tokenEnv: config.githubIssueTokenEnv,
          deliver: event => request('/v1/routines/' + segment(routineId) + '/events?revision=' + rule.revision, 'POST', event),
        });
      }
      else if (action === 'pause' || action === 'resume') result = await request('/v1/routines/'+segment(rest[0])+'/'+action,'POST');
      else if (action === 'cancel') result = await request('/v1/routines/'+segment(rest[0]),'DELETE');
      else throw new Error('Use routines list, history, add, update, run, event, github-sync, pause, resume or cancel.');
    } else if (command === 'remote') {
      if (action === 'list') result = {url:(config.remoteOrigin ?? `http://127.0.0.1:${config.port}`)+'/remote',devices:await request('/v1/remote/devices')};
      else if (action === 'pair') result = await request('/v1/remote/devices','POST',{accountId:rest[0],deviceId:rest[1]});
      else if (action === 'revoke') result = await request('/v1/remote/devices/'+segment(rest[0])+'/'+segment(rest[1]),'DELETE');
      else if (action === 'bind-assistant-chat' || action === 'unbind-assistant-chat') {
        const [accountId, deviceId, taskId] = rest;
        if (rest.length !== (action === 'bind-assistant-chat' ? 3 : 2)) throw new Error('Use remote bind-assistant-chat ACCOUNT DEVICE TASK, or remote unbind-assistant-chat ACCOUNT DEVICE.');
        if (!await client.healthy('assistant-channel-binding')) throw new Error('Restart the daemon with assistant-channel-binding support.');
        result = await request('/v1/remote/assistant-chat', 'POST', { accountId, deviceId, taskId: taskId ?? null });
      }
      else if (action === 'thread-accounts' && rest.length === 1) {
        result = await request('/v1/tasks/' + segment(rest[0]) + '/accounts');
      } else if (action === 'grant-thread-account') {
        const [taskId, accountId, role, ...permissions] = rest;
        if ((role !== 'viewer' && role !== 'participant') || permissions.length > 2 ||
          permissions.some(permission => permission !== 'files' && permission !== 'controls')) {
          throw new Error('Use remote grant-thread-account TASK ACCOUNT viewer|participant [files] [controls].');
        }
        result = await request('/v1/tasks/' + segment(taskId) + '/accounts/' + segment(accountId), 'PUT', {
          role, files: permissions.includes('files'), controls: permissions.includes('controls'),
        });
      } else if (action === 'revoke-thread-account' && rest.length === 2) {
        result = await request('/v1/tasks/' + segment(rest[0]) + '/accounts/' + segment(rest[1]), 'DELETE');
      }
      else if(action==='cloud-desktop-grants'&&rest.length===2)result=await request('/v1/remote/cloud-desktop-grants','POST',{accountId:rest[0],deviceId:rest[1]});
      else if(action==='cloud-management-grants'&&rest.length===2)result=await request('/v1/remote/cloud-management-grants','POST',{accountId:rest[0],deviceId:rest[1]});
      else if(action==='system-desktop-grants'&&rest.length===2)result=await request('/v1/remote/system-desktop-grants','POST',{accountId:rest[0],deviceId:rest[1]});
      else if(action==='workflow-editor-grants'&&rest.length===2)result=await request('/v1/remote/workflow-editor-grants','POST',{accountId:rest[0],deviceId:rest[1]});
      else if(['share-workflow-editor','unshare-workflow-editor'].includes(action??'')&&rest.length===3)result=await request('/v1/remote/'+action,'POST',{...await json(rest[2]),accountId:rest[0],deviceId:rest[1]});
      else if(action==='connection-grants'&&rest.length===2)result=await request('/v1/remote/connection-grants','POST',{accountId:rest[0],deviceId:rest[1]});
      else if(['share-connection','unshare-connection'].includes(action??'')&&rest.length===3)result=await request('/v1/remote/'+action,'POST',{...await json(rest[2]),accountId:rest[0],deviceId:rest[1]});
      else if(action==='workflow-schedule-grants'&&rest.length===2)result=await request('/v1/remote/workflow-schedule-grants','POST',{accountId:rest[0],deviceId:rest[1]});
      else if(['share-workflow-schedule','unshare-workflow-schedule'].includes(action??'')&&rest.length===3)result=await request('/v1/remote/'+action,'POST',{...await json(rest[2]),accountId:rest[0],deviceId:rest[1]});
      else if(action==='workflow-runner-grants'&&rest.length===2)result=await request('/v1/remote/workflow-runner-grants','POST',{accountId:rest[0],deviceId:rest[1]});
      else if(['share-workflow-runner','unshare-workflow-runner'].includes(action??'')&&rest.length===3)result=await request('/v1/remote/'+action,'POST',{...await json(rest[2]),accountId:rest[0],deviceId:rest[1]});
      else if(['share-cloud-desktop','unshare-cloud-desktop'].includes(action??'')&&rest.length===3)result=await request('/v1/remote/'+action,'POST',{...await json(rest[2]),accountId:rest[0],deviceId:rest[1]});
      else if(['share-cloud-management','unshare-cloud-management'].includes(action??'')&&rest.length===3)result=await request('/v1/remote/'+action,'POST',{...await json(rest[2]),accountId:rest[0],deviceId:rest[1]});
      else if(['share-system-desktop','unshare-system-desktop'].includes(action??'')&&rest.length===3)result=await request('/v1/remote/'+action,'POST',{...await json(rest[2]),accountId:rest[0],deviceId:rest[1]});
      else if(['share-assistant-settings','unshare-assistant-settings','share-team-settings','unshare-team-settings','share-project-settings','unshare-project-settings','share-work-planning','unshare-work-planning'].includes(action??'')){
        const [workspace,accountId,deviceId]=rest;
        if(rest.length!==3)throw new Error('Use remote '+action+' <project-workspace> <account-id> <device-id>.');
        result=await request('/v1/remote/'+action,'POST',{workspace:resolve(workspace!),accountId,deviceId});
      }
      else if (action && /^(?:un)?share-thread(?:-replies|-controls|-files|-queue)?$/.test(action)) {
        const [taskId, accountId, deviceId] = rest;
        if (rest.length !== 3) throw new Error('Use remote ' + action + ' <task-id> <account-id> <device-id>.');
        result = await request('/v1/tasks/' + segment(taskId) + '/' + action, 'POST', { accountId, deviceId });
      }
      else if (action === 'share-approval' || action === 'unshare-approval') {
        const [taskId, approvalId, accountId, deviceId, digest] = rest;
        if (rest.length !== 5) throw new Error('Use remote '+action+' <task-id> <approval-id> <account-id> <device-id> <digest>.');
        const route = action === 'share-approval' ? '/share' : '/unshare';
        result = await request('/v1/tasks/'+segment(taskId)+'/approvals/'+segment(approvalId)+route,'POST',{accountId,deviceId,digest});
      }
      else throw new Error('Use remote list, pair, revoke, bind-assistant-chat, unbind-assistant-chat, share-approval, unshare-approval, share-assistant-settings, unshare-assistant-settings, share-team-settings, unshare-team-settings, share-project-settings, unshare-project-settings, share-work-planning, unshare-work-planning, workflow-editor-grants, share-workflow-editor, unshare-workflow-editor, workflow-schedule-grants, share-workflow-schedule, unshare-workflow-schedule, workflow-runner-grants, share-workflow-runner, unshare-workflow-runner, cloud-desktop-grants, share-cloud-desktop, unshare-cloud-desktop, cloud-management-grants, share-cloud-management, unshare-cloud-management, or a share-thread command.');
    } else if (command === 'computer') {
      if ((browserProfile || action === 'profiles') && !await client.healthy('browser-profiles')) throw new Error('请重启到支持浏览器配置的后台版本。');
      if (action === 'profiles') result = await request('/v1/computer/profiles');
      else if(action==='ownership-preview'&&rest.length===1)result=await request('/v1/computer/ownership/preview','POST',{session:rest[0]});
      else if(action==='ownership-apply'&&rest.length===1)result=await request('/v1/computer/ownership/apply','POST',await json(rest[0]));
      else {
        if (!['status','takeover','return'].includes(action)) throw new Error('Use computer profiles, status, takeover, return, ownership-preview or ownership-apply.');
        const query = browserProfile ? '?profile=' + encodeURIComponent(browserProfile) : '';
        result = action === 'status' ? await request('/v1/computer' + query) : await request('/v1/computer/' + action + query, 'POST', {});
      }
    } else {
      if (action === 'open' || action === 'chart'||action==='page') {
        if (action === 'chart' && !await client.healthy('chart-preview')) throw new Error('请重启到支持图表预览的后台版本。');
        if(action==='page'&&!await client.healthy('page-preview'))throw new Error('请重启到支持页面预览的后台版本。');
        const index = Number(rest[1]);
        if (!Number.isSafeInteger(index) || index < 1) throw new Error('Provide the artifact number from files (starting at 1).');
        result = await request('/v1/tasks/'+segment(rest[0])+'/artifacts/'+(index-1)+'/'+action,'POST',{});
      } else result = await request('/v1/tasks/'+segment(id)+'/artifacts');
    }
    console.log(JSON.stringify(result,null,2));
  } else if (command === "discover") {
    if (!config.discovery) console.log("本机环境发现已关闭（discovery: false）。");
    else {
      const { LocalDiscovery } = await import("./discovery.js");
      // Prefer the running daemon so its in-memory cache is refreshed too.
      const view = await client.healthy() ? await request<Awaited<ReturnType<InstanceType<typeof LocalDiscovery>["view"]>>>(args.values.refresh ? "/v1/environment/refresh" : "/v1/environment", args.values.refresh ? "POST" : "GET", args.values.refresh ? {} : undefined)
        : await new LocalDiscovery(config.dataDir).view(args.values.refresh);
      console.log(`已发现 ${view.agents} 份 Agent/共享配置、${view.skills} 个 Skills、${view.plugins} 条插件/MCP 记录。\n本机概况：${view.overview}\nSkills 目录：${view.catalogue}\n用户记忆：${view.memory ?? "暂不可用"}（${view.memoryFacts ?? 0} 条来源线索）`);
      for (const notice of view.notices) console.log(notice);
    }
  } else if (command === "demo") {
    const { runDemo } = await import("./demo.js");
    await runDemo(resolve(config.dataDir, "demos", randomUUID()));
  } else if (command === "status") {
    console.log(JSON.stringify(await request(id ? `/v1/tasks/${id}` : "/v1/tasks"), null, 2));
  } else if (command === "run") {
    if (!await client.healthy()) throw new Error("后台未就绪或版本不匹配，请先用 npm run chat 启动/连接当前版本的后台。");
    const assistant = selectedAssistant(), collaborators = selectedCollaborators();
    if (assistant && !await client.healthy('named-assistants')) throw new Error('后台尚不支持命名助手；角色请求不会降级为普通任务。');
    if (collaborators && !await client.healthy('assistant-collaboration')) throw new Error('请重启到支持助手协作的后台版本。');
    if(directoryScope&&!await client.healthy('assistant-directory'))throw new Error('请重启到支持助手目录范围的后台版本。');
    if (browserProfile && !await client.healthy('browser-profiles')) throw new Error('请重启到支持浏览器配置的后台版本。');
    if (thinkingLevel && !await client.healthy('thinking-levels')) throw new Error('请重启到支持推理级别选择的后台版本。');
    const objective = [id, ...rest].filter(Boolean).join(" ");
    const acceptance = args.values.acceptance ? JSON.parse(await readFile(args.values.acceptance, "utf8")) : undefined;
    const skills = args.values.skills === undefined ? undefined : args.values.skills.split(',').filter(Boolean).map(ref => { const [name,version] = ref.split('@'); return {name,...(version ? {version} : {})}; });
    const task = await request<TaskMeta>("/v1/tasks", "POST", { objective, workspace: args.values.workspace ? resolve(args.values.workspace) : assistant || collaborators || directoryScope ? process.cwd() : undefined, acceptance, confirmed: args.values.yes,skills,
      ...(assistant ? { assistant } : {}), ...(collaborators ? { collaborators } : {}),...(directoryScope?{assistantDirectory:directoryScope}:{}), ...(browserProfile ? { browserProfile } : {}), ...(thinkingLevel ? { thinkingLevel } : {}) });
    console.log(`Task: ${task.id}\nWorkspace: ${task.workspace}`);
    if (task.assistant) console.log(assistantText(task));
    if (task.preparation) console.log(`先整理目标和预算；进入聊天 /attach ${task.id} 后确认。已有明确授权可使用 run --yes。`);
    if (!args.values.detach) {
      let previous = "";
      for (;;) {
        const status = await request<TaskStatus>(`/v1/tasks/${task.id}`);
        if (status.status !== previous) console.log(`Status: ${status.status}`);
        previous = status.status;
        if (!["running", "pending", "verifying"].includes(status.status)) {
          if (status.status === 'waiting_assistant') {
            console.log(`同事正在等待答复。进入 npm run chat 后使用 /attach ${task.id} 查看原问题。`);
            break;
          }
          if (["clarifying", "awaiting_confirmation"].includes(status.status)) {
            console.log(`${briefText(status)}\n进入 npm run chat，/attach ${task.id} 后补充信息或确认。`);
            break;
          }
          console.log(`${verificationText(status)}\n${usageText(status)}`);
          const answer = [...status.messages].reverse().find(m => m.role === "assistant");
          console.log(status.status === "completed" ? status.goal?.candidate?.summary : status.goal?.question ?? status.goal?.reason ?? answer?.content?.filter(b => b.type === "text").map(b => b.text).join("\n") ?? JSON.stringify(status.submission));
          if (status.status !== "completed") process.exitCode = 1;
          break;
        }
        await setTimeout(1000);
      }
    }
  } else if (["pause", "resume", "cancel"].includes(command)) {
    if (!id) throw new Error("Provide a task ID");
    await request(`/v1/tasks/${id}/${command}`, "POST", {});
    console.log(`${command}: ${id}`);
  } else if (command === "follow-up") {
    if (!id) throw new Error("Provide a task ID and a message");
    await request(`/v1/tasks/${id}/messages`, "POST", { message: rest.join(" "), requestId: randomUUID() });
    console.log(`Follow-up admitted: ${id}`);
  } else { throw new Error(`Unknown command: ${command}`); }
} catch (error) {
  console.error(errorText(error));
  process.exitCode = 1;
}
