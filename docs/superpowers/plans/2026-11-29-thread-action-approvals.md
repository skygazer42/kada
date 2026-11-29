# Thread action approvals implementation plan

> 使用 superpowers:executing-plans 在现有隔离 worktree 内联实施，最后集中只读复核。

**Goal:** 独立助手应用动作通知回原聊天，owner 看当前参数并逐次决定，原执行及核验回传继续。

**Architecture:** 新源/工作快照；原 ThreadReports approval 变体、原 ApprovalDoc.reported 通知确认；来源 /approvals 投影与复合 ID 转发复用原 decideApproval/executor，无新执行器/队列/数据库。

**Tech Stack:** TypeScript、Pi 1.4.0、现有 MCP、HTTP/ChatSession/node:test，无新增依赖。

**Spec:** [逐次审批回传与源码](../specs/2026-11-29-thread-action-approvals-design.md)

## Global Constraints

真实本机 owner 显式决定，不给模型/消息/报告批准工具，不授长期应用权限。原预算/源角色/连接与 uncertain 保留，旧 schema 不扩权。Fork codex/assistant-plan、skygazer42、无 PR；主 E:/kada 另有开发不动，隔离 HEAD 直接正常推送。只核心和必要回归。

## Review Focus

原动作/摘要/来源匹配；模型通知无参数秘密且不能批准；允许/拒绝均回原调用，旧通知/重启/重复决定无重复效果；后续动作须分别展示；原团队审批、保护问题和最终报告不回归。

### Task 1: 独立动作通知、owner 决定与原执行

**Files:** src/task-threads.ts、src/runtime.ts、src/chat.ts、test/thread-action-approvals.test.ts，原 Note/矩阵/实验记录。

- [x] 实际独立 MCP 审批回传/owner 入口 RED，允许/拒绝、重启/范围和过期通知验收。
- [x] 原快照、报告/确认、实时参数投影及复合转发；不改原执行算法。
- [x] 核心及必要回归、构建/笔记/扫描、集中复核和实际记录。
- Git 收尾：明确文件提交、正常快进推送 Fork 并核对远端，不改主目录开发，不提 PR。

4 项核心及原审批/恢复/团队来源/信息问答组合共 26 项通过，无跳过，构建通过。集中 reviewer 和一次补发未收到正文，未读代码；结构化 autoreview 缺 TruffleHog 未启动，作者核对实际范围/报告/原执行路径。边界见[记录](../../experiments/2026-11-29-thread-action-approvals.json)，Git 完成状态以真实 Git 与本机 ledger 为准。
