# G01–G13 当前源码范围

**最新执行边界：**用户澄清必要功能和参考优点仍须吸收，Android／iOS／画布等不能因已有一个入口就停止；沙盒已有则不继续增加厂商。以 `docs/specs/2026-12-01-reference-port-scope.md` 为准，完整工作项流程和原生流程编辑继续按实际来源补齐；额外供应商及无来源愿望不自动加入。最新回复“暂时不必要测试代码补齐即可”，当前继续暂停全部测试／编译／检查。

当前13项源码入口和对应来源归属见 [本轮源码交付范围](2026-12-01-g01-g13-source-delivery.md)。本轮在原有实现之上补齐用户已选E2B的实际主流程接线、nanobot钉钉HTML附件发送、OpenMaus目录逐项读取和其实际Bitwarden只读登录代码；不以没有源实现的扩展继续增加开发范围，未运行任何验证。

这是当前实施记录，依据已写入的功能合同和提交，不是测试、编译、审查或运行验收。用户暂停全部验证后，旧版通过记录不能用于证明当前整合版本可用。

最近已推送源码检查点：`c0685d8`（Google Calendar 通知）、`23f7797`（手机项目模型／MCP 范围）、`1818693`（Gmail 原生 watch）、`694a579`（原生团队设置），此前 `1389ad9`（两端语音目标／访客／页面合并与 iOS 外观）、`a7daea4`（页面合并／访客／团队语音／跨电脑模板）。当前按用户要求集中 G02；Windows 通用桌面本批见 docs/specs/2026-12-01-windows-desktop.md，提交号由交付消息记录。

| 项 | 当前已写入的主流程 | 仍需开发或接入的主要范围 |
| --- | --- | --- |
| G01 会话助手名单 | 原旧会话目录刷新、版本 pin、原确认／预算／恢复 | 主流程代码已有；旧会话目录／角色变更、撤权与恢复待统一验收，不另虚构新内核缺口 |
| G02 桌面与云电脑 | 现成 HTTP MCP、Boat 生命周期／桌面／终端／文件、noVNC/RFB 直连与加密中继画面及原接管找回；Windows-MCP 与可选macOS/Linux Cua接原Pi租约／本机跨进程归属，Windows截图型手机UI接管；两端独立看屏／管理／恢复授权、建机启停删除、后台命令、2GiB手机文件分段／项目传输、原创建认领／对账／重绑／本地解除 | 文件夹／批量，重配对／其他设备／宿主原请求迁移及手机凭据设置，更多云厂商，远端硬件身份，保留锁明确恢复；原生图形／物理控制、驱动依赖／OS同意、中继弱网／大文件／重启与账号／真机验收待执行 |
| G03 跨电脑派工 | 原设备发现／加密直连与中继、离线原请求、结果／文件回收、key 轮换和身份恢复、跨电脑模板选择导入 | 完整跨账号宿主目录／登记／归属迁移和组织跨宿主衔接 |
| G04 跨渠道同一助手 | 同一具名助手绑定、原历史／问题／附件／原交付，多个显式私聊／群路由 | 各平台完整设置、真实组织和平台限额／离线接入 |
| G05 组织权限 | 成员／部门／资源分层权限、项目 owner／成员／交接、精确资源 guest 双期限邀请／接受／撤销、两端管理 | 企业 IdP／外部身份注册、跨组织／宿主迁移与完整配置委派 |
| G06 第三方事件订阅 | 原 broker、Composio 直接登记／启停／撤销与签名回调、原规则和实际账户选择；Gmail 原生 watch 登记／续期／停止／验签回调；Google Calendar 原通道登记／续期／准确撤销、增量 delta／token 回调和原规则入站 | Graph／其他供应商、OAuth／基础设施设置、过期事件回补、跨主机通道迁移和原生手机订阅页 |
| G07 网页登录资料 | Windows 保护、明确站点与浏览器、原根／成员／团队填充和主人管理页面、未知原回执，Bitwarden原CLI只读元数据／外部引用／使用时读取 | 其他 OS 安全存储、1Password SDK、完整 MFA／真实网站接入 |
| G08 工作流画布 | 自由布局、拖接／缩放／平移、绘制注释、原 Pi 成员／LLM／条件／人工／触发／结束、图片和 Fal 视频逐次审批与实际附件 | 音频／编辑／其他媒体供应商、跨工作旧媒体接回、更完整动作节点和原生画布 |
| G09 小应用与协作 | 实际 JSX 套件／隔离预览、原页面版本／数据／分享／评论、三方 JSON 合并、离线草稿、两端冲突选择 | 字符级源代码协作、数组元素身份合并、跨设备离线同步与 schema 迁移 |
| G10 实时语音 | 原 OpenAI WebRTC／Gemini Live、转写／打断／Pi 派工、固定私聊／团队成员目标、预算和原结果、两端音频／通知／锁屏 | 完整 CallKit／Telecom 和系统通话体验、真实麦克风／provider／恢复接入 |
| G11 原生客户端 | Android／iOS 配对与聊天／确认／问题／文件／通知、组织／共享工作／模板／页面／助手／同项目团队／项目模型和 MCP 工具范围设置，独立安全命令／回执 | 原生宿主／MCP 连接生命周期／provider 凭据设置、完整 Ticket／团队工作流编辑、系统后台／签名发行和真机体验 |
| G12 国内渠道 | 固定 nanobot 飞书／钉钉／企业微信实际 SDK 适配、显式私聊／多群／审批人、媒体／原问题答复／附件、飞书卡片和长文分片 | 其余平台完整交互控件、企业目录映射与平台设置／真实账号接入 |
| G13 模板与 Skills 目录 | 原包格式／组件安装、远程逐次批准、版本采用／回滚／原依赖闭包／工作流引用、种子记忆／成员记忆／外观、跨电脑显式目录导入 | 公开市场／自动发布分发／跨宿主管理归属、其他源目录与完整原生分发体验 |

