# 参考项目核心功能清单与 Kada 缺口

核对日期：2026-11-29。代码基线：Fork `17a387b`，其中最近功能提交为 `345143d`、`ab47e25`、`e563355`、`8e70374`。本轮只核对和列清单，不新增产品功能，不自动选定下一项开发。

后续用户已批准G01–G13全部移植并要求整批统一测试，转入[总移植计划](../superpowers/plans/2026-11-29-g01-g13-source-port.md)。本清单保留批准前的核对基线；后续代码状态见[逐项进度](../experiments/2026-11-29-g01-g13-port-progress.json)，不能据首次组件编译把整项标为完成。

结论：普通聊天 → 目标/预算确认 → 工具和助手执行 → 提问/审批 → 文件核验交付 → 暂停/重启接回，这条主干已有实现。还没有与所有参考项目完全对齐；实际缺少的代码、已有代码的真实环境验收、当前界面目录的整合需要分别看。

标记含义：**已接通**＝入口与执行/交付代码已接上，并有对应本地验收记录；**部分**＝已有可用子流程，但表内明确列出的能力仍缺；**缺少**＝当前产品没有对应完整入口或实现；**待验**＝代码已有，缺真实环境证据。已接通不等于任意模型、账号和设备上都已稳定。

本轮重新读取前三个优先项目的相关固定执行源码及 Kada 对应入口，补充读取其余七个项目的固定版 README。补充项目的产品宣传只作为功能候选，不当作全部实现或质量已被源码证明。Star 排序沿用[11月23日记录](../superpowers/plans/2026-11-23-personal-assistant.md#参考优先级)，没有重新查询当前 Star 数。

## 1. 他们主要提供哪些功能

| 参考项目 | 该固定版本的主要功能清单 | 对 Kada 最有价值的对照 |
| --- | --- | --- |
| [OpenMausBot · 3aec210054cd](https://github.com/milind-soni/OpenMausBot/tree/3aec210054cd) | 具名 Bot/群组、目录找同事、咨询/派工/返工、工作线程和队列、工具长结果回读、记忆/历史检索、定时/应用/Webhook、MCP/Skills、凭据/网页登录、共享和云电脑 | 个人助手与多助手工作的完整产品流程。实际核对 [工具目录](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts)、[协调执行](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime-coordinator.ts)、[事件过滤](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/webhooks.ts)。 |
| [Rakazo · e64d73292179](https://github.com/elie222/rakazo/tree/e64d73292179) | 项目/Bot/群组归属、角色和模型设置、工作项、记忆/Skills、MCP、日程与变化观察、邮件/日历、图表与 JSX 页面 | 业务数据归属、实际应用和交付。核对 [Bot/工具](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/fleet-tools.ts)、[日程](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/schedule-tools.ts)、[日历](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/meetings/calendar/calendar-service.ts)。 |
| [Suparagent · f2ae9d0f5cc4](https://github.com/Anil-matcha/suparagent/tree/f2ae9d0f5cc4) | Agent 和应用账号范围、读取/写入许可与审批、子工作及结果、例行任务、动作/LLM/Agent/条件/人工/结束节点、带坐标和缩放平移的流程画布 | 应用执行和可视工作流。核对 [实际应用派发](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/composio_bridge.py)、[流程类型](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/schemas/workflow.py)、[流程画布](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/frontend/components/workflows/WorkflowCanvas.tsx)。 |
| [nanoMuse · 09850259cab0](https://github.com/nano-muse/nanoMuse/blob/09850259cab0/README.md) | Android/iOS/桌面/Web、设备间请求与中继、设备本地 Agent、可读记忆、持续目标、飞书/钉钉/企业微信/Telegram 等连接 | 多设备和国内消息渠道；本轮这些是固定 README 的产品范围，不能与本机模拟验证等同。 |
| [Codync · 9dae3e2bec9b](https://github.com/leepokai/Codync/blob/9dae3e2bec9b/README.md) | 多种 CLI/ACP Agent、持久 Bot/群聊、手机审批与通知、跨电脑目录/接入、中继、远程屏幕、实时语音 | 原生手机、跨主机和易用远程入口。多引擎架构与 Kada 的 Pi 路线不同。 |
| [DuskBot · 18df35a445e3](https://github.com/DuskBotAI/duskbot/blob/18df35a445e3/README.md) | 独立 Bot/记忆/电脑、群组、日程和应用事件、凭据库与登录、自托管/云执行 | 应用触发和电脑产品化；[应用订阅代码](https://github.com/DuskBotAI/duskbot/blob/18df35a445e3/server/app-triggers.ts)已作为对照，直接移植须另核对其许可。 |
| [Amuse · a71da98873f0](https://github.com/replit/amuse/blob/a71da98873f0/README.md) | 单人助手、网页研究、可接管浏览器、提醒/监控/heartbeat、目标计划、可读记忆、文档与持久小应用、登录库、语音 | 单人体验和可持续使用的交付应用。 |
| [Errand · a20b925b740b](https://github.com/runta-dev/errand/blob/a20b925b740b/README.md) | 每个助手自己的云电脑/文件/历史、关闭后接回、现场观察、附件和凭据保护 | 云工作区与桌面任务体验；依赖 Runta，不是一个可直接搬进 Pi 的独立本地驱动。 |
| [Pots · 38486add7c1f](https://github.com/Crokily/pi-durable-bot/blob/38486add7c1f/README.md) | Pi 持久任务、多 Bot、跨渠道记忆、收件箱、定时唤醒、电脑工具、受保护凭据、Telegram/Discord/Slack/Teams | 与当前内核最接近的工具/渠道适配，优先考虑兼容源码移植。 |
| [AppuBot · e0a25494a7c0](https://github.com/sarthakguptadev/appubot/blob/e0a25494a7c0/README.md) | 真实桌面应用操作、已有 AI 账号、多 Bot、Telegram、演示学习 Skills、例行和可编辑记忆 | 公开仓库以产品说明和发布资料为主；这些不能当作已有可移植源码。 |

## 2. Kada 的核心主干现在有没有

| 编号 | 功能 | 实现状态 | 已有范围与明确边界 | Kada 代码/证据 |
| --- | --- | --- | --- | --- |
| C01 | 普通聊天与按需转长任务 | 已接通 | 问候/建议不自动建 Goal；真实交付请求准备方案再确认。 | [准备](../../src/preparation.ts)、[运行](../../src/runtime.ts) |
| C02 | 目标、预算、确认和验收 | 已接通 | 固定方案修订/摘要、总额度、核验和返工；不是无限运行或成本收益已证。 | [Goal](../../src/goal.ts)、[核验](../../src/verification.ts) |
| C03 | 本地文件/命令/网络工具 | 已接通 | 原 Pi 工具及 web_search/web_fetch；实际联网能力仍取决于已配置服务。 | [执行](../../src/execution.ts)、[联网](../../src/web.ts) |
| C04 | 图片、文档、附件输入和文件交付 | 已接通 | 文件/图片输入、固定附件回交、原文件下载与历史交付；不是任意专业格式都内置专用编辑器。 | [图片](../../src/input-images.ts)、[交付](../../src/artifacts.ts)、[回交](../../src/assistant-files.ts) |
| C05 | 可编辑记忆、遗忘、来源和使用追踪 | 已接通 | 全局/项目及助手私有范围、改正/遗忘和重扫保留决定。 | [记忆](../../src/user-memory.ts)、[能力记录](2026-11-24-assistant-capability-parity.md) |
| C06 | 历史检索与自动召回 | 已接通 | 同项目/原归属历史查询与有限相关摘录；真实召回准确率和大历史量表现待验。 | [检索](../../src/history.ts)、[召回](../../src/history-recall.ts) |
| C07 | 多供应商、模型和推理级别 | 已接通 | 用 Pi 已装模型目录、项目选择/检查、角色模型/推理；各种订阅账号登录体验未逐一验收。 | [模型](../../src/models.ts)、[设置](../../src/provider-settings.ts) |
| C08 | MCP、OAuth 和工具范围 | 已接通 | 连接/启停、项目选择、按需发现、逐次审批、长结果分页；具体 SaaS 账号待验。 | [MCP](../../src/mcp-tools.ts)、[成员应用](../../src/member-apps.ts) |
| C09 | Skills 导入、管理、固定版本和回退 | 已接通 | 项目/共享方法、原角色固定包、创建/修订/停用；跨用户在线目录仍缺。 | [Skills](../../src/skills.ts)、[聊天管理](../../src/chat-skills.ts) |
| C10 | 具名助手配置 | 已接通 | 角色、模型/工具/记忆/Skills/已有浏览器配置，本机与明确授权的手机编辑。 | [目录](../../src/assistants.ts)、[手机验收](../experiments/2026-11-29-phone-assistant-settings.json) |
| C11 | 从目录找同事、跨项目派工 | 已接通 | 新会话固定 project/registered 范围并按需选人；后来新增/改版的角色不进入原快照。 | [目录验收](../experiments/2026-11-29-assistant-directory-scope.json) |
| C12 | 多助手工作、咨询、持续历史和返工 | 已接通 | standing/new、原工作结果、只读咨询、应用资料咨询及问题回交。 | [协作](../../src/assistant-peers.ts)、[咨询](../../src/chat-consultations.ts) |
| C13 | 排队、编辑/排序、停止一项而保留后续 | 已接通 | 来源聊天、工作台和独立授权手机入口；各项仍有自己的方案及确认。 | [原队列](../../src/task-threads.ts)、[手机队列验收](../experiments/2026-11-29-phone-work-queue.json) |
| C14 | 询问用户、动作审批和结果回原聊天 | 已接通 | 主任务/子任务/团队及独立助手问题；写入逐次决定，不默认授长期权限。 | [问题](../../src/questions.ts)、[审批](../../src/approvals.ts) |
| C15 | 团队/群聊/交棒 | 已接通 | 本机和登记项目间的固定成员、原问题/附件/结果；组织和跨主机团队不等价。 | [群组](../../src/assistant-rooms.ts)、[聊天团队](../../src/chat-teams.ts) |
| C16 | 待办、看板、优先级与截止日历 | 已接通 | 项目工作项、角色分配和授权手机编辑；完整跨团队工作分配仍需另核对。 | [工作项](../../src/work-items.ts)、[能力记录](2026-11-24-assistant-capability-parity.md#工作项优先级与截止日期) |
| C17 | 暂停/取消/重启、费用和状态 | 已接通 | 沿原 Pi 任务及用量恢复，单次效果/回执边界有本地及部分强杀证据；无人值守质量仍待真实场景验收。 | [运行](../../src/runtime.ts)、[交接](../../src/task-view.ts) |
| C18 | 定时、例行、事件与变化观察 | 已接通 | once/daily/weekly/cron/interval、助手或团队执行、邮件/文件/HTTP/MCP观察、签名Webhook和直接移植的内容过滤。 | [例行](../../src/routines.ts)、[事件入口](../../src/event-webhook.ts)、[移植验收](../experiments/2026-11-29-webhook-filter-port.json) |
| C19 | 工作台与手机 Web 操作 | 已接通 | 会话/方案/问题/审批/队列/文件/角色设置；Fork 与当前界面目录是否收齐须单列。 | [工作台证据](../experiments/2026-11-29-workbench-core-integration.json)、[手机](../../src/remote-page.ts) |
| C20 | 邮件与日历业务 | 已接通，待验 | Gmail读取/附件/审批发送与修改，Calendar查询/空档/审批写入；真实账号投递和撤权全流程尚未完成验收。 | [Gmail](../../src/project-gmail.ts)、[日历](../../src/project-calendars.ts) |
| C21 | 浏览器操作、独立配置与接管回交 | 部分 | 已有选定agent-browser本地驱动及成员独立浏览器；通用系统应用、云电脑和跨主机执行仍缺。 | [电脑桥](../../src/computer.ts)、[实测](../experiments/2026-11-28-member-browser-real.json) |
| C22 | 可视工作流 | 部分 | 已有成员、条件、JSON变量、人工节点、限次循环及自动排布图；完整自由画布/节点类型仍缺。 | [类型](../../src/team-workflows.ts)、[编辑器](../../src/team-workflow-editor.ts) |
| C23 | 图表、网页和持久小应用交付 | 部分 | 已有图表和隔离HTML快照；JSX组件套件、跨会话应用数据、公开分享/共同编辑不等价。 | [页面](../../src/page-preview.ts)、[图表](../../src/chart-preview.ts) |
| C24 | Telegram/Discord/Slack/Teams | 已接通，待验 | 四类配对私聊适配和文件/问题/确认回传；真实组织、离线/平台限制及统一具名助手接续须分别验收/补齐。 | [渠道桥](../../src/paired-channel.ts)、[渠道范围](2026-11-25-reference-capability-matrix.md#尚有差距的产品能力) |
| C25 | 语音输入和朗读 | 部分 | 已有录音转文字草稿、答复合成和播放；还没有实时双向语音通话的完整产品链路。 | [音频](../../src/voice-notes.ts) |
| C26 | 安全凭据与登录 | 部分 | 已有项目API凭据、保护输入、Windows加密和代发HTTPS请求；保存的网页登录/自动填充和跨系统密钥库不齐。 | [凭据](../../src/application-credentials.ts)、[工具](../../src/credential-tools.ts) |
| C27 | 多设备与多主机 | 部分 | 手机可切换已配置Kada主机、分别配对；统一设备发现/中继/跨主机Agent路由、原生手机不是已完成项。 | [设备授权](../../src/remote-devices.ts)、[配置](../../src/config.ts) |

## 3. 真正还缺代码或产品流程的部分

这些是供选择的缺口，不是本轮已经同意开发的任务。

| 编号 | 还缺什么 | 现状与缺失边界 | 优先查的参考代码/依据 |
| --- | --- | --- | --- |
| G01 | 同一旧会话更新可用助手名单 | 当前目录固定于创建；新增/修改助手后，要新建授权会话才能使用新修订。缺原会话内明确更新范围、使旧确认失效并正确恢复的完整入口。 | OpenMausBot [实际list_bots](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-call.ts#L353)；Kada[当前固定合同](../superpowers/specs/2026-11-29-assistant-directory-scope-design.md)。 |
| G02 | 一般系统应用与云电脑执行 | 本机浏览器驱动链已做，不能据此声称Excel/系统设置/云桌面等任意应用都有完整驱动、隔离和恢复。 | OpenMausBot [电脑选择工具](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L154)；Errand [独立Runta电脑](https://github.com/runta-dev/errand/blob/a20b925b740b/README.md)。 |
| G03 | 跨主机同事路由及统一设备入口 | 当前手机切主机是分别访问daemon；缺“当前助手把工作派到另一台电脑的同事”、统一设备登记/中继/状态回收。 | OpenMausBot [shared_computer](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L154)；Codync/nanoMuse固定README的设备产品流程，移植前需逐模块源码复核。 |
| G04 | 跨渠道接回同一个具名助手 | 当前四渠道沿配对的远程私有会话工作，ChannelMessage/remote create不选择本机具名角色。缺原角色、同一历史和记忆跨渠道接续的明确授权/映射。 | Pots [跨渠道同一记忆](https://github.com/Crokily/pi-durable-bot/blob/38486add7c1f/README.md)；Kada [渠道类型](../../src/paired-channel.ts)、[远程创建](../../src/remote.ts)。 |
| G05 | 完整组织/部门权限与团队共享目录 | 当前有account/device对具体对象的viewer/participant/grant；缺组织成员生命周期、部门/跨团队策略和共享角色/模板目录的完整产品。 | OpenMausBot [团队角色撤回](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/cloud-team-roster.ts)、[团队模板目录](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/team-templates.ts)。这不等于可无条件移植enterprise功能。 |
| G06 | 应用订阅的自动登记与供应商推送 | 已有轮询及签名Webhook入口；缺自动向供应商创建/更新/撤销订阅，以及Gmail/Calendar等特定平台即时推送的完整对账。 | DuskBot [triggerConfig/订阅](https://github.com/DuskBotAI/duskbot/blob/18df35a445e3/server/app-triggers.ts#L172)；Rakazo [Calendar同步](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/meetings/calendar/calendar-service.ts#L288)。 |
| G07 | 保存网页登录、填用户名/密码与验证码衔接 | API凭据和人工接管已做；没有把保存的网页登录资料安全填入原站点的完整入口。 | OpenMausBot [request_sign_in/fill_login](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L475)；Rakazo [login类型秘密](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/builtin-conversation.tool-definition.ts#L135)。 |
| G08 | 工作流自由画布与更完整节点 | 缺拖拽坐标持久化、缩放/平移、注释/分组等画布体验；当前是成员步骤和人工步骤，尚不等同独立LLM/动作/结束节点的完整编辑合同。成员本身可以调用工具，不能把这种间接能力说成独立动作节点已经实现。 | Suparagent [类型](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/schemas/workflow.py)、[实际画布](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/frontend/components/workflows/WorkflowCanvas.tsx)；Kada WorkflowStep只含成员/人工两类。 |
| G09 | 交付的JSX页面组件和持久小应用 | 已有隔离HTML/图表，缺一套已接入的页面组件/编译运行时、保存数据的小应用和分享/协作产品链路。 | Rakazo [页面套件](https://github.com/elie222/rakazo/tree/e64d73292179/packages/page-kit/src)、[页面工具](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/builtin-conversation.tool-definition.ts#L211)；Amuse固定README的spaces是补充候选。 |
| G10 | 实时语音通话 | 缺持续听说、流式轮次/打断和设备通话状态；当前是录音便笺和非流式答复合成。 | Codync [voice calls](https://github.com/leepokai/Codync/blob/9dae3e2bec9b/README.md)；具体移植模块需再读，不能把README当现成可搬的完整实现。 |
| G11 | 原生手机客户端及后台完整体验 | 当前交付手机Web，不能当作已有Kada原生Android/iOS应用；后台推送显示、点击、回交要有实体设备证据。 | Codync [Android推送](https://github.com/leepokai/Codync/blob/9dae3e2bec9b/apps/android/app/src/main/kotlin/com/codync/android/PushService.kt#L175)、nanoMuse [会话读取](https://github.com/nano-muse/nanoMuse/blob/09850259cab0/android/src/android/app/src/main/java/com/openminis/app/sandbox/offload/SessionsOffloadHandler.kt#L37)。 |
| G12 | 国内消息渠道 | 当前渠道实现是Telegram/Discord/Slack/Teams，缺飞书、钉钉、企业微信等直接产品入口。是否需要由你选择，不能按“消息渠道”一项笼统算全齐。 | nanoMuse [固定README连接器范围](https://github.com/nano-muse/nanoMuse/blob/09850259cab0/README.md)；后续须读对应连接器代码再定移植。 |
| G13 | 在线/跨用户的方法与团队模板库 | 现有本地Skill导入/导出/共享版本及可复用团队流程，缺跨用户分发、目录和团队配置包的完整导入管理。 | OpenMausBot [team-templates](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/team-templates.ts)；已有Skill导入不是团队目录等价物。 |

## 4. 已有实现，但还不能写“验收完成”的部分

| 编号 | 要补的证据 | 目前确切状态 |
| --- | --- | --- |
| V01 | 真实模型端到端完成复杂工作 | 基础功能历史上有过真实调用；最近这批派工/排队/咨询主要用脚本化模型验证原Pi/文件/HTTP。最近两次完整链路探测在推理前返回402；后续免费账户接口410已退役，当前余额未知。本轮没重试，也不把失败认作软件缺功能。见[原记录](../experiments/2026-11-29-live-agent-workflow.json)、[后续账户边界](../experiments/2026-11-29-consultation-context.json)。 |
| V02 | 邮件、日历、MCP真实账号业务 | 接口和审批/换绑/撤权已有合成验证；仍要真实账号完成读取、写入、服务回执及撤权。没有这些证据不该再用测试数宣称业务完成。 |
| V03 | 真实Bot/真实组织消息投递 | 适配器已有；真实Telegram/Discord/Slack/Teams组织和离线恢复行为仍需各平台验收，Teams补读尤其不能混算。 |
| V04 | 实体手机及macOS交互 | 浏览器390px和合成媒体/通知已验，不等同实体iOS/Android锁屏推送、录音/扬声器、真实点击接回；Swift页面/API已有，Mac实机仍需核对。 |
| V05 | 两台真实电脑接续 | 本机两个独立daemon的选择/配对/文件回收已验；两台实际机器、网络变化和断线接续未等同完成。 |
| V06 | 智能质量与持续工作的净收益 | 自动召回准确率、工具/同事选择、长任务完成率、人工介入和总成本，还缺同一模型/工具/权限的原生Pi对照。已有工具不证明“更聪明/更省”。 |

## 5. 当前运行版本的整合问题

本轮只读检查 `E:/kada`：HEAD是 `0899b3a`，有54项未提交路径。因此不能只用Git祖先判断是否整合，另检查当前源码的接线符号。没有修改该目录的文件、索引或分支，也没有证明正在运行的进程加载了全部当前源码。

| 最近功能 | Fork | E:/kada当前源码抽查 |
| --- | --- | --- |
| 手机助手配置 | e563355已有 | remote.ts已有assistant-projects入口；这仅证明该部分源码已吸收，不是全站运行验收。 |
| Goal咨询提问 | 8e70374已有 | runtime.ts未出现assistantConsultationQuestions。 |
| 助手目录选择 | ab47e25已有 | runtime.ts未出现assistantDirectoryScope。 |
| Webhook内容过滤 | 345143d已有 | event-webhook.ts未出现unmatchedPayloadField。 |

这类问题应称“代码收齐/运行版本验收”，不放进缺少功能代码的G清单。已给界面会话同步过相关核心提交，发送消息不等于已完成整合。

## 6. 不应误列为缺口的项目

- 群组定时投递、成员独立浏览器、原工作提问/指导/停止：新代码和验收已有，部分旧文档仍留着早期“待补”字样。本轮按当前实现判定。
- JSONPath过滤/通配：固定Suparagent后端实际是点路径解析；Kada另支持JSON Pointer。JSONPath可作为扩展需求，不能据此声称还欠上游已有核心。
- 多个Agent内核：Codync等支持CLI/ACP多引擎；当前已选择Pi。模型接入、Agent循环、持久化和基础重试继续复用Pi，不另建内核。这是既定路线差异，不自动开一个“重写多内核”的开发任务。
- 长期自动放行应用写入：当前用户已选择逐次批准。参考项目的其他批准范围不自动成为必须照搬的缺口。
- 原生手机、云中继、组织管理：属于参考项目的真实产品差异，但是否属于当前轻量本地助手必须做的范围，留给你评审；本轮不偷偷缩掉或直接开工。

你可以用C编号核对已有功能，用G编号选还要开发什么，用V编号选先做哪项真实验收。下一批的范围等你看完这份清单再定。
