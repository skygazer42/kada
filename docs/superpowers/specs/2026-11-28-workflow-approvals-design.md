# 团队流程人工决策节点

## 目标与真实参考

用户要求继续按参考项目真实代码补齐核心能力。本项给保存流程加入独立人工节点，允许在执行前、成员步骤之间和返回路径等待 owner 批准或拒绝，再按固定分支推进。

参考固定版本 [Suparagent approval 步骤](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/workflow_service.py#L379) 保存原 pending_approval 而不执行模型；[resolve_approval](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/workflow_service.py#L444) 保存决定/备注并走 on_approve/on_reject；[正式 owner API](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/routers/workflows.py#L109) 进入同一执行链。Kada 沿已安装 Pi durable 1.4.0 的原 Deliver 持久阶段和 sleepUntil 等待，不引入模型轮询、第二套流程执行器、数据库或依赖。

## 定义与兼容

原成员步骤格式不变。新人工步骤为 `{type:'approval', title, prompt, timeoutMinutes, onApprove, onReject}`，没有 memberId/instructions/next/when。prompt 1–2000 字符，timeoutMinutes 1–10080，分支为原 0 基步骤下标或 null。有人工节点必须声明 maxVisits（1–64），人工和成员每次访问共同计数；新格式允许 1–8 步，包括纯人工流程。批准到 null 为完成；拒绝到 null 为中断，不能把先前成员输出冒称成功；超时明确未完成且不自动选拒绝分支。

新聊天 `chatTeamWorkflows: approvals` 开放该 schema 与决策工具。旧 true 和 routes 会话保持原 schema，也不能运行后来新增人工节点的定义。新日程入口可选择相同流程；旧 routes 来源的日程不得自动获得新节点。若首步是人工节点，用原群组第一位成员作为回合登记目标，实际不调用该成员；成员步骤首步仍沿原身份。群组修订和跨项目全员 scope 继续成立。

含人工节点的流程受理只固定原浏览器/应用快照；不因尚未选择的未来成员工具离线而拒绝人工等待。实际选定成员执行时，仍要求原会话和原应用扩展可用；不替换驱动、连接或工具范围。规则保存时的跨群组版本/工具检查仍在规则事务外，避免锁反转。没有人工节点的原群组/例行工具可用性规则保持不变。

## 等待、决策和结果

每次人工访问在原 RoomState 保存独立 ID、step/visit、固定提示、原输入/前步结果、创建与截止时刻及 SHA-256 摘要。摘要绑定原群组、流程版本、回合和访问；重复经过相同节点必须重新决定。等待占用原回合/队列，状态为 waiting_user，例行防重叠仍能识别。实际截止取节点 timeout 和本次执行总时长的较早值；等待不延长预算。

owner 从 `team_result` 或 `rooms workflow-approvals` 读取当前记录。新的 `team_workflow_decide` 必须来自原真实 owner 输入，自动回传/模型成员不能授权；CLI 和 `/v1/assistant-rooms/:room/turns/:turn/workflow-approvals/:id` 使用原本机认证。决定为 approve/reject、原 digest 和最多 1000 字符可选 notes。相同内容重放原回执，不同决定/备注拒绝；旧访问不能回答新等待。paired/shared 路由不增加决策许可。

决定和所选分支在原提交保存，原 Deliver 再推进；不重新执行已提交的成员结果。后续成员收到原 previousResult 和明确 workflowDecision 数据，备注不作为追加指令或应用授权。公开群组记录明确 owner 决策及原步骤来源，不伪造助手答复。原收件箱显示待决策，完成报告仅在终点/中断/超时后回原聊天。

定义编辑和重启不能改动已受理流程。停止当前群组执行、成员移除、预算到限和节点超时停止新推进，晚到决策明确拒绝。取消例行规则仍只影响未来发生项，不撤销已受理的原回合；要中止本次等待，使用原群组停止控制。人工节点不能允许任何应用写入；后续成员的每次 MCP/Gmail/Calendar 写入仍须单独动作批准。中间成员输出和 owner 决定不能成为最终答复，后续执行失败必须如实未完成。

## 核心验收

人工首步不启动模型；批准/拒绝与返回重新决策，备注/原结果正确传递；定义编辑和重启后保留原等待；流程批准后真实写入工具仍等待独立审批。纯人工终点、过期/取消、原队列、防重叠、历史 schema 和来源拒绝。实际 SIGKILL 在人工等待中恢复同一决定及一份前步效果。只做这些关键验证及受影响回归，不扩跑全量。

画布、任意 JSON 路径/正则和实体设备/真实账号验收不在本增量；完整能力对齐目标继续 active。
