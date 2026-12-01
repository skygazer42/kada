# G11 Android 原生团队定义管理

状态：BA 源码已写入，未测试、编译或检查；当前 App、宿主和设备未运行或更新。

## 固定代码实现参考

Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be`（Apache-2.0）的 `apps/web/src/pages/space/GroupPanel.tsx` 实际提供 GroupCreatePanel/GroupPanel、非归档 MemberPicker、选择上限、已选成员可继续识别、保存前字段与 UI busy 处理。原源码保留于 `third_party/Rakazo/shared-work-source`，本批原生适配清单为 `NATIVE-TEAM-ANDROID-SOURCES.json`。

OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`（Apache-2.0）的 `server/routes/groups.ts` 和 `server/package-import.ts` 实际使用明确 visible bot/group 成员集合、原 `createGroup`/`patchGroup` 和 package room key→member mapping。该原合同通过本机现有 room 定义和 backend 同项目/角色版本校验适配，不复制 donor 账号、模型/工具权限、store 或运行时。Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503` 的原 Compose、PortalClient fork、安全存储继续使用。

上述真实原文件/许可及差异均在专属清单记录；本批没有运行 blob/hash/来源完整性检查，也没有为另一个 Node/React/手机框架安装依赖。

## 管理范围与原入口

公开 Composable 为 `NativeTeamSettings(source,pairingId,store,onClose,modifier)`，由原 App 管理菜单按实际 `teamSettings` session 能力和当前原配对展示。后端要求独立 owner-granted `sharedTeamProjects`，已有 assistant-project、thread、room 分享不自动提供团队定义管理权。

目录只来自 GET `/remote/api/team-projects`；选中原 projectId 后 state 只保存 teams/roles 的最小 ID、名称、修订、control、editable/archived 和 2–8 边界，不存助手指令、模型、工具、预算、消息、历史、文件或工作区路径。项目显示资料只来自原授权目录；草稿/命令用 projectId，不将路径混入写入。

正常流程：授权项目 → 团队目录 → 只读详情 → 明确新建或编辑。创建/编辑仅有完整名称与 2–8 位不同同项目助手的准确 ID/revision。无默认选中成员、模型或执行权限；成员候选来自该原项目 actual roles，归档角色不作新增候选。跨项目已有团队由 backend editable=false 标记，原生仍显示最小成员定义和“只读”，不提供跨项目编辑或换项目字段。

详情显示当前原控制状态与团队修订，成员显示准确修订。编辑器冻结进入时 team/roles 和原 revision；后来角色新版本不会自动替换已选旧 pin。新版本必须点击“明确换为此版本”，旧 pin 在目录未列出时仍保留为旧固定版本以便识别。筛选只改变候选显示，已选列表和顺序保持；移除、重新选择都是明确操作。

保存定义不派工，不发送消息、不读取历史/文件、不开工作流或模型/工具。不编辑预算或放宽审批。原后端 changed-definition idle 要求在运行/排队时拒绝，不由手机暂停或取消原工作来腾位置。

## 草稿和原命令

编辑草稿保存在原 Android Keystore DeviceStore，作用域包含原 computer/account/device/pairing/project/team，重开保留原 revision、已选角色版本和输入。只存最小 state 字段，不复制原 payload 整体或敏感能力。背景只读刷新在编辑时暂停，不 rebase 草稿。

TeamSettingsCommand 冻结原身份、projectId、kind、teamId、完整 body/raw requestId；静态 create/update/receipt 路由，无任意 URL/method/路径、工具、预算、消息或角色权限字段。成员精确 `{id,revision}`，严格 2–8/distinct/current shape，名称沿原 1–80 单行边界，body 有界。

命令通过现有 sendId 按相同未解决字段获得相同 raw ID。重新确认原 session；首次写还只读确认同一 project 授权与原 team editable/revision。完整命令在效果前写入原加密待续 journal，UI 在 coroutine 前同步占用 busy，快速多点不会创建并发新命令。续办使用原完整命令，不取当前表单重建或采用新的助手修订。

响应必须匹配原 projectId/kind/raw requestId、team identity、title、成员 ID/版本/顺序与 current/next team revision。创建接原新正数修订；无实变的更新允许原修订，有变 old+1。原回执读 POST `/remote/api/team-projects/:id/receipts`，提交原 kind/request/team 与完整 raw body；只读原 operation，不能用当前看似相同团队替代原回执。

未知响应保留 pending，支持“读原回执”或“续办原请求”；明确 4xx 也先读原记录，无记录才按未受理清理等待，拒绝/撤权/回执不匹配仍保持未知。成功仅释放属于原 raw ID 的 sendId 缓存并清同一 body 草稿，后来输入不会被旧结果清除。结束本机等待保留最后原命令、未解决编号和草稿，不取消/重做宿主动作。损坏日志保留并停止新写入。

## 连接与原生生命周期

使用已选择原 PortalClient 的独立 fork，固定 host/account/device/pairing；管理器只在前台且无编辑/请求时跟随。退出关闭自己的 job/fork；项目/配对/电脑切换由父 App manager key/dispose 处理，晚到结果有 active/原项目门禁。父 root 暂缓主聊天重复轮询，与其他管理页互斥；原 voice target 和音频服务不改。

本分工不修改 MainActivity、DeviceStore、PortalClient、现有其他 native manager 或后端，父层按公开 API接入。完整场景不以编译/测试数量标记进度。

## 后置验收与剩余项

只保存 `mobile/android/DeferredTests/TeamSettingsContract.kt` 原 token 排除、配对/项目/请求回执、成员顺序/重复/额外 budget 字段拒绝的断言源码，没有挂接或执行。未运行测试、编译、语法/类型/lint/扫描/审查/验证脚本/来源完整性、工程生成、App/设备/浏览器/模型/真实账号/平台/服务、安装、启动/重启或部署，不能声称已可用。

完整团队执行管理、历史/文件/工作流权限、跨项目定义变更、移动端宿主资源登记、系统后台/IdP/跨主机等继续保留，原 G01–G13 完整目标未缩小。
