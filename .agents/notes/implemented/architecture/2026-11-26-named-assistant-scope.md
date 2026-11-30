# Agent Note: 命名助手固定配置与工具执行范围

Status: implemented

## Problem

临时 Pi workers 不提供可复用的具名职责和配置版本。用户需要选定研究员等助手，再在接回、分工或编辑角色后知道原任务实际用了哪个模型、指令和工具范围。只隐藏工具 schema 无法阻止嵌套调用，后台分工及按需加载还可能扩大工具列表。

## Decision

具名聊天现在可通过显式设备绑定接回原渠道，仍使用这里的角色快照、工具和 Pi 历史；旧共享回答权限不自动扩大。[渠道绑定决定与待验范围](2026-11-29-assistant-channel-binding.md)

用户现已批准G01–G13整批移植，并要求收齐后统一功能测试。G01新增owner显式目录刷新：原stateVersion/稳定requestId绑定输入，重读目录后再次检查原任务，固定新角色快照；仅空闲/暂停边界修改，不静默改变活跃工作或受保护交接。原TaskMeta保存变更意图及必要回执，重开先沿Goal.appliedTools协调原Goal/问题/确认，再恢复工具。未完成目标的新名册完整digest进入原brief，原确认失效；已完成交付和旧同事seat不重写。角色模型与应用仍用原pinParticipant/原服务，不能把上游list_bots的HTTP请求当作可直接复用的Kada确认事务。

刷新本身不补原总费用/token和截止；此前已执行的截止在新确认中继续取上界，原暂停/额度耗尽不自动派发。只有原host显式resume能给予新预算。CLI、API与终端共用同一服务，未知响应保留原请求并回读当前状态；原metadata内部意图和回执不进入公开投影。该增量代码编译通过，功能用例已写但按用户时序未执行，不能视为G01已验收。[整批计划及接口](../../../../docs/superpowers/plans/2026-11-29-g01-g13-source-port.md)

新本机 chat/run 可明确 assistantDirectory=project|registered，把当前项目或所有已登记项目的未归档同事转为原 collaborators 完整快照，排除协调者自己。原 assistant_directory 分页后按需选择，目录模式不受手工16位输入限制，但原并发/工作总量/深度和总预算继续约束实际派活；省略仍保持原名单合同。所有角色沿原 pinParticipant 固定模型、工具、Skills、应用及已有浏览器，不增动态角色运行时或第二个名单。

creationHash 只增加实际指定的目录枚举，不把当时展开的成员列表作为请求参数；原精确 ID 重放先于新目录读取，避免后来目录修改使同一原请求变参。原 TaskMeta.collaborators 是执行唯一名单，恢复和目录新建/改版不重选。目录范围与数量由原准备工具加到 brief.scope，并进入原确认摘要，正常视图无需另一个授权界面。CLI/ChatSession 对旧 daemon 检查 assistant-directory capability，不能静默丢选择。[目录范围及固定执行源码](../../../../docs/superpowers/specs/2026-11-29-assistant-directory-scope-design.md)

本机及手机项目助手入口共用原 project-assistants-access 的 state/role/save 与同一编辑器；手机使用明确项目配置 grant 和原配对会话，本机继续原短期项目令牌。模型/推理、工具、记忆范围、固定 Skills、已有浏览器配置及归档均写原 Assistants 修订。原 operations 保存回执；手机成功后重新读取当前角色，不能让较早成功回执覆盖后来配置。409 保留草稿，含保护值的配置禁止手机覆盖。配置不创建 Goal；已建任务保留原 pin，新任务引用手机保存的明确修订。[手机配置及固定源码](../../../../docs/superpowers/specs/2026-11-29-phone-assistant-settings-design.md)；配对及项目授权由[服务边界](2026-11-23-personal-assistant-services.md)负责。

新普通聊天的 chatConsultationContext 开放 workspace 与初始 applications:true，目标 consultationContext 固定原项目和应用选择。workspace 只选目录里助手自己的 canonical project；不填写仍按原同项目合同，默认只读文件。新来源和目标缺标记时不扩权，文件咨询不能在续问时变成应用咨询，也不能更换项目/角色。受理回执、查询和逐问题建议带固定项目及应用模式，模式不代表实际查询成功；终端跨目录建议注明原项目。[原咨询目录/快速核对及代码契约](../../../../docs/superpowers/specs/2026-11-29-consultation-context-design.md)

应用先按接收角色完整 tools 经原 MemberApplications.pin 固定范围，再与来源角色 ceiling 取交集。不能先缩减列表再做应用分类，否则丢失专用邮箱/日历标记会把原来被排除的原始 MCP 入口开放。原 pin 去掉 approvalMcp/gmailWrites/calendarWrites，执行端不传写入批准回调；只有实际只读交集进入 Pi 硬工具集合。模型与所有工具核对原状态/预算；实际应用派发再由原服务检查项目、修订、当前许可和正在运行的原 ToolTask。文件仍用原 scopedNativeFileArguments。

超过 20 项沿原 Pi tool_search，只有内置发现能加载已注册的只读模型目录；其他工具仍不能动态增权。大结果用原 toolResultsExtension 和任务/会话归属分页，不重查原应用。跨项目只新增咨询专用关系和原回传检查，不扩大 relatedThread/post/archive/工作确认。每问原预算、创建摘要、Pi input 去重、角色 pin 和问答报告沿用旧机制；应用参数仅在实际指定时扩展摘要，旧回执不变。

普通聊天可用 continue_thread 的显式 queue=true 接受同一原助手的后续要求；省略/false 仍要求已核验完成且空闲，原摘要不改变。ThreadReports.workQueue 只记录必要待办、pin/预算、原 owner input、native metadata entry 顺序和状态，旧 one-shot 来源/目标不获得该入口。排队不把内容送入当前模型 inbox，不回答当前问题或确认当前任务，等待时不消耗未来 grant。角色目录修改不更换原 pin。原 supervisor 的完成/恢复边界和 beginThreadAssignment 共用一次 Goal/outbox 受理，不增加调度器或会话引擎。

同一 owner 输入下完全相同的 queued 要求/预算只代表一份意图，模型换一个 tool 调用重试也复用原 work_id；queueAliases 固定新调用身份到原记录，原身份变参先拒绝，不能借另一个已受理意图绕过摘要检查。跨 owner 输入不合并相同工作。仅按 ToolTask ID 防重会在模型收到失败后再次调用时排两份，和参考 enqueue 的同父回合/同 brief 规则不符；实际重试用例先得到不同 work ID，再修为一个待办及原回执。

