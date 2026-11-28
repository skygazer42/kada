# 成员浏览器执行 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. 延续当前会话的本机实现方式和用户已经授权的完整能力对齐目标。

**Goal:** 已授权协作成员和本机 owner 群组回合各自使用固定浏览器，并通过原工作完成受保护的人工接管、回交和结果交付。

**Architecture:** 使用 Pi 1.4.0 原生 registry/configure 选择每个 profile 的 ComputerBridge 扩展。原 TaskMeta 成员快照、AssistantPeers 和 RoomState 保存必要归属；执行、等待、答复和恢复沿现有 Pi 任务，不另建调度器或控制权存储。

**Tech Stack:** TypeScript、Node 24+、Pi 1.4.0、现有 MCP SDK、已安装 agent-browser。

**Spec:** [行为、固定源码和完整验收](../specs/2026-11-28-member-browser-execution-design.md)

本项已实现并完成本机验收：已安装 agent-browser 0.38.1/Chromium 的两个合成本地页面通过成员与群组的原工作接管、重启回交、互斥和排队流程。源码 `6e3e699` 的完整 `npm run check` 退出 0，849 项全部通过，无跳过，类型/构建/提交检查通过。已核对 Fork 与本机主目录同为 `4a71aef`，完整参考能力对齐目标继续保留。

群组的 44 项相关组合覆盖四个实际 SIGKILL 场景、原排队消息、成员与配对 seat 隔离、连续问题和 owner CLI/API。主任务等待输入与暂停恢复的最后 28 项组合通过。各组合重叠，完整结果以本次 849 项为准。[真实驱动记录](../../experiments/2026-11-28-member-browser-real.json)

## Global Constraints

- 普通配置默认关闭，实际浏览器验证仅操作合成本地网页，不安装驱动或请求系统权限。
- 角色 browserProfile 不等于权限；实际工具仍取原来源、角色和所选驱动的交集。
- 没有 BrowserPin 的旧任务/群组成员不获得电脑能力。新授权仅在新任务受理或 owner 明确更换群组成员时固定。
- 浏览器密码、验证码和 cookie 不进入普通输入、模型工具结果、群组历史或配置目录。
- profile 变体只注册到原 Pi registry；root、普通 workers 和配对来源不选择它们。
- 保留原回执、Goal/room 总预算、原 target conversation 和原控制权文件，不自动重放不明确的动作。

## Review Focus

- 同一 standing 会话已开始下一项工作时，旧 ToolTask 不能借新 LiveDoc 输入重新取得授权。
- profile 驱动的工具排序或 schema 不同时，工具名字相同也只能进入当前会话选择的执行器。
- 暂停发生在驱动队列等待期间，旧动作不能在排到队首后继续发生。
- 回交答案已落盘、hold 尚未清理时强杀，不能先派发模型或重复发送原答案。
- 群组收到私有接管请求后，配对历史、公开收件箱和后续交棒不得泄露原受保护记录。

## Files and interfaces

- `src/computer.ts`：保留原 forTask 三参数调用；第四个可选 ComputerTaskBinding 提供扩展名、按原工具校验并取得 owner/driver 的 authorize，以及受保护问题的 readSignIn/saveSignIn 绑定。
- `BrowserPin = { profile?: string; session: string; driver: string }` 从 computer.ts 导出；`AssistantCollaboratorPin.browser?: BrowserPin` 保存新授权快照，未来默认仍用原 browserProfile。
- `src/runtime.ts`：在原 pinParticipant/create/updateRoom 路径固定快照；安装所需 profile 变体；保护原 BrowserHold 并提供成员/群组专用 owner 操作。
- `src/assistant-peers.ts`、`assistant-peer-state.ts`、`assistant-peer-inputs.ts`：原工作鉴权、受保护待答、输入回执、单项停止和租约收尾。
- `src/assistant-rooms.ts`：原 speaker/turn/stage 的浏览器范围、私有待答、原 Deliver 等待及后续输入。
- `src/server.ts`、`cli.ts`、`task-view.ts`：同一 owner API 和终端待答入口；配对 API 不增加本机能力。
- 测试沿现有 computer、assistant-peer、assistant-room 夹具扩展，新增 `test/assistant-browser-execution.test.ts` 与 `test/assistant-room-browser.test.ts`；不为每个辅助函数创建文件。

### Task 1: 新授权快照和原生扩展执行边界

**Files:** 修改 computer.ts、assistants.ts、runtime.ts；扩展 computer.test.ts、assistant-browser-profiles.test.ts；创建 assistant-browser-execution.test.ts。

