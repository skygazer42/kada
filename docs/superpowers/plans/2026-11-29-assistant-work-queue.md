# Assistant work queue implementation plan

> 内联执行，复用原工作受理/Goal/outbox 与 supervisor，不重复不可用评审配置。

**Goal:** 同一助手繁忙时可显式排后续工作，查看、取消、顺序准备并逐项确认交付。
**Spec:** [队列与源码](../specs/2026-11-29-assistant-work-queue-design.md)
**Files:** src/task-threads.ts（工具、最少业务记录与阻塞通知）、src/runtime.ts（原受理/恢复/完成衔接）、src/chat.ts（真实队列阻塞回传）、test/assistant-work-queue.test.ts；已有 Note/矩阵和实验记录。

- [x] 实际 queue schema 拒绝 RED；忙碌排队/取消/FIFO、丢回执/暂停恢复、阻塞/明确重试通过；新增跨项目失去目录先 RED 后修复。
- [x] 原续项受理共用，native entry 顺序/原文档回执和管理工具、完成/恢复边界激活，原确认和动作权限保留。
- [x] 初始含核心 36/36，目标目录边界修正后最终 4/4 核心与构建通过；只重跑受影响核心，未重复全量。
- [x] 原 Note/矩阵及真实验收同步；最终 4 核心、构建、20 篇 Note、差异和 846 个提交候选通过，随实现提交推送 Fork，不提 PR。

复核重点：业务核验前不能放入模型 inbox；不能绕过队首或丢掉暂停；受理回执不能随实时状态改变；旧完成报告不能被后续启动错误改成失败；自动阻塞通知不能重试队列。
