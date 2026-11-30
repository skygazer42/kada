# Agent Note: 成批接入远程电脑与实时语音源码

Status: implemented

## Problem

G02/G03/G10 仍缺正常产品入口。用户要求先成批移植源码与能力，按 Pi/Kada 协议适配，待用户明确要求后再测试和优化；本批不运行任何编译、测试、扫描、审查或其他检查。

## Decision

G02 在原 `ComputerBridge` 增加已安装 MCP SDK 的 Streamable HTTP 传输，保留 stdio、显式工具范围、原租约及接管回交。HTTP 端点和 tokenEnv 由用户配置，不启动供应商云资源、不安装驱动。

G03 以原 remoteComputers 的 HTTPS origin 与显式 assistant:{taskId,tokenEnv} 固定目标电脑和具名会话。OpenMausBot 的实际选机函数移植到 `src/ports/computer-selection.ts`，将 surface 适配为配置电脑标识；共享电脑所有权和未知调用结果合同接原 Kada 配对入口和 Pi 请求。三份固定原源码和许可沿 `third_party/OpenMausBot/COMPUTER-SOURCES.json` 保留，没有复制其运行时、调度队列或系统服务。

`RemoteComputerWork` 保存必要的原派工/配置/凭据摘要及业务回执，API、CLI computers 和新本机聊天 tools 共用它。目标须支持原派工合同，真正执行前仍须空闲；繁忙可保留等待意图。原消息身份用于后续查询/续办，不因响应未知改派或重建。目标会话继续持有模型、权限、确认、预算与历史。原请求结果和待 owner 提示回到来源 Pi 聊天；原文件按目标配对文件范围、交付摘要读取并发布到明确本地路径，不覆盖不同字节。统一设备发现、中继注册和云生命周期仍未移植。

离线续办沿固定 Codync node/outbox.rs 的原 envelope、电脑队头顺序、30 秒/24 小时/200 条等待策略，以及 OpenMaus channel-queue.ts 的排队意图和固定 sendId。来源在原 registry 先保存再立即返回，旧未选择续办的记录保持只读；已确认投递结果不重建，未知网络结果只按相同原 ID 续办。目标仅在原回执标记等待，不抢占当前工作或回答当前问题；Pi 原 user request 受理后不再调用重复 follow-up。实际维护沿原循环，原 Pi 保持执行/会话主体。

新投递先读原回执，发出前重新核对来源会话/期限、绑定和凭据；重启打开原 Pi 会话，不另起角色。来源或权限变更、协议错误、等待到期停止补投并保留记录。明确 resume/stop 不等于重试已受理执行或撤销副作用。owner 项目页面、API 与 CLI 使用同一业务记录，聊天 tools 仍限原来源。原生发现/private-relay 已有独立 G11 源码，跨桌面路由注册、自动地址与云生命周期仍保留缺口。

原生路由继续固定原配置 origin/助手/credential 的业务身份，另以原 host key 固定物理电脑。首次通过原可信 HTTPS 配对登记客户端公钥，不换 token；后续新地址只先送公开握手，认证后才在原加密通道带凭据。直连认证竞速和 Codync-Sig relay 沿同一原电脑，已可能发送的 RPC 不跨路径盲重发。通过认证通道更新当前 origin/relay，不改写旧 job 或采用新 pairing；当前 portal 业务授权继续由目标重新判断。

本机启停/地址提示和当前代登记沿 owner 页面/CLI，私钥仅留原数据目录，未向模型开放网络登记。现有 Node host/NativeMobile/RemoteDevices、分帧与维护直接复用，未启动第二个 host 或队列。跨主机组织、全 roster 同步、初次配对离线登记和云生命周期仍是后续范围；本批全部未验证且没有真实设备/中继或服务操作。

G10 直接保留 Codync 固定提交 `9dae3e2bec9b91a4a42f85a943eb3983f95d0503` 的 OpenAIRealtimeEngine 与 GeminiLiveEngine，提取原麦克风、PCM/WebAudio、状态和设备切换 helpers，适配原模块导入和 Pi CallLink。原 LICENSE/NOTICE、固定 Git-tree 身份及修改说明在 `third_party/Codync/VOICE-SOURCES.json`，本批未执行原字节校验。

