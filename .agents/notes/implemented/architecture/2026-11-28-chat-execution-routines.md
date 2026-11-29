# Agent Note: 聊天自动任务绑定原执行与报告

Status: implemented

## Problem

例行后端已经能执行任务，但聊天只能保存通知。用户无法在同一会话安排指定助手工作并接回结果；继续单独扩展 owner CLI 不能补齐这个核心入口。

## Decision

`chat-routines.ts` 给新本机普通聊天提供执行规则的查询、创建、编辑和控制。Pi 1.4.0 的工具任务承载调用，参数固定当前 workspace 和原 chat ID。明确的每次执行预算随规则保存；选定助手仍用原 ID/修订与已有工具许可。`reportTo` 是可选原聊天 UUID，保存、更新及派发验证同一原本机聊天和 workspace。

定时和 Run now 继续使用 `LocalRoutines` 的原 occurrence/task ID、调度和预算。发生项创建已有的独立执行任务，并用原 `ThreadReports` 回传完成摘要及产物。忙碌、待答、暂停和重启后的报告处理沿既有语义；合成报告不能授权新规则或工具动作。

群组目的地使用明确 `action: room`、原 room/revision/memberId 和稳定 turnId，复用原群组排队与交棒，不创建替代 TaskMeta。原聊天用 `originChat` 管理自己的群组规则，结果留在原群组；与独立任务的 `reportTo` 分开，避免把群组答复当作已核验 Goal。真实 room/turn 回执用于历史、防重叠、账户拒绝和变化基线回查。

每次群组预算在真正出队时按 Pi 原累计用量加本次增量，与原群组总上限取较严值，并固定实际执行截止时间。模型请求使用 Pi 原生 `abortTask`，工具钩子阻止继续执行；直接从 beforeRequest 抛错仅产生诊断，不能阻止模型请求。交棒共享原额度，重启不补充；预算结算写回原规则，群组总预算不因此耗尽或增加。Run now 保留既有独立预算结算语义，不自动取消定时安排。

编辑提案先固定到原 Pi 工具任务，后端事务比较期望修订并保存回执。暂停、恢复和取消也在原事务中保存操作回执，重复调用返回原结果，不重做已经被后来请求改变的状态。旧 owner API 调用无需新增参数；旧规则无 `reportTo` 时行为不变。

固定源码出处与实施范围见[功能计划](../../../../docs/superpowers/plans/2026-11-28-chat-execution-routines.md)。

新的 `chatRoutineEvents: true` 快照增加事件条件、纯事件/cron/间隔日程及原发生项查询；旧 chatRoutines 会话保留原 schema。事件条件仍由原 LocalRoutines 验证匹配，省略保留、null 显式移除；纯事件清除条件必须改成定时，新的单次规则不混合事件。routines_info 只为当前聊天的原规则显示 Owner API 路径和 GitHub 入口配置/凭据可用状态，不透露凭据和环境变量名。它不创建来源、修改 daemon 配置或宣称外部已连通。[Rakazo 实际创建/编辑和元数据参考](../../../../docs/superpowers/specs/2026-11-28-chat-routine-events-design.md)

已受理的安全事件身份沿原 RoomWorkAdmission/Turn 保存，成员阶段、交棒和浏览器回交读取同一份。原 source/type/eventId、GitHub Issue/PR 机器投影、Gmail 观察选中的 messageIds 和临近日程的 id/start 可进入模型，通用 Owner 事件的任意 payload 仍只参与原匹配。本机明确登记的签名 Webhook 另外固定选中标量投影，见下文。context 流程通过 event 根访问身份，原 input 不被覆盖；人工提示解析原身份并绑定摘要。重启优先原回合，不能从后来事件或编辑重建身份。原应用权限及逐次审批不改变。[原流程决定](2026-11-28-team-workflow-steps.md)

本机可选 eventWebhooks 固定 endpoint、原 routine/revision/type、密钥环境引用、稳定事件 ID 路径与 1–32 个标量字段 JSON Pointer。公开范围仅为 /hooks/events/id，复用原 GitHub 有限原始正文读取和 HMAC-SHA256 验签；不修改代理、监听地址或系统授权。读取只沿自有属性，选中值继续原 eventData 的有限数/长度校验，未选正文不保存或注入。旧 Owner 事件入口不接收这份 host-only Webhook 来源参数。[固定源码和接口契约](../../../../docs/superpowers/specs/2026-11-29-signed-event-webhooks-design.md)

