# G11 iOS 原生助手设置

状态：源码已写入，未测试、编译、检查、生成工程或运行 App。后台和原始共享 API 合同见 `docs/specs/2026-11-30-native-assistant-settings-backend.md`，本批不把源码接线当作设备验收。

## 固定代码实现参考

OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`（Apache-2.0）的 BotSettingsDialog、ModelSection、PermissionsSection、SkillsSection，以及已保留 Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503` 原生选择电脑、PortalClient 和安全 draft 模式。原源码/许可分别沿 `third_party/OpenMausBot/NATIVE-ASSISTANT-SOURCES.json`、`NATIVE-ASSISTANT-IOS-SOURCES.json` 和 Codync/MOBILE-SOURCES 保留。

将原设置内容/模型选择/权限字段/Skill 选择适配到当前 Kada 原生 SwiftUI 表单，不复制 donor store/React/query/引擎。实际保存沿当前 Assistants 原定义、修订、原 paired project grant 和原操作回执；没有新账户、运行器、调度器或数据库。

## 正常原生入口

原电脑“管理 → 助手设置”，只在原 session 的 assistantSettings 能力存在时提供。真实已授权项目目录来自 GET `/remote/api/assistant-projects`；项目 state 提供当前 roles/models/defaultModel/skills/browserProfiles/windows，详情读取原完整 role 与 editingBlocked。

可读项目助手目录和当前原修订，在原项目创建新助手，或编辑当前未归档且未被保护资料阻断的助手。名称、说明、完整指令、原准确模型/推理级别、每行原工具名、共享/私有记忆、项目默认或固定 Skill 完整版本、默认浏览器皆沿现有 native 合同。不可用的旧模型/Skill/浏览器继续显示，不能静默替换；后台刷新不替编辑器采用新修订。模型或工具设置不切换正在运行的原聊天，也不扩大原工作预算/动作审批。

工具名单是明确原工具名输入，不用通配符或自行生成目录；有效性和原授权仍由宿主原 parser/实际使用门禁承担。Skills 项目默认用 null、显式空列表表示不分配；默认模型/思考/浏览器清除沿 null。编辑只提交变化字段，未修改的外观及其他字段不丢失。AZ 追加本地头像/颜色/裁剪/说明/清除，详情仍用既有原生组件，完整合同见 `docs/specs/2026-11-30-ios-assistant-appearance.md`。归档、已归档助手修改和含本机保护资料的设置仍由原本机处理。

## 原命令与恢复

`AssistantSettingsCommand` 是 Codable/Sendable/Equatable 的完整原命令：冻结 computer/account/device/pairing/projectId/kind/roleId/requestId 和严格允许字段 body，payload 不含 bearer/private key。路径只有原静态 project roles create/update，不能自报 workspace、方法、预算或 confirmed。写前核对原真实 session，先入原 Keychain draft，再 POST/PATCH；同步 busy admission 阻止排队前快速重复动作。

每个原 pairing 域一个 pending command，原同字段 requestID 缓存保证未知时不换 UUID。新字段无法覆盖未决请求；原 editor snapshot/values 单独加密，退出保留草稿，重开仍按原 snapshot，不自动 rebase。损坏日志不重置为空，停新写入并保留原记录。

成功必须同时匹配原 projectId/kind/raw requestId、原 id 和原修订；原 effective no-op 可保留输入 revision，实际变更则是下一版，这与宿主 Assistants 原操作语义一致。未知响应保留命令；“读取原设置记录”向原 `/receipts` 发精确同一完整 raw body，只有同一原不可变 operations 回执可结算，当前最新助手版本不能冒充旧请求。

确定拒绝仍先查原记录，无原记录才结束本次未受理；未知或拒绝回执不能清空原命令。明确“续办相同原请求”保留原目标/字段/requestId；“仅结束本机等待”保留最后命令、原服务记录与未发送草稿，不取消或重做宿主效果。匹配成功只释放同一个原 request 缓存和相同草稿，不清后来输入。

## 生命周期和整合

独立 @MainActor model 使用原 PortalClient.fork，自己的 work/poll Task 在前台且非编辑/请求时只读刷新。主普通聊天重复轮询只在管理页打开时暂停；外层关闭、主机或 pairing 变化停止该 manager 和自己的 fork，内层编辑器退出不关 manager；原语音 call context 保持原目标。

修改 `KadaApp.swift` 的管理入口/互斥 flags/主轮询 guard，新增 `NativeAssistantSettings.swift` 和 KadaKit `AssistantSettingsCommand.swift`。已有 folder glob 包含新 Swift 文件，不生成 Xcode 项目、不解析依赖。无需新后端接口，使用 sibling 的既有 paired receipts 增量。

## 未验证范围

只留下 `mobile/ios/DeferredTests/AssistantSettingsContractTests.swift` 的精确原 scope/序列化排除 token/no-op 或下一修订 ack/原回执/改配对及未知字段拒绝场景源码，未挂接未运行。测试、编译、类型/语法/扫描/审查/完整性/任何验证、Xcode/XcodeGen/依赖、App/模拟器/设备/麦克风/模型/账号/平台/服务、安装/签名/重启/部署全部未执行。

模型/MCP/宿主的其他设置、完整系统后台、设备/密钥/冲突/断线/重启验收及其余原 G01–G13 scope 继续保留。外观编辑也仅为源码进度，未通过真实设备验收。
