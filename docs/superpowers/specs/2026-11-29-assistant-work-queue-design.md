# 同一助手后续工作的排队

用户可在普通聊天明确用 continue_thread queue=true 保存下一项工作，即使原助手正在执行、等待信息或尚未确认。默认仍拒绝忙碌时即时续项。每项保持原助手/模型/Skills/项目、完整要求和独立预算；排队不回答当前问题、不确认原方案、不花掉未来任务的时间/模型额度。上一项核验完成、Pi 空闲后按受理顺序准备下一项，每项仍需 owner 重新确认，应用动作仍逐次审批。

固定参考：OpenMausBot `3aec210054cd` [原 enqueue 归属与去重](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime-coordinator.ts#L259)、[dispatchDue 的同线程串行派发](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime/runtime.ts#L369)。已核对固定提交的真实树路径和本地源码。已安装 Pi 1.4.0 原 inbox 跟随一次输入结束，并不等待 Kada 业务核验；因此 pending 要求只在现有 ThreadReports 保存业务事实，原 native metadata entry ID 排序，沿既有 supervisor/open/complete 边界复用同一 Goal/outbox，不另建调度器、数据库或模型循环。

受理沿现有 standing source/可复用目标及 canonical 项目范围，必须当前真实 owner 输入。queue=true 是显式的新请求选项，旧 one-shot source/目标不扩权；没有 queue 的旧摘要和拒绝语义保留。queued 回执固定受理时事实，查询实际状态另用 thread_work_queue。原 source input/toolTaskId、参数摘要与原请求固定，丢回执、重放、暂停和重启不重复入队或补额度。新即时工作不能绕过已有待办。

同一个原 owner input 内，接收者/完整要求/预算完全相同的 queued 重试仍是同一份意图，即使模型发出另一个 tool 调用也返回原 work_id；queueAliases 固定该调用与原意图的对应，后续变参不能挪用该回执。新的 owner 输入可明确安排另一份相同工作，不做跨输入的语义去重。这沿参考 enqueue 的同一父回合/同 brief 防重；不增加相似度判断或让模型猜测请求身份。

thread_work_queue 可分页看原来源的队列，work_id 读完整要求；owner 明确 action=cancel 只取消尚未开始的一项，action=retry 只重试准备启动前阻塞的一项。修改回执与状态在原事务同存，取消重放不影响后来的工作。暂停保留队列并禁止派发；整线程取消同时取消待办。归档不派发。一个准备启动失败的队首保留错误和顺序，不改写先前已完成目标，也不自动循环重试；原聊天收到仅文本的阻塞通知，owner 取消或重试后才处理。

激活与新 Goal/outbox、当前请求摘要和历史交付清单同一事务保存。预算起点和准备 deadline 在实际激活时取原累计用量/当前时刻，等待不消耗该 grant。已开始后的原执行失败/恢复仍走现有 Goal。每项完成的核验报告与原历史文件保留，来源通知不授权重试或新派工。

核心验收：真实忙碌第一项时排三项，取消中间一项，释放后逐项准备/确认/写文件/核验回传，队列数据不进入当前模型上下文；原 pin/历史/独立预算保留。未确认时丢受理回执后暂停/重启/同内容重放，原目标先确认，才启动原下一项；整线程取消清理待办。启动前错误保留已完成结果、只发一次阻塞通知，真实新 owner 重试后执行一次。普通无 queue、其他来源、旧能力、报告输入、参数冲突仍拒绝。仅关键与受影响回归，不声称真实模型收益。

原排队内核验收：初始 3 核心及含核心的组合 36/36 通过。新增跨项目移目录用例先观察到错误 started，补齐激活时目标 canonical 检查后，最终核心 4/4、构建通过；恢复原目录后明确重试只在目标交付。已有报告强杀回归不是本功能专属强杀。[原证据及限制](../../experiments/2026-11-29-assistant-work-queue.json)。后续[本机工作台队列](2026-11-29-workbench-work-queue-design.md)接入直接用户操作；原模型入口保留原权限。