签名事件用 endpoint 和原 deliveryId 派生原 receiveEvent 身份，原原子回执仍先于修订检查重放。同 ID 选中字段变化冲突；不同 endpoint 的相同 ID 独立；规则编辑使旧登记不能新受理，但不重做已有事件。event.webhook 只保存 endpoint/原事件 ID/选中标量，沿原发生项与团队 Turn 继续。独立任务 routineWebhook 固定到原创建哈希和元数据，恢复提示读取同一份并从 publicTaskMeta 排除。context 流程读取原字段和人工摘要时保持 input 不变，数据不成为指令或动作批准。routines_info 仅显示登记是否匹配和凭据可用状态，不回显环境变量名或密钥。

新的 `chatRoutineWatch: true` 快照增加仅限 Gmail 的 precheck 配置和原项目邮箱来源目录；旧快照不增加观察参数。调用直接复用 LocalRoutines 的 Gmail baseline、逐消息去重和原发生项，不生成新订阅服务。独立运行继续只读原匹配邮件；团队事件只带 IDs，原成员应用 pin 仍决定能否读取。更新省略保留、null 明确移除；移除后的未来发生项成为无观察条件的定时任务，模型只能在原用户明确请求时执行该修改。

从采样到受理之间可能换绑邮箱或撤销只读连接；requireRoutineAdmission 在原任务/群组事务前重新验证来源 fingerprint 与只读许可。失败保留原发生项及选中 IDs，不用当前邮箱解释旧 IDs，也不自动改来源重试。修改规则继续原修订重建基线。首次样本、重复样本和原回执恢复沿原系统；Run now 也不能强制处理基线存量。[源码参考和边界](../../../../docs/superpowers/specs/2026-11-28-chat-gmail-watch-design.md)

新的 `chatRoutineWatch: 'calendar'` 累加临近日程执行观察，历史 true 保留 Gmail-only schema。通知保持原只读许可；执行观察在保存、采样和受理前明确要求 allowAssistant 与原 fingerprint/只读 MCP 许可。沿原 observedCalendar 按 id/start 去重，首次样本已有合法临近事件可直接启动，不套 Gmail 静默基线。来源目录只呈现选定日历的公开配置与助手授权状态，不连接新账号。

独立日历任务保存必要 routineCalendar 身份，原连接的已知通用 Calendar 读写/freebusy 工具从本次任务集合移除。ProjectCalendars.range 在原来源校验之后负责匹配 id/start 过滤，并以原开始时间和日历时区确定默认日期；普通调用仍以今天为默认，不能让业务调用者在各自工具包装中重复维护范围。改时或取消后的事件不跟随，原材料保持来源身份。团队只新增 event.calendar.events 的 id/start，成员仍按原固定应用 pin 读取，原 input 与审批边界不变。[Rakazo 日历 reconcile、临近窗口与原 event 预留](../../../../docs/superpowers/specs/2026-11-28-calendar-execution-watch-design.md)

新的 `chatRoutineWatch: 'files'` 累加项目文件观察，历史 true/calendar 分支不扩张。文件检查复用 Workspace.inspectTree 的字节哈希及前后目录身份检查，选定路径缺失是业务状态；检查中子文件消失则失败，不能把部分结果伪装成整个选定目录被删。检查选项限定 2000 节点、64 MiB、取消信号及 .git/实际 dataDir 排除，既有无选项调用不变。文件名、目录拓扑和哈希形成有界样本，正文不落入基线或事件。源目录在受理前重新核对原 canonical workspace，执行继续原 Pi 文件工具及角色权限。

