# Agent Note: 成员应用读取绑定原项目与原回合

Status: implemented

## Problem

主任务已有项目应用连接，但群组与跨项目协作者缺少相同能力。直接透传主任务扩展会使用错误的项目账号；直接把成员动作塞进根 Goal 的审批则无法保证原成员归属。

## Decision

新成员选择时保存 `apps`，只含原 workspace/project、MCP 连接修订和工具名、已允许助手访问的 Gmail/日历指纹，不含凭据。成员工具范围与项目应用允许表共同确定可用工具；通用读取只纳入明确 readOnly 且无需逐次审批的工具。新增 `approvalMcp` 和 Gmail/Calendar 写入允许表仅固定项目已设逐次审批的动作；旧快照没有这些字段，不自动增加写权限。绑定邮箱/日历的相应工具通过原专用服务调用，同一连接的其他授权读取工具仍可使用。

`member-apps.ts` 构造按原快照及角色工具集合命名的扩展。群组出队/交棒和固定跨项目 peer 建立会话时选择该成员扩展，工具调用必须来自原 Pi 工具任务、原成员、原活跃工作及预算。实际应用派发前再次验证目录、项目、允许表、连接和原工作；Gmail/日历继续检查原账号指纹，MCP 仍调用现有 `runReadOnly`。修改项目连接或账号不会把原成员切到新的目标。

已打开的群组更新成员时，先向原 registry/应用扩展表安装新快照，再保存成员变更；旧扩展保留供原固定阶段使用。不能只替换 TaskMeta 而要求用户重启才能使用新成员。

