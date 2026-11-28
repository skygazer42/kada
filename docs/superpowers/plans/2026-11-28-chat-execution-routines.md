# 聊天执行型自动任务

> 使用 superpowers:executing-plans 在当前 worktree 直接实施。用户已要求持续对齐核心实现，减少测试与流程等待。

**Goal:** 普通本机聊天保存、修改、暂停、恢复、取消和立即执行自动任务，指定现有助手，完成结果返回原聊天。

**Architecture:** Pi 1.4.0 `defineTool` 和任务文档承载聊天调用；复用 `LocalRoutines` 的 schedule/occurrence/预算及任务创建，复用 `ThreadReports` 投递原会话。规则增加可选 `reportTo` 原任务 ID，保存和派发时核对原本机聊天及相同 workspace。旧规则不变，不另建调度或报告系统。

**Tech Stack:** TypeScript、现有 Pi durable、原 SQLite 存储，无新依赖。

**Spec:** [核心流程对照](../../specs/2026-11-25-reference-capability-matrix.md#下一阶段优先补齐的核心流程)

## 固定执行代码参考

- [OpenMausBot callTriggerTool/request](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-call-triggers.ts#L364)：聊天调用携带原 Bot/thread，执行创建、编辑和控制。
- [Rakazo schedule_create](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/runs/tools/run-tools-tasks.ts#L210)：绑定原 Bot/thread 调正式创建服务；[wakeRoutine](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/runs/assembly/run-routines.ts#L204) 沿固定目标执行。
- 已安装 Pi durable README 的 Extensions/Tools：参数经 TypeBox 验证；`replay: safe` 必须自行保证外部副作用幂等。

## 实现与验收

- [x] `test/chat-routines.test.ts` 先覆盖聊天保存指定助手、修改/控制、定时或 Run now 真执行与结果回原会话；验证重启和其他会话越界拒绝。
- [x] `src/chat-routines.ts` 安装 `routines_info/routine_create/routine_update/routine_control`。日程先用已有 once/daily/weekly；每次执行需显式费用和时长预算，助手可省略以用项目默认。编辑固定完整原提案；控制和 Run now 持有稳定回执，重放不能覆盖后来修改。
- [x] `src/routines.ts` 保存 `reportTo` 到规则和发生项；保存、更新、派发复核目标。增加可选版本与回执参数，保持既有 owner API/CLI 调用兼容。
- [x] `src/runtime.ts` 仅给新本机普通聊天启用该工具，按原规则创建独立执行任务并沿 `ThreadReports` 汇报；忙碌、待答和暂停语义沿已有报告行为。`src/assistant-peers.ts` 不向子任务泄露新的聊天配置工具。
- [x] 新功能 4/4、受影响提醒/报告/助手执行 27/27 及类型检查通过。无全量检查、无真实第三方账号写入、无上游 PR。群组自动任务仍按后续目标扩展，不计作本项已完成。

## Review Focus

原聊天已归档/换项目必须拒绝派发；助手修订变化不得静默替换；重启后不重复创建发生项或投递报告；报告内容不能授权再次建规则或执行工具；原待答问题不能被报告覆盖。

## 验证结果

新功能测试 4/4、相关回归 27/27，类型检查和构建通过。原新功能测试先因工具缺失失败，接入后通过。提交扫描和笔记格式/链接检查通过。一次独立只读源码审查未发现范围内的重要阻断问题；它没有运行测试。Autoreview helper 因本机缺少 TruffleHog 未启动，不能把独立源码审查表述为该 helper 通过。真实模型表现、真实第三方账号及群组目标仍待后续验证。
