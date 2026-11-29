# Assistant consultation implementation plan

> 使用 superpowers:executing-plans 在当前隔离 worktree 内联实施，最后集中复核。

**Goal:** 在原已确认目标内向指定助手咨询，限制实际工具，沿原工作收回建议。

**Architecture:** assistant_assign 可选 consult；原 intent/claim/seat/work 固定咨询属性与原 read 交集，Pi 原 configure.tools 限制调用。原 Delivery 和报告继续原任务，不新增执行器。

**Tech Stack:** TypeScript、Pi durable 1.4.0、现有 tsx/node:test，无新依赖。

**Spec:** [咨询契约和源码](../specs/2026-11-29-assistant-consultation-design.md)

## Global Constraints

仅 Fork codex/assistant-plan，身份 skygazer42，不提 PR。原预算/角色/工作/恢复及逐次审批不变；普通工作省略参数保持原哈希，咨询只允许原 read 交集。核心优先、必要回归，无全量。

## Review Focus

咨询与普通 standing 会话即使工具相同也不能复用；返工/恢复/引导不可放宽；仅隐藏模型工具不足以限制嵌套执行；已有应用/浏览器不能重新获得动作工具；旧工作回执必须保持身份。

### Task 1: 原助手咨询执行和回传

**Files:** 修改 src/assistant-peers.ts、src/assistant-peer-state.ts，test/assistant-peers.test.ts、test/assistant-peer-state.test.ts、test/assistant-peer-entry.test.ts；复用现有架构 Note、能力表和实验记录。

**Interfaces:** Assignment.consult 可选 boolean，固定 intent/seat/work 的 consult 仅 true；claim 的 fingerprint/key 仅咨询追加域，普通旧值不变；原 assign 返工从原 work 继承；原 configure.tools 明确交集，原 Delivery/role 与 view 显示咨询数据。

- [x] 增加原 Pi 咨询 read/拒绝动作/报告、会话隔离及重启/返工用例，观察 schema 或 consult 标记缺失 RED；原 claim 增加动作工具/显式会话混用拒绝。
- [x] 实现原 intent/claim/配置/交付提示与原工具边界，不扩展执行器或应用平台。
- [x] 核心与受影响回归、构建，原 Note/矩阵/固定源码和实验记录，作者集中复核及扫描。独立 reviewer 未收到正文；结构化评审缺 TruffleHog，未取得独立结论。

提交按已授权方式 ff-only 同步 Fork 的 codex/assistant-plan 并核对远端，不提 PR；提交身份和同步结果记录在本次执行 ledger。