**Interfaces:** 导出 BrowserPin 和 ComputerTaskBinding。ComputerTaskBinding.name 为稳定 profile 扩展名；authorize(api, context) 返回 `{ owner: string; browserDriver: string }`；readSignIn(api, context) 返回既有回执或 undefined；saveSignIn(api, `{ text, browserSignIn, browserDriver }`, context) 保存原问题并返回 ToolExecutionResult。root 不传 binding 时保持现有行为。

- [x] 写失败测试：旧 TaskMeta/群组成员没有 browser pin 时，实际调用计数为 0；新授权成员固定 session/driver，角色改动不影响原 pin；仅改群组标题不授权。
- [x] 写失败测试：同名工具的 alpha/beta 实际进入各自 MCP 执行器；同 profile 的不同 owner 不能共享租约；排队期间取消后调用计数不增加。
- [x] 运行 `npx tsx --test --test-concurrency=1 test/computer.test.ts test/assistant-browser-execution.test.ts`，确认按上述缺失行为失败。
- [x] 实现原 forTask 的可选 binding、实际派发前 authorize 和取消重检；沿原 pinParticipant/create/updateRoom 固定新 BrowserPin。不要在配置保存时启动驱动或在旧 metadata 恢复时补 pin。
- [x] 注册 profile 变体但不加入 root/普通 workers 所选扩展，工具解析沿 Pi registry；使用真正的 ToolSlot.taskId/nestedTools 运行项校验，不能把 ToolSlot 数组误当 TaskId 数组。
- [x] 复用 server.ts 已有的同 session 配置拒绝和 browser-sign-in.test.ts 对应回归；不再建立按配置别名各自持有的第二份实际浏览器租约。
- [x] 同命令验证通过，补跑原 computer-handoff 和 assistant-browser-profiles 回归后提交。

### Task 2: 原协作工作和受保护待答

**Files:** assistant-peers.ts、assistant-peer-state.ts、assistant-peer-inputs.ts、runtime.ts；assistant-browser-execution.test.ts、assistant-peers.test.ts、assistant-peer-lifecycle.test.ts。

**Interfaces:** assistantPeersExtension 的现有 Options 增加固定浏览器目录和原 registry.install 回调。profile 工具的 ComputerTaskBinding 由当前源扩展创建，复用 sourceAssistantWork、assistantWorkAvailability 和 QuestionNotice，不改变该函数的原 Extension 返回值。

- [x] 失败测试：具名成员的观察与动作沿其实际 target conversation；另一成员、普通 worker、未确认阶段、越界嵌套调用和旧原生 ToolTask 不能派发驱动。
- [x] 失败测试：computer_request_sign_in 保存原 work/question，另一成员仍可工作；assistant_answer、guidance 和 owner 普通文本均拒绝代答，原问题仍未答。
- [x] 失败测试：嵌套 executeTool 调用 computer_request_sign_in 被原生 callers 限制拒绝，不创建问题或改变控制权；绑定实现不得丢失 callers=['model']。
- [x] 执行 `npx tsx --test --test-concurrency=1 test/assistant-browser-execution.test.ts test/assistant-peers.test.ts test/assistant-peer-lifecycle.test.ts`，确认预期失败。
- [x] 沿原 work.questions 增加浏览器标记和指纹，复用原 QuestionNotice；普通 answer/guidance 拒绝代答。专用 continue/decline 输入与控制权清理一并由 Task 3 实现，避免先暴露未经 hold 核对的答复入口。
- [x] 在原暂停、取消、返工、改目标、单项停止及预算处理后按原会话释放租约；不得释放另一成员的新租约。验证同命令全部通过并提交。

### Task 3: owner 接管、回交和强杀恢复

**Files:** runtime.ts、server.ts、chat.ts、cli.ts、client.ts、assistant-peer-inputs.ts；新增 assistant-browser-handoff.test.ts 和 member-browser-worker.ts，扩展现有原协作入口/恢复回归。taskView 已直接保存 assistantWork 的安全字段，无需另建投影。

**Interfaces:** 增加 `LocalRuntime.assistantBrowserSignIn(id, workId, questionId, action)`，action 为 takeover/continue/decline。Owner API 使用 `/v1/tasks/:id/assistant-work/:workId/questions/:questionId/browser-sign-in`；终端沿 ChatSession 的原成员工作控制分支提供对应 slash 操作，不增加独立派发入口。BrowserHold 增加可选原工作身份，旧 root hold 仍可读。

