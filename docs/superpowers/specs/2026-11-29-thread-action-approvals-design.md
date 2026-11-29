# 原聊天接回独立助手的逐次应用审批

原聊天派出的独立工作产生原已要求逐次审批的应用写入时，原单次审批通知回到来源；用户用 /approvals 查看确切当前参数，再 /allow 或 /deny 复合动作 ID，独立助手继续原调用并回传核验结果。不修改原工具授权/分类策略，不新增模型审批工具或长期应用权限。

## 固定执行代码

- Suparagent `f2ae9d0f5cc4` [_execute_checked](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/composio_bridge.py#L358) 消费原 turn/owner/工具/参数批准，并在派发前重读当前账号和应用许可。
- OpenMausBot `3aec210054cd` [ApprovalCard](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/src/components/ApprovalCard.tsx#L450) 显示原动作与决定/过期状态，[原参数展示](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/src/components/ApprovalCard.tsx#L508) 将审核与信息问题分开。Kada 复用 Pi 1.4.0、原 ApprovalDoc/digest/reported、decideApproval 和原 executor，不复制应用平台或批准运行时。

## 来源与通知

新本机普通聊天固定 chatThreadApprovals，reportBack 新工作固定 ThreadOrigin.reportApprovals。旧来源/旧工作、咨询/远程/群组不追补独立工作通知。原 ThreadReports 增加 approval 变体，reportId=taskId:approval:originalId；仅含原公开助手名、连接、工具、摘要/期限，无参数/秘密。ApprovalDoc.reported 保存单次通知确认，问题和最终结果使用各自原身份。

只投递原工作当前 Goal revision/epoch、active、原总预算/截止内的未决定 pending 动作；实际发送前再查，过期、已决定、已取消/停止不发送。来源忙碌等待，来源待答/暂停时记录，自动通知仅授权文本提示用户去 /approvals。

## owner 审核与执行

来源 /approvals 只合并自己、原已报告团队动作与该来源实际收到的直属独立动作；从原 ApprovalDoc 实时脱敏投影读取确切参数，额外显示原助手身份。独立动作 ID 为 taskId:originalApprovalId。来源决定复合 ID 时复查 source capability/直属 reportBack/reportApprovals、同 canonical workspace、原已收 report/digest 和来源 active/未归档，随后进入原 decideApproval。已决定的同内容可重放，冲突决定拒绝；暂停取消/额度/连接变更仍由原审批/执行边界检查。

终端继续要求先展示原 digest，后续每个动作重新查看；信息答复、任务确认和自动报告不能替代决定。共享/paired 入口不开放来源复合审批；原独立任务自身审批入口保留。原执行器持久派发和 uncertain 语义保留，强杀后不自动重发未知效果。

验收：原聊天派独立助手并确认→实际 MCP 写请求但效果为零→审批通知回原聊天→重启不重复通知→查看确切参数，逐次允许/拒绝→原调用/文件/核验报告；重复/冲突决定、连续动作、错误摘要/其他来源/旧能力以及已决定/取消的排队通知拒绝。只核心及原审批/报告/聊天受影响回归，均为本机合成应用。

## 实际结果

4 项新核心和原审批/强杀恢复/团队来源审批/信息问答组合共 26 项通过，无跳过；构建通过。真实 owner HTTP/ChatSession 验证两次分别允许或拒绝、当前参数与身份、重启单次通知、旧来源/错误摘要/其他来源/shared 拒绝、原参数与文件字节、旧通知丢弃。新来源恢复采用 close/reopen，原审批 pending/dispatched 的 SIGKILL 来自共用执行路径。独立 reviewer 与一次补发未收到正文，未读代码；结构化 autoreview 缺 TruffleHog 未启动。没有真实应用账号/模型收益或专用来源审批强杀验收。[记录](../../experiments/2026-11-29-thread-action-approvals.json)
