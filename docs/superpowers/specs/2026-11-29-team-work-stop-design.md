# 停止单次团队工作并继续原队列

用户可在原聊天、团队页或终端停止指定回合。停止只作用于选中工作与其原流程阶段，不取消团队、日程或其他排队工作，不回滚已经发生的效果。Pi 1.4.0 仍负责取消、会话、工具及恢复。

## 固定源码参考

- OpenMausBot `3aec210054cd` 的 [Runtime.cancel](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime/runtime.ts#L659) 按原工作 ID 停止对应节点及后续工作并中断正在执行的回合；[settle 的原中断](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime/runtime.ts#L768) 保留原结果归属。
- [原群组取消适配](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime-coordinator.ts#L443) 将选定群组/线程范围交给同一运行时，Kada 以自己已有的 Turn 和 Pi 原 abort API 实现等效范围，不复制参考执行内核。
- Pi 1.4.0 `Conversation.abort({background:true})` 结束原会话工作及其工具，`Harness.abortTask/waitForTask` 结束原 Deliver；原原生队列与稳定 request ID 保留其他工作。

## 原状态及入口

Turn 增加必要 stop 事实：原请求 ID、展示版本、时间和 confirmed。controlVersion 固定原 request/fingerprint、阶段、目标、已受理任务及当前结局。读取后停止只接受同一版本，重复原请求重放；晚到或错版本明确拒绝。旧 Turn 无字段时原行为不变。

先在原 Pi 事务保存 stop 并阻止后续阶段、工具、应用授权和问答；已运行工作停止原 Deliver 与该成员会话，再确认完成并释放原 active。清理未完成时原队列不能前进；恢复在 resume 前完成同一清理。未开始的回合直接移出原 queued，不运行模型。停止保持 interrupted，保留已有消息与产物；正在派发而回执不明的应用动作仍沿原 uncertain，不自动重试。

新本机聊天快照 chatTeamStops=true 才提供 team_stop。先读 team_result 的 controlVersion，只能停止自己通过 team_send/workflow 派出的原 reportSourceTaskId 工作，自动报告或其他聊天不能授权。Owner API POST `/v1/assistant-rooms/:id/turns/:turn/stop` 与本机团队页相同薄入口。终端 `rooms stop-work 群组ID 回合ID 展示版本 请求ID` 使用原 Owner 路由；页面在对应进行中记录显示“停止这次工作”，保存原请求供失败重试。

## 验收

原聊天派活→成员等待/执行→读取原版本并停止→回传 interrupted→下一原排队工作交付真实文件。覆盖排队取消不调用模型、活动回合停止、停止事实已保存后 close/reopen、同请求重放、过时版本/其他聊天/旧来源拒绝，人工决定/信息答复/未批准动作在停止后不能执行。真实 Chromium 从原团队记录停止一项并观察另一项交付，终端经过实际 HTTP。

只运行核心及必要队列/流程/问答/成员动作/聊天回归、构建和原提交门禁。未验证真实模型与外部账号；取消不能撤销已发送或已落盘的外部效果。本次不增加重试工作、队列管理平台或常驻额外 Agent。