文件基线与比较复用原 HTTP change-watch 事务，只有原任务/群组受理或通知落盘后推进文件样本。暂停时沿现有 pendingHttp/httpPending/httpApplied 落盘和回查字段携带固定文件清单，保留字段名避免改变历史磁盘契约，不增加另一套队列。恢复先核对原宿主效果再推进清单，失败或丢回执不会吞掉变化或重新派同一工作。首轮基线不启动模型，修改规则重新建立基线；原执行收到最多五十条 created/modified/deleted、总数和截断标记，团队 event.files 保留同一变化且不覆盖 input。[Rakazo 文件观察与实际聊天入口](../../../../docs/superpowers/specs/2026-11-28-file-change-routines-design.md)

新的 `chatRoutineWatch: 'mcp'` 累加通用应用只读查询观察；旧 files/calendar/true schema 不扩大。新 precheck.tool 与旧 precheck.mcp 区分静默基线和首次预检即执行的语义，不能用升级改变旧规则。routine_watch_tools 只列原项目当前许可、声明 readOnly 且不需逐次审批的工具及输入 schema；目录不带连接启动、环境或凭据。保存、采样和受理前继续原 validatePrecheck/runReadOnly 检查，来源后改为审批工具或被撤权不能启动新工作。

应用观察不保存原响应正文，只保存原查询、可选 track 字段和哈希；structuredContent 优先，或读取文本 JSON/文本。原 HTTP 的有限深度/有限数字、JSON 键序及身份字段比较抽到 routine-fingerprint，stableJson 保留原 mcp-tools 导出，避免双份比较算法或循环依赖。track 首项是条目身份，其他字段决定变化；响应错误/超限不推进基线。原 HTTP/文件受理回查也接通 tool 观察，不另存运行账本。独立任务与团队 event.mcp 固定原查询身份，执行者以自己的旧权限重读当前数据，原 hash 不冒充正文快照，也不替代逐次写入审批。[Rakazo 只读发现/执行、字段比较和原聊天创建](../../../../docs/superpowers/specs/2026-11-28-mcp-change-routines-design.md)

## Alternatives considered

仅新增 owner 群组投递接口仍要求用户离开聊天配置，不能完成自然语言自动化，因此先接普通聊天，群组投递保留为后续目标。

另建聊天调度器、报告消息存储或新的 Agent 循环会重复现有 Pi/LocalRoutines/ThreadReports；本次直接复用，不增加依赖。

将任意事件 payload 或原 Webhook 正文透传给执行者可减少字段映射，但会把标题、正文和未授权数据变成指令上下文。这里继续复用已有机器投影。把事件塞进 workflow.input 会使用户固定输入改变形状或覆盖同名字段；独立 event 数据根保存原输入契约，非事件执行按原缺值语义停止。

文件变化若只用现成 bash 命令输出作指纹，可更少修改后端，但无法在聊天入口给出受限路径、删除语义和可追溯变化，且会额外授权命令执行。另建 fs.watch 守护器可降低延迟，却会重复原 Pi 持久任务及恢复语义。这里增加薄 files precheck，直接复用原文件检查和原变化回执；不引入实时监听保证或通用观察框架。

把新静默基线加到原 precheck.mcp 会更少一个字段，但会改变用户已有“先检查再执行”的首次行为；独立 tool 变体复用同一原 MCP 调用，并明确保留旧规则。额外保存每次应用正文可供历史逐字重读，但会新增敏感数据副本和保存契约；这里只固定查询与哈希，执行者重查当前源，并明确不能还原早先正文。未建立新的通用应用数据仓库。

复制参考项目的 Webhook 管理器能提供来源生成、完整正文和独立投递队列，但会重复现有规则/回执/执行系统。只保留 Owner API 或轮询最短，却缺少普通应用主动推送；本机配置固定映射的签名薄入口填补该链路。默认把所有通用事件字段交给模型可少一种身份，但会改变旧过滤数据的权限与保存语义，因此仅显式登记的 Webhook 增加选中字段，旧事件仍不注入。

## Consequences

用户可以在聊天安排实际工作并接回完成结果。初次保存只安排日程；Run now 需要单独请求。每次执行预算不是整个长期规则的累计费用上限，未来停止使用已有暂停/取消。执行失败仍沿已有例行历史、任务状态和收件箱处理，不伪造完成报告。

