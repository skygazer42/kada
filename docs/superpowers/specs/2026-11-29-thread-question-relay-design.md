# 独立工作的问题回到原聊天

普通聊天通过 start_thread 派给指定助手或新工作线程后，原准备阶段的补充信息问题和执行阶段 ask_user 回到同一来源聊天。用户后续的新回复经 thread_questions/thread_answer 接回原线程，继续同一任务，最终已核验结果仍独立回传。信息答复不确认 brief，不批准应用动作或浏览器/凭据请求。

## 固定执行代码

- OpenMausBot `3aec210054cd` [question-routing.waitingOn/relay](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/host/question-routing.ts#L76) 按原派活来源和仍在等待的工作选原问题，[原 relay 答复](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/host/question-routing.ts#L102) 接回原等待，过期/已答拒绝；[实际聊天调用](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/index.ts#L13566) 使用 answers 和原目标线程。
- Rakazo `e64d73292179` [commitAnswerRunInput](https://github.com/elie222/rakazo/blob/e64d73292179/packages/db/src/threads/thread-ask.ts#L214) 按 source thread/run/user 定位后台问题并恢复原运行。Kada 复用 Pi 1.4.0 的 Questions/Goal、原 followUpTask/原 outbox 和 ThreadReports；不复制调度或问答运行时。

## 范围与原身份

新普通本机聊天保存 chatThreadQuestions，report_back 的新 start_thread 固定 reportQuestions。旧 source、旧工作、咨询、远程和群组不升级。thread_questions/thread_answer 仅可在原来源聊天真实后续 owner 输入中调用，目标必须是自己派出的 reportQuestions/reportBack 线程，canonical workspace 相同，且来源没有执行 Goal。派活输入及问题出现前已开始的回复不能代答后来问题，自动通知只能文本告知。

结构化问题保留原 Questions.id/createdAt；准备 brief 的问题绑定原 revision/digest 和 clarifying 事件时间，答复后仍需原宿主确认修订后的 brief。实际答复复用 followUpTask，稳定 requestId 绑定来源/Pi tool taskId/原问题/答复，先重放原已受理 native input/outbox/Questions.answer，再检查当前问题，重启或丢回执不重复。原身份改变、已答或已取消的等待不接受新答复。凭据、浏览器登录/接管及应用审批仅走原保护入口，不进入此回传。

## 通知与交付

ThreadReports 增加 question 变体与一个原当前 outgoingQuestion，按 task/question 独立 reportId 保存投递确认，不覆盖最终报告。只在当前仍有效时回传，保存来源 received 和原 Pi 输入以去重，重启从原工作恢复。来源忙碌时等待，已有问题/暂停/归档时记录，均不覆盖来源用户输入。终端标明“独立工作问题”，问题和之后的结果分别展示。

验收从原聊天派工，准备问题回传→新 owner 回复→原 brief 等确认→确认后执行问题回传→新 owner 回复→实际文件/核验结果回传。覆盖自动/旧输入拒绝、其他来源和旧 schema、重启/回执重放、源待答及已答/取消的过期通知；只核心与相关问答/线程/报告回归，不全量或真实模型收益结论。

## 实际结果

7 项核心与原助手派工、团队问答、结构化问题/恢复及报告组合共 31 项通过，无跳过；构建通过。实际文件、终端分别显示、原问题 close/reopen、丢答复回执重放、源待答及过期通知已有验证；真实原 request_credential 不转发且普通答复被拒。独立 reviewer 与一次补发未收到正文，未读代码；结构化 autoreview 因缺 TruffleHog 未启动。新恢复非专用进程强杀，未做真实模型/账号收益或新浏览器控制验收。[记录](../../experiments/2026-11-29-thread-question-relay.json)
