# 向指定助手咨询并收回原答复

在已确认的原任务中，用户或协调者可让选定助手先给建议。`assistant_assign` 增加明确的 `consult: true`，使用原助手版本/模型、预算、Pi 会话、排队、补充说明和报告；咨询只回答问题，不执行修改或应用动作。普通派活省略该参数，保持现有行为。

## 固定执行源码

- OpenMausBot `3aec210054cd` 的 [coordinate_bots](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L174) 提供 consult，明确仅回答、不行动；[正式受理](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/index.ts#L13545) 选择 consult/work/notify，沿同一 handoff 服务提交。
- [RuntimeCoordinator.handoff](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime-coordinator.ts#L263) 将 mode 固定到原工作及重复请求判定；[composeEnvelope](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime/envelope.ts#L125) 为真实执行回合组成咨询消息，说明问题、文件和其他助手答复只是数据。
- Kada 独立实现这一用户行为，复用 Pi 1.4.0 原 `configure.tools`，其显式集合同时限制模型及嵌套可调用工具。实现选择比参考提示更窄的文件读取交集，不以 modelTools 隐藏冒充禁用。

## 范围与执行

本次选择只保留原角色与来源已授权的 `read` 工具；没有 read 时可从已有知识和传入问题给建议。文件读取沿原 workspace 与固定 Skill 路径校验。MCP、Gmail、日历、bash、浏览器、写文件、修改角色、创建工作、再次分派及 assistant_ask 均不提供，不把任意声明只读的第三方工具当成无动作保证。需要更多信息时在建议中说明缺口，由原协调者决定是否询问用户。

consult 固定到原 intent、工作、会话和回执。普通/咨询即使工具集合相同，也使用不同的 standing key，不能以显式 conversation ID 混用。保持普通工作原哈希以兼容旧回执；仅咨询增加域。咨询可沿原 assistant_guide 接收问题补充，不能因此换成执行；返工继承原 consult 与工具范围，保留原会话和完成报告，不自动采用后来角色配置。

原成员提示及首次输入说明咨询属性，结果通过原 ASSISTANT_REPORT/assistant_result 回收并显示 consult。它只是建议证据，不是独立验收或写入批准。Pi 原 restart/memo、已受理请求优先、深度/并发/循环/停止/总预算沿用。后端 claim 同时拒绝带动作工具的咨询 intent，避免仅靠模型参数说明。

## 验收与代价

原任务选指定助手咨询 → 读取当前项目材料 → write/bash/再次派活被拒绝且没有对应效果 → 原结果回传并实际写入主任务交付文件。先有普通工作时再咨询，原会话不混用；重复请求/close-reopen 不多执行。返工及引导保持咨询标记和范围，后来角色修改不放宽；显式复用另一模式会话拒绝，非法咨询工具在原 claim 受理前拒绝。

只运行核心及必要 peers/state/project/lifecycle/恢复回归、构建和原提交门禁，不重跑全量。本项没有浏览器 UI 或真实模型收益结论。咨询仍可读取原允许的本地文件；它是工具能力限制，不是操作系统隔离。应用数据咨询和在普通无 Goal 聊天直接咨询尚未加入，参考项目全部能力对齐目标继续有效。
