# Workflow Routines Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline; continue the authorized core capability work.

**Goal:** 让已保存的团队流程由现有日程、Run now 和事件进入原群组步骤执行。

**Architecture:** 规则与发生项保存明确流程引用，原宿主首次受理读取固定定义并传入 RoomWorkAdmission.workflow。跨存储读取不放在规则事务中；原回执和受理事务不改变。

**Tech Stack:** TypeScript、Pi durable 1.4.0、现有 node:test/tsx；无新依赖。

**Spec:** [流程规则契约](../specs/2026-11-28-workflow-routines-design.md)

## Global Constraints

- 沿原 Pi 定时、群组执行、预算和逐次审批；不新建调度器或数据库。
- 旧 true 聊天 schema 不增加工作流权限；跨项目声明全部原成员 scope。
- 定义编辑不改变已受理的原 turn；原规则请求回执先于新目标检查。
- 仅推送 skygazer42/kada 功能分支，不提上游 PR；只做必要验证。

## Review Focus

- 规则事务不能等群组事务，否则与最终 requireAdmission 形成锁反转。
- 创建/更新/恢复的稳定回执在定义变更后仍可重放。
- 改变首步、群组修订或跨项目成员不能悄悄替换受理目标。
- 缺少新聊天能力标记时工具 schema 和后台 originChat 均拒绝扩权。
- 定义变更与恢复不能重新执行已有原 turn；历史保留原流程修订。

### Task 1: 接通原流程规则

**Files:** `src/routines.ts`、`src/runtime.ts`、`src/chat-routines.ts`、`test/workflow-routines.test.ts`、`test/fixtures/room-routine-worker.ts`。

**Interfaces:** 新 RoutineWorkflowTarget 为 `{id:string;revision:number;scope?:AssistantCollaboratorRef[]}`；LocalRoutineOptions.validateWorkflow 在规则事务外校验，runtime 在首次受理时读取 TeamWorkflows 并传给原 sendRoomMessage。旧参数省略保持原语义。

- [x] 写聚焦流程验收，运行 `npx tsx --test --test-concurrency=1 test/workflow-routines.test.ts`，观察旧 schema 或未传 workflow 造成的失败。
- [x] 为定义归一化、发生项/历史、回执优先验证及 runtime 原受理链路增加引用；聊天版本化开放参数，保留完整 scope。
- [x] 运行上述聚焦文件，预期全部通过；必要时只针对失败行为修正。
- [x] 运行 `npm run typecheck`、相关群组/流程/聊天规则回归、`npm run build`、`npm run check:commit`，预期零失败；原地同步 Note 和能力表并运行三项 Note 校验。
- [x] 一次独立只读源码复核，按实际风险处理阻断问题，完成提交前复核；随后按既有授权提交并快进同步主目录和 Fork。

## Evidence

四项新验收及受影响的聊天例行、原群组、保存流程和路由回归共 19 项通过，未跳过；包含三个实际 SIGKILL 场景。聊天定时条件分支、Run now、事件去重、前步结果和真实文件写入均由原 Pi 执行。定义编辑时保留已受理版本、新触发拒绝旧引用，稳定创建/更新回执仍重放；跨项目 scope、旧 schema 和后台 originChat 均有关键拒绝验证。聊天编辑的未选择/清除字段沿严格 JSON 保存，避免原 room 规则编辑写入 undefined。

TypeScript、构建、提交扫描、19 篇 Note 的三项校验通过。没有全量测试、真实模型质量或真实账号效果验收。源码复核使用独立只读源码包；结构化 autoreview helper 因本机缺 TruffleHog 未执行，不宣称其门禁通过。

独立源码包复核返回 NO_BLOCKERS，没有执行工具或测试。未覆盖底层队列、完整审批与预算实现，不能用它证明全部并发条件；本轮实际相关回归已全部通过，底层机制沿既有实现。
