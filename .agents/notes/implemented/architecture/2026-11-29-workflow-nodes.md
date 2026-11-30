# Agent Note: 独立工作流节点沿原 Pi 阶段执行

Status: implemented

## Problem

自由画布没有补齐独立 LLM、动作、条件和结束节点。把这些类型只画在页面上，或继续把条件附在成员输出上，不能提供实际的独立节点执行与结果。

## Decision

`WorkflowStep` 增加上游实际 schema 的 `agent`、`action`、`llm`、`condition`、`end` 类型，原无 type 成员及 `approval` 格式保留。来源是 Suparagent 固定提交 `f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc` 的 `backend/app/schemas/workflow.py` 与 `backend/app/services/workflow_service.py`；完整原文件、Git blob/SHA-256、许可与修改说明沿 `third_party/Suparagent/WORKFLOW-SOURCES.json` 保留。

上游三个模型节点实际都创建助手线程并等待原回合，没有独立直接工具调用协议。Kada 的 agent/action 选择现有团队成员，沿原 Pi conversation、固定模型/指令/工具和逐次应用审批；action 表示交由助手完成的动作任务，不能绕过审批直接调用工具。LLM 每次进入时配置空工具集，不借原同一成员上一次动作阶段的工具。2026-11-30 的追加源码开放 Agent/LLM 的模型及 LLM 的推理/补充系统指令，沿新的能力快照与原生配置席位，见下文；approval_mode 继续不接受。

独立 condition/end 使用原 `local.assistant_room.deliver` 的新增 control phase，不创建任务调度器或第二个执行引擎。条件读取原 input/event/previous 或已提交步骤结果，以已有比较/100 ms 正则决定真实分支；不调用占位模型。结束节点输出原有界 message，completed 成为 answered，failed 明确保存 stopReason 并成为 unanswered。控制节点的结果消息、路由、访问计数与下一 checkpoint 同一 Pi 事务提交。

首节点为条件、结束或人工时，第一位成员只提供原登记身份；其浏览器与应用不被启动，工具不被调用。后续真实成员节点仍需原连接和权限。每个控制节点占原 maxVisits 的一次访问，连续控制/人工、回环、停止、预算及超时沿同一原回合；已受理定义固定，不跟随后续保存。

新本机聊天固定 `chatWorkflowNodes: true` 才能保存或运行新增类型。原普通/路由/审批/context 快照 schema 不增字段；read/run、派活时的 requireAdmission、原来源规则登记均复查原能力。Owner 团队页增加实际类型选择、字段、分支和结束状态，保存、读取与运行继续走现有接口。重排同步调整独立条件目标、结束模板和原布局。

本篇补充[自由画布](2026-11-29-workflow-canvas.md)与[原团队流程](2026-11-28-team-workflow-steps.md)；原 Pi、预算、审批和图形展示决定继续有效。历史笔记检索只发现这些部分重叠，没有过时的重复提案。

## Alternatives considered

- 照搬 Python 工作流服务：保留其轮询/SQL 和外部运行器最直接，但会重复 Pi 的执行、回执与恢复；只移植 schema 和真实分支语义，在原任务阶段适配。
- 条件和结束伪装成空成员：少改原 union，却增加无意义模型调用，不能保证确定路由和失败语义；明确 control phase 保存实际结果。
- 模型节点全部沿原成员工具：最接近上游公共执行路径，但不能提供独立无工具 LLM 节点；LLM 明确配置空工具，action/agent 沿原工具范围。

## Consequences

六类核心执行节点（agent/action/llm/condition/approval/end）有真实 schema、页面/聊天入口和原 Pi 执行接线。画布连线与单节点模型追加源码已接线但全未验证，触发节点及其余自由绘图/文字形状工具仍待移植；G08 保持部分完成，统一验收待做。action 仍由模型完成请求，不等同确定性的原始工具节点。

早期主程序编译和内嵌页面语法记录仅属于旧批次；2026-11-30 连线追加源码全部未测试、未编译、未检查或运行，不能把旧记录作为当前通过结论。`test/workflow-nodes.test.ts` 的统一场景仍未运行。

2026-11-30 补入原 Suparagent 端口/BFS/接线交互的原生草稿适配，见[连线 spec](../../../../docs/specs/2026-11-30-workflow-wires.md)。单输出、条件和人工分支直接修改原 next/onTrue/onFalse/onApprove/onReject，断开必须写 null，避免隐式顺序复活。输入允许多来源，取消手势不移除旧边；回环沿既有显式总访问上限和原执行预算。只展示现有文字结果端口，不复制另一个 graph 存储或执行器。

节点设置追加见[节点配置 spec](../../../../docs/specs/2026-11-30-workflow-node-settings.md)。原 Suparagent create_thread 的模型/effort/system_prompt 适配为原 RoomState/Anchor/Pi configure，配置不同的成员席位隔离，配置相同可复用历史。避免在每次交接覆盖唯一成员会话并依赖恢复，原角色和旧席位不会受到节点设置影响。保存与实际受理核对本机模型/推理；首步与三类交接复用同一固定席位选择，已声明配置缺失不降级。新 `chatWorkflowNodeConfig` 快照把新增字段隔离于旧聊天，原权限/审批/预算不增加。此批同样未测试、编译、检查或执行，完整触发与其余绘图继续保留。

## 2026-11-30 触发节点与自动绑定追加

原 Suparagent TriggerStep、实际 trigger 控制分支和 router 代码已映射原 Pi control phase，实际定时/Webhook/消息受理由原 Native Routine 负责，见[触发 spec](../../../../docs/specs/2026-11-30-workflow-triggers.md)。上游记录触发文字不证明已登记自动来源，因此本机明确分开保存定义与按原修订/预算启用；首标记匹配原生绑定，后续标记不新增监听。

消息来源读取已安装 Pi 的公开原 submission/immutable user entry，建立原位置后只接新的真实人类输入，排除报告、模型和受保护答复。游标与原发生项在同一 Pi 事务保存，源后来失效不换身份，不从 payload 推断授权。固定文本字段仅为数据；原成员/项目/工具/预算和每次动作审批保持。

未知触发写入沿同一原请求；停止继续时在原 Pi routines 文档保留退役标记，阻止迟到提交而不删除已受理规则和工作。没有另一个 scheduler/消息库，真实状态由原回执提供。页面/新聊天快照和正常绑定入口已写入，全部未测试、编译、检查或执行。触发源码不再列为完全缺失，绘图/文字/形状/媒体端口及统一验收仍待。
