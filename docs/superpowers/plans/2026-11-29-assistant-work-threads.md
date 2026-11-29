# Assistant work threads implementation plan

> 使用 superpowers:executing-plans 在现有隔离 worktree 内联实施，最后集中只读复核。

**Goal:** 普通聊天选择保存的助手完成独立工作，保留原准备、用户确认、预算和核验回传。

**Architecture:** 原 start_thread 增加按新 source 能力开出的 assistant/budget；LocalRuntime.create 在原受理和回执路径固定目标角色配置；原任务确认、执行、ThreadReports 和终端复用，无新运行时。

**Tech Stack:** TypeScript、Pi 1.4.0、原 node:test/tsx，无新依赖。

**Spec:** [工作线程合同与固定执行源码](../specs/2026-11-29-assistant-work-threads-design.md)

## Global Constraints

同项目真实 owner 请求，旧 source 不扩权，确认前不执行、应用逐次审批，保留普通旧线程哈希/行为。Fork codex/assistant-plan，skygazer42，无 PR；用户授权核心对齐，不重复询问常规实现选择；只核心和必要回归。

## Review Focus

新 target 不能被源模型/角色设置覆盖；旧调用的继承与回执不变；角色编辑/重启不能改变已受理 pin；自动报告不能派工；准备前不能执行，原报告不能把未核验结果当成功。

### Task 1: 聊天指定助手工作与原回传

**Files:** src/task-threads.ts、src/runtime.ts、test/assistant-threads.test.ts；原 Note/矩阵/实验记录。

**Interfaces:** TaskMeta.chatAssistantThreads；原 threadTools 的能力参数、startThread 请求 assistant/budget 与公开结果；create 显式助手不继承来源模型/推理。

- [x] 真实 start_thread 的新参数 RED；目标不同模型、原确认、实际文件/回传、恢复/回执与范围用例。
- [x] 原工具 schema 与受理边界、原角色 pin 和预算，保留旧路径。
- [x] 核心和必要回归、构建、Note 与记录、集中复核及扫描。
- Git 收尾：明确文件提交，主分支 ff-only、构建并推送 Fork，核对远端；保留主目录另一项未跟踪原型，无 PR。

3 项核心与相关组合共 29 项通过，无跳过，构建通过。集中 reviewer 与一次补发均未收到正文，未读代码；作者完成实际入口与执行路径复核。结构化 autoreview 缺 TruffleHog 未启动；验收边界见[记录](../../experiments/2026-11-29-assistant-work-threads.json)。Git 完成状态以实际 Git 与本机 ledger 为准。
