# 团队成员在原工作中提问与接回

成员在普通群组或保存流程内遇到缺信息时提出两到四个选项及可选详情，owner 在原团队页、CLI 或 Owner API 答复，继续同一成员/阶段，保持原文件、事件、流程输入与预算。信息答复不批准工具、不授予应用或电脑权限。

## 固定源码参考

- Rakazo `e64d73292179` [ask_user 参数](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/builtin-conversation.tool-definition.ts#L94)：短问题、选项和可展示的详情。[answerRunInTransaction](https://github.com/elie222/rakazo/blob/e64d73292179/packages/db/src/threads/thread-ask.ts#L214) 核对原 thread/run/space/waiting_input，再接原问题，而非把答复发送给当前任意运行。
- [原等待持久化](https://github.com/elie222/rakazo/blob/e64d73292179/packages/db/src/threads/thread-ask.ts#L767) 及 [AskCard](https://github.com/elie222/rakazo/blob/e64d73292179/apps/web/src/components/messages/AskCard.tsx#L190) 保留问题身份、发送/重试状态与自由文本。
- Kada 复用 questions.ts 的 ChoiceFields/questionChoices、原 RoomState/Deliver 的等待与私有浏览器接回模式及 Pi 1.4.0 commit/submit/control.terminate。主会话 Questions 不复制成成员运行时；成员问题作为原 Turn 的必要业务记录，不建新任务系统。

## 原状态与权限

新创建的本机房间固定 `roomQuestions:true`；仅 owner 发起的该版本工作，成员可用 `room_ask` 信息工具。历史房间、原快照和 paired 发起的工作不自动获得它。工具只能在当前原成员 submission 中单独调用，复用原选项校验，问题 ID 来自原 Pi 工具 taskId。每个回合最多十六个，前一问题未答不能再问。

问题固定 turnId、原成员/会话/阶段、askingRequest、文字/选项/详情和创建时间。原阶段等待而不把工具终止文字当作步骤成功，不推进工作流或出队后续工作。owner 答复携带原 turn/question/requestId 与文本，在原事务核对当前阶段、提问提交已结束、未过期预算、原运行仍活动。相同答复重放回执，不同内容复用身份拒绝；旧问题不能回答新等待。暂停/取消/成员移除/预算耗尽时拒绝新答复。

答复保存后原 Deliver 用稳定 requestId 提交给原成员，正文明确为信息补充；依旧同一 stage/visit、上下文/预算/工具范围。多次问题和后续交棒、浏览器登录接管可沿原阶段工作，不能把普通答复当登录凭据输入或 MCP 审批。重启优先原问题和已保存答复，不重做先前效果。

问题读取及答复只开放本机 owner API 与原项目团队页；paired 共享接口保留原公开字段，不增加问题/答复控制。团队页显示问题、选项和可编辑自由文本，失败和刷新保留原问题草稿，重试使用同一 requestId。原文本及待重试请求以 workspace/team/turn/question 固定键保存在本页 sessionStorage，浏览器重载也能恢复；发送成功即删除，不跨问题复用。完成后的原答复可在原群组记录追溯，未答私有问题不注入共享群组历史。收件箱展示通用待答提醒与 owner 入口。

Owner API：GET `/v1/assistant-rooms/:id/questions`；POST `/v1/assistant-rooms/:id/turns/:turn/questions/:question/answer`，参数为 `{requestId,text}`。终端使用 `rooms questions 群组ID` 与 `rooms answer-question 群组ID 回合ID 问题ID "信息答复" 请求ID`，按 capability 拒绝旧 daemon。项目页使用原 team session 的对应问题路由。

## 验收

普通原群组问答/交棒和排队、保存流程阶段内连续两次问答/重启/真实文件、错误/重复答复、停止与旧/paired 边界。真实 Chromium 从原项目页答选项/自由文本，刷新保留草稿并接回文件。只跑核心及受影响群组、流程、浏览器/审批回归，不做全量或真实模型质量验收。