- [x] 失败测试：正常终端/API 查看原问题并接管；普通回答拒绝；继续前必须有匹配的 hold、user 模式和原 driver；停止后 409；重复请求不重复输入。
- [x] 失败测试：真实 SIGKILL 分别发生在问题落盘、hold 落盘、答复落盘但未派发，重启后原工作、原问题、文件效果和单条回执保留。
- [x] 运行 `npx tsx --test --test-concurrency=1 test/assistant-browser-handoff.test.ts test/assistant-peer-entry.test.ts test/assistant-peer-recovery.test.ts test/assistant-browser-execution.test.ts`，确认失败再实现。continue、decline 和普通关闭/重开的三个入口测试已在实现前失败，实际 SIGKILL 覆盖问题、hold、答复和答复后离线四个窗口。
- [x] 复用原 computerCommands、原输入任务及控制权文件；先保存答复和待派发事实，再清理匹配 hold，最后沿稳定请求接回。用户控制不能因预算到限或工作结束自动转给 Agent。
- [x] 验证通过并提交；终端输出不得包含驱动命令、环境变量、密码或验证码。

### Task 4: 群组原回合的完整等待与恢复

**Files:** assistant-rooms.ts、runtime.ts、server.ts、cli.ts；创建 assistant-room-browser.test.ts；扩展 assistant-room-recovery-worker.ts、assistant-rooms.test.ts、shared-assistant-rooms.test.ts。

**Interfaces:** 增加 `LocalRuntime.roomBrowserSignIn(id, turnId, questionId, action)`，owner 路由为 `/v1/assistant-rooms/:id/turns/:turnId/questions/:questionId/browser-sign-in`。原 RoomState 私有 turn 保存待答及稳定后续输入；Deliver 增加等待分支，currentStage/settle 读取该阶段当前原输入。

实际 owner 查询为 `/v1/assistant-rooms/:id/browser-requests` 和 `rooms browser-requests`。接管命令为 `rooms sign-in|signed-in|decline-sign-in 群组ID 回合ID 问题ID`，先检查 room-browser capability；共享群组路由不提供这些入口。恢复夹具复用原 computer-server 的可选浏览器效果文件，检查实际驱动调用一次，而非只检查模型文本。

- [x] 失败测试：owner 原 speaker 发起接管后 turn 保持 active、下一消息不提前运行、公开历史没有伪最终答复；回交沿同一 target/stage 完成后才交棒。
- [x] 失败测试：配对发言和其交棒链没有电脑工具；owner 的私有待答和工具原文不进入配对历史或附件接口。
- [x] 失败测试：等待时强杀、移除成员、取消队列、耗尽预算、driver 更换和重复回交都保持原回合与控制权边界。
- [x] 执行 `npx tsx --test --test-concurrency=1 test/assistant-room-browser.test.ts test/assistant-rooms.test.ts test/assistant-room-handoff.test.ts test/shared-assistant-rooms.test.ts`，确认失败后实现。
- [x] 只延伸原 Deliver/RoomState 和原 Pi submission；保护后续输入回执、最终答复来源和公开投递，不能建立替代群组队列。
- [x] 同命令及原 room recovery 场景通过后提交。

### Task 5: 真实驱动与完整交付

**Files:** 扩展现有本地 browser 验收脚本；更新本 Spec、能力矩阵、使用说明和原 named-assistant-scope 决策说明；在 docs/experiments 保存新证据。

- [x] 使用已安装 agent-browser 和两个合成本地页面，验证两成员不同 profile、同 profile 互斥、原成员接管/重启/回交、群组原回合以及停止后页面计数不再增加。清理测试驱动和页面进程。
- [x] 对照 Spec 的每项验收，记录源提交、原生/脚本化模型、实际驱动和未验证范围；没有真实账号或模型收益证据时明确保留缺口。
- [x] 运行类型检查、相关聚焦回归、内容检查和源审查，修复已证实问题后冻结源码，执行一次 `npm run check` 并读到终止退出码。
- [x] 按完整结果把本项改为 implemented，保留真实账号、原生设备、跨主机和模型收益缺口。
- [x] 仅推送 Fork 的 codex/assistant-plan，核对远端和干净主目录同为 `4a71aef`。提交身份 skygazer42，上游 PR 仍由用户另行安排。

## 计划自检

Spec 的新授权/旧数据、执行器/租约、协作待答、owner 操作、群组路径和实际驱动验收分别由 Task 1、1、2、3、4、5 承担。Review Focus 的旧 ToolTask、schema、排队取消、强杀回交和群组隐私分别由 Task 2、1、1、3、4 的失败测试覆盖。计划不把单个 snapshot 或工具字段存在作为完整验收，也不增加通用浏览器路由层。
