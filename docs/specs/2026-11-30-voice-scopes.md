# G10 原私聊与团队语音目标

状态：AY 源码已写入，全部未测试、编译、检查或调用真实语音服务。已有普通通话 API 的前三个参数保持兼容；原生 App 的目标选择 UI 和系统通话能力仍未完成。

## 真实代码参考

固定 Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503`（Apache-2.0）的 `apps/desktop/src/renderer/views/call/call-link.ts`、`host/src/chat/calls/session.rs`、`tools.rs`。其真实实现把 call 固定到原 bot、按原 owner 识别、转写/工具/结束串行处理、重连保留原 lines 和原结果回读。原源码、许可证与差异沿 `third_party/Codync/VOICE-SCOPE-SOURCES.json` / 原 VOICE-SOURCES 清单保留。

Codync 原 tools 中的通话审批等额外能力没有移植：当前 Kada 继续只提供 send_to_bot/bot_status/recent_messages，语音载荷不能决定任务确认、动作、登录、受保护输入、续预算或任意工具。团队目标的当前成员/修订、总预算及原生 RoomState 派工是必要的 Kada Pi 协议适配，不复制 donor runtime/队列/DB，也不声称 donor 具有相同的 Kada 团队工作流。

## 显式起呼目标

`runtime.realtimeVoiceTarget(id)` 只读原 active 本地 chat 或 team：普通返回 kind=chat/id/title；团队返回 roomRevision、准确成员 id/revision/name/workspace 和当前宿主预算建议。它不启用麦克风、不创建模型会话、不修改目标。

原 owner voice-call-link(id) 可以打开本地普通或团队通话页。新 GET `/voice-call/target` 在原 owner ticket 范围内给实际选择信息；团队页要求明确选原成员，展示全部原成员和项目范围，并填写本次通话的总工作预算（cost/duration/可选 token）。确认范围后点击开始才准备 provider session 和麦克风。

`startRealtimeVoice(id,call,binding?,targetInput?)` 追加可选第四参数。旧普通会话调用不传 target 仍为 chat。新团队必须传 `{kind:"room",roomRevision,memberId,memberRevision,budget?,scope?}`，owner 必须明确 budget；跨项目成员必须完整 scope。paired 团队禁止自报 budget/scope，只能使用原宿主已配置范围和上限。current/start/lines/tool/state/end 仍匹配同一原 actor binding。

同一 RealtimeVoiceCalls 原 doc 保存 target、原 Pi usageStart 和冻结 workBudget；不另建语音状态文件或预算账本。owner 目标填写和 native call ID 在重连沿同一值继续；同一 call id 不能换 room/member revision、workspace scope 或 budget。普通会话类型不能重定向到 room。当前团队修订/原成员变化后，新工具/读取拒绝，保留原记录，用户须结束旧通话并重新明确选择。

## 真正派工与结果归属

send_to_bot 只使用原 voiceToolClaim 已提交/选中的新 user transcript line，忽略 provider 复述的 text 作为授权或输入来源。稳定原 request ID 由原 binding/call/tool ID 派生；重试优先查原 Pi input/RoomState turn，已经受理的不因最新状态或预算变化换编号重发。

普通私聊仍调用原 followUpTask；未受理新输入在原待确认/待人/blocked/needs_attention 或受保护问题时停止，不能把语音当批准或续预算。原已受理输入继续原请求，原 Pi 缓存/Goal outbox 仍权威。

团队新输入只在准确原 room/member 修订下进入现有 sendRoomMessage(work)/RoomState，正文仍受原 8000 字符限制，原工具/工作区/动作审批与权限不扩大。该 call 先前团队工作 running/queued/waiting_user 时不再新增派工，须等待或到原主人入口处理。原 owner 可用明确已有工具，paired 仍保持 allowWorkspaceTools=false 的原共享范围。

本次总工作预算固定在起呼，实际可用量是冻结预算减去原 Pi 会话以来的实际用量；每条派工最多拿剩余 cost/token 和原剩余时长、通话到期时长。不会每个音频片段重新授予完整预算，也不会读用户后来的大额度来放大旧 call。宿主同一原聊天预算仍是外层 ceiling；预算已用尽或原 time 到期必须去原 owner 入口。

回读只跟随此 call 的 original tool message -> 原稳定 requestId -> 原 Pi submission/RoomState turn，禁止从当前最新结果猜旧请求成功。普通结果从准确原 input 的 AssistantEntry，团队结果从准确 turn answerEntryId/summary；recent_messages 最多 20 条本 call 原结果。state 的 cursor 只推进实际原结果 entry，其他原任务、团队历史、文件、审批内容和别的设备通话不会混入音频。

## 远程配对边界

配对原私聊路由已把旧 named-only voice gate 扩展到当前明确 sharedThreads[].replies 的准确 taskId；每次操作仍在 withPairedDevice/grant 下，binding 保持原 account/device/pairing/tokenHash/task 域，不能根据“一个 bot ID”读取其他人历史。GET `/remote/api/voice-calls/:taskId/target` 只返回当前原 chat 的 id/title，不开放任意任务派工。

团队远程路由已接 `/remote/api/shared-rooms/:roomId/voice-calls/current`、`/target` 和 `/:callId/(start|lines|tools|state|end)`。每次 target/current/start/lines/tool/state 都重新确认原 shared-rooms gate 内的 `device.sharedThreads[].taskId/replies` 权限、当前 room 和原 member/revision；binding 使用与私聊不同的 domain。target 仅读准确 id/title/roomRevision/成员 id/name/revision，不暴露宿主路径或预算。start body 仅允许 `{target:{kind:"room",roomRevision,memberId,memberRevision}}`，不接预算或 scope。严格 `{lines:[]}` 的 end 可在仅当前有效 identity 下清理同一原呼叫，不泄露记录或恢复麦克风。所有路由仍是未验证源码。

## 本地停止、恢复与边界

停止本地通话只结束当前 engine/mic 和原 call，不开始新呼叫、不切换成员、不取消已受理 Pi 工作，也不自动重试未知工具效果。reconnect 使用原 call/target，只有原已完成转写行会进入原串行队列。浏览器的选择控件在 call 活跃期间禁用，不能把后台当前选择变成新目标。

保留已有 provider minting、原 transcript limits/sessions、原断线 restore 语义。没有部署公网音频代理、安装驱动、引入新供应商或使用历史真实 API key。

## 未验证项

仅保存 `test/voice-scopes.test.ts` 的 pin/reconnect 原用量基线/不同成员拒绝/原 actor、原转写/工具去重/清理场景源码，未执行。原 owner browser/API/paired/team/Pi/预算/审批/断线/重启和原生目标 UI/系统体验均待统一验收。

本批未运行测试、编译、类型/语法/扫描/审查/验证或来源完整性命令；无真实麦克风/设备/浏览器/模型/账号/provider/服务、工程生成/依赖安装、启动/重启/签名/部署。完整 G10 与原 G01–G13 目标继续。
