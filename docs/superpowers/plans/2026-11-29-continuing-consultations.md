# Continuing consultations plan

> 复用 superpowers:executing-plans 内联实施，不重复不可用评审配置。

**Goal:** 用原咨询线程的上下文持续问同一助手，每问题有原预算/回执/真实建议回传。
**Spec:** [持续咨询与源码](../specs/2026-11-29-continuing-consultations-design.md)
**Architecture:** 新可复用模式；原 submit 和 entry 参数摘要、现有 chatBudget；ThreadReports 逐 input 结果/确认。无新内核/队列/数据库。
**Files:** src/chat-consultations.ts、src/runtime.ts、src/task-threads.ts、src/chat.ts、test/continuing-consultations.test.ts，原 Note/矩阵/记录。

- [x] 原工具 thread_id 缺失 RED；连续历史/预算/回执与范围核心用例。
- [x] 原只读/原 pin 复用、逐问题报告与恢复，旧单次合同保留。
- [x] 核心/必要回归、构建/文档/扫描；随实现明确提交并正常推送 Fork、不提 PR。

保持源主目录另一个会话改动，普通已确认任务的 standing 工作复用另议，不把咨询变成执行。当前目标仍是持续对齐全部参考能力。

验证：3 项核心及含核心的 31 项相关组合通过，无跳过；构建通过。报告表初始化使用 Chord draft 的独立赋值，避免 ??= 返回 plain object 后丢失写入。夹具只以真实 admission/result 观察完成，避免自动报告改变 latest 的竞态。过程与限制见[验收记录](../../experiments/2026-11-29-continuing-consultations.json)。
