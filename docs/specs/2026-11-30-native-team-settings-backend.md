# G11 原生团队定义管理后端

状态：BA 后端、原生 Android/iOS 与主人授权/CLI/菜单源码已接入，未测试、编译、检查或运行服务；不能据此声明可用。

## 固定实现出处

Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be`（Apache-2.0）的实际 `apps/web/src/pages/space/GroupPanel.tsx` 及 `packages/db/src/spaces/groups.ts`，完整原文件保留在 `third_party/Rakazo/native-team-settings-source/`，出处、差异与原 LICENSE/NOTICE 见 `NATIVE-TEAM-SETTINGS-SOURCES.json`。

原 GroupPanel 的 MemberPicker/validSelection/CreateGroupForm 管理实际选中成员、保留已选身份和名称校验；原 groups.ts 的 assertSpaceBots/createGroup/updateGroup 验证 actor 所在 space、成员集合、expectedBotIds 和原数据库事务。本批把真实选择和作用域边界适配成当前 Kada 的原助手项目、固定助手修订及原团队 revision，不复制 donor Prisma、数据库或 group runtime。

原 donor updateGroup 可在移除成员时取消该成员正在运行的工作；本项目明确采用父级 `updateRoom(...,false,true)` 的 idle-only 合同，拒绝进行中的定义变化，不中止原 Pi 工作。原操作回执读取使用现有 native metadata receipts，不声称 donor 有这套相同回执实现。

## 独立管理授权

RemoteDevice 增加可选 `sharedTeamProjects:string[]`。主人通过 `RemoteDevices.setSharedTeamProject(accountId,deviceId,canonicalProject,shared)` 明确授予或撤回该项目团队定义管理；不存在默认值，现有设备、凭据和历史保持原记录。其他 `sharedAssistantProjects`、`sharedThreads`、团队 replies/files、组织 participant 等权限都不推导此字段。

此管理授权只允许在该项目列出最小团队定义、列出可选原助手名称/修订、创建或编辑同项目团队。不会自动登记组织资源、分享新团队聊天、派工、工作流、历史、附件或动作权限；这些继续由各自原分享入口处理。普通配对 API 仍用当前 pairing/actor，不能在 body 自报账户、设备或目标路径。

每个目录、state、写入、回执都通过同一 `withPairedDevice` 取得实际原设备及当前组织门禁，再检查其明确 sharedTeamProjects。项目必须仍为原 canonical Workspace 且是同一原助手项目，目录 id 由 canonical project 的 SHA-256 派生，不能拿其他 grant 代替。

## 真实 API

- GET `/remote/api/team-projects`：当前明确项目目录 `{id,project}`，项目名沿原受限路径展示。
- GET `/remote/api/team-projects/:projectId/state`：`{projectId,teams,roles,minMembers:2,maxMembers:8}`。teams 只给 id/title/revision/control/editable 和成员 id/name/revision；roles 只给 id/name/revision/archived。
- POST `/remote/api/team-projects/:projectId/teams`：严格 `{requestId,title,members:[{id,revision}]}`。
- PATCH `/remote/api/team-projects/:projectId/teams/:teamId`：严格 `{requestId,revision,title,members:[{id,revision}]}`。
- POST `/remote/api/team-projects/:projectId/receipts`：严格 `{kind,requestId,teamId?,body}`，update 必须带 teamId，create 禁止 teamId，body 必须为同一原创建/更新完整正文并包含相同 raw requestId。

title 为当前 native 单行 1–80 字符；成员 2–8 位、ID 不重复、完整正修订，禁止 workspace、tools、model、预算、权限和任意其他字段。更新整个期望成员列表，不从当前目录自动补新成员或采用后来修订。JSON 请求最多 64 KiB，原字符串脱敏与受保护凭据拒绝继续有效。

state 和写入应答不包含项目路径、指令、模型、工具、凭据、预算或团队正文。已有跨项目团队仍可列最小名称/成员，但 editable=false，不能经此管理器升级成跨项目授权；停用、归档或其他非当前本地团队也不可写。当前是否有 running/queued 工作的最终判断由原运行时在更新受理时完成。

## 原操作身份与保存

原请求命名空间为 `phone-team-` + SHA-256(JSON.stringify([pairingId,canonicalWorkspace,rawRequestId]))，客户端仅保存/发送 raw requestId，成功应答保留 raw projectId/kind/requestId 用于精确匹配。内部 body 保持原 members 的 `{id,revision}`，不插入 workspace 干扰原指纹。

写入先查原 `teamSettingsReceipt`。已有同一原记录时沿原创建/更新重放，不被后来角色修改或归档误当新写入；同 ID 不同 target/body/revision 返回冲突。没有原记录时，新建及新增/改版成员逐个 `assistants.select(project,ref)` 核对当前同项目、未归档原助手版本；更新中保留准确既有 id/revision 的成员仍使用原 pin，不因改名自动升级。更新还核对原 room 与原成员都属于这个项目。最终创建调用 `createTeamSettingsRoom`，更新调用 `updateRoom(teamId,fields,{workspace,requestId},false,true)`，由原 Pi/team metadata/操作 CAS 和 idle gate 执行。

成功仍是最小原 room summary，加原 projectId/kind/raw requestId；有效 no-op 可以保持输入 revision，实质变化为下一修订。原创建 metadata receipt 和原 `roomEditReceipts` 是确认依据，不能从最新同名团队或当前 revision 推测这次请求成功。

回执只返回 `{projectId,kind,requestId,teamId?,result:null|{id,revision,recorded:true}}`，从原原生 metadata operations 读取；没有新数据库、ledger、创建或任务副作用。旧记录在后来修订/角色变化后仍可读，但当前配对或项目管理 grant 撤回后拒绝，原 peer 不转给新配对。

## 父级接线与后置验收

主人 authenticated `/v1/remote/(un)share-team-settings`、CLI `remote share-team-settings|unshare-team-settings 项目绝对路径 账户ID 设备ID`、两端“管理 → 团队设置”和原 runtime creation receipt/idle gate 已接入。创建时在原 metadata 原子保存初始 summary/原请求指纹；回执读取不打开 Pi 会话，创建重放返回原初始结果而非当前已修改团队。接口合同见 `.harness/native-team-settings-backend-integration.md`。

只保存 `test/native-team-settings.test.ts` 的独立 grant、最小目录/应答/回执、原创建/更新和后来成员变化、未知命名空间/错 body/重复成员/跨项目字段拒绝场景源码，未运行。没有测试、编译、类型/语法/扫描/审查/完整性或验证命令；没有真实 provider/模型/账号/设备/浏览器/服务、安装、启动/重启或部署。原生 UI、idle/恢复/撤权/并发/多设备实际运行和完整 G01–G13 统一验收继续保留。