实际激活才取累计用量起点和新准备截止，并在同一 Pi 事务保存 queued→started、原受理摘要、新 Goal/outbox 和旧交付副本；每项仍只读准备、owner 确认后执行和逐次应用审批。激活重新检查来源与目标两端 canonical 目录，不重建消失项目。完成标记 completed，暂停保留待办且不派发，整线程取消同时取消未完项。即时续项不能越过已有 queued/blocked 队首。

thread_work_queue 沿原 source/target 归属分页查询，work_id 取完整要求；只有新 placed owner 输入可取消未开始项或重试 blocked 启动。修改回执与状态原子保存，已完成 owner 输入只重放确切回执。排队回执固定受理事实，实时状态另查。启动前失败保存 blocked/error 和原顺序，上一项完成事实不改写，不自动重试；实际已激活后的失败仍交原 Goal。work_queue 报告按工作/尝试版本只回原来源、仅授权文本，重试/取消后不投递过期通知，报告不能自己重试。取消一项不停止当前工作和其他待办。[排队合同与固定执行源码](../../../../docs/superpowers/specs/2026-11-29-assistant-work-queue-design.md)

Assistants 目录只保存项目角色配置及修订，新任务保存必要完整快照和解析后的模型。执行、会话、模型接入和持久恢复继续由 Pi 1.4.0 负责。目录保存不启动任务；owner CLI/API 管理配置，原 chat/run 选择明确 ID/修订。归档阻止新选择，既有任务从原入口管理。

thinkingLevel 使用 Pi 的原生字段及真实模型支持集合。助手保存或换模时核对最终配置，任务受理再按实际模型验证；原请求回执先于新目录检查返回。清除字段的 null 保留在请求摘要里，再按既有存储格式省略实际值，避免与未修改该字段的请求碰撞。新任务显式覆盖、源任务实际设置与助手默认按顺序选择，缺省保留原生 off。Pi 的 generation checkpoint 持有实际值，恢复不重新读角色。普通 workers 继承原生父设置，覆盖模型在 child 创建前校验；具名同事和群组显式采用自己的值或 off，避免承接协调者的高思考设置。独立验收会话没有父会话可继承，因此创建时显式使用原 TaskMeta 的模型和推理级别。 [推理级别契约](../../../../docs/superpowers/specs/2026-11-28-assistant-thinking-levels-design.md)

新本机普通聊天通过原Pi薄工具管理同项目配置，项目由chatAssistants固定，工具参数不能更换workspace。创建/更新和原请求SHA-256摘要、当次公开结果在同一次atomicJson写入保存；安全重放返回历史结果，不覆盖后来的编辑或归档。回执身份由原chat ID和Pi taskId派生，所有公开入口剥离operations。目录按需只读已安装模型及原阶段工具元数据，不连接/启用新服务。聊天转Goal或进入子任务后不提供管理工具，选定角色仍由原允许表约束。[聊天管理契约](../../../../docs/specs/2026-11-26-chat-assistants.md)

新普通聊天保存 chatAssistantThreads，原 start_thread 可在明确 owner 请求中选择同项目助手 ID/修订及本次预算。原 create 受理边界检查能力、规范化项目、prepare 与预算，禁止同时覆盖模型；显式助手使用自己的模型、推理默认和固定 Skills，未选助手的旧路径继续原继承。原任务先准备 brief，只有宿主记录用户确认后才执行；MCP/Gmail/Calendar 写入继续逐次审批。原 ID 可从终端接入，report_back 沿原核验报告回原聊天，不建立团队或第二套派工服务。

原 threadTaskId/createHash 保存选择和预算，同请求回执先于后来角色目录检查，原角色修改/重启不更换已受理 pin，也不重复工作。旧 source 不展示或受理新参数，自动报告沿原输入检查拒绝派工；新角色的过时修订和其他项目选择仍拒绝。省略新字段不改变旧请求摘要和模型/角色继承。[指定助手工作线程合同及源码](../../../../docs/superpowers/specs/2026-11-29-assistant-work-threads-design.md)

新普通聊天的 chatAssistantThreads='standing' 为明确选定的助手目标固定 workThreadContinuations，并提供 continue_thread。上一项已核验完成且原 Pi 空闲时，新的真实 owner 要求可沿同一助手/模型/Skills/项目和历史开始下一项准备。原 changes 队列与 GoalDoc 同一事务保存参数摘要、本项用量起点、当前目标和原 outbox；先前 native 历史及 ThreadReports.work 报告保留。新项清除旧确认、计划、检查和验收，brief 修订继续递增，旧确认不能启动新项；未确认、待答、忙碌、暂停、取消和归档不接新项。旧 boolean source/旧目标保持原合同。

每项明确 grant 包含本项准备和执行，原累计 UsageDoc 加受理时的 cost/token 起点形成绝对上限。task_prepare 默认使用当前项预算，确认核对本项准备消耗；当前任务视图与准备指令使用本项预算和目标。owner 明确 resume 继续原有再授予预算语义，更新本项总额和截止；进程恢复、查询及回执重放不补充。确切已受理摘要同时绑定原 source input 与 toolTaskId，完成的原 owner 输入只可取其旧回执；新项仍要求 currently placed 原输入。缓存回执不唤醒暂停/归档目标，保存后未提交的 outbox 只由活动接回或 owner 明确恢复派发。每项已核验报告使用独立 reportId 与投递确认，原终端 threadReportKey 分别显示。[后续工作合同及固定源码](../../../../docs/superpowers/specs/2026-11-29-continuing-assistant-work-design.md)

Pi 工具选择与角色名单取交集，固定 ToolTask.beforeTool 允许表检查每次实际调用，afterTool 在提交 addTools 前过滤越界名称。后台分工保留角色扩展，并对显式 tools/modelTools 同时取交集；主任务、同步/后台子任务和嵌套调用共享同一原快照。重启、压缩和目录编辑不替换该快照。

