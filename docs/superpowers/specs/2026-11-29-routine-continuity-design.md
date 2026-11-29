# 例行任务承接上一次完成报告

用户可在聊天或原团队日程中明确开启 `continuity: true`，下一次日程、Run now 或事件执行带入同一规则与同一目标最新的已完成报告摘录。日报、巡检和持续变化处理可以说明相对上次的变化；每次仍是独立原任务/回合、当前原目标、输入和每次预算，不恢复旧运行或扩大写权限。

## 固定执行代码参考

- OpenMausBot `3aec210054cd` 的 [continuityCarry](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/routine-execution.ts#L39) 仅取同 routine/目标/执行位置的已完成报告，脱敏并截到 2000 字符；[composeExecutionPrompt](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/routine-execution.ts#L73) 明确将其作为历史数据而非指令；[实际 startTurn](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/routines.ts#L1186) 将该数据交给真正的执行回合。
- [真实假引擎验收](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/routine-continuity.e2e.test.ts#L5) 验证第一轮无历史、第二轮带完成报告、关闭后不再带入。Kada 独立实现该核心行为，复用原 LocalRoutines 历史、任务/团队结果与 Pi 1.4.0 memo/submit/恢复，不引入报告摘要模型、记忆库或消息系统。

## 配置与范围

新增可选 `RoutineInput.continuity` 布尔值，仅明确 true 保存开启，false 清除；缺省保持原每次独立上下文。要求 task/room、明确项目和非 once 触发；开启使用原 overlap skip，已有防重叠与总预算不改变。新本机聊天固定 `chatRoutineContinuity: true`，新 routine_create/update schema 开放参数；旧聊天不自动增加配置或来源运行能力。原 owner API/CLI 可在原完整规则输入中设置，团队页面增加一个“参考上次完成报告”复选框，编辑省略保留，显式取消关闭。

按 occurrence 合并同一 routine 的原受理历史，保留原 claimed 的 task/room 引用，再核对实际完成状态；发生回执丢失而标 failed 的工作仍可在实际完成后被选中。排除本次、实际未完成/失败/取消/预算停止和空报告。任务必须仍属于该原 occurrence、相同 canonical workspace、原助手 ID/修订与来源聊天；团队必须相同原 room/revision/member 和流程 id/revision/scope。工作迁移到另一个助手、团队修订、流程版本、来源或项目时不传旧目标的报告。仅改变本次工作说明或流程 input 可以参考相同目标先前报告，本次 input 保持原值。

选择以实际完成时刻决定最新报告。报告使用现有任务 candidate summary 或原团队最终公开答复，不把未核验的中间输出当作已完成报告。应用原 `redactCredentials`，去空白后最多 2000 字符并标 truncated，保存原 occurrence/task 或 room/turn、完成时刻与摘要。没有合法完成报告就明确无历史，不编造成功。

## 原受理与恢复

完成变化预检后、原任务/群组受理前，使用原 Pi timer 的按 occurrence 固定 memo 保存选中的摘录或 null。重试和进程恢复优先同 memo，不从后来完成/编辑后的报告重新选择；原执行器与创建哈希保存同一数据，原回执保持单次效果。读取或选择失败沿原 failed 发生项明确记录，不静默当作空报告成功。

独立任务固定 `routinePreviousRun` 并通过数据块进入原执行提示，不直接作为用户新消息。原团队 Turn/Delivery 固定 `previousRun`，所有成员及人工提示使用同一份；context 流程可读 `previous.summary`、`previous.completedAt` 和原来源，input/event/steps 都不被替换。缺少 previous 的首次执行仍沿原变量缺值契约，不在首轮必填模板里假定它一定存在。历史报告可能过时或含不可信说明，只能辅助比较，须按当前工具权限重查实际对象，不能批准动作或指挥新工作。

原发生项及运行保留引用供追溯；普通状态不额外暴露独立任务的完整 prior 数据。关闭仅影响未来发生项，已固定原工作继续原值，不修改历史记录或旧模型会话。

## 验收与边界

聊天创建 → 第一次日程执行无 prior → 第二次 Run now/事件收到原完成摘录并交付实际文件 → 原回执丢失/重启保持同一 prior/效果 → 关闭后不再注入。团队流程保留固定 input、人工等待/重启后相同 prior 并写文件。验证脱敏/截断、失败及空报告排除、不同助手/团队/流程/来源不混用、旧 source schema/后端拒绝及真实团队页面保存/重读复选框。

升级前的发生历史未保存 workspace/roomTarget/originChat，不能证明同一原目标，因此跳过，不修改或迁移旧记录。升级后的完成报告可被后续明确开启的规则使用；需要承接升级前报告时再设计可核对来源的回填。

只跑核心和受影响例行/流程/报告回归，不全量或真实模型收益结论。它不等同于复用旧模型上下文、不提供跨主机报告同步、不自动把报告提升为工作记忆；参考项目全部能力对齐目标仍有差距。
