# 同一助手线程承接后续工作

普通聊天派给指定助手的工作完成后，用户可要求它沿用原历史处理下一项工作。新增 continue_thread，传原 thread_id、原助手 ID/修订、完整 message 和本次明确 budget；原 start_thread 仍新建。复用同一 Pi 会话、角色/模型/Skills/项目，不另建运行时、调度器或数据库。每次新工作重新准备方案并由 owner 确认，原应用动作仍逐次审批。

固定参考：OpenMausBot `3aec210054cd` [coordinate_bots thread](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L174)、[实际 workThreadFor 与原目标复用](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/index.ts#L13564)、[standing 归属和去重](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime-coordinator.ts#L263)。已安装 Pi 1.4.0 README 的 Busy Conversations/Idempotency 提供原 submit、whenBusy=reject、requestId 及持久历史；业务目标沿现有 GoalDoc/原 outbox。

新本机 source 的 chatAssistantThreads='standing' 才提供工具；由其选定助手创建的执行目标固定 workThreadContinuations。旧 one-shot source/目标不追补。受理在原 changes 队列核对真实 owner 输入、原来源/助手 pin、canonical 原项目；跨项目沿原固定关系，不改目录或赋予来源其他项目的方案/动作权限。默认仅上一项已核验完成且 Pi 空闲时接新工作；显式 queue=true 可保存未完成目标的后续要求，待原核验后准备，暂停/取消/归档仍拒绝新受理。自动报告不授权派活。[显式排队合同及源码](2026-11-29-assistant-work-queue-design.md)

GoalDoc 仅增加必要的本次工作、原请求摘要和预算起点。requestId 来自原 Pi tool taskId；同请求原回执优先于状态检查，参数冲突拒绝。事务同时保存受理身份、新目标和原 outbox；恢复沿原 configure/dispatch，保存后丢回执不多派工。原会话历史和旧交付报告保留，当前目标/计划/检查/验收/确认转为新工作，原 brief 修订继续递增，旧确认不能解锁新工作。

每项预算包含本项准备及执行，绝对限额为受理时累计已用量加当前 grant。task_prepare 默认本次 grant；确认仍显示本项总预算并包含本项准备消耗，查询/重放/进程恢复不补额。owner 显式 resume 保留原来展示并再授予预算的语义，本项预算同时更新。准备的人工等待沿原有答复刷新有界时窗，确认后用原 deadline。旧任务的绝对总预算语义不变。

ThreadReports 按本次工作 requestId 保存已核验结果和投递确认，每项独立 reportId，threadReportKey/原终端分别显示；先前未投递报告不被覆盖。原咨询报告、问题和动作审批保留各自合同。仅完成时交付，不把第二次准备当成新交付。

关键验收：实际普通聊天两次派工到同一原助手；第一问真实读取的材料在第二次历史仍在，目录后来加 bash 不扩权；第二次确认前无写入、旧 revision/digest 拒绝，确认后第二文件核验回原聊天，两条终端报告。丢受理回执/close-reopen 保留原 pin、当前工作和一次效果；变参重放、其他来源、默认即时续项的忙碌及暂停/取消/归档和旧能力拒绝。本次不证明真实模型质量/成本或新工作专属 SIGKILL；显式排队另见上述合同，整体目标不在此收缩。

初次即时续项结果：新核心最终 3/3；既有相关 46 项通过；构建通过。首次组合的两项新夹具用量超出所设 10000 token 而停止，诊断后只把正常夹具 grant 改为 50000，专门的 1 token 用例不变。[原证据与限制](../../experiments/2026-11-29-continuing-assistant-work.json)。后续的[历史交付副本](2026-11-29-work-delivery-history-design.md)和[显式排队](2026-11-29-assistant-work-queue-design.md)各自保留实际验收记录。