以上每项都有已写入部分，也仍有明确边界；没有把适配器、源码数量、提交数量或未运行断言当作功能完成率。所有条目最终都需要用户启用统一验收，尤其跨账号／配对撤权、未知结果恢复、预算／动作权限、网页与真机的完整用户流程。

开发仍使用 Fork `skygazer42/kada` 的功能分支，当前不向上游提交 PR。每个新功能保留具体执行源码、固定完整提交和许可；原 Pi 继续独占模型循环、工具执行、会话、压缩和恢复，不建立第二套 Agent 基础设施。


## 最新必要流程增量

Android／iOS的原工作项已补看板／表格、项目明确授权创建、准确助手版本分派／取消分派、规划修改和归档／取消归档，沿原WorkItems及operations。参考与边界见 `2026-12-01-native-work-item-planning.md`。组织绑定资源继续原精确资源权限，规划不自动开始执行。

BU新增两端App内同一SVG流程画布及原Pi保存。BV补独立执行授权、本次预算／准确成员范围、原人工节点／信息答复、停止及原结果／有权文件交付，见 `2026-12-01-native-workflow-runners.md`。这些是源码接线，当前整合版本编译和真实设备／模型／账号／撤权恢复仍未验证；下面历史清单中的替代供应商／无来源愿望不自动扩建。

## 历史扩展清单（不自动追加到本轮）

以下保留历史扩展边界供以后选择，不因某项未做就认定对应G缺少核心能力，也不自动继续移植。当前源码交付以最新范围和入口清单为准；全部已写入功能的统一验证仍未开启。

| 项 | 未完成内容 |
| --- | --- |
| G01 | 主要刷新流程源码已接，当前没有新增已确认内核缺口；旧会话、角色改版／撤权和恢复实际验收尚未运行 |
| G02 | 手机文件夹／批量；重配对／其他设备／宿主未知请求迁移、跨宿主归属恢复和手机凭据设置；额外云厂商主流程接线；独立远端MCP原机身份／硬件级证明。软件宿主/本地图形会话签名及保留锁主人明确恢复源码已接；全部真实图形／物理控制／驱动依赖／OS同意、中继弱网／大文件／重启／账号／真机验收仍未执行 |
| G03 | 跨账号完整宿主登记／目录、跨宿主组织归属和工作迁移 |
| G04 | 各聊天平台完整配置入口、企业组织路由和平台限制处理的实际接入 |
| G05 | 企业 IdP／外部身份注册、跨组织／宿主迁移和完整项目配置委派 |
| G06 | Graph／其他日历 watch、OAuth／基础设施设置、过期同步缺口的显式回补、跨宿主通道归属和手机订阅页 |
| G07 | Bitwarden只读引用已接；其他 OS 安全存储、1Password SDK、完整 MFA 流程未接入 |
| G08 | 音频／媒体编辑／更多供应商、跨工作旧媒体接回、更完整动作节点和手机画布 |
| G09 | 字符级源码协作、数组元素身份合并、跨设备离线同步和数据 schema 迁移 |
| G10 | 完整 CallKit／Telecom 系统通话与原生系统体验 |
| G11 | 完整 Ticket／跨项目团队工作流编辑、原生宿主／MCP 连接生命周期／provider 凭据设置、系统后台和签名发行 |
| G12 | 钉钉／企业微信等其余交互控件、企业目录映射与平台设置 |
| G13 | 公开在线目录／自动发布分发／跨宿主管理归属与完整原生分发体验 |

