# 项目文件变化触发原工作

普通本机聊天可指定项目文件或目录，首次检查建立基线；后续新增、内容修改、删除或重命名时让指定助手、原团队成员或保存流程工作，交付原文件和报告。直接扩展现有 LocalRoutines 观察，不增加文件监听进程、调度器、数据库或模型检查。

## 固定执行代码参考

Rakazo `e64d73292179` 的 [createWatchFromTool](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/schedule-tools.ts#L829) 保存原 Bot/thread 与观察规则；[基线/未变/变化判断](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/routines/routine-watch.ts#L275) 决定是否唤醒原工作；[FILES_SCRIPT 与 resolveWatchPath](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/routines/routine-watch.ts#L512) 列出原目录并显式记录缺失目标，防止删除被当作“没变化”。Kada 复用 Workspace.inspectTree 的原文件字节哈希与前后身份检查，比大小/mtime 更能辨别同长内容变化。

## 输入与执行

`RoutineInput.precheck.files={paths:string[]}` 接原重复日程/预算/原目标，支持通知、独立任务和原群组。1–16 个明确相对路径，文件和目录均可，拒绝绝对路径、越界、通配和重复；父目录已经覆盖的子路径合并为同一范围，不重复读取或计入预算。原 Workspace 拒绝软链接/特殊文件。缺失的选定路径是可比较状态，可观察后续创建、删除和恢复。项目根允许选择，当前项目的 .git 和实际 Kada dataDir 自动排除；明确选中内部状态目录拒绝。普通产物仍是项目文件，用户应将观察输入与输出分开以免自身修改触发。

每次最多 2000 个节点和 64 MiB 原文件字节，超限/中途变化/权限失败明确记录失败并保留基线；读取有原父任务取消信号与超时。限额沿原流式哈希执行，不能只检查读取前的 stat；有节点限制时使用有界目录迭代，避免先分配完整目录列表。目录树检查只是前后稳定观察，不宣称操作系统事务快照。新增检查选项只用于原 inspectTree 调用，既有产物/Skill 等默认行为不变。

新聊天 `chatRoutineWatch:'files'` 累加 Gmail/日历和 files 参数，历史版本不扩张。创建、编辑、清除继续原工具/回执；省略保留，null 明确移除。不能混合 once 或外部 event。首次成功 skipped/baseline、相同内容 unchanged，不启动模型。规则编辑重建基线，暂停/恢复保留原基线。

文件样本保存有界原路径/类型/长度/哈希清单，不保存正文。发生项保存该次清单与基线差异，提供最多 50 条 created/modified/deleted、总数和截断标志。独立任务通过 routineFiles 得到原变化；团队通过 `event.files.changes` 得到同一份数据，原 workflow.input 不变。文件名和内容都是数据，不授予新工具权限；执行仍使用原 Pi 文件工具和固定角色/目录。

变化基线在原工作受理或通知写入后才推进，失败不会吞掉变化。首次基线与原 Pi 事务一起保存。暂停发生在效果完成/定时回执之前时，复用既有 HTTP 变化观察的原任务/通知回查字段，携带固定文件清单；恢复先核对原受理再推进该清单，避免重复派活。不改变旧落盘字段，不建立第二套回执。已经受理的原工作继续原身份，即使后来文件再次变化。

## 验收

聊天保存 → 无模型基线/未变 → 实际文件变更 → 原助手读取/写材料 → 原聊天报告。原流程验证变化字段模板、人工等待、暂停/受理回执丢失/重启后接回和一份文件，恢复后的重复样本不派第二次。聚焦检查缺失/新增/删改/重命名、同长内容、越界/链接、状态排除和资源上限；跑原 Workspace、HTTP 观察与受影响例行回归。没有实时文件通知、云电脑、真实模型质量或操作系统事务快照结论。
