# Source thread confirmation implementation plan

> 用 superpowers:executing-plans 在现有隔离 worktree 内联实施，最后集中只读复核。

**Goal:** 用户在原聊天查看独立助手当前方案并显式确认，沿原任务/预算/回传完成工作。

**Architecture:** owner 原服务增加直属方案投影和范围限定确认；原 confirm 提取私有实现供两入口复用；ChatSession /plans 保存已展示 revision/digest，/confirm ID 只发送它；原 presentation 共用完整 brief。

**Tech Stack:** TypeScript、Pi 1.4.0、既有 HTTP/ChatSession、node:test/tsx，无依赖新增。

**Spec:** [方案接回合同及固定代码](../specs/2026-11-29-source-thread-confirmation-design.md)

## Global Constraints

本机 owner 显式命令，不新增模型确认工具，不扩大应用权限。原 revision/digest/预算/用量/验证/outbox 保留。Fork codex/assistant-plan、skygazer42、无 PR；主 E:/kada 有另一个开发的 tracked 改动，保持它不动，使用隔离 worktree 直接推送。只核心及必要回归。

## Review Focus

显示版本与实际确认必须一致；普通文字与模型/报告不能代替 host 命令；原来源/目标和鉴权不越界；重复确认不重置预算或效果；原当前会话确认、问题和报告不回归。

### Task 1: 查看原助手方案并显式确认

**Files:** src/runtime.ts、src/server.ts、src/chat.ts、src/client.ts、src/presentation.ts、test/source-thread-confirmation.test.ts，原 Note/矩阵/记录。

- [x] 实际 HTTP/终端缺失入口 RED，显示/确认/交付、丢响应/改版/范围用例。
- [x] 原状态投影与确认实现、命令显示记录、完整方案展示。
- [x] 核心/必要回归、构建/Note/扫描、集中复核与实际记录。
- Git 收尾：明确文件提交，正常快进推送 origin/codex/assistant-plan 并核对远端；不改主目录开发，不提 PR。

35 项核心及相关组合通过，无跳过，构建通过；原确认重试停核验已实际 RED→GREEN。集中 reviewer 与一次补发均未收到正文，未读代码；结构化 autoreview 缺 TruffleHog 未启动，作者核对实际受理与执行路径。边界见[实际记录](../../experiments/2026-11-29-source-thread-confirmation.json)，Git 完成状态以实际 Git 与本机 ledger 为准。
