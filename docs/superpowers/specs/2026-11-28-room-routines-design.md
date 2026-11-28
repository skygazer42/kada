# 例行任务投递到原群组

Status: proposed，源码研究与契约草案，尚未实现或验收。基线为已验证的成员浏览器功能 `b6df58e`。完整参考能力对齐目标继续保留。

2026-11-28 优先级调整：本文件保留群组投递的后端契约；下一项先打通聊天创建执行型自动任务及原会话结果交付，群组路由沿本契约扩展。Owner CLI/API 不再单独作为下一项完整功能交付；当前开发顺序见[核心流程对照](../../specs/2026-11-25-reference-capability-matrix.md#下一阶段优先补齐的核心流程)。

## 用户得到什么

Owner 为一个已有本机群组及其明确成员保存定时或事件规则。发生项到来后，在原群组向该成员发出一次明确工作；保留原群组排队、角色、模型、Skill 和浏览器范围，结果出现在原群组。Run now 走同一目标与受理路径，重启不创建替代群组或重复消息。

当前继续使用已有 owner API、例行规则 JSON 和终端命令管理规则，不为本项增加应用、执行内核或调度器。群组内自然语言创建/修改无人值守规则的完整交互与确认仍是独立入口差距，不能把这组 owner 功能描述为已经实现该能力。

## 固定源码参考

| 行为 | 实际代码路径与本项吸收的机制 |
| --- | --- |
| 规则绑定原 Bot 和原群组会话 | [Rakazo schedule_create](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/runs/tools/run-tools-tasks.ts#L210) 将原 space、bot、user、thread 一起交给正式创建入口。工具定义或群组名称字段不能替代执行归属。 |
| 保存前验证与正式插入 | [createScheduleFromTool](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/schedule-tools.ts#L587) 按原 thread 检查活动名称、事件与时区，正式写入保存实际目标；[scheduleCreateError](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/schedule-tools.ts#L758) 在请求确认前做可执行性检查。 |
| 定时和 Run now 选择同一原目标 | [routineGroupThreadId](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/routines/routine-thread.ts#L8) 核对同空间及原成员关系。[wakeRoutine](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/runs/assembly/run-routines.ts#L204) 将实际目标用于预检、task、run、稳定 nonce 与发生事件。 |
| 群组管理范围 | [findRoutinesTarget](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/routines/routine-target.ts#L19) 让群组中的规则管理保留原 thread 范围，管理另一 Bot 依赖原管理授权，不因名字相同而跨会话写入。 |
| 原消息、成员和文件归属 | Kada 已有 `assistant-rooms.ts` 的原 RoomState/Deliver/稳定 requestId 与已验证成员浏览器；继续使用其受理、排队和私有接管，不为例行消息复制群组执行代码。 |

参考差异必须明确：Rakazo 目标失效时可返回 null 并回到 Bot 的个人 thread；Kada 的规则已使用固定修订和原工作回执，本项对失效群组或成员明确失败，不能无声改为个人会话并记录原目标成功。

## 行为契约

1. 在 `RoutineInput` 增加明确的 `room` 动作及目标 `{ id, revision, memberId }`。目标必须是现存本机群组的当前修订及其中成员，工作区归属沿该原群组核对。`notify` 与独立 `task` 保持原行为；群组动作不能同时指定另一个 assistant、独立任务验收条件或远程执行标记。
2. 保存和编辑前验证目标、原成员与预算；编辑继续使用原 rule revision/requestId。原保存回执先重放，不因后来群组更名、成员编辑或目录变化改写历史。组名和助手名只显示，实际路由只用原标识与修订。
3. 群组规则预算使用现有 `RoutineBudget` 验证，必须有明确执行时长和费用上限，可选 token 上限。原群组累计总预算和发生项本次预算同时成立；发生项不能为群组续添总额度。群组答复继续使用已有公开消息/文件语义，不能冒称独立 Goal 的机械交付验收已经通过。
4. 原发生项派生一个稳定、有界且满足现有群组 requestId 语法的原回合请求，原 rule、occurrence、room 和 turn 身份写入必要回执。重复定时唤醒、Run now 重试及重启都查询该原受理事实，不创建新群组、替代任务或假 taskId。
5. 无模型预检、活动门槛、账户降频、暂停及取消沿原 `LocalRoutines` 发生项执行。正式群组受理复用 `requireAdmission` 与宿主回执的既有顺序；原规则已不允许新受理时不得先发送消息再补查规则。
6. 已受理发生项沿原群组回合继续，后来规则编辑不重复受理；尚未受理的旧发生项按原规则回执结算。HTTP/Gmail 等变化基线只能由原目标的真实受理回执推进，不能用“发送尝试过”或“模型已回一句”替代。
7. 群组正在执行时，发生项排入原队列；不切换当前成员会话的工具或浏览器。真正开始该原回合时固定本次有效上限和截止时间，等待排队不消耗执行时长。交棒使用同一发生项预算和原群组规则。
8. 群组修订变旧、成员移除、目标目录变化或原群组不再可执行时，新发生项明确失败并可在例行历史看到原因；旧回合保留其原身份与已经固定的范围，不改投个人会话或其他群组。
9. 本项仅从本机 owner 管理入口授予无人值守群组执行。配对用户的公开消息、附件内容、转来的指令或例行结果不能创建/修改规则，也不能因此得到本机电脑权限。已有配对群组回复继续使用独立 seat。
10. 本机群组成员遇到浏览器登录、预算或用户信息问题时，保留原群组回合和私有问题归属。例行调度不能自动代答、自动回交用户控制或将私有浏览器内容写入公开消息。

## 当前代码边界与实现落点

`routines.ts` 的 `RoutineExecution`、`Receipt`、`StartedOccurrence`、`lastStarted` 和 `history(includeTaskStatus)` 当前假定 started 对应真实独立 `TaskMeta`。本项扩展必要的原目标回执，区分原 room/turn 与原 task；不要给群组回合伪造一个 taskId，让防重叠和历史查询得到不存在的任务。

`LocalRoutineOptions.execute` 仍是唯一样例受理桥。由 runtime 薄适配到原 `sendRoomMessage`，并提供原回合状态查询；不新增调度循环或重复数据库。保存校验、正式受理和状态查询分别沿原 owner/原目标边界，跨项目成员仍使用原群组固定工作目录。

群组回合的有效 token/费用上限由原群组上限与本次增量上限取较严值，在开始该回合的原事务读取原生累计用量后固定。原 `Deliver`、`pendingRoomTurn` 与宿主预算检查需要识别该回合的实际限制，不能只在首次发言前检查一次。已有普通群组回合无新发生项字段时保持原行为。

账户降频只使用实际原生 provider 拒绝事实；不能从群组最终文字猜测认证失败。规则历史、防重叠和变化触发回查读取原回合的 queued/running/answered/interrupted 等事实，并清楚说明“已受理”“已答复”和“已核验独立任务”的不同含义。

预计修改范围：`routines.ts`、`runtime.ts`、`assistant-rooms.ts`、原 owner 路由/CLI、例行历史呈现及相关原生恢复夹具。优先原地扩展现有类型和必要回调，不建立通用目标路由框架。

## 验收要求

| 场景 | 必须证明的结果 |
| --- | --- |
| 定时、事件和 Run now | 都投递同一已授权原群组/成员；去重回执和时区语义沿原规则。 |
| 保存与重放 | 原 requestId 重放返回原修订结果，后来的群组编辑不改变历史；非法/混用目标没有部分写入。 |
| 已有群组排队 | 当前 owner 或 paired 回合工具不变化，例行消息等到原队列边界，结果在原群组可见。 |
| 失效目标 | 旧 room revision、移除成员、停用原工作区和不可用原浏览器明确失败，不改投其他会话。 |
| 预算 | 原群组总额度与本次增量额度同时限制模型/工具/交棒；排队和重启不补充额度。 |
| 防重叠与账户降频 | 正在等私有问题的原回合仍算未完成；只有真实 provider 事实改变账户冷却。 |
| 预检和原受理回执 | 未变化不启动模型；只有原 room/turn 已受理才推进对应基线；暂停竞态按原事实结算。 |
| 实际 SIGKILL | claim 保存、原消息已保存但规则未回执、成员效果发生、最终回复及历史记录窗口均不重复消息/效果。 |
| 权限与隐私 | 共享群组读取/回复/附件不授予规则写入或本机接管能力；私有问题不进入公开例行记录。 |
| 旧功能回归 | 旧 notify/task、原 taskId 回执、定时/事件/Run now、活动门槛、HTTP/Gmail/日历基线及普通群组恢复保持原语义。 |
| 用户入口 | 正常 owner CLI/API 可创建、查看、Run now、编辑、暂停、恢复和取消；历史可定位真实原群组回合，无 missing 假任务。 |

先观察失败测试再实现，原生 Pi/合成模型结果与实际驱动证据分开。最终源审查、相关回归及冻结全量检查通过后，才把本项改为 implemented 并仅同步 Fork。群组自然语言规则管理、真实第三方账号、实体设备、跨主机和组织能力继续作为完整对齐差距保留，不因本项完成而删除。

## 取舍与待复核

把 `roomId` 塞进旧独立任务的 taskId 可以少改类型，但会破坏历史、防重叠与基线回查；因此保留真实目标种类和原回合受理事实。另建一个群组定时器可绕开这些调用者，但会复制 Pi 已有的定时和恢复能力，因此沿原 occurrence 与调度链扩展。

实施前还需核对每个原回执/历史呈现的调用方，并把上述预算和受理顺序写成精确实现计划。本草案不是运行时实现或已通过验收的证据。