已确认目标中的 `assistant_assign` 可明确设 consult=true 向选定助手咨询。默认资料来源只保留原已授权 read，没有 read 时从问题和已有知识给建议。新本机 Goal 的 assistantConsultationApplications 快照才开放 applications=true，且必须与 consult=true 同用，只面向原已选协作者和原项目。原完整 MemberAppPin 经共用 readOnlyAppPin 去除写入和审批字段，再与父角色范围取交集；运行时从原角色快照注册同一只读视图，恢复不读后来目录配置。应用执行继续复查当前许可、原运行 ToolTask、Goal epoch 和总预算；不传写入批准入口。原 intent、AssistantWork/seat、Delivery 和公开回执固定应用模式，claim 再用可信只读工具表核对，不能只隐藏 schema。命令、浏览器、写文件及再次派活不提供，文件继续原 workspace/Skill 检查。原 read 工具和宿主仍属信任边界，不是 OS 隔离。[Goal 应用咨询合同及固定源码](../../../../docs/superpowers/specs/2026-11-29-goal-consultation-apps-design.md)

新 Goal 的 assistantConsultationQuestions 只开放原接收者和父来源已选 assistant_ask 交集，文件与显式应用咨询均可澄清资料；旧 Goal、未选该工具的角色及来源不扩权。原 QuestionNotice、AssistantWork.questions 和 assistantInputTask 已保存确切 work/native input/notice/回答身份，直接复用。来源可用 assistant_answer 补已有信息，owner 用原 HTTP/终端问题入口回答，均不授动作权限或补总预算。原未答问题阻止终态捕获，多次澄清后仍是一份原工作回执；实际 hard tools 继续禁止写入、命令、派工、回答其他工作、请求凭据或浏览器。

咨询 claim 的 assistant_ask capability 在原精确回执重放后核对，新受理还必须通过原角色/父工具范围。没有新 seat/work 属性或 hash 字段，实际有效 tools 已区分新旧范围；返工继续原工具列表。角色目录修改、恢复及指导不增加后来能力，应用撤权后的查询继续由原服务拒绝。[Goal 咨询提问及固定执行源码](../../../../docs/superpowers/specs/2026-11-29-goal-consultation-questions-design.md)

咨询在原 standing key 和工作 fingerprint 中增加专属域，即使工具同为 read 也不能与普通工作复用会话；显式应用模式再单独隔离历史，只有实际 true 才扩摘要，旧普通工作和文件咨询哈希保持。返工继承原工作 consult、applications 与 pin，不开放更换资料来源的参数；原指导和重启不改变工具。报告沿原 ASSISTANT_REPORT/assistant_result 回收，为主任务提供建议证据，不能作为应用批准。原目标预算、归属、停止、并发和深度限制继续生效，不为咨询另建 Runtime 任务或补预算。[原咨询契约](../../../../docs/superpowers/specs/2026-11-29-assistant-consultation-design.md)

默认普通本机聊天的 chatConsultations 快照提供 assistant_consult/result，无需先建 Goal 或团队。原 owner 输入和同项目助手 ID/修订受理后，以原 Pi tool taskId 派生独立线程并固定完整问题、角色、模型、推理级别、Skills 和显式预算；目标工具仅保留来源与角色的 read 交集，初始、阶段重配和恢复只安装咨询扩展。咨询不执行，也不继承普通 chat 的管理工具。旧 source/远程/成员/自动报告不能发起。

新来源 chatConsultationQuestions 才让新咨询固定原 thread.reportQuestions 和 structuredQuestions，实际咨询工具集合补入原 ask_user。信息问题仍沿 Questions、原来源问题通知和 thread_questions/thread_answer：报告不能代答，只有提问后的新 owner 消息可回答确切问题。跨项目复用原咨询关系，其他聊天和旧能力拒绝；回答不确认 Goal、批准动作、增加工具或补预算。待答时不能用连续咨询覆盖原问题。[咨询澄清及固定执行源码](../../../../docs/superpowers/specs/2026-11-29-consultation-questions-design.md)

咨询的回答沿原 Questions outbox 成为 native input，原 submissionId/answer.requestId 链确定最初咨询 requestId。最终报告读取最后实际答复，但仍属于最初问题；下一份明确问题才按原机制获得新 grant。不另存问题映射或预算账本。终态报告在同一事务排除保存有信息问题的回合和未派发 outbox，不能把提问当失败或用过时快照提早结案。信息回答、重启和暂停不重置原咨询截止；过期回答拒绝并结束为 budget_limited。旧 source 没有新标记，既有受理摘要与旧目标能力保持。

新 source 使用 chatConsultations='threads'，初次目标固定 consultationThreads；assistant_consult 可带原 thread_id、原助手 ID/修订和本次明确预算，向已空闲的同一只读 Pi 历史继续提问。旧 boolean source/旧目标保持单次合同。受理重新核对原 owner 输入、来源、canonical workspace 和角色 pin，当前目录修改不替换原模型、指令或工具。忙碌、暂停、取消及归档拒绝新问题；新问题显式给预算才可从先前额度停止继续，原 resume 不补额度。

每次新请求沿原 Pi taskId 派生 requestId，在原 native input entry 保存参数摘要；原 Pi 只按 requestId/type 去重，故内容冲突必须由受理边界拒绝。重放原回执先于新状态检查。复用前保存前一问题结果，chatBudget 使用原累计用量加本次 grant 的绝对额度和本次截止，不引入另一份预算账本。ThreadReports.consultations 按原 requestId 保存逐次结果和投递确认，threadReportKey 供原运行时与终端共用；先前未送结果不会被覆盖，查询只返回最新问题。咨询只复用只读历史，执行复用遵循上文后续工作合同，不能由咨询升级。[持续咨询合同及固定源码](../../../../docs/superpowers/specs/2026-11-29-continuing-consultations-design.md)

原 ThreadReports 使用 consultation 变体，保存原答案条目与建议摘要，不生成 candidate 或验收产物。原预算耗尽和取消保留真实状态，收尾沿原 Pi UsageDoc 与生成任务结束时刻判断，晚收集不把合法答复改成超时；暂停恢复不重置总额或截止。旧单次 outgoing、新逐问题 consultations 和原 received/input 回执防止重放重复，源待答只记录，忙碌时等待。咨询结束不授权源执行，原终端标明“助手咨询回传”。[普通聊天咨询合同与固定执行源码](../../../../docs/superpowers/specs/2026-11-29-chat-consultations-design.md)

本机浏览器的助手设置链接绑定规范化项目路径，配置读取和写入沿原目录。保存使用当前修订和原请求回执，角色由原会话启动入口使用。页面生成的新会话命令同时引用助手修订和工作区。 [项目助手设置验收](../../../../docs/superpowers/plans/2026-11-26-project-assistants-page.md)

