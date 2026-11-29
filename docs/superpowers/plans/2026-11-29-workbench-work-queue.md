# Workbench work queue implementation plan

> 内联执行；沿现有后端和 Oil Frontend 的范围/异步状态规则，只补原队列的直接用户入口。

**Goal:** 工作台直接查看、取消和重试原助手队列，保留原预算、确认及项目权限。
**Spec:** [工作台队列](../specs/2026-11-29-workbench-work-queue-design.md)
**Files:** src/task-threads.ts（安全投影/状态版本）、src/runtime.ts（共用决定与 owner API）、src/server.ts/cli.ts（薄入口与旧后台检查）、src/workbench-access.ts/page.ts（scope 和 UI），test/workbench-queue.test.ts、原旧后台回归；原 Note/矩阵/证据。

- [x] 实际工作台遗漏队列 RED，旧审批后台误复用 RED；scope、取消、来源 Goal、blocked/丢回执/重启及 22 项分页已验。
- [x] 原修改函数供模型/owner 共用，工作台运行时 workspace/stateVersion 复核、缓存先于后续版本检查，原权限不放宽。
- [x] 原卡片、单项忙碌与错误、分页/选择/读取身份、查询失败旧页及 workbench-queue capability。
- [x] 15 项相关组合、构建/脚本、真实 390px 点击/字节与空态通过；20 篇 Note、差异和 850 个提交候选通过，随实现推送 Fork，不提 PR。

重点：本机工作台权限不是全局 owner；cancel 不影响当前/其他工作，retry 不是执行确认；source 无需模型调用代替 UI 用户决定；旧/异步结果不能混任务或页。
