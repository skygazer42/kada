# 停止当前独立助手工作并保留后续待办

用户可从原聊天或目标项目工作台停止当前独立助手的一项工作，包括初始准备、待确认、执行和等待信息/应用审批。停止不取消整线程和未来待办，不回滚已发生效果。后续工作使用自己的预算准备新方案，仍需 host 确认。

固定参考 OpenMausBot `3aec210054cd` 的 [Runtime.cancel](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime/runtime.ts#L659) 与[原执行中断及报告](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime/runtime.ts#L768)。它按选中 assignment 保存结局并中断原回合；Kada 将边界适配到原 Goal 与既有后续待办，不复制内核。已核对安装的 Pi 1.4.0 README 的 Abort and Subagents：Conversation.abort(context,{background:true}) 取消原工作及背景拥有任务；Harness.abortTask/abortSubmission 标记恢复时不能重跑的原任务。

原 thread_work_queue、owner work-queue 和 scoped workbench queue 入口增加 stop；work_id 为 current.id（initial 或原 work-N），要求 current.stateVersion 和稳定请求 ID。current 版本绑定原 Goal 修订/epoch/阶段、工作 ID、确认/候选及线程控制；与普通待办 stateVersion 区分。新原聊天 owner 输入必须晚于当前项受理，报告和派工输入不能自停；跨项目范围仍走原归属。已结束/归档/整线程取消、旧版本及同 requestId 变参拒绝，原成功回执可在下一项开始后重放而不停止下一项。

停止意图、Goal 的 interrupted 阶段、旧确认/问题/outbox 失效及原操作回执在同一 Pi 事务保存。ThreadReports 只加必要 workStops 事实，保存原工作、停止版本/请求、时间、清理确认和报告状态。恢复在 Pi 调度前先清理已保存停止，原任务及子任务使用原 abort API；待审批动作变 stale，在途应用效果维持 uncertain。清理确认后将当前 started 队列项结束，再允许原队列取下一项。paused 保持暂停；恢复也不重启已停止项。

interrupted 与 completed 独立：不声称核验成功，不伪造 candidate 或交付。下一项受理只为 completed 前项保留声明产物副本，停止项仅回原来源状态和无新核验产物的说明。历史真实交付继续保留。没有后续待办时原线程保持可续项；整线程 cancel 原语义不改。

工作台沿原队列加“停止当前工作”，说明保留后续待办及效果不回滚；局部忙碌和丢响应请求复用沿原按钮。原聊天同一工具读取 current 后再 stop。owner/workbench 路由均重新核对原目标项目，工作台令牌不能使用全局 owner API。手机仅显示真实状态，本轮不新增手机停止权限。

关键验收：真实 Pi 模型调用中断，后续 B 保留原预算/待确认并实际交付；停止回执重放不影响 B，旧确认/旧版本拒绝，来源回传明确 interrupted。停止保存后中断清理、重启和暂停均不恢复已停止工作。原聊天新 owner 实际工具 stop 可用，派工/报告/其他来源不可自停；待审批副作用不执行，晚批准拒绝。真实 Chromium 操作停止当前、确认下一项及交付，窄屏无溢出。真实在线模型仍等现有 provider 有效额度。

实际：5 项核心通过，另有原 28 项相关组合；包括初始/started 项、无队列停止后不补预算恢复、明确新项续接、保存后重启/paused、native 来源自停拒绝，以及未批准无效果/在途一次效果 uncertain。真实 Chromium 实点停止 A、确认 B、预览实际文件，A 中断与 B 写入各一次，390px 无横向溢出。未做新的实际进程强杀或真实外部账号取消；真实模型额度仍受此前 402 限制。[证据与限制](../../experiments/2026-11-29-assistant-work-stop.json)