角色的可选 browserProfile 仅记录未来任务的默认名称，保存时从现有宿主目录核对，不连接驱动。启动时使用显式任务选择、关联工作原有效选择、角色默认和宿主默认的顺序，最终选择才检查驱动可用性，避免失效默认挡住有效覆盖。原 taskId 重放先于当前配置校验。新角色修订不关闭或迁移旧浏览器；关联工作保留源实际选择及已固定驱动的约束。 [代码依据与契约](../../../../docs/superpowers/specs/2026-11-28-assistant-browser-profiles-design.md)

协作者的 privateExtensions 继续排除主任务的 local_computer 及其他成员变体，配对群组继续沿原聊天与文件权限。成员快照记录的默认名称不授予电脑工具。与[原接管和驱动决定](2026-11-23-personal-assistant-services.md)部分重叠：本篇负责未来角色配置，原记录负责任务的会话、指纹和用户控制权。

新任务受理或 owner 更换群组成员时，可为拥有所选驱动工具范围的成员保存 browser 快照，固定 profile、实际 session 和 driver；没有该快照的旧任务不在恢复时补写。仅有默认名称且没有电脑工具的角色不要求驱动在线。ComputerBridge 的可选 ComputerTaskBinding 在原驱动队列里取得实际调用者 owner 并核对原工作，授权等待期间发生的停止或用户接管会在效果前再次检查；原主任务仍使用原三参数入口。绑定的登录问题沿调用方提供的原问题存储回放，保留 model-only 调用限制。

协作工作按所选 BrowserPin 在原 Pi registry 注册变体，只为对应成员 configure 选择，不加入 root 或普通 worker 的扩展。派发沿原 Goal/预算、AssistantWork 和当前运行的 native ToolTask 校验；租约 owner 同时包含任务、实际会话和原 work ID，旧结果收尾不能释放同一 standing 会话的新工作。完成报告、单项停止、返工、暂停、取消及宿主关闭按原 owner 释放，受保护问题保存在原 work.questions，普通 answer/guidance 拒绝代答。

owner 的成员接管绑定原 task/work/question/target 和现有按 session 保存的 BrowserHold；新增可选 scope，不新增控制权文件种类，旧 root hold 继续可读。继续和拒绝保存为原 AssistantWorkInput 的受保护种类，稳定 request ID 先重放原回执；原输入任务先清理匹配 hold、再提交同一 Pi 成员会话。驱动失联时保留该原输入并等待，不产生新模型请求或换浏览器。问题/hold/答复三个强杀窗口和断线后原请求接回均有合成回归。

默认浏览器一旦提供实际 session，新接管记录也使用该身份，root 元数据缺少 session 不再产生第二份无名称 hold。所有保护入口和待派发答复都通过同一读取边界识别该 session 的记录及旧默认记录。旧默认记录只作用于当前默认连接；冲突的历史记录保留用户控制并明确拒绝自动回交，owner 显式手动 return 后才清理该实际浏览器的两种索引。旧无 session 驱动保留原语义。不能只修成员接管而遗漏 root outbox 或群组回交，否则同一浏览器仍可能出现并存用户控制记录。

已经保存的 continue/decline 属于原投递事实，历史 hold 冲突不能把其原 Pi 投递任务永久置为 faulted。交互控制继续返回明确 409；root outbox 及成员/群组后台投递在同一冲突事实下保留原请求并等待，owner 显式 return 清理后接回一次。两种策略在原 hold 读取边界明确选择，不吞掉未知异常，不生成假成功回执。

root dispatchOutbox 明确返回原输入是否已排空。后续普通消息先尝试派发前一输入，仍等待控制权时明确拒绝新消息且保留原 outbox，不能用新 user 输入覆盖已经保存的浏览器答复；同一原答复重试仍只重放原回执。

暂停/补充预算恢复也保留这份已保存但未派发的浏览器答复：在同一原 Questions 记录中核对 browserSignIn 及 answer.requestId 后，恢复提示不能替换该 outbox。原协作退休和预算补充继续执行，其他失败任务仍沿原恢复提示语义；不凭字符串前缀认定输入权限。

交接驱动可能等待队列中需要 childAdmission 的调用，因此问题准备与实际接管 I/O 不持有同一锁；回交按 computerCommands 再 childAdmission 的顺序核对原工作、预算和控制权，随后在原输入派发前重新核对原工作。暂停、停止和预算到限保留用户控制；owner 的显式手动 return 仍可归还原浏览器。终端使用新 capability 检查和专用 slash 命令，普通用户消息和其他问题答复不能充当回交。

群组的可选浏览器适配复用原 assistantRooms 扩展和同一个 Deliver 算法，在既有 registry 中安装按 profile 分区的 ComputerTaskBinding。owner 的 Speaker 固定浏览器及工具，浏览器角色也与配对回复分开 seat；配对消息和交棒链不选择本机电脑扩展。原 RoomState.turn 保存私有问题、原阶段和稳定 continuation，等待时保持原排队身份。currentStage 和最终答复读取实际原 continuation，而不是已结束的最初提问输入。旧问题的重放不能覆盖新问题或回交另一份 hold，owner 原问题 API 不向共享群组路由开放。

每个回合启动和交棒时，按该原 Speaker 的快照同时选择扩展与工具；不能依赖第一次创建 seat 时的扩展配置。移除后重新加入同一角色修订可明确取得新的浏览器快照，旧会话仍需选中对应的新执行器。只改工具名会使 Pi 在旧扩展中解析同名工具，或在旧聊天 seat 中找不到工具。排队受理不切换正在执行的旧回合，配置切换放在原调度/交棒边界。

问题、hold、答复及答复后断线四个实际 SIGKILL 场景验证原 turn/target/deadline、排队消息和一次浏览器文件效果。公开 RoomMessage 只保留用户消息、显式交棒与最终答复，不自动投递私有工具或问题文本。结束原阶段释放对应 owner；关闭宿主先标记 retiring，再释放该任务的租约并关闭 Harness，不能在释放后重新受理旧调用。已安装 agent-browser/Chromium 的合成本地页面验收和源码 `6e3e699` 的 849 项全量测试通过；独立审查指出的问题已修复，最后输入/恢复修正有作者复核和原生回归，没有额外独立最终报告。[成员浏览器方案与边界](../../../../docs/superpowers/specs/2026-11-28-member-browser-execution-design.md) 保留真实账号、实体设备、跨主机与完整参考能力对齐的差距。

