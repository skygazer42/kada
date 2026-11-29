# Workflow Graph Editor Implementation Plan

> **For agentic workers:** Continue inline under superpowers:executing-plans and oil-frontend; preserve the user's core-first authorization.

**Goal:** 团队页可创建/编辑真实保存流程，用原节点/分支图核对，再走原执行。

**Spec:** [图形编辑契约](../specs/2026-11-28-workflow-editor-design.md)

**Architecture:** 提取原保存参数 schema 供聊天和页面共用；页面完整定义 API 仍进原 Pi 文档。新 workflow-editor 页面片段负责当前草稿、SVG 图和表单，不创建执行层。

## Global Constraints

- Pi durable 1.4.0、原保存/修订/原回合/预算/动作审批；无新依赖和状态平台。
- 1–8 节点，显式路由/人工节点须原 maxVisits（1–64），变量和 context 沿既有契约。
- scope/Origin 在原真实入口复查，原回执先于新版本校验，旧聊天 schema 不扩大。
- 只在 Fork 功能分支开发，不提上游 PR；只做核心/受影响验证。

## Review Focus

- 表单编辑不能自动切换失效成员、添加旧定义未有的权限或执行。
- 节点重排同时保留路由和字段引用的身份，删除引用不得误指另一节点。
- 过时保存和未知/混合字段明确失败，草稿和稳定请求身份保留。
- 已受理流程的定义编辑、原人工问题和结果不受新保存影响。
- 页面刷新/团队导航不能悄悄丢弃当前编辑，图和保存参数同源。

### Task 1: 接通真实流程编辑

**Files:** `src/team-workflows.ts` 共用 schema；`src/runtime.ts`、`src/assistant-teams-access.ts` 完整读取/原保存；新 `src/team-workflow-editor.ts` 图/表单片段；`src/assistant-teams-page.ts` 接入；聚焦 API 与实际浏览器。

**Interfaces:** `workflowSaveSchema(routing,approvals,contextual)` 供原工具和页面复用；runtime `browserRoomWorkflow(workspace,roomId,workflowId)`/`saveBrowserRoomWorkflow(workspace,roomId,raw)` 保留原事务。页面片段消费原 el/node/perform/request/current/state/roomPath/loadTeam，提供 workflowEditing/renderWorkflowCatalog 及草稿编辑事件。

- [x] 新 API/原执行核心用例先观察正式入口缺失失败。
- [x] 实现共用参数与原保存/读取，再接图与表单及原派活选择。
- [x] 实际浏览器验证图、重排/删除、冲突及执行；运行必要回归、构建/扫描/Note 校验和一次源码包复核。
- 集成沿 worktree 提交、主目录快进、构建并推送 Fork。

## 实际结果

新的 API/原执行场景与原团队页、步骤链、路由和上下文共 15 项通过，无跳过。覆盖原 scope/Origin、正式读取/保存、未知/混合/删除目标/路径拒绝、原回执、成员/团队修订，以及原人工等待期间定义编辑不改变已受理运行。已有实际强杀恢复继续通过；加入删除目标 API 拒绝后，该核心场景单独重新通过。

真实 Chromium 在合成本地 daemon 创建三节点流程并以 JSON 输入执行，实际到达原条件/人工复核及结果文件；图节点选择、明确去向、重排后原字段引用与回移、删除失效引用、取消不写入、并发修订冲突保留草稿及刷新保留均观察通过。390px 视口与 scrollWidth 同为 390；图和表单桌面/窄屏截图已查看。记录见[图形验收](../../experiments/2026-11-28-workflow-editor.json)。

类型/构建、提交扫描和 19 篇 Note 三项校验通过。独立只读源码包复核返回 NO_BLOCKERS，未运行工具/测试，也未核验所有底层 Pi/上下文实现；不称全仓审查。结构化 autoreview helper 的 TruffleHog 当前 PATH 不可用，未宣称其门禁通过。没有全量或真实账号/模型质量验收；自由空间绘图/缩放平移继续保留差距。
