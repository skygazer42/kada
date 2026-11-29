# 原聊天接回团队成员问题

用户从本机主聊天派团队工作后，成员的信息问题自动回到原聊天。用户在原聊天补充答复，主助手将该信息接回原 turn/question，团队沿同一阶段、工具和预算完成实际结果，再回原聊天。复用已有 RoomState 问答和 ThreadReports，不新增消息队列、运行时或模型评审。

## 固定执行代码参考

- Rakazo `e64d73292179` 的 [原 thread/run 问答接收](https://github.com/elie222/rakazo/blob/e64d73292179/packages/db/src/threads/thread-ask.ts#L214) 允许原对话定位后台工作的等待，同时按源 thread/run/user 检查当前未答问题；[等待卡片与事件](https://github.com/elie222/rakazo/blob/e64d73292179/packages/db/src/threads/thread-ask.ts#L767) 保留原问题的运行身份。
- [ask_user](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/builtin-conversation.tool-definition.ts#L94) 和 [AskCard](https://github.com/elie222/rakazo/blob/e64d73292179/apps/web/src/components/messages/AskCard.tsx#L190) 对应短问题、选项及自由文本。Kada 继续使用前项 room_ask、原 owner 答复事务和原 Pi 1.4.0 submit/commit。

## 契约

新本机普通聊天固定 `chatTeamQuestions:true`，提供 `team_questions` 和 `team_answer`。读取与答复都必须来自原 owner 主聊天的新输入，绑定该聊天自己派出的原 team/turn；同项目的其他聊天也不能读取该问题或代答。工具参数只含原团队、工作 request_id、question_id 和信息 text，不增加审批、凭据、日程或执行参数。稳定答复 requestId 从原聊天/Pi 工具 taskId 派生，重试沿原 room answer 回执。

从新聊天受理的 team_send 或保存流程工作在原 reportTo 中固定 questions 标记。旧聊天不因升级新增工具，旧工作不追补问题回传；非该聊天派出的直接团队页、Owner API 或例行任务不自动将私有问题发到任意主聊天。原页面/终端问答仍可使用，不改变其能力。

待答问题沿原 `pendingRoomReports`/ThreadReports 传输，使用 `{kind:'room',question,...}` 和独立 reportId，不覆盖最终工作报告。只投递当前仍有效的原信息问题，已答、停止或过期的等待在受理前再次核对，不发送过时问题；最终结果仍使用原报告身份。每条问题投递确认保存在原 question.reported；来源报告与 Pi 原提交以稳定 ID 去重，重启能从原 Turn 恢复未投递问题。

自动问题通知以 TEAM_ROOM_QUESTION 标为数据，只能文本告知用户等待信息，不允许自动回答、扩权或创建新工作。沿原 thread-report 提交前缀复用 text-reply-only 工具门槛，原 assertThreadInput 再阻止自动内容调用答复。用户之后的新 owner 消息可读取原问题并明确答复。主聊天忙、已在待答、暂停或归档时沿原报告记录/等待语义，不抢占正在进行的用户工作；成员等待仍受原总时限，不因通知延长。

新回复的先后关系使用原 Pi 用户输入条目的时间与原问题 createdAt 核对。最初 team_send 或较早的 user 输入即使仍在执行，也不能读取或新答复后来出现的问题；同一已成功答复的原工具回执先重放，不因成员已继续而失效。直接 Owner API/CLI 不经过聊天工具，不新增此聊天时间条件。

## 验收

原聊天实际派活 → 原成员提问 → 重启后问题报告一次送回 → 自动通知试图代答被拒绝 → 用户新回复 → 原成员继续并写文件 → 最终原结果报告。验证同项目其他聊天和旧 schema 拒绝、重复通知/答复/重启、问题先被本机 owner 答复或工作取消后的过期通知不误送。只跑新增及受影响聊天报告、成员问答和流程回归，不做全量或真实模型质量结论。

另验证最初派活输入保持运行、成员后来提问时，读取与直接答复都拒绝；之后用户的新输入可以读答，原相同调用重放只保存一条信息答复。
