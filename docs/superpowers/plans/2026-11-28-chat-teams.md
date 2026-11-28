# 聊天组队与派活

**Goal:** 普通本机聊天选择当前项目的已有命名助手，创建团队、派发实际工作并自动收到原团队结果；可查询既有团队和原工作。

**Architecture:** 新增 `teams_list/team_create/team_send/team_result` 薄工具，配置与执行继续用原 room API、成员工作目录、Pi 会话、文件、交棒和预算。团队创建按原聊天/Pi 工具任务生成稳定 UUID；每次派活生成稳定 requestId。真实用户输入在受理边界再核对。群组原 turn 保存来源聊天与每次预算，完成/失败报告复用现有 ThreadReports，但以 `kind: room` 和每次 reportId 区分，不能假称已通过独立 Goal 验收。

## 代码参考

- [Rakazo create_group handler](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/runs/tools/run-tools-fleet.ts#L249) 调 [createFleetGroup](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/fleet-tools.ts#L739)，持久保存原成员和 thread。
- [Rakazo handoffToGroupBot](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/bots/group-handoff.ts#L25) 核对原范围并保存真实消息/run，再于 [L229](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/bots/group-handoff.ts#L229) 唤醒。
- [OpenMausBot coordinate_bots](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L174) 的派活与原会话回传语义；Kada 使用已有 ThreadReports，不引入另一个协调内核。
- 已安装 Pi 1.4.0 的工具任务与原 `assistant-peers.ts`/`assistant-rooms.ts`：稳定受理、逐次预算与 `abortTask`，不从抛错推断模型调用已经停止。

## 范围与实现

- [x] `test/chat-teams.test.ts` 先验证聊天建组、原项目文件实际产出、自动回传、同团队多次报告、重启去重、越界与报告不能授权新动作、单次预算到限。
- [x] `src/chat-teams.ts` 提供四个工具。创建成员只取当前项目的原 ID/修订，目录固定当前 workspace，工具权限仍取原助手。创建不执行；派活需要明确 objective、当前群组修订、成员与每次预算，可带原项目附件。
- [x] `runtime.ts` 固定新聊天的 chatTeams 能力，核对原用户提交，沿原群组受理/查询。`assistant-rooms.ts` 将每次预算扩展到聊天派活，保留现有 routine 状态兼容；保存原回传归属，公开完成/受阻结果可恢复。
- [x] `task-threads.ts` 区分原独立报告与 room 报告，保留旧键和旧内容语义。自动报告只允许文本回复，忙碌/待答沿原行为；`chat.ts` 不把团队结果显示成独立核验任务或无效 /attach 指令。
- [x] 四项聚焦验收、相关独立报告/例行/终端回归及原群组取消回归通过；构建、提交扫描和笔记格式检查通过。仅同步 Fork。

此首批实现保持历史 `chatTeams: true` 的同项目限制。后续已通过[跨项目目录和明确 scope](2026-11-28-chat-project-teams.md)扩展新聊天，成员应用已接[原项目读取](2026-11-28-member-applications.md)及[逐次审批写入](2026-11-28-member-action-approvals.md)。团队编辑聊天入口仍待扩展。文件访问与公开回传继续受原成员工具和工作目录限制；私有登录问题不进入回传。测试限关键流程，不扩大到全量。

## 审查修正与证据

初次源码审查发现：旧群组根目录相同但成员工作目录不同，仍可被聊天调用；取消群组也未在关闭前收集原已受理工作的中断报告。实际回归分别先观察失败，再修正同 workspace 的列表/受理谓词，以及取消结清后、关闭前收集报告。当前四项聚焦测试通过，涵盖混合目录团队不可见/不可派活、活跃与排队工作取消后都回原聊天且不启动排队模型。原群组取消回归也通过。

两项修正的独立只读源码复核未发现原问题仍有重要阻断。复核没有运行测试，实际结果以上述原生 Pi 验收为准。

此前三项新功能与 18 项相关报告、群组例行和终端回归共 21 项通过；审查修正后聚焦测试为四项。实际模型为脚本化 provider；真实模型理解质量、真实账号与实体设备不属于本轮已验收证据。
