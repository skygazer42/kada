# Workflow Approval Nodes Implementation Plan

> **For agentic workers:** Continue inline under superpowers:executing-plans; preserve the authorized core capability work.

**Goal:** 独立人工节点沿原 Pi 群组流程等待 owner 决策，并恢复原分支。

**Architecture:** WorkflowStep 增加人工联合类型，原 Deliver 增加 approval phase。原 RoomState 保存必要等待与决策，现有 Owner/聊天/CLI 入口提交带摘要的原决定；不另造执行和审批平台。

**Spec:** [人工节点契约](../specs/2026-11-28-workflow-approvals-design.md)

## Global Constraints

- Pi durable 1.4.0 原阶段/恢复；无新依赖、调度器、数据库或模型调用。
- 不放宽逐次动作批准、项目 scope、原 owner 输入和总执行预算。
- 原 true/routes schema 不扩权；全部逻辑和定义的旧运行保持原语义。
- 只同步 skygazer42/kada Fork，不提上游 PR；核心和必要回归验证。

## Review Focus

- 首步或连续人工节点不调用占位成员，原群组队列不能越过等待。
- 重访同一步创建新身份，重复旧决定不能回答新等待。
- 超时/中断不能重新公开上一步输出或报告假成功。
- 人工决定与实际工具批准独立，自动报告及 paired 来源不能决定。
- 已受理定义编辑/重启/强杀保留原步骤和决定，晚到决定拒绝。

### Task 1: 完整人工节点链路

**Files:** `src/team-workflows.ts` 定义/工具；`src/assistant-rooms.ts` 原执行/等待；`src/runtime.ts`/`src/routines.ts` 原来源/状态/规则；`src/server.ts` 与 `src/cli.ts` Owner 入口；`src/notifications.ts` 既有收件箱；`test/workflow-approvals.test.ts` 与原恢复 worker。

**Interfaces:** `WorkflowApprovalStep` 与 `isWorkflowApproval`/`workflowEntryMember`；`roomWorkflowApprovals(root,context)` 查询；`decideRoomWorkflow(root,turnId,id,decision,digest,notes,enabled,context)` 保存原决定；runtime `roomWorkflowApprovals`/`decideRoomWorkflow` 沿原 changes 队列。

- [x] 写少量真实 Pi 流程验收并先观察缺少人工 schema/查询/执行的失败。
- [x] 实现联合步骤、版本工具、原 Deliver approval 阶段与 owner 决策；更新所有首步/步骤成员调用者和规则边界。
- [x] 跑聚焦人工流程，预期原结果和效果各一次、等待时零新模型调用；原地记录范围/结果。
- [x] 运行类型、构建、提交扫描、受影响流程/群组/例行回归和 Note 校验，预期无失败；一次独立只读源码复核。
- 集成沿既有授权：功能提交、快进同步主目录、构建并推送 Fork，不提上游 PR。

## 源码复核处理

独立只读源码包复核提出单成员保存与未来工具离线两项实际问题，均先观察失败再修正。当前新 schema 的单成员流程可保存/执行；人工等待保留 pin，未选分支工具离线不阻止手动或例行人工首步，选择缺失应用绑定后明确失败且不调用成员。

关于“取消例行规则应撤销等待”的意见按原产品契约保留当前行为：规则取消只影响未来发生项，已受理流程仍可由 owner 决策；原群组停止才中止本次工作。原 API 验收显式覆盖该语义，并验证取消后不能启动新发生项。没有把该决定当作新的动作许可。

另有作者复核发现的最终结果问题先 RED 后 GREEN：后续成员失败不能继承前面的 owner 决定作为成功答复，只有终点提供最终 answerEntryId。结构化 autoreview helper 因本机缺 TruffleHog 未执行；源码包复核不执行工具或测试，不代替真实运行证明。没有全量或真实账号验收。

## 实际验证

五项人工流程及原流程/路由/例行/成员/MCP 按需加载共 23 项通过，无跳过；单独原成员浏览器/paired 权限回归 1 项通过。核心覆盖人工首步零成员请求、正反分支与重新决策、连续人工节点和访问到限、单成员保存/执行、定义编辑/恢复、真实 SIGKILL 原等待、原文件效果一次、自动报告拒绝授权、独立应用写入审批、总时长耗尽、Owner HTTP 身份/Origin/参数、原队列、防重叠、成员移除、旧 schema/来源，以及后续成员实际失败的如实结果。

离线浏览器的真实 ComputerBridge 合成驱动连接在重启前关闭；人工首步在手动和例行入口都能等待，拒绝不调用成员。故意选择缺失应用绑定的分支产生明确 failed/task_faulted 且无成员模型调用，该错误日志是预期验证结果。没有使用真实浏览器账号或外部应用账号。

TypeScript 构建、提交扫描、19 篇 Note 的三项校验通过；构建后的 CLI help 显示原 ID/摘要决策命令。新收件箱由主流程实际查询 notifications() 验证，未把不存在的单独通知测试文件算作已执行。未重新运行全量，也未做独立节点分钟级超时或真实模型质量验收；本轮实际停止验证使用原总时长边界。