尚未做的验收：所有本批之后整合版本的编译／测试／检查、真实网页／设备／模型／供应商／账号效果、多端撤权和恢复、打包签名与部署。用户未要求开始测试前继续暂停，不能以源码接入替代这些证据。


当前开发优先级：先集中 G02，同一组具体桌面／云电脑主流程补齐后再转下一个 G；此前各批按可移植独立模块穿插，不声称已经按 G 编号全部完成。普通配置和 driver 默认关闭，无自动系统授权。

BF（2026-12-01）：复用固定 OpenMaus 的真实 target／controlLease／RFB／noVNC 和 Codync 原生客户端，增加两端“管理 → 云桌面接管”。主人独立授准确原资源及 grantId，手机明确确认后接原人工持有，按原请求读回执／续办／回交；撤权不能借旧 viewer 重获输入，清理只限自己的原持有。已显示画面复用页面内重连，避免原生换票重载触发 pagehide；完整未知命令仍保存在原安全存储。列表和命令可沿原中继，实时画面目前需要原 HTTPS／WebSocket 直达。规格见 `docs/specs/2026-12-01-native-cloud-desktop.md`；本批仅源码接入，没有运行任何验收。

BG（2026-12-01）：两端“云电脑管理”接原 Boat 建机／启停／删除、后台命令和原项目↔云电脑文件；管理与看屏分别授权，准确 provider／配置凭据代次／能力／grantId 固定。原业务 operations/work 记录保存原 actor／scope／完整命令与回执，撤权只给原身份最小回执，不给输出或文件；新操作均先读原预览再确认，未知不换目标或另起请求。后端和 Android 两路子智能体实现，父实现 iOS／主人授权与 API／CLI／原正常入口。手机系统文件选择器仍未开发，不能把项目文件传输称作手机文件直传。规格 `docs/specs/2026-12-01-native-cloud-management.md`；源码接入与真实可用性继续分列，未运行测试、编译、检查或真实平台。

BH（2026-12-01）：增加手机系统文件选择、5 MiB 手机↔云电脑直传及系统保存。沿原 files 管理能力／准确预览／完整安全命令，上传先登记原 awaiting_content 后发送准确摘要内容，sent/unknown 不重复 PUT；尚未发送时可取消自己的原等待。云文件下载为原宿主私有摘要快照，手机验证长度与 SHA-256 后交系统保存，原下载描述可供重开保存而不重新取云端内容。后端子任务与父任务两端界面／路由并行接入，未派发审查。规格 `docs/specs/2026-12-01-native-cloud-phone-files.md`；超过 5 MiB、分片／文件夹／批量、手机恢复页及上表其他 G02 缺口继续；全部验证与真实平台操作仍暂停。

BI（2026-12-01）：手机独立 recovery grant 与两端恢复页接原账号／库存／原创建认领／启停删除只读对账／重绑／明确本地解除。复用同一 recoveryPlan/applyRecovery/performRecovery 与 recoveries 记录，原 actor／scope／完整预览命令先入安全存储；apply 重放只读，明确 resume 才继续同一恢复，stop 不假称撤销外部效果。允许准确项目／provider 下同一配对的原生命周期请求跨旧 grant 选择，其他 actor／重配对／宿主未知请求与活跃 Pi／人工持有拒绝。原管理回执用明确 recoveryId/disposition 结算等待，原 unknown 不改成 complete。当前会话实现，未派发审查或运行验证。规格 `docs/specs/2026-12-01-native-cloud-recovery.md`；跨身份迁移／凭据设置等剩余和所有平台验收继续单列。

BJ（2026-12-01）：G02 完整目标保持 active，先补较大的纯加密中继实时画面缺口。原 WebSocket 与新 relay Peer 共用同一 RFB filter／current grant／真实 upstream／按键释放，使用原 PortalRelay 加密，不新建中继服务。两端固定原页／noVNC 静态资源和限域随机 secret 消息桥，输出游标确认与8MiB上限、输入序号／摘要和未知不自动重放；原10秒read在配对锁外等待，回交／撤权不被轮询阻塞。用户原选择relayFirst直接决定画面路径。humanHold不改变原资源授权修订，确认回交后才结算native原open缓存。规格 `docs/specs/2026-12-01-native-desktop-relay.md`，固定源码／许可与最小延后断言保留；全部检查／真实中继／云设备体验仍暂停，未标记G02目标完成。

