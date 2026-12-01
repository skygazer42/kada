# Agent Note: 原生手机与加密中继沿原配对协议接入

Status: implemented

## Problem

手机 Web 与配置电脑列表不能替代 G11 原生客户端，也没有 G03 原生设备发现和加密中继。用户要求成批移植参考源码、按 Pi/Kada 协议适配，并明确禁止测试、编译和所有检查；本批只写实现。

## Decision

直接移植 Codync 固定提交 `9dae3e2bec9b91a4a42f85a943eb3983f95d0503` 的 Android/iOS 设备身份、握手/加密帧、电脑选择与发现、Keychain helpers、私有中继及 APNs/FCM 票据服务。原文和 Git-tree 标识保存在 `third_party/Codync/MOBILE-SOURCES.json`、`mobile-source/`，原 LICENSE/NOTICE 保留。读取源码只为实施，没有执行原字节检查或验证脚本。

Android `mobile/android` 提供 Compose 应用、Keystore 原配对/草稿/消息身份存储、原生电脑及会话列表、具名助手、原任务说明确认、问题/子任务答复、动作审批、控制、附件、原摘要文件下载分享、NSD 与后台消息入口。iOS `mobile/ios` 提供同协议 SwiftUI 应用、KadaKit、Keychain、Bonjour、BGAppRefresh/APNs、通知回跳及 XcodeGen 工程源。没有用 WebView 冒充原生客户端，没有在手机新增 Agent 或会话运行时。

`NativeMobile` 仅在显式 nativeMobile 配置时启用，owner 创建两分钟一次配对 offer，手机签署原 offer 后沿既有 RemoteDevices 生成凭据。设备 signing key 与同一原设备 tokenHash 绑定；配对不增加历史、文件、确认或答复范围。已撤回的成功 offer 不能复活配对。用户历史数据和原权限文件保持。

原 Codync Ed25519 签名、X25519 协商、HKDF、ChaCha20-Poly1305 帧和递增计数保留线格式；宿主 Rust 算法薄适配到 Node crypto。解密后的唯一业务 RPC 是原配对 `/remote/api/` 请求，重新经过目标机当前权限。设备撤回关闭后续调用与通道，响应交付前再次复查原配对。5 MiB 附件与 25 MiB 文件沿原 API 摘要，调整原生消息重组上限以容纳 base64，不改变分帧认证合同。

原设备的 Local-only 名册/撤销、账户归属、最近已认证握手与原 key 合同继续适配 NativeMobile/RemoteDevices。名册按固定 computerId 合并入口展示，各具名助手绑定/配对仍独立，发现只补候选地址。owner 撤销 key 保留 tombstone，旧登记或旧成功 offer 不恢复它；owner 整体配对撤销则同时退出网页与业务访问。请求固定原 pairingId/key/revision，旧代次不能碰后来重新配对的新代次。

发送端 key 计划先在同一 NativeComputerLinks 文件保存新私钥与双签名，再明确采用。目标按原账户/设备/配对核对原/新 key 的持有证明，原子保存撤销/新 key/幂等回执；源以已保存新 key 找回原回执，普通 Pi 派工不借此重试或更换上下文。配对 bearer、旧消息/任务/助手/预算和审批保持原边界；新 key 只替换传输身份，停用记录不自动开启。未知计划保留并暂停新原生派工，不能生成另一把 key 或把旧 key 当仍有效。

私有 `relay/` 原服务独立部署，只管理电脑注册、签名 ACL、在线设备和密文转发。Kada 原任务仍由 Pi 持有，不复制参考项目的宿主、Agent、模型或消息数据库。当前宿主只接实时通道，原中继的离线邮箱仍不派活。relay 模式由手机显式选择，不因地址失败静默换主机。Bonjour/NSD 只给未信任地址候选，不能直接授权派工；配置 discovery 才发布/浏览。

`push-relay/` 沿原 APNs/FCM 加密票据服务，bundle 改为 app.kada.mobile，FCM HTTP v1 使用平台 token 字段。宿主 `NativePush` 复用原配对身份和事件游标，只持有票据，发送通用提醒及电脑/会话身份，不附正文。点击通知回原电脑、原会话；系统背景刷新另有原生入口，但平台的唤醒/持续体验未验。

## Alternatives considered

- 完整复制 Codync 的客户端与宿主运行时：可迅速保留其功能，却与现有 Pi、账号、任务/审批合同不兼容；直接复用可分离的原生通信和后台代码，界面/业务薄适配原 Kada API。
- 将原手机网页包入原生壳：少写 UI，但不能交付原生存储、电脑选择、背景注册与文件能力；两端用 Compose/SwiftUI 写同一原协议入口。
- 发现即自动信任：入口更短，却会把局域网广播当权限；必须沿原 owner offer 和固定 signing key 配对。
- 只删旧 key 或重新登记一把新 key：前者会让仍有效的旧 bind proof 再加入，后者无法把未知响应绑定原替换；同一记录保留撤销事实和双签名幂等回执。key 撤销不伪装成 bearer 也已撤销，完整设备退出仍明确撤销原配对。

- 独立 HTTP 签名证明或公开恢复 WebSocket：可以省掉目标主人的公钥批准，但会增加恢复认证面，单独证明也不把 bearer 绑定到实际加密通道；恢复复用原 h1/h2，通过目标 owner 先批准精确公钥。
- 用新 host 覆盖旧 pin 或让旧 job 跟随新 token：连接更快，却把原身份/工作归属改写；先隔离全部旧工作，再独立建新身份记录，新的选择必须取当前目录快照。

