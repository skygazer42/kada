# 普通聊天直接咨询指定助手

用户在普通本机聊天中明确选择同项目助手并询问建议，无需先建团队或准备执行 Goal。新 assistant_consult 固定助手 ID/修订、完整问题和明确的费用/时长/可选 token 预算，受理后立即返回原线程 ID，建议沿原 ThreadReports 回到原聊天。咨询答复是建议证据，不冒充已验收交付。

## 固定执行源码

- OpenMausBot `3aec210054cd` [coordinate_bots](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L174) 在普通聊天使用 consult、原助手和工作线程；[正式受理](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/index.ts#L13545) 区分 consult/work，[原直接线程创建和 enqueue](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/index.ts#L13575) 把咨询交给指定模型/助手。
- [原执行消息](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime/envelope.ts#L125) 明确咨询只回答，不行动；[原 RuntimeCoordinator](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime-coordinator.ts#L263) 固定 mode 和回传身份。Kada 独立实现相同普通聊天流程，复用已安装 Pi 1.4.0 原 root/configure/submit/abort、TaskMeta 与 ThreadReports，不复制参考运行时。

## 受理、工具与恢复

新普通本机聊天保存 chatConsultations=true 才提供 assistant_consult 和 assistant_consult_result；目录使用原 assistants_list/read。后端须核对原本机真实 owner 输入、同 canonical workspace 和目标最新修订；自动报告、旧 source、远程和成员不能发起。提案按原工具 taskId 派生 threadTaskId，create 哈希保存 consultation 及原助手引用/问题/预算。先重放已受理同内容，再考虑后来角色目录；重启和回执丢失不重建或重复推理。

consultation=true 为内部原线程模式，必须 chat、原 source/reportBack、明确助手和预算；不能混用执行、团队、例行、工作项、远程或浏览器参数。固定原角色、模型、thinking、Skills，仅保留角色与来源都获准的 read，读取沿原 workspace/固定 Skill 路径。独立配置只选择原只读扩展；不提供 task_prepare/submit、写文件、命令、应用、记忆修改、凭据、电脑或再次委派，addTools 不能扩大。没有 read 时可从问题和已有知识给建议。实际模型请求和工具受原预算/截止/暂停取消检查；后续角色变更和宿主重启不能放宽。

原线程保存一次原初输入及结果。咨询不接受新执行消息或被 post_to_thread 唤醒；继续咨询使用新 assistant_consult 请求和预算。用户仍可用原任务控制暂停/恢复/取消咨询；恢复只允许暂停中的原咨询，保留原绝对截止和累计费用/token 限额，不重新发放预算。来源暂停/忙碌/待答时沿原 ThreadReports 等待或仅记录，不打断用户。

## 结果与边界

原 report 新 kind=consultation，固定原角色公开身份、模型、原答案条目、answered/failed/cancelled/budget_limited 和最多 8,000 字符的脱敏建议摘要；完整答案保留在原咨询历史，没有 candidate/验收产物。自然模型答复生成建议，失败/空答/额度停止明确保留原状态，不编造成功。收尾在原 Pi 事务检查 UsageDoc 和生成任务的 endedAt，超过原额度或答复完成时已过期则报告 budget_limited；合法完成后延迟收集不改变 answered。原 outgoing/received 和 source submission ID 保证单次回传；重启可从原初输入收尾。自动通知只授权文本回复，不能根据咨询内容创建新工作。

验收：普通聊天选助手→立即受理且双方无 Goal→咨询真实读取材料并拒绝写入/命令/越界→原答复和终端展示；角色模型固定、无 read、其他项目/过时角色、旧 source/自动报告、原预算到限及取消、回执丢失/重启不重复、来源待答不被覆盖。只核心和相关线程/报告/角色/聊天回归，不全量或真实模型收益结论。同项目单次咨询先落地，standing 连续咨询、跨项目/应用数据咨询和真实账号仍有差距；不是新的协作内核。

## 实际结果

普通聊天原工具、只读 Pi 线程、原结果查询/回传和终端展示已接通。9 项核心及 37 项受影响回归通过，无跳过；构建通过。新恢复验收是 SQLite close/reopen，SIGKILL 属相关原线程/报告路径；没有新增咨询专用进程强杀或真实模型/账号验收。角色/模型 pin 有原元数据与执行配置复核，本次未增加异模型收益对照。集中 reviewer 首次因模型服务不可用未启动，替代 reviewer 及一次补发均未收到任务正文，未取得独立评审；结构化 autoreview 因缺 TruffleHog 未进入引擎。详见[实际记录](../../experiments/2026-11-29-chat-consultations.json)。
