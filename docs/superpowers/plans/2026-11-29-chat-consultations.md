# Chat consultations implementation plan

> 使用 superpowers:executing-plans 在当前隔离 worktree 内联实施，最后集中只读复核。

**Goal:** 普通聊天向指定助手咨询，在原聊天接回有真实状态的只读建议。

**Architecture:** 原 create 内部 consultation 模式固定角色/预算并配置原只读 Pi 会话；chat 薄工具派生稳定线程 ID；原 ThreadReports 增加咨询结果变体，沿原受理/恢复/回传。

**Tech Stack:** TypeScript、Pi 1.4.0、原 node:test/tsx，无新依赖。

**Spec:** [咨询合同与固定源码](../specs/2026-11-29-chat-consultations-design.md)

## Global Constraints

同项目真实 owner 输入；只原 read 交集和当前预算，旧 source 不扩权。无新 Goal/运行时/调度器/数据库。Fork codex/assistant-plan、skygazer42、无 PR；只核心和必要回归。

## Review Focus

咨询不能沿普通 chat 扩展获得动作；恢复/角色修改不能扩大 scope；自动报告不能发新咨询；同请求回执优先、错误与额度不足不能成功；源待答不能被覆盖。

### Task 1: 普通聊天咨询与原结果回传

**Files:** 新 src/chat-consultations.ts、test/chat-consultations.test.ts；修改 src/runtime.ts、src/task-threads.ts、src/conversation.ts、src/chat.ts，原 Note/矩阵/实验记录。

**Interfaces:** TaskMeta.chatConsultations/consultation；原 create consultation 内部参数；consultAssistant/consultationResult；ThreadReport.kind=consultation；原 configureStage/恢复/预算/queueThreadReport 走只读模式。

- [x] 从真实聊天入口调用缺失工具 RED，材料读取/拒绝动作/报告及重启/范围用例。
- [x] 原线程创建和只读配置，源能力/角色交集、原报告真实状态及终端展示。
- [x] 核心/必要回归、构建、固定来源/Note/记录，集中复核扫描。
- Git 收尾：明确文件提交并 ff-only 同步 Fork，核对远端，无 PR；完成状态以 Git 与本机 ledger 为准。

9 项核心、37 项相关回归及构建通过；新预算/恢复失败先观察再修复。集中 reviewer 因服务和正文传递故障未读代码，结构化 autoreview 因缺 TruffleHog 未启动；作者完成原路径复核，不声称独立评审通过。时限夹具只调整已完成原线程的截止，区分迟完成和迟收集；本次无真实模型、账号或新咨询专用 SIGKILL，范围见[实际记录](../../experiments/2026-11-29-chat-consultations.json)。
