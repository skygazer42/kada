# 普通聊天咨询可澄清原问题

新本机普通聊天发起只读咨询后，接收助手遇到影响答复的缺失信息可调用原 ask_user。原问题回到来源聊天，owner 在新消息提供信息，来源沿原 thread_questions/thread_answer 接回确切咨询和问题。回答只补资料，不确认 Goal、批准应用写入或授予工具。用户原授权是按参考源码持续补核心流程，本轮沿该范围实施，不引入另一个咨询服务。

固定参考 OpenMausBot `3aec210054cd` [coordinate_bots answers 参数](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L174)、[实际 run 结果变为 needs_input](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime-coordinator.ts#L665)、[停放问题的回答和继续](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime/runtime.ts#L636)、[向来源投递问题及信息权限](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime/envelope.ts#L187)。原源码路径缓存分别为 openmaus-agents-catalog.ts、openmaus-runtime-coordinator.ts、openmaus-core-runtime.ts、openmaus-envelope.ts。已安装 Pi 1.4.0 的 submit requestId 去重、native input、tools 配置和恢复直接沿用。

新来源 chatConsultationQuestions 快照才让新咨询保存原 ThreadOrigin.reportQuestions，并启用原 structuredQuestions。旧来源创建摘要和旧咨询权限不改变。无新工具参数、服务、调度器或文档类型；复用原 Questions、ThreadReports 和 native input 归属。咨询实际工具仅原文件/显式只读应用交集及原 ask_user；credential/browser/写入/派工仍禁用。

待答时状态为 waiting_user，原问题通知与最终咨询建议分开，不能把提问回合当失败或完成。来源在报告回合不能代答；必须使用提问后新的真实 owner 消息，其他来源、过时问题和旧能力拒绝。跨项目沿原咨询关系与 canonical 项目检查，默认工作线程的跨项目确认合同不变。

每次澄清由原 Questions 保存回答并通过原 outbox 提交 native input。多次回答的原 submissionId 链确定最初咨询 requestId，不另存一份预算或问题账本。最终报告的答案取最后实际回合，报告身份仍是最初问题，连续咨询的下一问才获得其明确新预算。待答时不能通过 assistant_consult 续问覆盖当前问题。

回答、暂停、重启、丢回执重放均不增加原咨询预算或延长截止；过期/取消只报告实际结果，不能继续查询。保存回答后、派发前的 outbox 也不能提前生成终态报告。普通 followUp 不可替代确切问题回答，历史单次咨询仍沿原合同。

关键验收：实际 ask_user → 原来源问题通知 → 新 owner 回答 → 同一咨询读真实文件/澄清第二项 → 最终建议。最终仅一个 original requestId 报告，无 Goal、动作或新咨询；默认/显式来源保持。跨项目待答后 close/reopen、角色编辑、丢失回答回执不换 pin 或重复效果。旧来源/旧咨询拒绝 ask_user；过期回答不重置时限或执行。仅运行新核心和受影响的咨询、问题、来源报告回归，真实模型/账号质量另验。
