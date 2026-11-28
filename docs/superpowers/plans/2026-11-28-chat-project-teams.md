# 聊天跨项目团队

**Goal:** 普通本机聊天发现已登记项目助手，选择原 ID/修订/目录组队，再在成员各自范围内实际工作并回原聊天。现有群组的跨项目派活同样须声明精确成员范围。

## 固定代码参考

- [OpenMausBot room-targets](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/index.ts#L13711) 返回可达助手/群组、workingFolder，并说明各成员使用自身环境和权限；[coordinate-bots handler](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/index.ts#L13692) 验证原目标并经 handoffFiles.coordinate 发起真实协调及文件交接。
- [Rakazo createFleetGroup](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/fleet-tools.ts#L739) 保存成员和原 thread；[handoffToGroupBot](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/bots/group-handoff.ts#L25) 保存原消息、队列和工作归属。Kada 继续用原 room/turn/成员会话与文件交棒，不新增内核、调度或权限数据库。

## 契约与落点

新聊天 `chatTeams: projects` 版本提供 `team_directory`，只读取已登记、未归档助手的项目/身份/公开说明和工具数量，不扫文件、不读取私有记忆/凭据或完整指令。选择前可查看真实项目根；保存时仍核对目录与助手修订。

`team_create.members` 可明确给出原助手 workspace，省略仍用发起项目。群组根目录固定发起聊天，成员各自在原目录、模型、Skill、应用及工具范围执行。创建本身不启动工作。

`teams_list` 可预览同根目录的跨项目群组，标注需要完整 scope。`team_send.scope` 是所有成员的精确 `{id,revision,workspace}`；跨项目组缺少该范围或不匹配就拒绝新受理。原请求由 Pi 工具意图持久化，原 turn 回执先于后续配置冲突重放；新请求继续核对当前群组修订及完整范围。无额外绑定表或长期授权。

历史 `chatTeams: true` 会话保留同目录工具 schema、列表与受理限制，升级不扩大旧范围。内部回传与 paired 输入不能使用 owner 目录或发起工作；跨项目结果仍是群组公开结果，文件与私有数据沿原交接语义。

## 实施与验收

- [x] 聊天目录/选择/跨项目原文件读取、交棒和实际写入/回传；已有混合群组缺少 scope 拒绝，群组变更阻止新旧范围调用；旧会话保持原限制；重启/原受理回执去重。
- [x] `assistants.ts` 提供不含私有指令和操作回执的已登记目录，每页最多 50 个；`chat-teams.ts` 按新旧能力版本扩展 schema 与工具说明。
- [x] `runtime.ts` 复用 `pinParticipant/createRoom/sendRoomMessage`，完整声明范围只参与新受理校验，保留原 turn 的稳定身份与预算。创建群组沿既有 requireAdmission 钩子重新核对原用户输入，原 routine 钩子保持兼容。
- [x] 两项聚焦与 8 项受影响团队/群组回归共 10 项通过；类型、构建、提交扫描及笔记检查通过。独立只读源码包复核未发现具体阻断问题。仅同步 Fork；无全量、真实应用或模型质量结论。

当前覆盖同一 owner 本机的已登记项目，团队仍属于发起项目。跨用户组织、其他主机、群组编辑聊天入口继续保留差距。

## 已观察结果

两项新流程和相关聊天团队/群组交棒/成员回归共 10 项通过，类型、构建和提交扫描通过。跨项目真实文件效果保存在各自临时 workspace；原请求在效果完成、群组更名后再次调用仍为同一 turn/消息，不重复写入或回传。重启保留原报告，来源目录不披露私有指令或归档助手，内部报告也不能调用目录工具。旧 `true` 会话仍无目录工具，新 scope 参数被原 schema 拒绝。未跑全量、真实账号或真实模型质量验收。

独立复核只检查提供的源码包和相关原受理片段，未发现具体正确性、权限、生命周期或重放阻断问题；它没有读取工作区或运行测试，不等于全仓审查。