新能力由新聊天的 `chatRoutines`、增量 `chatRoutineEvents` 与 `chatRoutineWatch` 标记固定；旧会话不自动扩展工具许可。新聊天可配置原事件自动任务、完整原日程、项目文件、新邮件、临近日程与通用 MCP 只读查询观察，读取实际历史；旧会话继续保存原能力。文件产物应放在观察输入外，否则用户任务本身写入会作为真实变化触发后续工作；内部状态排除不能代替明确选择输入范围。群组内部规则管理、应用主动推送订阅、自动外部来源配置与日历自动入会/录音仍待扩展。原助手或群组目标变更继续阻止新发生项，已经受理的工作保存原配置并优先重放原回执。

能签 HMAC 的应用/现成适配器可直接唤醒原助手或团队流程，避免靠轮询发现每次变化；登记仍需本机明确选字段与规则修订，编辑后须重新绑定。此增量不自动开通第三方订阅、代理或云 broker，真实来源连通不由配置成功证明。已选字段为业务数据，应避免把凭据选为字段；原角色和逐次审批继续决定能执行什么。

## Testing

四项聚焦原生 Pi 测试验证聊天管理、真实任务执行回传、重启去重、跨会话/助手范围及控制回执重放；相关提醒、命名助手、Run now 和报告共 27 项回归通过。这里的模型是脚本化 provider，不代表真实模型理解自然语言的质量；没有真实账号写入或全量测试。

群组增量另有四项聚焦测试，包括实际 SIGKILL 跨群组更名后的单次原效果恢复；相关群组、聊天、Run now、HTTP 及账户降频 43 项回归通过。[群组契约与验收范围](../../../../docs/superpowers/specs/2026-11-28-room-routines-design.md)。

事件增量三项实际 Pi 聊天/签名 HTTP 场景与受影响聊天、群组、上下文、工作流、事件和验签回归共 34 项通过，无跳过。验证原命名助手回传、原 PR 流程模板/false 条件/人工/实际文件、close/reopen 后原身份与摘要、第二条 PR 隔离、更新清除、旧快照及报告/跨聊天拒绝。独立只读源码复核未发现本功能阻断问题，未执行工具或服务。构建、提交扫描和 Note 校验通过；结构化 autoreview 缺少 TruffleHog，未运行模型评审。没有新事件强杀专测、全量、真实账号或模型质量验收，既有共享路径的强杀回归与新 close/reopen 证据分别陈述。[实际记录](../../../../docs/experiments/2026-11-28-chat-routine-events.json)

Gmail 观察增量三项实际 Pi/只读 MCP 场景及受影响的例行、成员应用与流程回归共 23 项通过，无跳过。旧 schema 先因缺少 precheck 失败；去掉受理前校验时换绑来源用例实际错误 started，恢复后明确 failed 且无新任务。命名助手拒绝读取存量 ID、读取新匹配并回传真实文件，基线/重启去重、更新保留/移除及报告/旧快照边界均通过；团队流程在读取前人工等待，重启后按原 IDs/原输入读取并写文件。新场景的重启是 close/reopen，原共享路径强杀另有回归；没有全量或真实邮箱/模型质量验收。

Gmail 独立只读源码复核未发现本次核心流程的阻断问题，未执行工具或服务；不代替实际并发或账号验收。构建、提交扫描与 Note 校验通过，结构化 autoreview 仍因缺少 TruffleHog 未进入模型评审。

日历执行三项新增 Pi/MCP 场景通过：独立原材料与报告、原团队人工/重启/取消未来后的交付、助手撤权和受理前换绑/旧 schema。初轮相关 24 项中 23 项通过，一项原 Calendar mutation fixture 错把 AUTO_HISTORY_CONTEXT 当作当前动作；诊断确认现有基线同样取首个 user，改为排除历史提示且保留原动作断言后该项通过。默认匹配读取曾因采用主机今天而找不到原事件，改在服务按原日历日期选范围后，Pacific/Kiritimati 跨 UTC 日期和改时不跟随均通过。最终受影响日历七项及构建通过；其余十七项初轮通过，没有重跑全量。新恢复是 close/reopen；既有共享流程强杀证据独立。没有真实日历或模型质量结论。

