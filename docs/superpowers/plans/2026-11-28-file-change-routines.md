# File change routines implementation plan

> 使用 superpowers:executing-plans，在已有隔离 worktree 执行。

**Goal:** 项目文件变化实际唤醒原助手或流程并交付结果。

**Architecture:** 薄 `routine-files.ts` 复用原 Workspace.inspectTree 与 Pi 定时。原变化基线/受理回查接文件清单，现有聊天、任务和群组只新增业务参数与原变化上下文。

**Tech Stack:** TypeScript、Node 文件系统、Pi 1.4.0，无新依赖。

**Spec:** [文件观察契约](../specs/2026-11-28-file-change-routines-design.md)

## 范围

原调用方覆盖 Workspace.inspectTree（默认不变）、routines 的定义/采样/回执/暂停恢复、runtime 的任务/群组输入、chat-routines 的新 schema、team-workflows 提示。测试 `file-change-routines.test.ts` 及必要原 HTTP/Workspace/例行回归。

### Task 1: 文件观察与实际执行

- [x] 经实际 Pi 聊天编写核心测试，先观察原 schema 缺少 files 参数失败。
- [x] 实现有界原目录检查、文件清单/差异及原变化受理后基线，保留暂停回查。
- [x] 接新聊天版本和原任务/群组数据，验证实际产物/报告及人工/恢复。
- [x] 运行必要回归、构建/扫描/Note 校验与一次集中只读复核，提交并推送 Fork。

## 实际验证

新三项实际 Pi/本地文件场景与原 Workspace、HTTP 观察、手动、预检恢复、事件聊天与工作流共 36 项通过，无跳过。包含原共享路径强杀。新文件场景验证实际助手文件与报告、字节 baseline/相同/同长修改、失败后重试、配置保留/清除及旧 schema、原流程人工/受理回执丢失后暂停与重启、通知与路径/资源边界。子文件消失被误当作根缺失的问题有先失败后通过的增量检查；修正后三项核心重新通过。

构建和提交扫描通过。结构化 autoreview 缺少 TruffleHog，未进入模型评审；没有全量或新文件强杀专测。目录观察不是操作系统事务快照，没有实时监听和真实模型质量结论。[实际记录](../../experiments/2026-11-28-file-change-routines.json)

集中只读复核提出的流式字节额度、完整目录枚举和重叠范围预算三项已修正。增长文件与重叠 40 MiB 的案例先观察失败，修正后新三项核心及原 Workspace 共四项再次通过，构建与扫描通过。没有重跑已通过且未受这次底层修正影响的完整例行集合。

资源修正的限定只读复核未发现剩余阻断，没有运行测试/服务。最后作者检查发现父目录覆盖会让显式 .git/dataDir 选择在校验前被折叠，已改为先核对每个明确路径，再合并读取范围；增量断言先观察未拒绝，修正后四项文件/Workspace 检查重新通过。该顺序调整由作者复核，不称为独立重审。