显式 realtimeVoice 配置选择 provider/tokenEnv/model/voice/transcribeModel/通话时限；未配置则不启动。本机一次性 browser session 绑定原聊天；点击开始才申请麦克风、请求短期服务凭据并直连提供商。原 Pi 文档保存通话转写、工具回执和时限；send_to_bot 仅转发新收到的用户原话，status/recent 读原会话，真实答复返回语音。通话不能批准应用、确认目标、输入登录凭据或延长预算；这些留在原 owner 界面。页面、API 与 `voice call TASK` 接线，构建浏览器脚本属于未来正常运行路径，本次不触发构建。

## Alternatives considered

- 整体复制参考项目的电脑/语音后端：最快得到独立应用，但会复制运行时、身份、队列和数据库；保留可移植源码，现有原生协议处做薄适配。
- 继续逐项编译和测试后再开发：便于及时定位问题，但用户明确要求暂停所有验证；当前先交付完整源码入口，标记未验证，待用户要求后集中处理兼容和执行问题。
- 复制 network outbox/channel queue 的完整 host 和存储可直接用其队列，但会重复 Pi 接收和运行时。当前仅移植其意图、身份、顺序和等待策略，交现有回执与维护循环；不以新请求 ID 重试未知结果，也不把停止发送当远端撤销。
- 发现后直接改配置 origin 最少代码，却会改变旧派工标识并把凭据交给未经证明的地址。保留逻辑绑定，加原电脑公钥 proof 与认证地址册，旧任务和配对不迁移；传输可能已发送时交原回执协议处理，不靠另一条路直接重试。

## Consequences

本批是未验证的实现代码，不能声称编译、交互或真实执行可用。没有运行任何测试、编译、检查或源码校验，没有调用提供商、麦克风、真实远程电脑、驱动或云服务。G11 原生客户端、统一发现/中继、云生命周期、远程完整审批/恢复和语音实机体验继续保留缺口；运行服务器未更新。提交时跳过 hooks 与 CI，避免重新启动旧验证流程。

## 2026-11-30 配对与 Android 原生语音追加

原 Codync host/session/tool 与 Android Voice/ProviderEngine/OpenAIRealtimeEngine/GeminiLiveEngine/PCM/WebRtcPeer/VoiceService/HostCallLink 来源已保存，见 docs/specs/2026-11-30-native-voice.md。语音工具接原 Pi 输入与严格当前配对具名会话；通话按原配对代次/设备/任务固定，长期 provider key 不到手机，原生只拿短时 credential。

Android 使用原实时模块和同一前台音频生命周期，KadaCallLink 只适配原配对 API。工具 ID 和 ASR 行集合固定后持久保存，未知响应不换 ID、不纳入后说的话；原加密草稿保存待续转写与调用，源模型/权限/审批不增加。原通话只读查找方便用户主动续接，不重置其时长或 session 上限。结束仅清理音频和本次通话，原已受理任务/预算/历史继续由 Pi 维护。

没有引入新 voice Agent、消息总线或音频转发服务，也不从语音推断审批/凭据/浏览器/预算决定。正常 App 用户明确点击并授予麦克风后才启动不自动重启的前台服务；路由/焦点和设备释放沿实际原生代码适配。所有测试、编译、检查、依赖解析、App/设备/麦克风/provider 调用、重启、签名部署均未执行。iOS 实时音频、私有/团队通话与完整 G 项仍未实现或验收。

## 2026-11-30 iOS 实时音频与锁屏追加

原 Codync iOS OpenAI WebRTC/Gemini PCM、CallAudio/MicTap/LiveSocket、CallLink 与实际 CallActivity/Widget/Intent 来源已保留。原音频硬件采样和中断/播放逻辑接同一当前配对、原通话代次和 Pi 回执，替换 donor BotStore 只保留必要原生适配；长期 provider key 不下发。Keychain 记录原工具请求字节、ID 与 ASR 前沿，未知结果不换请求、不纳入后说的话，也不把坏记录覆盖为空。

原 App 明确开麦后才持有后台音频；结束先释放音频，再在有限系统时间内清理本人原记录，不停止原 Pi 工作。LiveActivityIntent 仍在 App 内处理，使用新本次本机 controlId 而非机器人别名，并传明确静音值，旧锁屏/通知/页面控件不能改后来的通话。不存在新的 AppGroup 消息总线、Agent、调度器或账户授权。NativeVoiceControls/原配对 API 与各自原始文件/许可见语音 spec/VOICE-SOURCES。

全部未测试、编译、检查、源完整性检查、原生项目生成、依赖解析、App/硬件/账号/provider/麦克风调用、签名、重启或部署。原生合同用例只是待用源码；完整系统电话、私有/团队语音和其余 G 范围仍未完成。
