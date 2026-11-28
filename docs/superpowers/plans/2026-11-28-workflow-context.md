# Workflow Context Implementation Plan

> **For agentic workers:** Continue inline with superpowers:executing-plans under the existing core capability authorization.

**Goal:** 将原输入、指定原步骤的完整输出用于变量传递和 JSON 条件。

**Spec:** [上下文契约](../specs/2026-11-28-workflow-context-design.md)

**Architecture:** 新 `workflow-context.ts` 只负责有界 JSON 输入/路径与纯文本模板；原 Deliver 从 RoomMessage 读取最新实际结果，保存原分支及错误。没有第二套运行状态或执行器。

## Global Constraints

- Pi durable 1.4.0、既有原回合/步骤/审批/预算/规则恢复；无新依赖或调度器。
- context 显式保存在定义内，旧 schema 和字面模板保持原语义。
- 完整结果读取原条目，截断预览不能参加判断；0/false 不作空值。
- 仅同步 Fork codex/assistant-plan，不提上游 PR；不扩跑全量。

## Review Focus

- JSON/模板错误不得选择 false 分支、复用前一步答复或重复已有效果。
- 同一步新访问覆盖上下文中的旧值，但不改变旧回执或别的运行。
- 插值只执行一次，路径不访问继承属性、环境或其他会话。
- 人工提示与摘要固定已渲染值，恢复/定义编辑不能改动原待答。
- 定时/Run now/事件与直接运行都固定原对象；旧会话不能借新定义扩权。

### Task 1: 接通上下文数据

**Files:** 新 `src/workflow-context.ts`；修改 `src/team-workflows.ts`、`src/assistant-rooms.ts`、`src/runtime.ts`、`src/routines.ts`、`src/chat-routines.ts`；验证 `test/workflow-context.test.ts` 和原恢复 worker。

**Interfaces:** WorkflowContext 只含原 input/steps；解析/渲染函数是纯函数。RoomWorkAdmission 增加可选 workflowInput，原 turn 保存明确对象；定义的 context 标记和 when.target 由版本工具控制。

- [x] 写关键原生 Pi 场景，运行 `npx tsx --test --test-concurrency=1 test/workflow-context.test.ts` 并观察旧 schema/字段功能缺失失败。
- [x] 实现输入、路径、模板和回执；原 Deliver 复用原公开来源，明确结束数据错误；接通规则和聊天。
- [x] 聚焦通过后运行必要流程/审批/例行回归、构建、提交扫描和 Note 校验；一次独立源码包复核。
- 集成仍使用原 worktree 功能提交、主目录快进与构建后推送 Fork。

## 实际结果

四项新核心场景和原流程/人工/路由/例行/聊天回归共 28 项通过，无跳过。实际覆盖超过摘要长度的 JSON 字段、0/false/null/缺失、数组和转义键、自有属性及原型隔离、返回后最新结果、两份新输入复用、真实本地文件、完成空输出、错误不选择 false 分支及不假成功、数据错误释放合成浏览器 lease、旧 schema/运行/例行来源与字面模板、定时对象输入及已渲染人工提示的定义编辑/重启。实际 SIGKILL 在例行回执前恢复原对象/流程修订与一份原效果，相关原强杀场景继续通过。

TypeScript 构建、提交扫描、19 篇 Note 的三项校验通过。独立只读源码包复核返回 NO_BLOCKERS；未运行工具/测试，未独立核验遗漏片段、生成 schema 或依赖，不替代运行证据。结构化 autoreview helper 因本机缺 TruffleHog 未执行。未跑全量或真实模型/账号验收。
