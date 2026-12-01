# G11 原生组织、项目与资源管理

状态：AR 源码已写入；全部未测试、未编译、未检查，手机、运行服务和配置均未启动或更新。

## 固定实际来源

- Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503`（Apache-2.0）：已保留的原电脑选择/设备身份、原生 Compose/SwiftUI、Keychain/Keystore、原始 request identity 与配对 direct/relay 客户端。复用现有 Kada PortalClient/DeviceStore，不新建账号或执行内核。
- Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be`（Apache-2.0）：已保留 OrganizationMembersSettings/OrganizationSettingsPanel、SpaceMembersSettings/SpaceSettingsPanel，以及组织/项目原角色、成员代次、owner、most-specific 资源授权和操作回执代码。
- Kada 当前 `Organizations`、`RemoteDevices` 与 G05 AQ 的项目成员/归属边界继续决定实际访问；现有 `/remote/api/organizations`、invitations/changes/accept/operations 直接作为手机协议。

来源/许可及原始源码见 `third_party/Codync/MOBILE-SOURCES.json` 和 `third_party/Rakazo/ORGANIZATION-SOURCES.json`。这里把现有真实 Web/业务流程适配到原生表单，不声称直接复制了一个 donor 原生组织模块；没有 WebView、另一个数据库、任务队列或 Agent。

## 原生入口与可操作流程

Android 当前电脑顶栏和 iOS 当前电脑工具栏增加“组织”，只在原 session 声明组织支持时可见。页面绑定选中的真实 PortalClient 与当前 pairingId，使用独立 fork 连接；浏览组织不会改变原语音通话目标，普通聊天轮询在浏览期间暂缓。离开/切换电脑/配对时取消该组织 UI 的请求并关闭自己的连接，主会话和通话连接不被此页面关闭。

Compose 和 SwiftUI 都提供：

1. 当前配对账户组织目录及本人未过期邀请；明确接受指定邀请。
2. 原组织名称、当前已读取修订和成员；owner 改名/归档，manager 邀请/撤回、按原角色升降级或移除成员。
3. 部门及其上级/成员；manager 新增、修改名称/父部门/成员，明确移除原部门。
4. 项目 owner、当前成员与归档状态；原 owner 改名/归档恢复、加入已有组织成员、移除非 owner 或交接，普通成员退出自己的原代次。
5. 当前资源及真实访问；只为服务器返回 canManage 的原资源显示规则编辑。可选组织/部门/账户、后代部门、allow/deny、viewer/participant 及本机 maximum 允许的附加标志，明确撤回原规则。

组织、项目、部门、成员或规则的实际权限每次仍由宿主原受理检查，手机不根据名字推断角色、不绕过项目成员边界。canManage 只控制界面显示，不是授权令牌。原资源的 allowedFlags 从宿主原 resourcePermissions 返回，手机不复制另一套权限解释器；未知上限元数据不提供编辑按钮。

创建组织、登记物理项目/本机资源、改变 host maximum、账号登录或修改本机凭据不开放给配对手机。项目/组织 owner 的区别与 G05 保护保持，组织移除引起的项目承接由原宿主同一次变更处理，手机不复制账户、原任务或模型预算。

## 原请求、断线与手机安全存储

两端的 OrganizationCommand 固定 version、computerId/accountId/deviceId/pairingId、原 organizationId、标题、完整原 body 和 accept/changes 类型。body 带 UUID requestId、原组织 revision；项目操作还带原 projectRevision、成员 joinId/organizationJoinId。仅允许配对端既有组织/项目/部门/规则动作，不允许 host-only 登记动作。

发起前读取原 session 再比较上述原电脑/账户/设备/配对；之后把完整命令存入现有 Android Keystore 加密 draft 或 iOS Keychain draft，再发送同一 body。没有 token/private key 放入命令，也不把操作文本交给模型。组织管理域内，每个原配对同一时间只有一项待确认写入，表单和新写入暂停，仍可读取/续办其原回执。

普通响应和 operation 回执都要与原组织、原组织修订下一版匹配；项目还核对原 projectId 和下一 projectRevision，接受邀请核对 accepted。只有匹配才清除等待，不把 HTTP 200、空数组或另一个项目当成功。native Portal 请求保留 HTTP status，明确 4xx 拒绝先找原回执，有回执按原结果处理，没有才作为未受理；超时/5xx/无效结果仍保留原未知命令。

重试是用户明确“续办原内容”，不重新生成 requestId、revision、成员、项目、账户或 hostname。配对/电脑变化后旧记录仍加密保留，但不能随当前界面把它发送给新身份。读取操作结果仍走原 actor 的 operation reader；后来失去 owner/成员管理权不会因此恢复权限。

本机“仅结束等待”先保留最后一项原命令，服务端原回执不删；不取消已可能受理的操作，不证明成功，也不自动再次执行。输入校验/明确拒绝保留表单内容，未知结果可返回原请求面板找回。损坏待续记录显示错误并停止新写入，不当成空库覆盖。取消页面请求后忽略晚到的状态回写，原服务器若已受理，后续只读回执确认。

## 接线与当前边界

Android `MainActivity` → `NativeOrganizations.kt` → 原 PortalClient fork → 原配对接口；`OrganizationCommand.kt` 仅为必要业务命令与来源代次。iOS ContentView 的独立组织 sheet 持有 `NativeOrganizationModel`，内层表单不关闭该原电脑连接，外层关闭/切换时才 stop；KadaKit OrganizationCommand 保存同一原 body 的 Data 与相同语义。现有工程源目录自动包括新文件，没有运行项目生成或依赖解析。

后置断言源码仅放在 `mobile/android/DeferredTests/OrganizationContract.kt`、`mobile/ios/DeferredTests/OrganizationContractTests.swift`，未接 app 启动、未执行，涉及原 body 持久化、不含 token、换配对拒绝、原修订回执与 host-only 动作拒绝。

完整手机团队/工作项/模板/页面/模型与 MCP 设置、外部企业身份、guest、系统后台/硬件与跨主机/跨组织能力继续保留。未运行任何 Android/iOS 编译、Gradle/Xcode/XcodeGen、类型/语法/扫描/审查/来源完整性检查、浏览器/模拟器/设备/App/原生权限/模型/账号/服务，未安装依赖、签名、重启或部署；不能声称这些源码可编译、可用或 G11 完成。


AS 的共享团队/工作项有独立原生入口和作用域日志，见[共享工作 spec](2026-11-30-native-shared-work.md)。组织 admission 在排队前同步占用，防止快速连点交叠写入；追加源码仍全未验证。