## Consequences

已写入真实原生工程与宿主/中继/通知业务接线。本批没有运行测试、编译、语法/类型/源文件/审查检查，没有启动任何服务、App、模拟器、驱动、麦克风或外部账号，也没有签名、部署或安装。只更新依赖元数据，安装脚本和 audit 关闭；提交禁用 hooks 与 CI。不能声称这些代码已经可编译、可运行或互通。

G11/G03 仍保留原生实时通话、完整团队/组织/工作项页面、扫码、锁屏/Live Activity、自动地址择优、跨设备/离线恢复、签名平台凭据与实机后台验收。使用者后续需提供自己的原 HTTPS 代理、可选中继部署、Firebase 与 Apple 能力；此批不自动开通任何资源。原服务器和主目录没有更新。

本机/原固定绑定名册、逐钥匙撤销、配对代次保护、原客户端 key 计划/确认以及工作台/API/CLI 源码已追加。宿主主身份更换和客户端 key 丢失恢复已增加 owner 接线（见下节）；跨账号/跨主机完整 roster 与实机/双端/relay/重启验收仍待；本批所有测试、编译、检查、服务/账号/设备/驱动操作均未执行。

## 2026-11-30 Android 通话入口追加

Android 两套原 Codync 实时音频、WebRTC/PCM、配对 CallLink、前台 microphone/media 服务与正常 App/通知控件接线已写入。原 PortalClient fork 只给固定原电脑/任务保留独立传输；电脑浏览不改正在通话的目标，移除相同本机配对停止其音频。未知通话文字/工具沿原 Keystore 加密草稿，不把 provider 短时 credential 写进草稿或配置。原生源码/许可和差异见 VOICE-SOURCES 与 docs/specs/2026-11-30-native-voice.md。未解析依赖、编译、测试、检查、安装/启动、授权麦克风或调用真实服务；iOS 实时语音及完整原生产品范围继续保留。

## 2026-11-30 iOS 原生通话追加

iOS WebRTC/Gemini/PCM、Keychain CallLink 和正常 App 控件、后台音频、锁屏/灵动岛与原 App 内的 LiveActivityIntent 源码已接线。仍由原配对/current call/Pi 受理，控制动作固定本机当前通话 ID；电脑浏览不改音频目标，本机移除配对停止对应音频，冷启动不自动开麦。Widget 属性仅有名称、计时和阶段/静音，不携带会话正文或 token。语音 spec 与固定 Codync 原文件/许可清单记录差异；未运行任何项目生成、依赖解析、测试、编译、检查、App/设备/麦克风/provider 或部署。完整系统电话/通话接管和原生组织/团队/工作台业务继续待做。


## 2026-11-30 主身份与丢失 key 恢复追加

Codync 的主密钥损坏不静默替换、新主机重新配对原则继续有效。NativeComputerLinks 在同一原文件保存明确的 recover-client/replace-host 计划；缺失私钥只影响执行，不让名册和公开原配对资料消失。发送端先保存新私钥，接收端本机 owner 按精确原配对代次批准公钥，再由原 h1/h2 对选定 signing key 完成本次通道认证后发送 bearer，并只读确认原 session。客户端恢复保持原 host/pairing/助手权限；旧 key 另由 owner 撤销，停用路由不自动开启。

主机更换明确要求不同 host 和新 pairing。原恢复队列先保存 applying 状态，释放后由 RemoteComputerWork 队列隔离全部现存 job，包括 legacy HTTPS/完成记录，再确认新 host；各旧结果/文件和原身份保留，新 link 独立存放，退役记录不能再启用。恢复未知只续办同一 key/request，不重发 Pi 工作。两个队列互不持锁等待。新派工目录和真实 API/tool/page 带 selectionHash，延迟旧选择不能沿相同 origin 或变量名投到新 host。

owner API/CLI 与原项目电脑连接页接线及后置验收源码已保存。没有增加恢复服务器、独立 HTTP 主机证明、运行时或数据库；测试、编译、语法/类型/扫描/审查/源码完整性检查、浏览器/模型/账号/真实登记/设备/中继和服务启动/部署均未执行。整套流程只有源码进度；完整账户/组织 claim/跨主机 roster 与实际两端验收继续保留。


AR 的 Android/iOS 原生组织、项目、成员及资源管理与精确加密待续命令见[原生管理记录](../feature/2026-11-30-native-organization-management.md)。它复用本篇原配对/安全存储/PortalClient，不新增移动 Agent 或账户；所有源码仍未编译、测试、检查或在设备执行，其他原生管理与硬件验收继续保留。


AS 原生共享团队/工作项、原 run 答复控制和最小 own-input 回执见[共享工作记录](../feature/2026-11-30-native-shared-work.md)。复用原 fork/安全存储及真实配对，不复制执行器；当前源码全部未验证，其他完整原生管理和设备/后台验收继续。


AT 的原生模板与页面目录、原 owner 安装申请、评论/数据及原请求恢复见[原生模板页面记录](../feature/2026-11-30-native-shared-library.md)。沿用本篇原传输与安全存储，交互产物只打开现有原 HTTPS 隔离预览，relay-only 浏览器可达性仍明确保留；没有复制宿主、数据库或 Pi。全部源码未验证，其他原生设置、平台与 G01-G13 继续。