本机直接启动的角色把共享或私有记忆范围固定在原任务快照。 [助手私有记忆](2026-11-26-assistant-private-memory.md)

当前 acceptance/CheckSchema 只有机械文件检查，不增加虚构的 command 分支。真实命令入口 criterion.verification 和 task_verify 要求 bash，后者通过原 Pi 嵌套 bash 执行并再次受允许表约束。角色工具是现有能力的上限，未授权连接或不存在的阶段工具不会因此启用。

新客户端要求 named-assistants capability，避免同版本旧服务忽略 assistant 参数后当普通任务执行。原消息接口拒绝换角色。指令字符串保留原空白/Unicode 码点，标签拒绝终端控制字符，部分编辑的 undefined 不清除已有模型。

执行类例行规则可保存同项目的精确助手引用。保存新配置时验证当前修订，原创建与更新回执先于再验证返回；新发生项沿 LocalRuntime.create 固定角色并在元数据写入前复查，旧任务按原 taskId 接回。CLI 保存带角色的规则需要 routine-assistants capability。规则失败在原发生项保存最多 2000 字的原因，不静默改用默认助手。 [原入口与恢复契约](../../../../docs/superpowers/specs/2026-11-27-routine-assistants-design.md)

与[原个人助手服务决定](2026-11-23-personal-assistant-services.md)部分重叠：原记录负责 Pi 作为唯一会话/执行来源，本篇负责命名角色、版本和范围。既有任务进度记录与此无关，没有过时提案需要替换。[完整契约及固定源码](../../../../docs/specs/2026-11-26-named-assistants.md)

## Alternatives considered

运行中每次从实时目录选角色能看到新配置，也减少预先固定包的开销，却会让既有任务得到后来角色/工具，还要处理新应用/浏览器扩展恢复。把目录展开后直接加入 creationHash 最像手选名单，却使丢回执后的同一请求因后来目录编辑而冲突。以明确范围作为输入、原名单作为已受理快照，复用原静态注册和恢复；代价是创建时要固定全部候选，超大目录的启动/磁盘开销尚未验证，后来角色需新的授权会话。

另写一套手机表单可以迅速接 API，却会复制模型/推理、Skill、浏览器和字段保留规则。复用同一编辑器及原服务，只调整已认证的请求入口，能保留本机合同。直接显示并写回远程脱敏结果会破坏原保护值，因此此类角色在手机隐藏编辑区，保留本机修改。手机保存后使用旧回执作为当前角色最省一次读取，却会退回已被 owner 编辑的新修订，故重新读取原权威对象。

直接为每个咨询注入问题工具能让所有角色提问，却绕过既有角色/父来源工具名单。保留原 assistant_ask 交集并给新 Goal 一个 capability，能复用完整问题生命周期而不改变旧任务。另加 work/seat 提问模式字段方便标示，但有效 tools 已参与原兼容 key，重复记录会增加返工与恢复的一致性负担。

为每次澄清另开咨询最容易复用旧完成收集，但会重置问题身份和预算、丢失实际读取的上下文；直接把 owner 回答当新连续问题又会覆盖原待答。新增请求映射文档可常数时间查询，却复制 Questions 已保存的 native input 归属。沿原回答链回溯并在原报告事务排除提问回合，保留一个问题的身份及总预算；代价是长咨询历史需要额外读取，尚未作大历史量性能结论。

直接复制成员的全部应用扩展最少接线，却会把需逐次审批的动作也交给咨询；保留原只读 pin 和当前许可复查，不传执行批准入口。先按父工具过滤再识别应用看似减少工作量，但真实反例中开放了接收者本已排除的原始邮箱工具；原角色先分类，再取父范围，确保收窄不增权。另建咨询查询服务/缓存会重复现成项目和结果归属，故复用 MemberApplications 和原分页。

Pi 原 whenBusy=followUp 能现成排模型输入，但一次输入结束时原 Goal 可能尚未核验，直接提交会让下一项混用旧确认与预算。每份待办另建 worker 可以等待完成，却增加运行和角色状态。把必要要求留在原会话业务文档，以 native entry ID 排序并沿现有完成边界激活，复用原 Goal 的准备/确认/预算/恢复。每次因启动失败把原 Goal 改成 failed 可以省一个状态，却会抹错上一项已完成结果，因此启动前 blocked 属于那份待办，明确 owner 重试才前进。

每次继续都调用 start_thread 能复用现有创建流程，却丢失同事实际读过的历史；copy 摘要又不能等同原历史。直接 followUp 原任务最少代码，但继承上一项确认、检查和累计预算，不能表示一份新工作。continue_thread 只表达原目标和新要求/预算，沿原 Goal/outbox 转入只读准备；不增加新建线程的标题、模型或目录字段。为每项新建会话再关联旧线程会重复 Pi 的历史及身份归属。

每问新建咨询可以完全沿用旧单次接口，但无法保留助手此前实际读到的材料；复制建议到新会话又失去原 Pi 历史。允许任意时刻 followUp 最接近普通聊天，却混合两个问题的预算与报告。沿空闲原会话提交、原 input 参数摘要和逐问题回执，保留历史且不并发混账。新建独立预算文档可以精确分账，但现有 chatBudget 已能表示累计用量加本次明确 grant。

只在原问题前加“只给建议”最少代码，也最接近参考项目的消息表达，但不能约束已有写工具。仅改 modelTools 能减少可见工具，却保留嵌套动作能力。复用原工具交集、claim、seat 和 configure.tools，可以在执行边界区分咨询。把所有标注 readOnly 的应用工具默认纳入更方便查询，却不能给出统一的无动作保证，因此默认咨询保留原 read；普通聊天及新 Goal 的显式应用模式沿原角色/项目服务合同复查，不能把第三方标记当作绝对无副作用证明。为 Goal 动态注册任意角色和重建注册表能扩大接收者范围，但实际 peer 入口只安装预选 roster，原快照足以恢复只读视图，无需新增角色运行时。

要求先确认一个执行 Goal 可以复用已有 peer 咨询，但会把普通建议变成执行授权，原聊天也无法直接接回；原独立线程/ThreadReports 已有身份和回传，因此以 consultation 内部模式复用。另建咨询调度器可以单独管理生命周期，但重复 Pi 和现有线程职责。恢复沿普通 chat 重新发放预算最省改动，却超出这次总咨询额度；保留原截止与累计额度。仅在实时 supervisor 查预算会遗漏重启前已完成的超额答复，按收集时刻判断又误伤合法完成，故在原报告事务读真实累计用量及生成结束时刻。

