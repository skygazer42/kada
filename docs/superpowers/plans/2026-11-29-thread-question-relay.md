# Thread question relay implementation plan

> 使用 superpowers:executing-plans 在现有隔离 worktree 内联实施，最后集中只读复核。

**Goal:** 独立助手/工作准备及执行的信息问题回原聊天，后续 owner 答复恢复原工作，最后仍交付原核验结果。

**Architecture:** 原 start_thread 固定来源能力；ThreadReports 原文档增加当前问题/投递回执和 question 变体；新薄工具复用原 currentQuestion/Goal/followUpTask/native input/outbox；终端复用原轮询，无新队列/数据库/内核。

**Tech Stack:** TypeScript、Pi 1.4.0、原 node:test/tsx，无新依赖。

**Spec:** [问题接回及固定执行源码](../specs/2026-11-29-thread-question-relay-design.md)

## Global Constraints

原来源真实新 owner 输入；旧来源/工作不扩权；准备信息不自动确认，应用逐次审批；不转发凭据/浏览器/应用批准。原预算与 pin 保留。Fork codex/assistant-plan，skygazer42，无 PR，只核心和必要回归。

## Review Focus

当前问题和派活来源必须匹配；原输入不能代答后来问题，自动报告不授权；信息答复不能批准执行；恢复/重复/旧通知不能创建新工作或丢失最终报告；保护请求不能通过普通文字路由泄露。

### Task 1: 原问题回传、答复与最终交付

**Files:** src/task-threads.ts、src/runtime.ts、src/chat.ts、test/thread-questions.test.ts，原 Note/矩阵/实验记录。

- [x] 真实聊天/原问题回传 RED，准备及执行、自动拒绝、文件回传和恢复/范围用例。
- [x] 新源/工作快照和原问题身份、原报告、薄工具及终端，复用原答复。
- [x] 核心/必要回归和构建、记录与 Note、集中复核扫描。
- Git 收尾：明确文件提交、Fork 推送和远端 SHA；主检出无其他 tracked 改动时才 ff-only/构建，否则从隔离 worktree 直接快进推送，保留主检出当前开发内容，无 PR。

7 项新核心与相关组合共 31 项通过，无跳过，构建通过。集中 reviewer 和一次补发均未收到正文，未读代码；作者核对原入口、数据权限及恢复路径。结构化 autoreview 缺 TruffleHog 未启动，限制见[实际记录](../../experiments/2026-11-29-thread-question-relay.json)。Git 完成状态以实际 Git 和本机 ledger 为准。
