# 原聊天成员逐次审批 Implementation Plan

> 使用 superpowers:executing-plans，沿已有隔离 worktree 实施。

**Goal:** 用户留在派活的原聊天，核对确切成员动作并决定一次，原工具继续交付。

**Architecture:** 原 reportTo/ThreadReports 传输独立动作通知；原 ApprovalDoc 确认通知。Owner API 以复合 ID 定位原动作、核对来源后复用原决定与执行器。终端沿现有展示摘要门槛，不新增审批模型工具。

**Tech Stack:** TypeScript、Pi 1.4.0、现有本机 HTTP 与终端，无新依赖。

**Spec:** [原聊天动作审批](../specs/2026-11-29-chat-team-action-approvals-design.md)

## Global Constraints

新聊天/原派活 opt-in，旧 schema 不扩权；逐次审批、原预算/应用 pin/不确定恢复不变；仅 Fork 功能分支，不提上游 PR；只做关键和受影响检查。

## Review Focus

复合动作 ID 不能在其他来源聊天使用；通知不能批准；相同决定回执在原成员继续后仍有效；已决定/取消的排队通知不得重放；来源参数必须来自原当前动作并保留脱敏。

### Task 1: 原聊天成员动作闭环

**Files:** `src/approvals.ts`、`src/assistant-rooms.ts`、`src/task-threads.ts`、`src/runtime.ts`、`src/server.ts`、`src/chat.ts`；新增 `test/chat-team-action-approvals.test.ts`，同步原 Note/能力表及实验记录。

**Interfaces:** 复用原 `approvalViews`/`decideApproval`；原 room 报告新增动作 notice，确认按问题/动作/最终结果区分；本机 approvals GET/POST 保留原数字 ID，追加原来源复合 ID。

- [x] 先写原 Pi/合成 MCP 与实际 Owner HTTP/ChatSession 场景，观察原聊天审批通知/入口缺失失败。
- [x] 接原来源标记、独立通知/确认及发送前当前性；GET 展示实时参数，POST 在原宿主队列检查来源再沿原决定。
- [x] 原终端显示动作通知并复用 `/approvals` 与已展示 digest；验证批准/拒绝、重启、不同来源/旧能力、过期通知与原单次效果。
- [x] 跑必要审批/报告/聊天回归、构建、提交扫描及 Note 校验；完成作者源码复核和提交准备，沿原功能分支同步 Fork。独立复核因服务 503 未取得结果，保留该限制。

## 已观察结果

三项新核心和受影响原审批/成员/问答/报告共 29 项通过，无跳过；后续只增加通知投影断言，三项新核心再次通过。构建通过。连续两次合成动作分别等待本机 owner，原来源 HTTP 和终端命令产生原字节及真实文件，拒绝没有效果。新来源恢复采用实际 server close/reopen，不借原共享路径强杀声称新专用验收。[执行记录](../../experiments/2026-11-29-chat-team-action-approvals.json)

独立源码复核两次在运行前因配置上游 503 失败，未取得结果；作者按相同范围另做源码检查。结构化 autoreview 因缺少 TruffleHog 未调用引擎，不记为通过；不为审查工具故障扩展本功能。

原 Note 树、格式与归档封印校验通过，759 个提交候选扫描未发现凭据、私有/生成路径或冲突标记。源码提交与实际推送结果留在 Git，不提前声明整个能力对齐目标完成。