增加独立 assistant_work 工具可以直接表达具名派工，但原 start_thread 已有单次原输入、准备/确认、稳定回执和核验回传，仅缺目标角色与预算；在原合同补可选字段更少分叉。让指定助手继承协调者模型可以保留原线程默认，却使用户配置的独立助手失效，因此只在明确选助手时停止继承。普通聊天立即启动执行更接近参考的直接 handoff，但当前 Kada 保留原用户确认，派工只开始准备，应用动作没有长期授权。

为每个成员复制驱动工具实现可以直接绑定 owner，但会使租约、接管、观察和中断规则分叉；因此保留原 ComputerBridge 执行实现，只注入原工作授权和问题保存。只固定角色默认名称无法阻止旧任务升级后得到新能力，故将新授权的实际浏览器身份保存到原参与者快照，恢复不重新解释当前目录。

把群组浏览器请求写入公开聊天可以复用现成消息，但会泄露私有工具上下文，并让排队消息看起来是原问题的回答。原 turn 的私有问题和原 Deliver 等待足以保存身份，不增加群组消息总线或第二套任务队列。静态 assistantRooms 仍用于旧夹具和未启用浏览器的独立调用；宿主只替换该扩展的原任务实现以绑定控制权，不复制执行算法。

只给角色加 instructions/model 最短，但工具范围会依赖模型遵守文字。仅设 modelTools 也不够，真实 Pi 实验显示嵌套执行仍能使用其他已启用工具；仅设 tools 又会被 addTools 扩大。因此保留原生选择、结果过滤和实际调用检查三个位置。

仅在 stream options 外加 reasoning 可以少改配置，但会绕过 Pi 已固定的 generation 及原生子会话继承。静默 clamp 更容易启动，却会改变用户明确的速度/开销选择；因此把模型支持校验留在配置与受理边界，实际生成只用原生 thinkingLevel。目录模型元数据进入原配置页面，不额外发认证或模型探测请求。

把 discovery 的 LocalAgent 当角色目录能少一个文件，但它记录 Codex/Claude 等本机客户端，不包含职责、修订或实际执行范围。目录只存业务配置，复用原子 JSON/单 daemon 队列，不把本机发现结果升级为授权。

另建 Bot 运行时或复制参考数据库/队列会重复 Pi。第一条路径保留 TaskMeta 与 ownership，完整团队、私有记忆和独立电脑仍单列后续。修改现有任务以追随最新角色能少存一份快照，却会在恢复时扩大原授权，所以新版本只用于新选择。

OpenMausBot 在活动回合或用户接管期间拒绝就地换 profile；Kada 的配置已有修订及任务快照，因此允许保存未来默认，同时保留旧会话的原驱动和控制权。只校验助手默认会拒绝用户有效的显式覆盖，因此可用性检查放在任务最终选择之后。两种选择都沿原字段与执行入口，不增加浏览器路由器。

让周期工作自动跟随当前 Bot 配置可以减少用户维护，但后来的工具扩权会改变已授予的无人值守工作。例行规则沿现有工作项的固定修订语义，角色变更后由用户更新规则；已经受理的运行继续持有原快照。

只依赖Pi工具回执能少存一次操作结果，但无法跨过文件已提交、工具尚未回执的崩溃窗口；用名称查重又会丢失原修订结果并与后来改名冲突，因此原子存储历史回执。回执不按数量裁剪，以免旧Pi任务恢复丢失身份；文件增长和后续清理须测量后设计。完整指令一次读回保留16,000字符上限，工具原生输出设256KiB，避免多字节内容和50条元数据被默认50KiB切成无效JSON；若模型上下文不足应显式说明，不能缩短后覆盖。

## Consequences

目录范围4项核心及准备、聊天/API、原运行/具名助手、同事状态/跨项目/生命周期/恢复组合共81项通过，构建通过。实际 ChatSession 先问候不建Goal，再由17位固定目录跨页选一个原同事，编辑/新建角色后原ID重放不重选，确认后仅该同事两次模型回合并实际交付；CLI registered 在重启后从原不同项目读写并回交附件，协调者不自派。首次附件回交场景缺原父角色 assistant_attach，实际被原工具上限拒绝；仅补齐夹具授权，生产限制保留。默认/历史不获得目录、未知/混用/禁止来源/缺目录拒绝，旧后台不接创建。真实模型收益、超大目录开销及中途刷新角色授权仍未验证/接入。[事实记录](../../../../docs/experiments/2026-11-29-assistant-directory-scope.json)

手机助手配置已通过原服务和实际页面；先建立的任务继续 PHONE_OLD_CONFIGURATION 并真实写旧文件，手机保存的 revision 4 新任务使用新工具/模型/私有记忆/Skill 选择并真实写新文件。创建和配置编辑本身保持零新增 Goal/模型请求。手机借用原本机编辑器，增加一个配对入口而不维护第二套字段；代价是含保护值角色仍需本机编辑，项目授权同时覆盖今后新角色。详细回归、实际 390px 操作及未验项在[同一验收记录](../../../../docs/experiments/2026-11-29-phone-assistant-settings.json)。

咨询上下文三项最终核心和 40 项受影响回归通过，无跳过；新普通聊天实际读取另一登记项目的文件、原 MCP/邮箱/日历，拒绝写入/需审批工具和来源私有路径，回建议而无 Goal。原角色修改/真实 close-reopen/撤权保持 pin，原调用同参重放一次、变更应用模式拒绝，旧来源/旧线程扩权/非法或消失目录拒绝且不重建。21 项目录先发现，派发前改成需审批时无查询；恢复读取后只查询一次并从原缓存取得尾部。父范围收窄的原始邮箱反例先 RED 后修正为实际拒绝、无 RPC。

真实 owner HTTP + ChatSession 入口另验一次：一个原应用查询、目标文件/应用原数据回源、终端项目说明一次，双方无 Goal。初次 37 项组合中历史测试错误等待“最后提交必须是用户输入”，遇到合法晚到报告后超时；改为确认这次 owner 调用已处理，权限拒绝和唯一目标断言保留。本轮无独立审查结论，不重复已知正文传递与 TruffleHog 配置失败。真实模型和账号/成本收益仍未验；本轮免费账户接口仅返回 410/20092“接口已退役”，余额未知，零模型请求，历史 402 不当作当前余额结论。[事实与限制](../../../../docs/experiments/2026-11-29-consultation-context.json)