日历独立只读源码复核及默认日期/服务范围与 fixture 修正的限定复核未发现本功能阻断问题，未执行工具或服务。构建、提交扫描和 Note 校验通过；结构化 autoreview 未越过 TruffleHog 缺失门禁，不冒称模型评审通过。

文件增量三项核心与原 Workspace、HTTP 观察、手动/预检、事件聊天及流程回归共 36 项通过，无跳过。核心涵盖字节相同不触发、同长内容变化触发、原助手读写/报告、失败保留变化、更新保留/清除、旧 schema、原群组受理回执丢失后暂停/重启/人工确认及单份文件与基线回查。缺失/创建/删改/重命名、状态排除、越界/链接/字节上限/取消与通知也已验证。检查中子文件缺失最初被误当作根缺失，增量用例先观察错误吞掉，修正后核心三项重新通过。新文件恢复为 close/reopen 与人为阻断回执，原共享路径强杀另有回归；没有全量或真实模型质量结论。

文件集中复核的三项资源问题已修正：字节额度传到原流式读取，目录在限额时用 opendir 逐项遍历，父子重叠路径归并后读取。实际增长文件先观察未拒绝、重叠 40 MiB 范围先观察误拒绝，修正后核心三项与原 Workspace 检查通过。未扩张为其他模块清理；默认无选项的产物检查保持原语义。

资源修正的限定只读复核未发现剩余阻断，未运行测试或服务。最后明确路径先逐一通过排除目录检查，再合并覆盖范围，避免父目录选择隐藏用户显式选中的内部状态目标；该增量由作者先观察断言失败再修正并复验四项，不把它称为独立重审。构建、扫描与 Note 校验通过；结构化 autoreview 缺少 TruffleHog 未进入模型评审。

通用应用增量最初目录缺失与 tool schema 不支持均实际失败；接通后原两项和原 MCP 预检、HTTP 指纹/观察、文件变化、工作流共 35 项通过，无跳过。后补通知/项目撤权与文本 JSON 响应、旧目录能力边界后，最终三项完整场景重新通过。验证基线/字段噪声不启模型、原助手查询/实际文件/报告，原流程人工/受理回执丢失/暂停/重启、审批及项目撤权、错误样本保留、schema/条件保留清除和原正文不自动注入。新恢复为 close/reopen 与阻断回执，原共享强杀另有回归；没有全量或真实 SaaS/模型质量结论。

通用应用独立只读源码复核未发现本次核心链路阻断，未运行测试或实际执行。构建、提交扫描与 Note 校验通过；结构化 autoreview 未越过 TruffleHog 缺失门禁。

团队页面显式选择 Gmail/日历观察时，原规则服务接收可选 sourceFingerprint，并将本次实际校验的绑定与用户看到的来源比较。省略观察参数的编辑继续原保存绑定，不因当前项目换绑静默跟随；已受理来源在原事务保存，未来采样/受理仍复查当前源。来源快照与安全配置由同一次服务校验提供，不向页面暴露凭据。旧调用省略该参数保留原行为，原创建/更新回执先于已移除来源验证重放。

团队表单的更新请求在薄适配里用 workspace、team 和原 body 的 stableJson 保存 inputFingerprint，经原 update 回执比较；重试先按原请求体取回结果，再处理当前规则继承，避免后来变更的 precheck/策略把原“保留条件”请求变成不同输入。其他调用继续原 details 指纹算法，原落盘回执字段不变。[页面来源与执行条件](../../../../docs/superpowers/specs/2026-11-28-team-watch-editor-design.md)

签名 Webhook 三项实际 HTTP/Pi 场景通过，原助手写文件/报告与团队人工节点后的原文件均核对字节；模拟受理回执丢失及 server close/reopen 保留原身份、input 和摘要。选中 0/false/转义键、未选正文排除、签名/体积/字段错误、endpoint ID 隔离、暂停/换源/修订/密钥撤回和旧事件语义有覆盖。相关检查初轮 24/25，一项错误断言把已受理回执当作新事件；按原契约改为已受理 202、新事件 409 后核心三项重新通过，未为此改产品。独立源码复核未发现具体阻断，并报告 18 项目标检查通过；不替代真实外部适配器、代理部署或全量检查。[证据](../../../../docs/experiments/2026-11-29-signed-event-webhooks.json)
