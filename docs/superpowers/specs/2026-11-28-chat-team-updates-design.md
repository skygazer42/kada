# 聊天修改原团队

## 目标和源码

用户要求继续优先对齐参考项目核心能力。本项让本机普通聊天能够重命名已有团队、增加/移除成员、明确选择成员的新修订，保存后继续使用原群组和历史。参考固定版本 [Rakazo prepareUpdateGroup](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/fleet-tools.ts#L192) 固定原成员/增删提案，[updateFleetGroup](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/fleet-tools.ts#L796) 用 expectedBotIds 提交并处理取消的原工作，[正式 handler](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/runs/tools/run-tools-fleet.ts#L254) 执行该原请求。

Kada 沿原 Pi durable 1.4.0 的工具意图/任务身份，复用 updateRoom、原组修订及原 abortAll。没有新 Agent、群组库、数据库或调度器。

## 契约

新本机聊天保存 `chatTeamEdits: true`，提供 `team_update`；旧会话无字段时不增加工具，后台同样检查该能力。输入为 team_id、当前 revision 和可选 title/members，至少指定一项。members 是所需的完整 2–8 人列表，保持原上限；用 teams_list 读取原成员，team_directory 选择精确 ID/修订/项目。省略 members 保留原配置，不因重命名重新读取角色设置。

只允许修改当前项目根下的原本机群组，原 owner 输入必须仍有效。报告、成员输出、paired/shared 输入不能授权编辑。新增跨项目成员必须使用已登记的精确项目目录；不能用名称、任意子目录或默认项目推断范围。保留成员沿原 ID/修订/实际目录及工具/应用/浏览器/Skill 快照；列表中补全显示的同项目 workspace 不得把原无 workspace 的成员悄悄改成有原生文件权限的成员。明确选新修订才重新固定角色。

修改只配置，不派活、不补预算、不改已有流程/规则引用或共享许可。群组 ID、历史和控制权保留。仅重命名不终止已受理回合；移除或替换当前/后续固定成员时，沿原 updateRoom 中断对应原工作和待答，晚到决定不能推进。后续派活仍需新修订、完整 scope 和明确预算；旧流程和日程引用不得自动追踪新团队。

## 回执和恢复

以原 sourceTaskId/工具任务 ID 识别编辑，将规范化提案摘要和公开结果与群组元数据同一次 atomicJson 保存。重放先核对原来源/内容，再返回原回执，先于当前群组修订或新角色目录检查。相同请求不重复加修订或重配成员；同一请求不同内容拒绝。无实际变化的合法请求保留原修订，并保存原回执。

回执只含原 roomSummary 的公开字段，不含完整指令/应用/凭据；从 publicTaskMeta 排除内部编辑回执。保持原 thread 编辑的记录方式，不另建存储。跨 Pi 与文件的修改仍沿原 updateRoom 顺序，中断先于组成员落盘；中断后的重试不恢复或重做原执行效果。

## 核心验收

少量原生 Pi 场景：修改等待中的原团队，保留旧成员配置，新增跨项目成员并在原目录执行/交付；旧待答、旧日程修订拒绝；报告不能编辑。无效修订/人数/重复成员/项目和旧会话拒绝。实际 SIGKILL 在组配置和回执已保存、原工具尚未回报时恢复，即使后来更名和角色变更，也返回原结果且不再次改组。相关回归中的宿主预算终止漏回传需沿原收尾路径修正，确保本轮已终止工作立即进入原报告队列，不靠重启补交付。

跨 owner/主机管理、图形群组编辑和提高成员上限不在本增量；真实模型意图理解及账号验收不由合成流程推断，总目标继续 active。