真实模型联调采用原 Pi/SiliconFlow API、正常工具选择和独立合成 CSV，不用脚本化模型补结果。DeepSeek V3.2 与已登记 Qwen2.5 7B 都在首个生成返回 402/code30001 余额不足；目录认证正常，但没有开始目标助手工作流。各 1 次生成调用、0 已报告 token、实际费用未知。受限驱动/两个失败记录已保存，原模型验收仍未通过，也没有据此认定生产派工代码失败。凭据仅隐藏 stdin/进程内存，未写源码或记录；等待可用额度后才能取得真实派工/队列/交付证据。[真实验收范围与运行命令](../../../../docs/superpowers/specs/2026-11-29-live-agent-workflow-design.md) · [原始结果摘要](../../../../docs/experiments/2026-11-29-live-agent-workflow.json)

原排队内核的本机图形入口由[会话服务的工作台队列决定](2026-11-23-personal-assistant-services.md)补齐，使用同一工作/版本/回执，不降低 source 模型权限校验。下述 459eeb3 阶段的原聊天验收不代表本机面板缺口仍未实现；原生手机和待办编辑/重排另留后续。

排队初始 3 项核心及含核心的 36 项相关组合通过，无跳过。复核发现跨项目激活缺少目标目录的第二次检查：新增真实移目录用例先得到错误的 started，再修到 blocked，保留原完成目标并在原目录恢复后显式重试交付；最终 4 项核心和构建通过。正常 FIFO、取消中间一项、暂停/重启/丢回执、原预算与 pin、失败通知禁止自重试、终端回传有原生执行证据。相关已有报告强杀不等于队列专属强杀。业务回执与历史随原任务数据增长；当前入口是原聊天工具和 owner 状态，未增加手机/桌面的队列专用面板。真实模型/账号、专属强杀和独立审查未验。[本次证据](../../../../docs/experiments/2026-11-29-assistant-work-queue.json)

连续工作的历史手机下载缺口由[原核验副本合同](2026-11-23-personal-assistant-services.md)补齐：下一项准备前保存原交付，覆盖后旧链接仍读原版本。下述执行增量的原验收记录对应 f287d88，历史文件的本次证据另见[历史交付验收](../../../../docs/experiments/2026-11-29-work-delivery-history.json)。

连续执行的新核心 3 项最终通过，无跳过；同一产品代码的 46 项既有相关回归通过，构建通过。首次 49 项组合有两个新夹具额度不足导致超时，诊断看到原 native 用量和真实 budget_limited；正常夹具改为足够的 50000 token 后新核心 3/3，故不伪称首次组合全绿，也不重复运行已通过的 46 项。专门的 1 token 场景保留并验证实际准备一次、确认因本项额度耗尽拒绝且没有写入。后续工作仍逐项确认，未实现忙碌时自动排队；旧交付文件保留原路径，后续授权工作仍可能修改该文件，当前手机核验下载仍以最新候选为准。新工作专属 SIGKILL、真实模型和独立审查未验。[后续工作证据](../../../../docs/experiments/2026-11-29-continuing-assistant-work.json)

持续咨询 3 项核心、含核心的 31 项相关组合通过，均无跳过；原只读历史、目录修改后 pin、实际写入拒绝、逐次回传、丢响应/close-reopen、参数冲突及新 grant 生效有原生 Pi 回归。构建通过。新问题的过程强杀、真实模型/账号、独立审查与质量/成本收益未验；已有报告强杀回归不能替代新功能专属强杀。每问题保留报告会随咨询次数增长，仍在原会话文档内，不引入清理或队列服务。[本次证据与范围](../../../../docs/experiments/2026-11-29-continuing-consultations.json)

普通聊天现在可把独立工作交给指定助手，用户查看原方案并明确确认后执行，核验结果可自动回原聊天；原聊天可用 /plans 与 /confirm target 完成这次确认，仍保留单次明确授权，不等同参考项目的即时 standing 派工。3 项核心与线程/角色/推理/报告/咨询组合共 29 项通过，无跳过；构建通过。实际不同 provider/high 推理、目标独立预算、确认前无写入、原生读取/文件交付/核验报告和终端接回均已验证，角色修改/close-reopen/回执重放保留单次效果。集中 reviewer 与一次补发均未收到任务正文，未读代码；作者核对原入口和执行路径。结构化 autoreview 缺 TruffleHog 未启动，没有独立审查结论。新派活的信息问题及原聊天确认由[会话服务决定](2026-11-23-personal-assistant-services.md)负责；跨项目直接派工、standing 及真实模型和账号收益未验证。[工作线程验收](../../../../docs/experiments/2026-11-29-assistant-work-threads.json)

用户可在原确认目标内先向指定助手咨询，再决定如何执行，原建议可核对并纳入交付；这种 peer 咨询消耗主任务额度。普通聊天另以明确总预算启动独立咨询，不引入新的动作审批语义。咨询/普通历史隔离会增加一个原 Pi 会话，换取指导及后续任务不混用执行权限。新 Goal 可在原已选跨项目协作者范围内显式读取原应用，并在原工具交集允许时澄清问题；新普通聊天咨询沿自己的原问题链接回。历史 Goal、任意未选角色及真实模型收益仍留差距。

Goal 咨询提问三项核心与 claim、原同事协作、HTTP/终端、跨项目、生命周期/强杀恢复及应用咨询组合共 81 项通过，构建通过。实际 HTTP 创建/确认，来源回答第一项，终端展示/回答第二项，跨项目真实读取及写入/命令/私有来源路径拒绝后父任务文件交付；显式应用一次原查询后 close/reopen、目录编辑、回答重放及撤权拒绝；历史 Goal 不获得提问工具均已验证。主任务确认后的总预算和截止不变，无新工作或审批。初次 HTTP 夹具误传入口未接受的 budget 字段，改用现有主机 token 配置；生产创建接口未改。claim 用例覆盖新能力、角色/来源交集、禁用动作和旧回执重放。[事实及限制](../../../../docs/experiments/2026-11-29-goal-consultation-questions.json)

