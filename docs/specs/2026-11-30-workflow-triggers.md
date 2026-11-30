# G08 触发节点与原生自动绑定

状态：源码已写入；全部未测试、未编译、未检查或执行。

## 实际代码出处

固定 [Suparagent f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc](https://github.com/Anil-matcha/suparagent/tree/f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc)：

| 原代码 | 本机适配 |
| --- | --- |
| `backend/app/schemas/workflow.py` 的 TriggerStep/manual/schedule/webhook/message/next_step_id | 新 `WorkflowTriggerStep` 的 triggerType 和 next；定时、来源及账号设置由原 Native Routine 保存，避免另存一套时钟或 webhook secret |
| `backend/app/services/workflow_service.py` 的 trigger 控制分支 | 原 Pi room control phase 中无模型地记录真实本次来源并沿 next 跳转，占原访问上限和预算 |
| `backend/app/routers/workflows.py` 的手动/trigger 受理 | 沿原 owner/native routine/signature webhook/broker 入口，不复制 Python Runtime 或其数据库 |

上游该控制分支只是通过节点并记录触发文字，不能据此声称已有自动消息/定时受理。Kada 的实际触发继续复用原 `LocalRoutines` 的 Pi timer、事件发生项和回执，G06 broker 的固定 OpenMaus 来源也继续保留。原文件/Apache-2.0 许可在 `third_party/Suparagent/WORKFLOW-SOURCES.json`；本批未做来源完整性检查。

## 保存与运行

原团队流程支持 `type: trigger`、`triggerType: manual|schedule|webhook|message`、可选 `next`。它是无模型控制节点，不能生成权限、工具、预算、账号或审批。首节点可声明自动绑定类型；后续同类节点仅记录当前来源，不启动新的监听器。节点可以拖接/断开，重排保留原索引映射，仍受原总节点和 maxVisits 限制。

保存流程不启用自动运行。用户在原「日程与自动运行」选择当前团队/流程修订、来源和每次预算后保存原生规则。首节点 schedule 使用原日历/间隔/cron；webhook 使用原 event-only webhook 规则；message 使用原 event-only 消息 watch；首节点 manual 在原明确运行入口执行。原生绑定必须匹配首节点，旧无触发节点流程保持原能力。用户明确的手动运行仍可调用已保存流程，控制结果同时记录 declared 与实际 manual/schedule/message/webhook/event，不把标记文字当成功执行证据。

Webhook 绑定要求明确事件类型和至少一项精确匹配字段。随后在 G06 页面选择该原生工作流规则并配置已连接服务，或沿原签名 webhook 配置当前规则修订/环境变量；不把 secret 放进流程。保存规则不会自动登记账号、部署服务或伪造来源已配置。G06 独立事件任务创建页也补入同一非空匹配字段，符合原 Native Routine 事件合同。

## 消息受理

仅监听用户明确选择的同项目原本地普通/具名会话；排除 remote 临时任务、团队、咨询、派生工作线程、归档/暂停或路径已变的来源。绑定时由本机读取已安装 Pi 的原 submission 位置建立基线，不接受浏览器提供旧游标，不回放绑定前消息。

现有维护 tick 通过 Pi 公开 Storage.scanSubmissions/submission/entry 及原 immutable UserEntry 读取之后的新输入，按原提交顺序每轮处理至多 50 项。只接原主会话实际 user 请求；模型回复、自动电脑/团队/例行报告、恢复唤醒、受保护登录/凭据答复和子会话不进入此事件路径。尚未放入转写的原用户输入保留位置，等待原 Pi 受理，不越过它。

关键词是大小写无关的字面包含匹配，不执行正则/表达式。原生消息证明包含 taskId、Pi submissionId 与脱敏用户文字；事件 ID 固定派生，任意 owner events 或外部 webhook 正文不能伪装第五参数的本机来源证明。原规则/修订、关键词结果和源身份再次核对；消息游标与原 Pi 发生项回执在同一事务保存。未知/重复投递沿原事件回执，不重新创建工作；忙碌受理失败保留原位置。来源后来失效会保留游标并记录问题，不删除记录或切换来源。

上下文流程可读 `event.message.taskId/submissionId/text/sha256`，输入仍是原规则的固定 input/objective。文字是有界、已脱敏的原人类数据，不能决定新权限/审批或改变目标、预算。允许写入仍需原成员和应用逐次审批；每次自动运行使用原已固定流程和每次预算。改变源会话或关键词建立新基线；只改其他设置保留原位置。来源在实际工作受理时也再次确认，暂停/取消只停止未来触发，不回滚已经受理的 Pi 工作。

## 入口、版本与未知结果

- 本机原团队页：触发节点、定时/应用事件/消息来源与关键词选择，原修订/预算/跨项目成员确认。
- 新本地聊天固定 `chatWorkflowTriggers` 快照；workflow save/run/read 和例行受理检查该能力，旧聊天 schema 不增触发节点。
- 新聊天 `routine_create/update` 的 messageKeyword 绑定当前原聊天，不允许模型挑任意其他源；routines_info 提供原消息位置/问题，history 仍读真实发生项。
- owner `/assistant-teams/message-sources` 只列当前项目可选原会话；原 routine 详情增加 messageSource。

原触发保存请求保留到 sessionStorage，按项目/团队和原 requestId 重试；未知结果不能换新 ID 重复登记。原创建可按确定 ID 查找，修改可读 Pi 原不可变更新回执。停止继续未知请求在原 Pi routines 文档留下退役标记，和迟到创建/修改同事务竞争：未受理的旧请求之后不能再写入；已受理规则/工作保留，是否暂停或取消由原列表单独明确操作。没有新增消息总线、Agent、调度器或数据库。

全部测试、编译、检查、浏览器、真实模型/账号、外部服务配置、定时运行和重启/部署均未执行。准备的用例仅为后续统一验收源码，不作通过结论。完整 G08 仍有其余绘图/文字/形状/媒体端口，完整 G01–G13 仍继续推进。
