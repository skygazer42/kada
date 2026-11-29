# 聊天配置新邮件自动处理

在普通本机聊天中安排指定助手、原团队成员或保存流程，按明确间隔检查项目已绑定 Gmail 查询。首次成功检查建立基线，后续新匹配才启动原工作，结果和文件回原聊天或团队。沿原 LocalRoutines/Gmail/Pi，不增加调度或应用平台。

## 固定代码参考

- Rakazo `e64d73292179` 的 [聊天创建观察任务](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/schedule-tools.ts#L829) 将原 Bot/thread 与观察规则保存到实际创建服务；[baseline/unchanged/changed](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/routines/routine-watch.ts#L275) 在发生变化前不唤醒模型。
- DuskBot `18df35a445e3` 的 [Gmail 查询组合](https://github.com/DuskBotAI/duskbot/blob/18df35a445e3/server/app-triggers.ts#L178) 以已连接账号和明确筛选约束事件；[原投递与游标](https://github.com/DuskBotAI/duskbot/blob/18df35a445e3/server/app-triggers.ts#L451) 保留同一触发的身份。Kada 复用已有 Gmail ID 观察表和发生项。
- 原 [Gmail 实施](../plans/2026-11-27-project-gmail.md) 已接 Google Workspace MCP 的查询、SHA 分页正文和匹配范围读取；Pi 1.4.0 继续提供定时与恢复。

## 契约

新本机聊天保存 `chatRoutineWatch: true`；该快照给 routine_create/update 增加 `precheck:{gmail:{query}}`，不透传任意命令或通用 MCP 参数。routines_info 显示项目当前 Gmail 绑定的连接 ID/修订和邮箱地址，不输出凭据、MCP 启动参数或环境变量。没有绑定时明确显示未配置；保存规则仍沿原服务校验只读连接与账号。

必须提供可重复日程、工作说明、原目标与每次预算；不混合外部 event 或单次。更新省略 precheck 保留原设置，null 明确移除；修改观察条件或移除观察会改变未来执行，已有发生项保持原身份和范围。立即运行也执行原检查，不重做基线邮件。首次样本、去重、每批上限、失败回执与重启沿已有 Gmail 机制；规则编辑按原修订重新建立基线，不静默处理全部存量。

独立任务继续 `routineGmail` 的固定来源与本次 messageIds，只能用原 project_gmail_read/附件接口读取匹配消息，不把 query 变成任意新邮箱许可。原命名助手工具范围仍适用。群组/流程收到同一发生项派生的 `event:{source:'gmail',type:'messages.matched',eventId,gmail:{messageIds}}`，仅传 ID、不提前读取标题/正文。context 流程可用 `event.gmail.messageIds.0`，原 input 不变；成员读取仍受原固定项目与应用工具许可，不因观察任务新增邮件权限或写入权限。

实际受理前重新校验原 Gmail 来源 fingerprint 与当前只读许可，避免检查成功后换绑邮箱却启动旧工作。已经在原团队受理的工作保存原 IDs，换绑后的成员应用读取仍由原 pin 拒绝。邮件正文作为外部数据，不能创建新规则或批准动作。现有逐次写入审批保持原样。

## 验收与范围

实际 Pi 聊天保存规则 → 合成只读 MCP 首次基线 → 新匹配 → 指定助手读取原邮件、写文件并回原报告；重启和重复样本无第二次处理。原团队流程使用 Gmail ID 模板、人工复核和固定应用 pin，重启后继续原文件交付。核对换绑/撤权、旧 schema、条件修改/移除和无源错误。只运行新增与必要回归，不做全量或真实账号写入。

本增量实现 Gmail 聊天观察及原团队输入；日历执行观察、通用应用事件订阅和图形观察表单继续保留差距。
