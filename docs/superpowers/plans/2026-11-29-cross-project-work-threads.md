# Cross-project work threads implementation plan

> 用 superpowers:executing-plans 在现有隔离工作区内联实施。

**Goal:** 普通聊天直接选择另一个登记项目的助手，原目标确认/执行和核验回传，不先创建团队。
**Spec:** [跨目录合同和固定源码](../specs/2026-11-29-cross-project-work-threads-design.md)
**Architecture:** 新 source capability 和原 ThreadOrigin 目录归属；create 在原回执后核对登记，原 Pi/TaskMeta/Questions/ThreadReports/确认流程扩展，不新增运行时。
**Files:** src/runtime.ts、src/task-threads.ts、src/presentation.ts、工作台方案归属显示、test/cross-project-threads.test.ts 和原 Note/矩阵/记录。

- [x] 实际 start_thread workspace 缺失 RED；目录/模型/确认/问答/原产物回传。
- [x] 原受理/恢复/报告范围与归属展示，旧调用不变。
- [x] 关键与必要回归、构建及记录；明确提交推送 Fork、不提 PR。

保留目标目录与原本机 owner 权限，不把执行目录当 OS 沙箱；目标材料准备阶段不回来源；来源项目 UI 权限不自动升级。主 E:/kada 的另一个会话继续其视觉工作，本次只修改隔离工作区。

3 项核心及相关组合 26 项通过，无跳过，构建通过。原生实际目录/模型/文件、确认边界、信息回传和回执恢复已有证据；不重复全量或已不可用的评审配置。验证范围见[记录](../../experiments/2026-11-29-cross-project-work-threads.json)，Git 完成状态以实际 Git 与本机 ledger 为准。
