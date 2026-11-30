# 便携模板库源码移植

G13 接入本机 owner 模板库和显式组件安装：读取他人提供的 OpenMausBot 便携文件夹，预览、保存、检查版本摘要、导出和撤回；另一个明确安装请求把选定角色、Skills、playbooks、来源团队及暂停日程交给原 Kada/Pi 服务。本批仅写入源码，未运行测试、编译或检查；早期编译记录不代表当前代码。[组织策略](2026-11-29-organizations-port.md)已接配对账户的只读目录与独立文件许可，远程申请与本机批准沿原安装服务接线，跨主机目录同步仍待做。

## 真实代码出处

固定 [OpenMausBot 3aec210054cdbafec0701100796335f0de1a5b8e](https://github.com/milind-soni/OpenMausBot/tree/3aec210054cdbafec0701100796335f0de1a5b8e)，Apache-2.0，未包含 `enterprise/`。

| 实际上游文件 | 使用位置 |
| --- | --- |
| `shared/package-format.ts` | 原 v1/v2/v3 包校验、引用/大小/秘密检查及 `trust: file` 发布者处理 |
| `shared/share-folder.ts` | 原 bot.md/team.md、Skill 辅助文件、图片、前置 YAML 与便携文件夹读写 |
| `shared/skill-files.ts`、`skill-md.ts`、`redact.ts`、`bot-profile.ts` | 保留原 Skill 文件名、内容、秘密与文本上限校验 |
| `packages/phone-protocol/src/{routine-schedule,tool-groups,share-card}.ts` | 原格式依赖，不接上游 Agent 或手机运行时 |
| `packages/phone-protocol/src/wire.ts` | 仅提取原 `MAUS_COLOR_NAMES` 常量，不复制所有通信协议 |
| `server/share.ts` | 提取实际文件夹 reader/writer，不引入原 host 服务 |
| `server/atomic.ts` | 提取原原子写入及 Windows rename 重试，不引入性能统计 |
| `server/team-templates.ts` | 原目录、上一份保留、目录条目与列表实现；已存在而损坏的索引改为明确失败 |
| `server/package-import.ts` | 提取原 `memberFromAgent` 的 persona 映射；安装改接原 Kada Assistants、Pi SkillStore 与群组入口 |
| `server/presets.ts`、`server/routes/bots-create.ts` | 参考 Preset 白名单、目录条目及创建覆盖规则，映射到同一模板目录、Skills 和具名助手，不复制另一套 store/host |

14 份完整原始文件经原 Git blob 校验，保存在 `third_party/OpenMausBot/share-source`；逐文件摘要及必要改动见 `SHARE-SOURCES.json`。实际编译模块在 `src/ports/openmaus-share`，Kada owner 接口与安装适配在 `src/template-library.ts`、`src/template-install.ts`。新增直接依赖仅为已使用版本 `yaml` 2.9.0 和 `zod` 4.6.7。

## 入口与摘要

CLI：`templates list`、`templates preview FOLDER`、`templates inspect SLUG`、`templates add SLUG CHANGE.json`、`templates export SLUG CHANGE.json`、`templates remove SLUG DIGEST`。后台 capability 为 `template-library`。

保存配置包含绝对 `folder` 和预览返回的 `digest`；替换已有条目还需其当前 `expectedDigest`。导出配置包含当前 `digest`、工作区内的目标 `path`，工作区用 `--workspace` 或配置中的绝对 `workspace`。目标存在不同内容时拒绝覆盖。摘要绑定经原 package gate 读取、便携 writer 规范化后的完整文件路径、长度和字节摘要，不按本机语言排序。

对应 owner API：GET `/v1/templates`，POST `/v1/templates/preview`，GET/PUT/DELETE `/v1/templates/:slug`，POST `/v1/templates/:slug/export`。这些路由位于原 daemon owner 认证之后；配对 token 或来源包的 `publisher` 字段不能取得目录管理权限。模板库存储于本机 dataDir 的 `template-library` 子目录，不写原任务/历史、角色、应用账号或已启用 Skill 配置。

## 保留与未完成

替换和撤回沿原实现保留一份 `<slug>.previous` 文件夹，较早的 previous 会被替换；这不是无限版本历史，也尚无回滚操作。每次读取都重新过原包门禁；本地文件后来变化不会因“已在目录”而被信任。原包中供应商日程和审批字段只是模板数据，不启动工作或继承授权。

`test/template-library.test.ts` 已准备便携 Skill 辅助文件/角色往返、旧摘要拒绝、上一份保留、路径拒绝、损坏索引保护，以及实际安装、原提交后中断恢复和 Skill 审阅后改字节保护，未运行。G05 配对组织只读共享已接线；远程安装、跨主机目录、包自动更新/回滚及其余模板组件仍待实现和统一验收。

## 显式安装到原服务

`templates install SLUG PLAN.json` / POST `/v1/templates/:slug/install` 使用当前 `template-install` capability；`templates installation REQUEST_ID` / GET `/v1/template-installs?workspace=...&requestId=...` 读取同一安装回执。

计划含原 `digest`、稳定 `requestId`、目标 `workspace`，以及明确选择：

```json
{
  "requestId": "install-research-1",
  "digest": "替换为预览返回的完整摘要",
  "agents": [
    { "key": "researcher", "name": "我的研究员", "tools": ["read"], "skills": ["portable-evidence"] },
    { "key": "reviewer", "name": "我的复核员", "tools": ["read"], "skills": [] }
  ],
  "skills": [{ "name": "portable-evidence" }],
  "team": { "title": "研究协作", "members": ["researcher", "reviewer"] }
}
```

角色 key 和 Skill 名必须来自该包；团队是用户明确选择的 2–8 个角色组成的新 Kada 群组。角色使用明确工具表及目标项目默认模型，来源包不能授予凭据、应用连接、电脑权限或自动审批。模型、浏览器与应用仍沿原设置入口配置。可用 `instructions`、`description` 或 `memoryScope` 明确调整导入定义；超过 Kada 原字段或 Skill 文件上限时，预检查明确拒绝，不静默截断。

源文件先固定在目标工作区 `.kada/template-imports/<请求内容摘要>`，每个 Skill 再用原 Pi 文件树版本检查，原 importVersion 在复制前复查该审阅版本。原角色创建回执和群组请求 ID 防止提交后断线造成重复。安装业务回执位于 dataDir 的 `template-library/installations`；只保存选择结果、原项目/摘要和进度，没有新执行器或后台调度。部分失败不删除已经创建或被用户编辑的配置；原请求重试沿原服务回执接回，后来编辑的角色会明确阻止旧安装继续覆盖。

完成只指这份明确组件选择，回执 `notInstalled` 列出未选择及未映射组件，`adaptations` 说明与原生行为的差异。目录撤回阻止新的安装；已受理安装保留审阅过的副本，既有实例不被静默删除或升级。Skills 使用原 owner 管理目录与启用规则，已有 authored Skill 和原禁用状态不能被导入绕过。现有会话要使用新角色时仍通过 G01 的显式名单刷新接入，不自动扩大旧任务范围。

## Playbooks、来源团队和暂停日程

沿固定 `server/package-import.ts` 的 `playbookByKey`、群组成员映射及 `enabled: false` 安装流程适配，实际代码在 `src/ports/openmaus-share/native-components.ts` 和原安装器，不引入上游 store 或 RoutineManager。预览额外返回组件 key、成员/负责人和来源日程。安装计划可增加以下选择，示例 key 必须来自实际包，团队成员及日程负责人须同时选入 `agents`：

```json
{
  "playbooks": [{ "key": "evidence-guide", "name": "imported-evidence-guide" }],
  "rooms": [{ "key": "research-room", "title": "研究协作" }],
  "routines": [{
    "key": "daily-brief", "runOn": "local", "timeZone": "Asia/Shanghai", "overlapPolicy": "skip",
    "budget": { "maxEstimatedCostUsd": 0.5, "maxDurationMs": 600000, "maxTotalTokens": 20000 }
  }]
}
```

角色选择增加 `playbooks: ["evidence-guide"]` 后绑定相应版本固定的原生 Pi Skill。`SKILL.md` 保留摘要，完整触发词写入 `TRIGGERS.md`，完整说明按 UTF-8 文件上限分片并要求按顺序读取，不静默截断。转换目录 `.kada/template-playbooks/<请求摘要>` 与原审阅副本分开；已有文件不同或夹入额外文件时拒绝导入。

`rooms` 创建包含完整来源成员的 2–8 人原生团队。源 bulletin/defaultResponder 保留在审阅副本及回执说明中，不改变 Kada 原生成员派工行为；单人或超大团队明确拒绝，不裁剪成员。原 `team` 字段仍可创建用户自行选员的额外团队。

日程通过原 `LocalRoutines` 的 Pi 文档事务创建为 `paused`，创建时不写执行计时任务。原生任务/团队 ID、成员修订、预算和后续 resume 门禁继续生效；暂停的一次性导入规则可经原 resume 接口恢复，时间必须仍在未来。来源 daily/interval 缺少时区，需明确提供 IANA 时区；daily 的 weekdays 转为原 cron，cron 保留源时区，once/interval 保留原时间。来源 cloud 仅在明确选择 `runOn: local` 时转到本机，使用计划指定预算和 skip 重叠，不继承自动启用或开机执行。

回执增加 `playbooks/rooms/routines` 到原生名称、版本及 ID 的对应，旧回执继续可读。原请求重试不会重置后来修改或启用的日程，也不删除部分安装结果。连接和 Preset 后续映射见下节；外观/种子记忆、远程安装和升级/回滚仍未映射，本批未实际执行安装入口。

## 连接槽与 Preset

本增量另保留相同固定提交的 `server/presets.ts` 和 `server/routes/bots-create.ts` 完整源码，没有运行新增文件的摘要、完整性或编译检查；早期 14 份文件的校验记录只属于早期批次。

`templates presets` / owner GET `/v1/template-presets` 从同一模板库列出 Preset，包含来源 slug、完整 digest、包 ID/版本、Preset key、人设正文有无及建议 Skills/playbooks。撤回来源模板后不再列出该条目；完整内容通过原 inspect 查看，不另存一份 registry。原预览另返回连接用途、HTTP/SSE 地址和所需 header 名称，不含本机凭据。

安装计划可增加以下选择，key 均须来自实际包：

```json
{
  "connections": [{
    "key": "issue-server", "id": "imported-issue-server",
    "headers": { "Authorization": "KADA_ISSUE_SERVER_AUTH" }
  }],
  "presets": [{
    "key": "research-starter", "name": "我的研究助手", "tools": ["read"],
    "skills": ["portable-evidence"], "playbooks": ["evidence-guide"]
  }]
}
```

与原 `requestId/digest/workspace` 及根 `skills/playbooks` 选择合并；仅安装 Preset 或连接槽也可受理。新 capability 为 `template-components`，表示代码接口存在，不表示通过验收。

连接沿原 `package-import.ts` 的禁用槽分支登记到现有 `McpTools`。原 `valueNames` 中每个 header 必须恰好映射到一个环境变量名，无 header 的槽传 `{}`。安装不读取变量值、不登录、不发现工具、不访问供应商或启用连接，不授予助手应用工具。地址和传输协议保留来源内容，继续满足 Kada 原生地址约束；带查询串/片段的源地址由原生规则拒绝，不自动移除或改写。后续配置环境、选择工具和授权沿原 MCP 入口进行。

原 `configure` 的可选创建请求标识在同一原生队列内保护新 ID：只有原请求和完整定义相同才能重放，别的请求占用或修改时拒绝，不覆盖已有设置。普通配置调用仍沿原行为；重试不清除后来启用的状态或权限。回执 `connections` 记录原生 ID、修订及当时启用状态。

Preset 沿原 `Assistants.previewCreate/create` 创建新具名助手，名称/工具由计划明确指定，使用项目默认模型。省略 `skills/playbooks` 时采用该 Preset 的建议清单，但每个依赖仍须明确选入根安装计划；空数组明确不采用建议。正文缺少时须提供 `instructions`，超过原字段限制时拒绝，不截断。外观/种子记忆留在原包与回执差异说明，不导入审批、浏览器、电脑、MCP 授权或模型设置；`presets` 回执单独记录助手 ID/修订，避免与 agent key 混淆。

新实例通过原助手/会话/团队入口使用，来源团队及日程仍引用源 agents，不自动用 Preset 实例替换成员。本增量未执行测试、编译、检查、真实安装、服务重启或部署；远程申请及宿主批准见下节，升级/回滚、默认人设设置和外观/记忆迁移仍待做。

## 远程申请、本机批准和原生安装

代码参考同一固定提交的 `server/package-import.ts` 组件/依赖映射，以及 `server/org-library.ts` 的固定发布版本、`adding` 意图和受理后继续安装流程。后者完整源码另保留，未计算或核对新文件摘要。Kada 的配对身份、一次宿主批准、目标项目和原生写入入口属于协议适配，不复制上游云目录、数据库、同步调度器或 Agent host。

配对门户增加 `/remote/templates`，从已共享模板选择助手、Skills、作业说明、来源团队、暂停任务、禁用连接槽或 Preset。提交只包含原 key、稳定请求 ID 和原 digest；团队全体成员、任务负责人以及角色/预设的 Skill、playbook、连接依赖沿原引用补齐，再交宿主审阅。来源团队超出原生 2–8 人或依赖超出单次安装范围时明确拒绝，不裁剪成员。申请人不能指定本机目录、审批模式、工具权限、变量取值或模型。

当前配对设备必须继续拥有该模板的 files 授权；仅目录预览不能申请安装。来源变更或撤回时，旧 digest 的申请不能创建或继续写入。请求同时绑定账户、设备、原配对世代及来源，设备重配不会接走旧请求；配对端只能读自己的请求、创建结果及取消仍待批准的原申请。

原工作台增加“模板安装”；`templates browser --workspace ROOT` 可生成同一项目入口。本机选择来源申请，审阅原组件，明确设置新助手名称和工具、同名 Skill 更新、连接环境变量名，以及每次任务预算和时区，再“批准一次并安装到当前项目”。安装设置沿同一 `templateInstallPlanSchema`，和原 installer/Assistants/Skills/MCP/团队/日程回执共用；配对端不会直接调用 owner 安装接口。

宿主 CLI：`templates requests`、`templates request ID`、`templates decide ID DECISION.json`，目标项目沿原 `--workspace`。GET `/v1/template-install-requests?workspace=ROOT` 列出待处理及该项目的申请，GET `/:id?workspace=ROOT` 读取原申请和当前来源，POST `/:id/decision` 提交一次决定。决定示意：

```json
{
  "action": "approve", "revision": 1, "requestId": "approve-install-1",
  "plan": {
    "agents": [{ "key": "researcher", "name": "我的研究员", "tools": ["read"], "skills": [] }],
    "skills": []
  }
}
```

`plan` 必须恰好包含原申请及其依赖；原 `workspace/requestId/digest` 由宿主项目、原申请和来源固定，不能塞入内层 plan 覆盖。拒绝请求使用 `action: decline`、原 revision 和稳定 requestId。先保存完整批准意图，再逐项原生写入；断线或部分失败按同一批准请求继续，不另起 ID、删改部分实例或清除后来授权。owner 读取保留原决定 ID/修订与计划，页面重开也可继续原请求。

配对 API：POST `/remote/api/shared-templates/:slug/install-requests` 申请，GET `/remote/api/template-install-requests` 或 `/:id` 读取，POST `/:id/cancel` 取消仍待批准的请求。每次原生写入通过当前 `withPairedDevice` 和组织绑定重新受理，并核对来源 digest；安装准备、副本和最后状态也沿相同门禁。请求队列先于配对/组织门禁，配对路由不反向持锁等待请求队列。

必要意图和进度保存在 dataDir 的 `template-library/install-requests.json`，上限 200 条，满时保留原历史并拒绝新记录。owner 浏览器用原一次票据、项目会话、Host/Origin 和 CSP；配对页用原设备会话。返回配对端的结果不含宿主路径、完整计划、凭据引用或内部错误，不自动赋予新实例访问权。日程仍暂停，连接首次登记仍禁用，原有回执重放时不重置后来的授权。

本批只写入源码和入口，未运行测试、编译、检查、真实账号/模型调用、服务重启或部署。跨主机目录自动同步、无人批准的远程管理、升级/回滚、默认人设和完整外观/记忆迁移仍未提供，完整 G13 未验收。

## 助手、Preset 与 Skills 的版本升级和回滚

本增量直接保留并移植固定提交的 `server/package-parts.ts`，只改变相对 import；从 `server/org-library-releases.ts` 提取原 `takesRelease` 函数。后者完整源码亦保留，原“来源 r / 本机上次写入 w”字段形状和判定不改；未对新源码运行摘要、完整性、类型或其他检查。新版处理的是已安装助手/Preset 的人设字段、已有 Skills/作业说明及其具名助手绑定，不把团队/日程/连接或所有 G13 范围称为已升级。

新安装回执增加原生角色初始人设和 Skill 绑定快照。旧完成回执继续可读且不改写，版次记录位于 dataDir 的 `template-library/versions/<原安装身份>.json`，固定原项目、安装请求和原回执内容摘要。没有初始快照的旧回执，仅在原角色修订仍与创建回执相同时采用当前字段；已被后来修改且缺少初始证据的角色默认保留，owner 可在明确审阅后选择冲突字段采用来源值，不把猜测当基线。

来源预览将同一 package ID 的明确 digest 缓存在工作区 `.kada/template-releases`，保留原包门禁与 Skill 文件版本。每个字段只有来源变化且本机仍等于上次 w 时采用新值；安装时明确选择的名称/人设覆盖，以及后来的本机编辑默认保留。来源超出 Kada 字段上限时列为未采用，不截断。来源删除的角色或 Skill 保留，未选择的新依赖列出缺口，不自动安装连接、变更工具/模型或提高审批权限。

受管 Skill 仅在当前 head 仍属于这份来源记录时升级；本机换过的版本、删除/被 authored 名称覆盖的 Skill 保留。本机和全局禁用状态不因新版本导入恢复启用。历史版本选择在原 SkillStore 队列内验证原版本和目标版本，复用原版本目录，不增加第二套 Skill 运行时。助手已有且仍属于模板的版本固定绑定随对应 Skill 更新；本机改变或移除的绑定保留，正常会话/团队仍通过原 G01/成员修订入口明确刷新。

owner CLI/API：

- `templates version-preview INSTALL_ID TARGET.json`：`TARGET` 使用 `direction: upgrade`、当前 `slug/digest` 和可选 `force` 字段路径，返回具体 before/patch、保留项、当前 revision 和 `previewDigest`。
- `templates version-apply INSTALL_ID PLAN.json`：沿相同目标加入稳定 requestId、原 revision 和 previewDigest，来源或受影响的原生配置变化时拒绝旧计划。
- `templates version-history INSTALL_ID` / `version-operation INSTALL_ID OP_ID`：读取当前版次、未完成操作和原始受理计划。
- `templates version-cancel INSTALL_ID CHANGE.json`：用 `operationId/revision` 停止已报错待续的原操作，保留已应用部分和未知结果，不自动删除或撤销配置。

对应 owner 路径为 `/v1/template-versions/:installationRequestId`、`/operations/:id` 及 POST `/preview`、`/apply`、`/cancel`，目标项目沿原 workspace。配对 token 不取得这些 owner 操作。升级目标示意：

```json
{
  "direction": "upgrade",
  "slug": "research-kit",
  "digest": "替换为该版本预览返回的完整摘要",
  "force": []
}
```

例如 `force: ["agent:researcher:instructions"]` 明确采用已审阅的来源人设，覆盖该字段冲突；工具、模型、浏览器等始终不在版本 patch 中。回滚预览使用 `direction: rollback`，不传 slug/digest，目标为当前版次操作之前的快照。仅恢复仍等于该操作写入值的字段或受管 head；操作后新增的本机修改保留。回滚也写入同一版次历史，原安装回执和此前版次记录不覆盖。

每次原生写入前持久化原操作、预期修订和稳定子请求，结果沿原 Assistants 更新回执或 SkillStore head 比较继续。未知结果留原计划与动作标记；结束后一次原子推进业务版次。取消未完成操作只记录已知已应用部分，未知结果继续列出，旧动作不会被新请求冒充完成。历史上限 32 条，与受管 Skill 的原版本上限相同，满时保留记录并拒绝新增，不清理用户历史。

本增量未测试、编译、检查或运行上述入口。团队/日程和浏览器后续接线见下节；连接版本、新增完整依赖、外观/记忆和跨主机目录继续保留为缺口，完整 G13 和 G01–G13 总目标仍未完成。

## 团队、日程及工作台版本管理

本批继续按原 `org-library-releases.ts` 的 rooms/routines 字段归属迁移，不照搬上游 store 或 RoutineManager。原安装回执补存团队标题/成员修订和日程原生定义；旧回执与旧版次仍可读，缺少基线且后来改过的实体默认保留。新元数据字段为可选，原已受理的版次操作仍执行原步骤，不因代码增加实体类型就扩展旧批准范围。

来源团队标题和日程目标文本、日程安排使用同一 r/w 规则，本机覆盖和后来编辑保留；来源删掉实体时不删除本机记录。来源预算、云路由、启动运行、审批和负责人/团队 ID 变化不覆盖当前本机设置。已完成/取消日程不重启。日程更新在原 Pi 文档事务中同时绑定原修订及原 paused/scheduled 状态；Gmail/日历沿原 watchSource 指纹核对原账户，不因模板更新悄悄换源。

暂停的周期规则可转换为仍暂停的一次规则，暂停的一次规则可改时间；这类更新不创建计时任务，也不要求先启动。已安排规则继续沿原 NativeClock 校验下一次时间，预算和其他本机条件保留。来源 daily/interval 缺少时区时沿用原任务时区，必要时通过 `timeZones` 明确提供，不取宿主隐式时区。无可用未来时刻或不能满足原生合同的来源安排列为未采用，不截断或悄悄改时间。

本次升级/回滚本身造成的助手、团队修订变化在同一版次中迁移到既有成员和日程目标，目标 ID 保留。之前已经失配的目标需要显式 `refreshTargets: true`；任务预览同时列出将采用的当前助手模型/工具/浏览器设置。团队走原 updateRoom 的窄适配：成员身份、顺序和项目保持一致，只更新人设及明确 Skill 绑定，保留原模型、浏览器、应用范围；工具取原范围与当前允许范围的交集，不引入新权限。声明 Skill 未变化时保留原固定文件，不重新申请浏览器或应用授权。

实体步骤沿原 Assistants、updateRoom 和 LocalRoutines 更新回执依次落盘，成员/日程所需的新修订从同一操作已提交的结果取回，不猜测某个最近版本。回滚恢复仍归属于原操作的标题、目标文本和安排；操作后的本机编辑保留，角色恢复内容使用新的原生修订，不试图把历史修订当成当前定义。已写入、待续和未知结果沿同一原操作保留。

`templates installed` / owner GET `/v1/template-installations?workspace=ROOT` 列出该项目原安装 ID。工作台“模板安装”新增已安装模板区，复用原项目票据与 Host/Origin/CSP；可选择同包来源或回滚当前版次，查看具体 before/patch、当前任务目标访问范围和保留项，再采用已列出的计划。冲突接受、时区和旧目标刷新改变后必须重新预览；未知结果保存原请求 ID/计划，重开后可继续原操作或停止继续并保留已写入部分。

同一项目浏览器路径为 `/template-installs/versions/:installationRequestId` 及原预览/应用/取消/操作子路由，只在 owner 项目会话中使用，配对端没有新增管理权限。原 CLI 目标可增加：

```json
{
  "direction": "upgrade",
  "slug": "research-kit",
  "digest": "替换为来源预览的完整摘要",
  "refreshTargets": true,
  "timeZones": { "daily-brief": "Asia/Shanghai" },
  "force": ["room:research-room:title", "routine:daily-brief:schedule"]
}
```

绑定保存工作流的团队可通过下述显式引用迁移选项继续更新；未选择时沿用原保留行为。连接版本、新增全部依赖、外观/种子记忆、跨主机目录与其余 G 项仍是缺口。各批均未运行测试、编译、检查、浏览器、真实模型/账号、服务重启或部署，所有新行为仍待用户指定的统一验收。

## 已保存工作流的团队版本引用迁移

升级及回滚目标新增可选 `migrateWorkflows: true`。owner 页面提供同一选项，修改选择即使旧预览失效；CLI/API 沿原目标 JSON 传入。该选项只迁移本次确有变更的已安装团队，不主动修复无团队变更的历史失配。此前已经失配的流程/任务仍须另选 `refreshTargets: true`，原请求不带新字段时不扩大已批准步骤。

流程定义仍归原 Pi `TeamWorkflows` 文档所有。预览固定流程 ID、原修订、原团队修订及完整内容摘要，原生迁移在同一事务内确认这些字段和实际团队结果，只增加流程修订并更新团队引用。节点、连线、模型设置、输入合同、画布及用户后来编辑的正文不被模板导入或回滚。业务版次仅保存摘要与修订，完整定义及原执行结果留在原生工作流回执，不引入第二份流程存储。

同一版次按 Skill、助手、团队、流程、日程依赖顺序执行。实际新团队/流程修订取自已提交原生回执；相同请求重放返回原结果，不再次增加版本。预览后用户改过流程则保留其内容并拒绝旧写入，原操作可继续或停止，已写入和未知结果继续保留。

团队下已安装或用户自行创建的 paused/scheduled 工作流任务，沿原 `LocalRoutines.update` 和来源指纹迁移团队/流程引用。非模板任务以 `linkOnly` 步骤列明，始终不纳入模板快照或字段归属；其原输入、预算、消息源游标、监控条件与暂停状态保留。显式完整成员 scope 仅同步同一成员 ID/项目的实际修订，不增加成员、工具或授权。签名 webhook 和 broker 订阅仍保留原任务版本栅栏，需在原来源管理页面重新审阅绑定，不静默继承外部投递权限。

运行中、排队或停止尚未确认的原团队工作阻止人设版本迁移，原已受理工作不被取消。普通 owner 主动编辑团队保持原行为。工作台预览区单列流程原版次、团队版次、节点数量、摘要和原文保留说明，并标出只同步引用的用户任务。

代码参考仍为 OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e` 的 `server/org-library-releases.ts` 中 `takesRelease`、`rooms()`、`routines()` 和 `server/package-parts.ts`。Pi 工作流引用迁移是沿该原字段归属规则的必要本项目适配，不声称原项目包含 Pi 流程实现。原始源码、许可和差异清单保留。验收用例源码包含实际原生升级/回滚、非模板暂停任务、原输入/预算、正文摘要不变、原回执重放及后来编辑保留，当前全部未执行。

## 新增 Skill / playbook 依赖

移植同一固定源码 `server/org-library-releases.ts` 的 `InstallUpdate.skills()` 新依赖分支及原 `package-import.ts` 的依赖绑定：新版增加的 Skill 可以加入，但用户已移除的依赖不恢复、原禁用状态不改变。Kada 使用 owner 显式选择代替目录自动采用，原 Pi SkillStore、固定文件字节及角色版本更新继续承担执行。

升级目标增加可选 `dependencies`，仅接受来源中实际存在的 Skill/playbook。例：

```json
{
  "direction": "upgrade",
  "slug": "research-kit-v2",
  "digest": "替换为已审阅来源的完整摘要",
  "dependencies": [
    { "kind": "skill", "key": "new-evidence" },
    { "kind": "playbook", "key": "new-review", "name": "new-review-guide" }
  ]
}
```

每项来源身份和本机名唯一；原安装已管理的项不重复新增，已有 authored/discovered/managed 同名 Skill 明确拒绝，不接管其字节、head 或禁用状态。playbook 沿原完整正文分片和 TRIGGERS 文件映射，新增的 Skill 及全部辅助文件沿原包导出和版本摘要固定。来源内容变化时旧预览不能写入。

新增依赖在同一原版次中先导入，再更新有来源引用的原助手/Preset；预览列出新增版本和实际角色绑定。原显式 Skill 覆盖保持不变，需要在原冲突字段选择采用才改变绑定。用户移除的原已安装依赖不会因本次新增重新绑定。团队需要新 Skill 时，计划内导入依赖与同一实际角色修订一起传递，成员身份、顺序、模型、工具、浏览器/应用权限不扩大。

导入结果沿原 SkillStore 的已发布版本重放，丢失响应仍使用原 sourceVersion；不因后续 head 或禁用状态变化擅自重新选择或启用。新增步骤记录无 prior head 和原 source path，原请求/原始安装回执不改。取消后的未知导入继续保留原操作标记，不用新安装冒充已完成。

回滚只恢复仍属于原操作的助手绑定及其他受管字段，新建依赖没有“删除前”的版本，文件及当前启用状态保留，并列入保留项；不以删除文件模拟回滚。后续版本仍沿已知 component 身份管理，没有新增另一套包数据库。

owner 版本页面新增依赖选择区，读取原同包目录和当前受管依赖，仅提供尚未纳入的项；playbook 可明确填写原生 Skill 名。切换来源清除原来源选择，任何选择/名称改变都使旧预览失效。CLI 和 API 使用同一目标 JSON。

此增量解决已安装助手的 Skill/playbook 新依赖，不冒充完整新增组件迁移；新增助手/Preset、团队/任务及连接的依赖闭包、外观/记忆和跨主机目录继续保留。已安装连接配置演进见下节。原生导入丢失响应/继续、实际绑定和成员修订、工具不扩大、原创建回执不变及回滚保留文件的验收源码已留下，未运行测试、编译、检查、模型、服务、浏览器或部署。

## 已安装连接的显式版本迁移

参考同一固定 OpenMausBot 源码 `package-parts.ts` 的 `connectionReleaseValue`、`connectionLocalValue`、r/w 归属，以及 `package-import.ts` 的禁用连接注册。原 `org-library-releases.ts` 明确不自动改连接；Kada 仍不自动采用连接更新，本节是满足本机原生协议的 owner 显式迁移适配，不声称 donor 实现了这一整套流程。

升级目标可选 `connections`，仅选择原安装回执已经创建的槽：

```json
{
  "direction": "upgrade",
  "slug": "research-kit-v2",
  "digest": "替换为已审阅来源的完整摘要",
  "connections": [
    {
      "key": "evidence",
      "headers": {
        "Authorization": "KADA_EVIDENCE_TOKEN",
        "X-Workspace": "KADA_EVIDENCE_WORKSPACE"
      }
    }
  ]
}
```

映射只包含来源列出的 header 和本机环境变量名称，大小写归一后不得重复、不增加 header。不传 `headers` 时只能沿当前映射满足同一来源 header 集；增加或移除名称需完整重映射。这里不解析环境变量值，不连接服务，也不执行 MCP 工具。

原连接须停用，且保持同一 `creationRequest`、ID 和 HTTP/SSE 环境引用配置。原模板创建身份不同、槽被删除/重建、改为 stdio/OAuth 的配置保留，不被新来源接管；已启用槽须先在原 MCP 管理停用后重新预览，不由模板流程中断工作。基线记录原规范化定义和原修订；旧安装没有基线时仅在原创建身份及修订一致时恢复已知基线，否则保留本机内容。创建结果和原安装回执不改写。

本机定义发生修改时默认保留；同一创建身份下，owner 可在原冲突选项明确采用 `connection:KEY:definition`，重新预览所选来源及环境变量名。预览固定原修订、完整定义及创建身份，写入在原 MCP 配置串行队列再次确认，不用读后再无条件 configure 的方式覆盖并发编辑。

规范化新定义写入原 `mcp-connections.json`，保持停用，清空旧工具发现和可用工具授予，保留当前已有的逐动作审批要求；后续由原 MCP 管理重新审阅启用。不会把旧工具的可调用权限带给新端点，也不从来源继承权限。改变修订继续使用原连接调用取消机制，原会话 pin 仍按原修订受理。

原 MCP 配置增加可选有界 `templateEdits` 回执，与定义在同一原子文件写入，最多 256 条，满时保留历史并拒绝新增，不创建配置数据库或调度器。回执绑定原请求及完整前后规范化内容指纹；同请求重放返回原已提交结果，即使 owner 后来又改了槽，也不重新写入。此前只有连接数组或 proposal 的配置继续可读，正常配置/提案修改保留这些回执；坏回执明确报错，不覆盖成空列表。

回滚列出原版本操作已写入的连接，仍要求同一创建身份、停用状态和受管内容；后来修改默认保留，可沿同一冲突预览明确选择。恢复旧端点及变量名时写新的原生修订，继续停用且保留当前更严格的审批，不恢复旧工具授予、旧发现或启用状态。部分写入、未知结果及取消仍由原版次和原生回执承接。

owner 版本页新增原连接选择区，显示当前 ID、来源端点和准确 header 名称；启用或换主配置不能选用。来源/映射/冲突选择改变后重新预览，普通 CLI/API 使用同一目标 JSON；配对端没有新增连接管理权限。

原生回执重放/后来编辑、启用与创建身份栅栏、审批保留、空工具授予，以及原模板连接升级/回滚和丢失响应续办的验收源码已留下，全部未执行。当前没有测试、编译、检查、源码校验、浏览器、真实 SDK/provider/模型/账号调用、服务重启或部署。新增组件和新连接依赖闭包见下节；外观/记忆、跨主机目录与完整 G01–G13 仍未完成。

## 补充组件及完整来源依赖

沿同一固定 OpenMausBot `server/package-import.ts` 的 source agent/room/routine/Skill/playbook/connection/Preset 引用、禁用连接与暂停日程分支，以及已移植的 `resolveTemplateSelection`。当前增量不复制 donor store/Agent/调度器；原 Kada 安装器增加只读依赖预览和受约束原生引用，原版本操作负责依赖顺序及归属。

升级目标新增可选 `additions`，使用原安装计划的组件字段，工作区、来源摘要和原生子请求由原版本操作固定。例如：

```json
{
  "direction": "upgrade",
  "slug": "research-kit-v2",
  "digest": "替换为已审阅来源的完整摘要",
  "additions": {
    "agents": [{ "key": "analyst", "name": "新分析助手", "tools": ["read"], "skills": ["evidence"] }],
    "rooms": [{ "key": "delivery", "title": "交付团队" }],
    "routines": [{
      "key": "delivery-rule", "runOn": "local", "timeZone": "Asia/Shanghai", "overlapPolicy": "skip",
      "budget": { "maxEstimatedCostUsd": 0.2, "maxDurationMs": 300000 }
    }],
    "connections": [{ "key": "evidence", "id": "evidence", "headers": {} }]
  }
}
```

具体 key、负责人、成员和 header 必须来自同一已保存来源；例中 evidence Skill 若尚未受管，须同时在 `additions.skills` 或原 `dependencies` 中选择。新 playbook 还须指定原生 Skill 名。来源引用自动闭包出所需组件，但不会替用户猜新助手的工具、名称、新连接的变量映射或任务预算；遗漏的必要新组件明确要求配置，不能创建不完整团队或任务。

原宿主新增 POST `/template-installs/versions/:installation/additions`，本机 owner API 为 `/v1/template-versions/:installation/additions`。请求为精确 slug/digest 和原 `templateSelectionSchema`，只读返回实际来源、需要创建的依赖以及可复用的原组件。原主团队可在该请求中另选 `team.members`，明确选择 2–8 位来源成员；版本 `additions.team` 同样沿原 `{title,members}`。已安装列表仍展示原父安装，附属安装不形成另一套版本入口。

owner 页面选择新增助手/Preset、来源团队、日程或连接后，统一读取完整依赖，再使用原组件表单填写设置。未安装主团队也可选择明确成员后补建。新角色不继承来源自动审批、模型、浏览器或应用权限；工具仅取当前宿主显式选择。新日程在原 Pi 文档直接保存为 paused，不创建执行计时器；新连接首次登记禁用。

既有来源助手、Skills/playbooks、来源团队和连接不重复创建。安装器的内部原生引用固定原项目、ID、当前修订及连接创建身份；Skill 还固定本机名和具体已发布版本。已有团队成员身份和顺序不由新来源重写，跨项目/远端团队不被当成本机引用。新任务负责人必须已属于其引用的原团队；来源更换既有成员的情形继续由原 owner 团队编辑处理，不能借“补充”自动扩大成员或权限。

版本预览先计算原组件变更与依赖导入，随后提供新组件的实际人设、工具、预算、来源成员和已有助手访问范围。计划内将改变的原助手/团队/连接在预览保留原修订证明；写入时仅从同一操作已提交结果取得实际新修订。真正创建前，原子保存精确原生子请求和已解析引用，此后重试不换成员、凭据、模型或“最近版本”。同一版次的新名字与原角色将采用的名字冲突时提前拒绝；现有名字仍受原原生唯一规则约束。

原安装器保持普通安装的原请求指纹，只有内部显式引用/父归属进入新指纹。只读预览使用相同 source、原生创建预览和依赖校验，不创建助手、团队、任务、连接或安装回执；沿既有源码缓存保留审阅字节。执行继续使用原 Assistants、createBrowserRoom、LocalRoutines、McpTools 和安装回执，部分失败保留已创建结果与原请求。

补充安装的回执保存父安装/操作身份，只记录真正新建的组件；借用的旧组件留在独立 references，不冒充新创建。完成后从该不可变原生回执及基线把新组件一次并入父版次，后续普通来源更新可继续管理新角色、团队、日程及连接。父安装最初的回执、原 ID 和历史不改写。取消只记录已知写入，新组件创建结果未知时保留原子请求和原安装回执，不能当作已知完成或删除清理。

回滚不删除新增角色、团队、日程、连接或历史；仅恢复仍受管的原字段和版本指针，新日程不自动启用，连接不自动授权。新组件继续出现在父版次受管清单中；源包降级后缺少它们也保留本机实体，后续发布重新包含时沿同一 ID 管理。中断后的原请求续办、成员/依赖具体修订、工具不扩大、附属回执归属、回滚保留实体、后续版本继续更新及补建主团队的验收源码已保存。

上述全部为源码接线。本批没有运行测试、编译、检查、源码完整性校验、浏览器、模型/provider/账号调用、服务重启或部署，未断言入口或跨模块流程已可用。外观/种子记忆、跨主机目录，以及其他 G 项的剩余核心范围仍保留，完整目标不因本批完成源码而缩小。

## 显式导入种子记忆

实际来源为 OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e` 的 `server/package-import.ts` 中 `agent.seed.memory` → `writeIndex/writeTopic`，以及已移植 `package-format.ts` 的 `isSeedPath`、seed schema 与 100 文件/单文件 256 KiB/合计 1 MiB 边界。Kada 不复制 donor memory store，直接接原 `UserMemoryStore`、私有助手目录、项目策略和原 Pi 记忆工具。

原助手/Preset 选择增加可选 `seedMemory: true`，只在新建选定组件时执行：

```json
{
  "key": "researcher",
  "name": "私有研究助手",
  "tools": ["read", "user_memory_search"],
  "skills": [],
  "memoryScope": "isolated",
  "seedMemory": true
}
```

源包须实际包含非空 seed，宿主当前已启用正常本地记忆，原项目 capture 策略允许写入。私有范围和只读 `user_memory_search` 必须明确选择；记忆关闭、旧资源模式、项目禁用或既有缓存损坏时拒绝导入，不开启服务、捕获策略或更换角色范围。普通不带标志的旧计划、原回执和指纹继续保持原行为。

owner 新角色表单可展开完整来源文件，再选择导入。勾选时明确显示私有范围，并把只读检索列入可见工具清单；取消导入不偷偷切回共享范围，范围与工具仍可在原控件明确调整。版本最终预览只列文件名、大小和源哈希，不把完整种子正文重复保存到版本日志；源全文已在负责来源的原表单展示，原摘要绑定实际字节。

导入只进入新助手 ID 对应的原私有记忆目录和当前项目范围，不写共享项目画像或其他助手目录。源资料标记为 imported/inferred，保留 package/digest/文件名、原始字节哈希、脱敏全文及原有私有原文归档，不伪造成用户说过的话。种子知识包括代码片段，按原记忆条目长度切分并完整保留来源；普通用户资料解析规则不变。任何来源内容都不授予模型、工具、预算、账号或动作权限。

原记忆 JSON 增加可选有界 `seedImports` 回执，与事实和来源同一保存路径提交，最多 256 条，不清理旧记录。原助手目录、共享策略文件锁、事实和来源容量边界继续生效。相同请求返回原结果并修复派生文档，不重新导入或复活已纠正/遗忘的片段；同请求不同内容或同种子身份被改字节/项目时拒绝。坏缓存走新导入的严格读取，保留原数据，不把损坏缓存当空记忆写入。

安装器在原角色创建后，用稳定原种子请求继续。私有记忆写入成功但响应丢失时沿原记忆回执重放，角色与事实不重复创建；安装进度只记录来源/事实 ID，不保存额外记忆正文。普通来源升级/回滚不会重写种子，预览明确列为保留项，owner 后来的修正、遗忘和范围调整继续有效。学习产生的私人笔记不会自动重新打包或分享。

当前记忆消费沿原[私有助手范围](../../../.agents/notes/implemented/architecture/2026-11-26-assistant-private-memory.md)：直接启动的本机具名助手会话及其原 Pi 记忆检索使用这一目录。成员会话已沿[原席位记忆](2026-11-30-member-memory.md)的明确工具与同一预算接线，咨询只检索，旧已受理和配对范围不扩展；没有另建记忆运行时。所有入口仍待统一验收。

验收源码覆盖完整代码/正文保留、私有/共享隔离、项目策略、坏缓存保留、原回执重放、纠正/遗忘不复活、安装丢失响应及原角色不重复；全部未执行。本批未运行测试、编译、检查、源码核对、模型/provider/账号/浏览器、服务重启或部署。成员记忆当前源码增量见原席位记忆说明；外观、跨主机目录及其余完整 G01–G13 范围继续保留。