新快照中角色获准的通用 MCP 读取/审批工具合计超过 20 个时固定 `discovery: deferred`，该成员使用 Pi 原生 `tool_search` 加载所需 schema；Gmail/Calendar 薄入口继续直接提供。旧快照无字段时保持原行为。搜索只面向原会话已启用的 deferred 工具，不授予新应用权限；peer 上限仅为这个纯目录控制增加受限例外，应用工具仍取原角色与来源交集，addTools 仍按原 seat.tools 限制。已加载状态由 Pi 的 modelTools 保存，交棒和重启不另造清单。 [Rakazo 原阈值](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/lazy-tool-catalog.ts#L33) · [原执行入口](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/mcp/mcp-connector.ts#L429) · [实施范围](../../../../docs/superpowers/plans/2026-11-28-member-tool-discovery.md)

含应用访问的群组成员为 paired 输入使用独立 seat；该 seat 不注册本机应用工具。旧成员没有 apps 字段时不自动获得新成员应用范围。主任务的应用服务和既有工具继承继续沿原权限，不在本项替换。

新本机任务固定 toolResultPaging=true，长 MCP/项目邮箱/日历文本通过 Pi 原 afterTool 在最终限额前返回小预览和原引用。LocalRuntime 的有界内存缓存按 task/conversation 保存最多 128 Ki 字符的脱敏文本，一小时到期，总计 128 份/16 MiB，每会话 16 份/2 MiB。原工具的小 memo 只固定预览和引用，正文不新增磁盘存储；重启或淘汰后读取明确不可用，不能重做原调用或用后来数据替代。短结果、图片和 Pi 原 read/bash 处理保持原路径；程序嵌套结构不改写。

同一个 tool_result_read 沿原 root 或成员应用扩展提供，每页最多 16000 字符并保留 Unicode 边界、EOF、原错误与上游/缓存截断事实。读取先核对原 task/conversation 和当前已启用的来源工具；成员还经过原活跃工作/阶段、项目应用扩展和 tool scope。派生读取入口不在角色原配置中增加新应用权限，只有原应用扩展提供 reader 时 peer 交集才加入，咨询继续只有 read。其他成员、协调者 root 与 paired 会话即使持有 ID 也不能读取。旧 TaskMeta 不自动获得钩子或工具。[固定源码与合同](../../../../docs/superpowers/specs/2026-11-29-tool-result-pages-design.md)

跨项目 peers 的目标应用来自 owner 原来选定的 collaborator 快照，允许表只补充该固定成员的应用工具，不把它们注入协调者或别的成员。来源若本身是受限助手，仍要符合其原工具上限。保存的应用快照和原 peer work 一同恢复，结果按原 `assistant_result` 读取。

固定参考为 [Suparagent execute_generic 与 _execute_checked](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/composio_bridge.py#L266)，具体边界与后续写入见[实施计划](../../../../docs/superpowers/plans/2026-11-28-member-applications.md)。

成员写入复用 `ApprovalDoc`、原 digest 和执行任务，保存明确的 host/member/conversation、room turn/stage 或 peer work、应用与模型工具、原截止时间。成员不使用假 Goal 的 revision/epoch；原主任务仍沿旧 Goal 路径。原 Pi 工具创建 durable 等待子任务，批准/拒绝/失效后在同一工具调用返回结果，不新增群组请求或重新派活。等待来自原 `api.waitForTask`，没有轮询模型或新调度器。

owner 审批前与真正派发前都核对原工作、项目允许表和应用账号；原执行器在最终检查通过后才记录 dispatching，再执行。进程在 dispatch intent 后中断仍记 uncertain，成员收到明确的检查实际效果提示，不自动重试。取消原工作使待审动作失效；原成员预算和截止时间不续添。待审状态进入既有 owner 收件箱，终端 `/approvals` 显示原成员与原工作；配对用户不获得成员审批分享能力。 [动作审批实施](../../../../docs/superpowers/plans/2026-11-28-member-action-approvals.md)

新普通聊天固定 `chatTeamApprovals: true`，自己派活的原 reportTo 固定 approvals 标记。待审成员动作沿原 ThreadReports 回传独立通知，ApprovalDoc 只增加 reported 确认，问题及最终报告不被消费。通知包含成员、工具、摘要和期限，不把参数复制到模型提示；自动文本回复仍受原 report-only 工具门槛。已决定、停止、过期或原成员阶段变化时，投递前核对原动作并丢弃旧通知。

原聊天 `/approvals` 从已收到的原通知定位团队，再检查原 turn/source/reportRevision/approvals，实时读取原 approvalViews 的脱敏参数。动作编号为 roomId:actionId，避免不同 Pi 存储的数字 ID 混用；原数字编号仍处理自己的动作。本机 source HTTP 决定在原宿主队列内再检查该来源与摘要，然后进入同一 decideApproval/原执行器。终端保留已展示摘要门槛，后续动作仍单独查看/决定；相同原决定在成员继续后重放，冲突决定拒绝。旧 source、其他聊天与 composite share 不得到该入口，不增加模型审批工具。[原聊天闭环与固定源码](../../../../docs/superpowers/specs/2026-11-29-chat-team-action-approvals-design.md)

## Alternatives considered

提高所有工具输出上限能少写分页代码，但每轮都会重带长文本，仍受模型上下文约束；让模型重新查询可以不存正文，却改变原结果并可能重复动作。使用参考项目的有界临时快照和原 Pi 工具钩子，可按需读原数据。把完整正文放进 Pi 文档能跨重启保留，但会增加敏感副本和长期保存契约；这里只固定已展示小预览，正文失效时明确不可用。

直接把协调者应用扩展给跨项目成员会读到协调者绑定的账号，且无法表达目标项目撤权，因此成员必须使用自己固定项目的已有服务。

直接把旧 `requestApproval` 搬到成员会话会违反其 main-task/working Goal 契约。成员使用明确 scope 和原工具等待，复用同一执行器，不改写根 Goal，也不新建审批平台或回交消息系统。

让主助手调用一个新的批准工具可以少一条用户命令，但会把动作审批交给正在处理自动内容的模型，违背逐次 owner 决定的范围。只保留原团队 `/attach` 入口最省代码，却让从聊天派活的用户离开原工作才能审核；因此在原 Owner API 增加原来源复合 ID 投影，原团队入口和执行状态仍为同一份。

## Consequences

助手可在原工具只调用一次的情况下读取缺失尾部，再提交实际文件；分页是原时刻的结果，不能代替重查当前事实。长结果达到保留上限或原工具已截断时保持不完整标记，过期不延长、丢失不自动重查。缓存不自动清除第三方后来撤权前已获取的数据，仍按原会话和工具范围访问，到期/淘汰/宿主关闭即失去引用；没有新增跨会话文件或公开下载入口。

已选成员能实际读取原项目应用并把结果交回原群组/协调者。每个角色与来源快照得到独立扩展名称，避免恢复或交棒混用应用绑定。存储仅保存必要身份；工具 schema 仍来自原 MCP 服务目录，派发前重新检查 readOnly 和许可。

成员逐次审批已接通通用 MCP 和专用 Gmail/Calendar，大 MCP 清单已有成员按需加载；真实账号与模型质量仍未完成，本项不代表与参考项目应用能力全量对齐。主任务审批的兼容路径和旧只读成员快照保持原行为。

用户可留在新来源聊天审核成员动作，代价是通知与原动作需要各自确认、跨两份 Pi 状态核对来源。原动作参数只实时读取，通知不是批准或长期权限；旧聊天需另开新聊天使用新入口。源通知保留历史，查看时明确给出当前状态而不把旧报告当作仍待审。

## Testing

长结果八项核心通过，必要工具发现、应用与审批、peer state/project、角色及 MCP 回归初轮 55 项通过，无跳过。实际合成 MCP 返回 65000 字符正文及 emoji 尾部，原任务/群组/跨项目 peer 均读回并写出文件，调用日志分别核对一次原查询或每成员各一次。跨任务/会话/成员/root、移除原工具、停止后与旧 TaskMeta 拒绝有原生证据。原错误和程序嵌套结构保留，过期/计数/UTF-8 字节限额及 Unicode 边界有直接校验。集中复核补出的上游 truncated 丢失先观察两项失败，再修正并复验八项；原 callback 通过结果对象保留 control，未单列一项控制流专测。

新恢复为实际 runtime close/reopen 后在同任务尝试原引用，明确不可用且调用日志无重查；相关集合中成员审批 SIGKILL 为既有机制，不能当作本功能专用强杀。无界面变更或真实账号/模型质量测量。独立 reviewer 与一次补发未收到正文，没有检查文件；作者复核原钩子时序、memo/缓存边界和相关授权，结构化 autoreview 缺 TruffleHog 未进入引擎。[实际证据](../../../../docs/experiments/2026-11-29-tool-result-pages.json)

三项原生 Pi/合成本地 MCP 验证专用 Gmail/日历及通用工具实际调用、交棒、重启、只读筛选、角色/paired 隔离、当前项目撤权和账号换绑，以及跨项目群组和固定 peers 的正确目标与原结果。相关群组/团队/peer 共 12 项（含三项）通过，原 Gmail/Calendar 读取两项通过。类型、构建与提交扫描通过，未跑全量或真实账号测试。

源码审查发现的共享连接筛选和 live 群组成员更新问题分别先观察失败，再修正后通过上述聚焦测试；原群组移除成员回归通过。

成员动作六项聚焦验收覆盖批准/拒绝与重启、重复决定、原项目撤权/取消、固定跨项目 peer、Gmail/Calendar 原参数与换绑拒绝，以及实际 SIGKILL 后一次效果/一次原群组请求并恢复 uncertain。原审批/强杀、成员读取和群组例行共 19 项相关回归通过；均为合成服务，没有真实账号写入或全量检查。

原 Gmail/Calendar 写入及收件箱三项回归通过，独立只读源码包复核未发现具体重要问题；源码复核未运行测试，不等于全仓或真实账号验证。

两项成员目录验收验证首次 22 个 MCP schema 全部延后、搜索/实际读取/逐次审批、重启及返工复用加载状态、接棒者恰好 20 个工具仍直接提供、角色隔离和旧直接清单。没有测量真实模型 token、时延或质量收益，不将 schema 数量变化等同于实测降本。

目录相关验收共 40 项（含两项新流程）通过，独立只读源码包复核未发现具体阻断问题；仍不代表全仓审查或真实任务收益验证。

原聊天逐次动作闭环三项核心及受影响成员/主任务审批、问答和报告共 29 项通过，无跳过；通知投影追加断言后核心三项再次通过。实际 Owner HTTP 和 ChatSession 验证两次单独批准、拒绝、原参数、来源/摘要/旧能力/分享边界、排队旧通知丢弃以及单次原字节和文件。原套件强杀继续验证旧执行器不确定恢复，新来源恢复只采用 server close/reopen。独立源码审查服务两次在运行前返回 503，结构化 autoreview 缺少 TruffleHog；本轮没有独立 clean 结论，只有作者源码复核和原宿主行为证据。[记录](../../../../docs/experiments/2026-11-29-chat-team-action-approvals.json)
