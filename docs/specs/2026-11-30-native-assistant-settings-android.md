# G11 Android 原生项目助手设置

状态：源码已写入，全部未测试、编译或检查；没有更新运行中的 App、宿主或真实账号配置。

## 固定代码实现参考

OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`（Apache-2.0）的 `BotSettingsDialog.tsx`、`bot-settings/IdentitySection.tsx`、`ModelSection.tsx`、`PermissionsSection.tsx`、`SkillsSection.tsx` 提供真实的身份/外观、原模型与推理、显式工具和固定 Skill 选择实现。原文件完整保存在 `third_party/OpenMausBot/native-assistant-android-source/`，原 LICENSE/NOTICE 保留，精确出处和适配见 `NATIVE-ASSISTANT-ANDROID-SOURCES.json`。

Compose、原宿主选择/身份、传输和安全存储继续既有 Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503`（Apache-2.0）移植，出处在 `third_party/Codync/MOBILE-SOURCES.json`。表单按 Kada 已有 Assistants/ProjectAssistantSettings/配对权限合同改写原生控件，没有复制 donor React/state/runtime/数据库、账户或权限引擎。没有执行新来源完整性检查。

## 原生入口和用户流程

原电脑工具栏的“管理 → 助手设置”，只在实际 session 有 assistantSettings 能力时显示。读取 `/remote/api/assistant-projects` 返回的当前原配对获授权项目，不猜 workspace 或枚举其他目录。选择原 projectId 后读取真实 state 的 roles/models/thinkingLevels/defaultModel/skills/browserProfiles/windows；原角色详情继续对应同一项目和 roleId。

详情以文字、外观与工具/记忆/Skill 摘要展示，用户明确点击新建或编辑才出现完整表单；含 editingBlocked 保护字段或已归档的助手不提供修改。新建表单从空工具列表开始，不自动授予默认工具、不猜新的模型/Skill/浏览器或外部头像地址。创建不启动 Agent 或修改已有会话。

可修改 name、description、instructions、model、thinkingLevel、tools、memoryScope、skills、browserProfile 和 appearance。模型与推理来自实际列表，项目默认由真实 defaultModel 决定；原已选但当前不可用的模型/级别/Skill/浏览器仍展示，避免静默改选。每个 Skill 明确一个完整版本，同名新版本替换该输入中的旧版本；项目默认与显式空选区分。

工具是逐行准确名称，没有通配符或自动补默认权限。字段输入保存该助手定义，不表示获得宿主/平台的新能力或免审批；实际执行继续原成员工具、账户、逐次动作审批和预算。记忆共享/私有只使用原 memoryScope。

外观复用已移植的原 color、PNG/JPEG/WebP/64 KiB、裁剪合同和 Android 安全解码 helper。用户先明确选择颜色，才可从系统本机文件选择器选头像；不自动配色、生成图像、请求系统相册授权、下载 URL 或转码。头像保持原字节，实际 MIME/大小与受限预览解码；默认/清除外观和移除头像明确提交。形象说明仅文字。

## 原字段、草稿与写入恢复

编辑进入时固定原项目、roleId、revision、原完整字段与本次目录快照；后台只读刷新在编辑期间暂停，不更新表单和原 revision。表单只提交实际变化的字段，未变的可选字段不被写成默认/null；新助手按当前 native schema 创建。已有助手没有本机归档操作，归档/保护值处理留原宿主。

草稿存入原 Keystore DeviceStore，按原电脑/账户/设备/pairing/project/role 区分；重新进入读取旧冻结快照和输入，不自动采用最新修订。保存形成 AssistantSettingsCommand，严格静态 create/update/receipt 路由，包含原 computer/account/device/pairing/project/role、kind、完整原 body/raw requestId，排除 token/private key/任意 workspace/method/budget 字段。

原 sendId 缓存按未解决的相同字段复用请求编号，命令在发出效果前完整加密保存。写前重新只读 session 确认原身份；首次 update 还确认原助手未归档/未受保护且修订仍一致。之后的续办使用完全相同命令，不能按当前表单或新 role 改投。UI 在启动 coroutine 前同步占用 busy，避免快速重复点击产生多个命令。

明确响应只接受原 projectId/kind/raw requestId 元数据以及原 roleId 和当前/下一 revision。Assistants 原 no-op 请求有 operation 但可保留旧 revision；真实变化是 old+1，create 为原初始修订。丢答/无效响应保留原命令；读取同一 grant 下 `/receipts` 并携带原完整 body，只有原操作匹配才结算。HTTP 明确拒绝也先读原回执，无记录才按未受理清理当前等待。权限撤回、错配或回执不可读均保持 unknown，不从当前任意角色版本推测请求成功。

匹配成功只释放属于该 raw requestId 的缓存，清理同一原 body 的草稿；后来草稿不被旧响应清除。结束本机等待保留最后命令、草稿与宿主历史，不取消或重做原操作。损坏加密日志保留并停止新写入；不当作空记录重建。

## 原连接与生命周期

助手设置管理器与组织/共享工作/模板页面互斥。主聊天重复轮询在管理器打开期间暂停；管理器使用同一个原 PortalClient 的私有 fork，只有前台且没有编辑/请求时跟随。离开/电脑或 pairing 变化时取消自己的 job、关闭自己的 fork，晚到结果有 active/原目标门禁；原语音服务继续原独立目标。

对话框区分 in-flight busy 与 unresolved pending，未知写入可返回原待续面板，草稿/命令仍保留；不把用户困在禁用的保存弹窗。

## 当前范围与后置验收

本批只接 Android 原生项目助手目录/详情/新建/精确修订编辑和原请求恢复；backend 原回执由同批独立适配提供，iOS 由另一分工负责。模型供应商凭据/MCP 服务设置、任意原生宿主目录登记、归档管理、原生团队/Ticket 定义、系统后台和其余 G01–G13 继续保留。

`mobile/android/DeferredTests/AssistantSettingsContract.kt` 只留 scope/原 token 排除/静态路径/原 ack-no-op/原 receipt/body 和越界字段拒绝的后置断言源码，未挂接或运行。测试、编译、语法/类型/扫描/自动审查/完整性/其他检查、Gradle/工程生成、App/浏览器/设备/真实账号/平台/模型/服务、安装、启动/重启或部署均未运行，不能声称可用或验收完成。