BK（2026-12-01）：固定高Star trycua/cua `ae482616f98007fe9d895b9bdd8a47e580bce7a2` MIT Cua Driver0.70.6原MCP／实际macOS/Linux UI代码保留，接原配置descriptor union／ComputerBridge／原Pi lease、原截图capture_id/元素token和target、start/get/end_session、prompt:false权限读取；非默认不安装不启用。独立子任务接本机Windows跨进程ownership，父接线复用同一proper-lockfile4.1.2给Cua图形session；原ControlStatus/end_session及transport关闭确认后才释放，断线/异常退出保留未知fence，无自动PID猜测解锁。远端硬件身份仍未做；原会话active不证明物理用户空闲。规格 `docs/specs/2026-12-01-platform-desktop.md` 和 `docs/specs/2026-12-01-windows-desktop-process-ownership.md`；源码和真实系统效果分列，全部验证仍暂停。

BL（2026-12-01）：手机文件沿原work/phone metadata接2GiB流式暂存、1MiB分段和原receivedBytes续传，保持原RPC5MiB envelope；相同旧段仅比较确认，不同段／跳段拒绝，完整摘要核对后sent-before-PUT，未知云PUT不自动重发。下载沿原私有快照段摘要/整文件摘要/总长/offset/nextOffset核对，两端流式手机缓存后交系统保存；重启可重选原摘要文件续上传或重取同一下载快照，不重新取变化的云文件。后端及Android子任务接线，父实现iOS/原路由/限定响应头与文档。规格 `docs/specs/2026-12-01-native-cloud-phone-chunks.md`；文件夹/批量和上表其余G02缺口保留。用户已明确再次选择“继续暂停，先补齐源码”，全部测试/编译/检查和真实平台未执行，目标保持active。

BM（2026-12-01）：两端“本机应用接管”接原Windows-MCP真实PNG／缩放／原点与Click/Type/Scroll/Move/Shortcut。主人独立sharedSystemDesktops授准确profile/driver digest/device/session，不推导云／聊天／文件权限。原ComputerBridge精确human holder／Pi队列／物理generation前置受理，当前frame一次性输入后消耗；原输入先unknown持久化，重放只读，未知可明确保留后仅读新图。Android/iOS安全命令／截图选点／点击拖拽／输入滚动组合键／回交已接原入口；截图只在内存，回交未知不成功。规格 `docs/specs/2026-12-01-native-system-desktop.md`；此为截图型明确人机控制，不声称VNC/视频。源码有出处，所有验证和实际平台仍暂停。

BN（2026-12-01）：原cloud-computers.json新增可选有界viewers，原actor/scope/request/resource/driver/viewId先保存再takeover。宿主重启仅读同一原记录，精确humanHold.owner/资源修订/账号/driver与当前grant全部匹配才续连接，不新takeover、不恢复旧输入；关闭先终态再尝试准确原holder回交，缺记录拒绝成功。原配对receipt/撤权后close可按原身份找回，旧ticket/session/WebSocket/relay/cursor不迁移，客户端明确重连。规格 `docs/specs/2026-12-01-cloud-viewer-host-restart.md`；全部真实崩溃边界／恢复及编译等验收未执行，G02目标仍active。

BO（2026-12-01）：保留锁恢复接现有owner API/CLI，准确review/instance/driver/文件身份/随机nonce与主人双确认后才隔离原owner/lock，保留不可变意图与回执。同一活动或连接中本机session拒绝恢复，不按PID/超时猜测，不调用司机。回执明确driverInputRelease=owner-attested/driverInvoked=false，非技术探测释放；原未知输入与数据不重写。规格 `docs/specs/2026-12-01-desktop-ownership-recovery.md`；模块由独立子任务提供，父接原鉴权与callback，无运行验收。

BP（2026-12-01）：原Codync/NativeMobile Ed25519宿主key签准确scope/driver/device/session/physicalSession/新nonce/30秒窗口，Android/iOS按原配对key核验并在原安全存储固定graphicalsession。每次开屏/input/显示新图重新取挑战；无本地ownership的任意远端MCP不由本机代签。此为软件host/session身份，明确不冒充TPM或不可克隆硬件证明。规格 `docs/specs/2026-12-01-desktop-host-proof.md`；源码与硬件平台能力边界及全部真实验证分列，目标wholeG02保持active。
