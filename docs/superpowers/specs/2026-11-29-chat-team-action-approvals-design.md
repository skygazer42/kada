# 原聊天查看并决定团队成员的逐次动作

主聊天派活后，成员需要写入应用时，具体动作的通知回原聊天。用户留在原终端会话，通过原 `/approvals` 查看成员、工具、确切参数、摘要和期限，再用 `/allow` 或 `/deny` 决定一次。原成员继续同一个工具调用，实际结果沿原团队报告回来。自然语言信息回复、模型与自动通知不获得批准工具或长期写权限。

## 固定代码参考

- OpenMausBot `3aec210054cd` 的 [GroupView 原成员审批卡](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/src/components/GroupView.tsx#L257) 按原请求、工具和原成员显示 ApprovalCard，将等待接回原讨论；[实际工具与参数显示](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/src/components/ApprovalCard.tsx#L508) 使用原 card 状态区分待审、已答和过期，普通问题卡与审批卡分开。
- Suparagent `f2ae9d0f5cc4` 的 [_execute_checked](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/composio_bridge.py#L358) 消费原 turn/owner/工具/参数的一次批准，并在实际调用前重查账号和应用范围。
- Kada 保留现有 Pi 1.4.0 工具等待、ApprovalDoc、digest、memberApprovalHooks 与原 executor；仅补原聊天的通知和本机 owner 入口。

## 契约

新普通本机聊天固定 `chatTeamApprovals: true`，派活的原 reportTo 固定 approvals 标记。旧聊天、旧工作、直接团队页派活与无原聊天来源的例行工作不追补通知或原聊天入口。

待审动作复用 pendingRoomReports/ThreadReports。通知只含原成员、工具、动作 ID、摘要和期限，不复制参数或秘密到模型提示；每个原动作使用独立 reportId，ApprovalDoc 中保存通知确认，不覆盖问题或最终结果的确认。自动通知是 text-only 数据，说明用 `/approvals` 查看后决定，不新增任何模型审批工具。发送前重查原动作、当前成员工作、预算和期限，已决定/停止/过期通知不投递。

原 Owner API `/v1/tasks/<source>/approvals` 合并自己的动作与已报告、原来源匹配的团队动作。团队 ID 显示为 `<roomId>:<originalApprovalId>`，避免不同 Pi 存储中的数字 ID 冲突。参数从原 ApprovalDoc 的现有脱敏投影实时读取；不信任通知快照。通过同一 source 路径决定复合 ID 时，再核对该来源实际收到过的原动作、群组/turn/reportTo/摘要，然后复用原 decideApproval；已有原团队入口继续保留。

终端沿原 shownApprovals 固定已展示摘要，未先查看、摘要变化、其他来源或历史能力均拒绝从当前聊天决定。重复相同决定返回原回执，冲突决定拒绝；每个后续动作重新展示和批准。共享/paired 路由不开放成员审批，信息答复与人工流程决定不能替代应用动作批准。

## 验收

原聊天 team_send → 成员提出合成应用写入、效果仍为零 → 重启只回一次审批通知 → 终端当前会话查看参数并批准/拒绝 → 原成员继续并回最终结果。验证相同决定与原团队入口重试不重复效果、连续动作需分别批准、其他聊天/旧能力/错误摘要拒绝，以及排队后已决定或取消的旧通知不误送。沿真实 HTTP/ChatSession 验证合成应用字节；仅跑核心和受影响审批/报告/聊天回归。

不扩展自然语言代批、远程成员审批、真实邮箱或日历验收、跨主机执行。整个参考能力对齐目标继续保留。
