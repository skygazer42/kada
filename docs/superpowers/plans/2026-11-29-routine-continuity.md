# Routine report continuity implementation plan

> 使用 superpowers:executing-plans，在原隔离 worktree 内联实施。

**Goal:** 明确开启的例行任务带入同目标最新已完成报告，原助手/团队沿当前输入和预算继续交付。

**Architecture:** 原规则增量布尔字段，原历史/实际结果选择 2000 字符脱敏摘录；Pi timer memo 固定每次选择。独立 TaskMeta 与原 Turn 保存同一数据，原 workflow context 可读取 previous；原工具/页面共用 LocalRoutines。

**Spec:** [连续报告契约与源码](../specs/2026-11-29-routine-continuity-design.md)

## Global Constraints

Pi 1.4.0、无新依赖/摘要模型/调度器；历史默认关闭，旧 source 不扩权；同目标范围、脱敏/2000 字符、原预算与逐次审批；仅 Fork 功能分支，不提 PR；关键及必要回归。

## Review Focus

改目标不能泄露旧报告；恢复不能选到后来报告；失败/未完成不能成为连续上下文；本次 input/event 不得被替换；关闭和源能力不能影响已固定运行或扩大旧会话。

### Task 1: 原例行报告连续执行

**Files:** `src/routines.ts`、`src/runtime.ts`、`src/assistant-rooms.ts`、`src/workflow-context.ts`、`src/chat-routines.ts`、`src/team-routines.ts`、`src/team-routines-page.ts`、`src/team-workflows.ts`；新 `test/routine-continuity.test.ts`，原 Note/能力表/证据。

**Interfaces:** RoutinePreviousRun 保存原 occurrence 与实际完成摘要；LocalRoutineOptions.previousRun 在事务外选择，timer.memo 按发生项固定；原 TaskMeta/Turn/Delivery 接 prior；原 workflowValue 增加 previous 数据根；新 source 标记与原 validateReportTo 校验 continuity。

- [x] 原聊天/例行/文件场景先观察 continuity 参数或实际 prior 缺失。
- [x] 原规则及 timer 固定、同目标结果选择/脱敏、原助手与团队流转、旧来源校验。
- [x] 聊天和团队页面配置、原输入/人工/重启与实际文件；核心及必要例行回归、构建。
- [x] 原 Note/源码引用/实验记录、作者集中复核、构建与扫描；独立复核受网关影响未完成，结构化评审缺少 TruffleHog，均有明确记录。
- [x] 作为本功能提交同步到 Fork 的 `codex/assistant-plan`，不创建上游 PR。