普通聊天咨询澄清四项核心及受影响的咨询、线程问题/报告/确认/审批、跨项目和原问题强杀组合共 47 项通过，构建通过。实际两次提问/文件读取/原请求最终建议、待答查询和覆盖拒绝、来源报告不能代答、跨项目 close/reopen 与目录编辑、丢失回答回执重放、旧能力及过期拒绝均已验证。原总预算/截止不变，无 Goal 或文件写入。初次续问断言误按数组位置读到旧建议，改为按原 requestId 选报告；另发现过期回答只拒绝但未结束，现沿原 limit 记录 budget_limited 并回传。尚无真实模型质量或新专属强杀结论。[本轮验收](../../../../docs/experiments/2026-11-29-consultation-questions.json)

Goal 应用咨询三项实际本地核心和 claim 边界已通过，覆盖父任务文件交付、拒绝强行动作/来源私有文件、模式隔离、21 项发现与大结果缓存、close/reopen 后保留原 pin、撤权返工不再查询。测试固定整 Goal 总预算并断言仅一个 Runtime 任务；初次 100,000 token 合成夹具因多轮 schema 用量正常停止，改为整 Goal 500,000 token 后核心完成，没有修改生产限额。[本次验收及未验项](../../../../docs/experiments/2026-11-29-goal-consultation-apps.json)

普通聊天咨询 9 项核心及原线程/报告/角色/终端 37 项回归通过，无跳过；构建通过。实际 native read、write/bash/越界拒绝、终端单次回传、原来源待答、角色修订保留、回执丢失与 close/reopen、取消、token 到限、暂停不续预算及生成/收集时限均有验证。重启前超额与暂停延长截止先观察失败再修复；移除旧 source 能力的夹具触发原报告范围拒绝，历史仍保留。独立 reviewer 首次服务不可用，替代 reviewer 及一次补发均未收到正文，未读代码；作者核对实际执行路径。结构化 autoreview 因缺 TruffleHog 未进入引擎。无真实账号、模型质量或成本收益结论。[普通聊天验收](../../../../docs/experiments/2026-11-29-chat-consultations.json)

咨询五项核心及必要 peers/state/entry/project/lifecycle/恢复、成员应用与审批回归共 82 项通过，无跳过；构建通过。原 schema 拒绝 consult 和原 claim 混用同 read 会话均先观察失败。实际 Pi 验证主任务确认后咨询/原答案/文件交付、动作拒绝及合成效果计数零、越界读取拒绝、无 read 建议、重启/返工和运行中指导。新咨询恢复是 close/reopen，组合中的 SIGKILL 属既有共享路径。独立 reviewer 和一次补发均未收到正文，未读代码；作者核对实际路径，结构化 autoreview 因缺 TruffleHog 未进入引擎。没有真实模型或账号收益结论。[验收记录](../../../../docs/experiments/2026-11-29-assistant-consultation.json)

聊天管理的服务6项、原聊天8项与实际SIGKILL5个场景覆盖创建/更新/no-op回执、原项目重检、完整读回、目录分页、角色范围、归档恢复和后续owner修改。DeepSeek V3.2通过一次创建、三次更新，原ID及revision4保留，无Goal或额外任务，136,859总token/13次请求，金额未知。首轮全量遇到修复前同一多字节分页失败，修复后相关组合28项和完整重跑539项通过、4项可选Office跳过，类型/构建与笔记校验通过。

25 项聚焦、全量 524 项通过，另 4 项可选 Office 跳过，类型/构建通过。两个实际 SIGKILL 场景覆盖元数据已保存和原读取待执行，目录后来获得写权限仍不扩大原任务。同步/后台子任务、后台待答后重启、原生压缩与 21 项 MCP 中的单项选择均有验证；额外脚本动作/加载也受同一名单限制。

DeepSeek V3.2 首轮确认 30 秒预算后在可选计划阶段到限，无产物；失败保留。第二轮明确 180 秒/100,000 token 后，用 6 次请求验证旧 v1 接回、新 v2 确认后写入一次与精确字节，bash 始终不提供。两轮共 12 次请求、41,924 已知 token，金额和中断请求账单未知，未作原生 Pi 净收益对照。

角色模型用于主会话；原任务若有指定 worker 模型，子任务继续该配置，否则 Pi 复制父模型。工具名单限制不构成 OS 沙箱，获准的 bash 等工具仍具有原有本机能力。版本操作增加一次明确选择，换取恢复时的可追溯范围。

默认浏览器配置的 38 项相关回归及 758 项全量测试通过，无跳过；两个真实本地 Chromium 会话验证角色修改后重启与独立回交，设置页验证失败草稿及失效值保留。独立静态审查未发现阻塞项，额外 Autoreview 模型调用因认证 401 无有效报告。保存配置不证明登录成功或真实模型表现；成员独立电脑执行仍需另外实现。

命名例行任务的定时、Run now、旧后台拒绝、排队和受理时角色变更均有合成回归。实际 SIGKILL 先保存一次文件效果并改动目录角色，再重启确认原任务、原助手修订及一份文件效果。群组定时投递和跨主机角色路由仍单列后续，真实模型效果未据此推断。

可视工具选择、团队、助手专属记忆/电脑及原生设备入口仍未完成。角色配置可在新普通聊天管理，但不能自动开始新助手或扩大当前会话范围。命名助手前一项的不可变提交审查经官方扫描器通过，独立模型认证401未产出代码结论；聊天管理本轮审查结果另记，既有认证和安全检查没有修改。

聊天管理本轮的独立只读审查任务正文未送达，未审阅代码；相关组合28项通过和作者检查不能等同独立审查，限制保留。

聊天管理功能提交`121181f`通过官方TruffleHog 3.100.1前置凭据扫描（17.6秒），没有LLM代码审查结论。两类检查的范围和结果独立保存，不把扫描成功提升为代码审查通过。

后续持久同事生命周期仍是[拟议决定](../../proposed/architecture/2026-11-26-persistent-assistant-peers.md)；Pi后台锚点、排队、用量与每会话文档角色隔离已有原生实验，未接入产品，不改变本篇已实现范围。

跨项目任务创建保存由用户授权的同事目录与角色修订。同事的 Pi 会话设置对应工作目录、专用指令和固定工具选择。文件沿明确的原工作投递到对应目录，返回到原请求方目录。继承的主任务预算继续覆盖全部同事，每一级绑定各自工具及目录。 [跨项目契约与验证](../../../../docs/specs/2026-11-26-assistant-collaboration.md#跨项目派活)
