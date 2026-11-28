# 成员浏览器执行与受保护接管

Status: implemented。基线为 cf5c478；成员与本机群组的独立浏览器、私有接管、排队及强杀恢复已接入。已安装 agent-browser/Chromium 的合成本地页面验收通过，冻结源码 `6e3e699` 的完整 `npm run check` 退出 0：849 项测试全部通过，无跳过、失败或取消，类型、构建和提交检查通过。本项只覆盖列明的本机场景，完整参考项目能力对齐仍未完成。

## 用户目标

用户为研究员、执行员等命名助手选好已有浏览器配置后，在已授权的协作任务中让成员各自完成浏览器工作，并能按原成员工作接管登录、回交和接收结果。群组的本机 owner 发言也需要沿当前成员和原回合完成同样流程。共享 profile 的相依操作必须独占，成员不能借用协调者的租约、改用另一浏览器或取得额外权限。

沿用 TypeScript、Pi 1.4.0、现有 ComputerBridge 和已安装 agent-browser。普通配置仍默认关闭，实际验收只操作合成本地网页；不安装驱动，不操作真实账号，不引入执行内核、浏览器调度器、数据库或第二份控制权文件。跨主机电脑、云沙箱和组织设备政策仍是独立的完整对齐缺口。

## 实际代码依据

- [OpenMausBot host/browser.ts:364](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/host/browser.ts#L364) 的 sessionFor 与 browserIntegration 沿实际 audience 选择执行会话；currentBrowserSession 供用户控制使用同一身份。
- [OpenMausBot host/browser.test.ts:747](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/host/browser.test.ts#L747) 验证成员、群组、团队以及共享/临时 profile 的分区。不能只提供选择字段或工具 schema。
- [OpenMausBot bot-browser-profile.ts:24](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/bot-browser-profile.ts#L24) 校验实际目录及活动控制权，不为未知名称创建浏览器。
- Kada 的 src/computer.ts 的 forTask、agentCall、租约和 takeover/returnControl 已负责串行执行、驱动指纹、观察要求和不明确动作；本项保留这些执行保证。
- src/assistant-peer-state.ts 的 claimAssistantWork 固定原角色、工作及 Pi 会话；src/assistant-peer-inputs.ts 的 sourceAssistantWork 和 assistantWorkAvailability 是当前工作的授权来源。src/assistant-rooms.ts 的 currentStage、Deliver 和原 speaker 是群组的对应边界。
- 已安装 Pi 的 registry/configure 支持同名工具分属不同 extension，由会话选择实际执行器。本机原生证明 .harness/pi-browser-extension-routing.json 覆盖一个 registry 中 alpha/beta、root/owned child 和 SQLite 重开，两个执行器均只收到自己的调用。
- [原生归属实验](../../experiments/2026-11-28-member-browser-native-scope.json) 进一步验证直接与嵌套工具的 api.taskId 对应 LiveDoc 的运行项，重开后仍保持原 conversation。Registry.install/subscribe 是现成发布和唤醒机制。实验只证明原生前提，不证明本项产品行为。

## 原配置、权限与实际执行

1. 角色的 browserProfile 仍是未来默认，不单独授予工具权限。成员有效工具继续取原调用者上限、固定角色工具和该驱动实际工具的交集。没有明确浏览器工具的角色和没有电脑授权的来源，不得到电脑能力。
2. 主任务、各成员会话使用 Pi 的不同 extension 身份选择执行器。成员 profile 的变体只安装到 registry，不加入 root 或普通 workers 所选扩展；协作/群组 configure 只选择自己的变体。所有变体均按来源权限过滤，不能仅排除字面 local_computer 后漏掉别名。普通 workers、准备/聊天阶段、配对来源以及不具权限的嵌套成员都要验证实际调用被拒绝。
3. 在新本机任务受理、或 owner 明确创建/更换群组成员时，为具备电脑工具范围的成员固定 BrowserPin：profile（可省略以选择宿主默认）、session、driver。实际工具执行再绑定原成员工作的 target conversation。没有 BrowserPin 的旧任务/成员继续没有电脑能力，不能在升级或重启时重新解析默认后隐式授权；仅改群组标题也不增加授权。新发生项可取得新快照，standing/new、返工和队列恢复沿已接受的原快照。原请求重放先返回原回执，不重新解析当前默认。仅保存了角色默认但没有电脑工具的成员无需连接或固定驱动。
4. 租约 owner 由原宿主任务、实际 Pi target conversation 和原 work ID 派生，不只使用助手 ID。同一个 standing 会话开始下一项工作后，旧工作的收尾不能释放新工作租约。不同 profile 可各自运行；同 profile 的成员和协调者必须互斥。沿用宿主已有的同 session 配置拒绝规则，不创建两份独立租约管理同一个实际浏览器。每次重新取得租约或发生传输中断后先观察，再执行动作。
5. 成员电脑派发边界复用当前 work/room stage 的检查，并在真正进入驱动前核对停止、预算、目标 epoch、会话、指纹和 abortSignal。还要核对 api.taskId 确实属于 LiveDoc 当前 tools/nestedTools 的运行项，避免同一 standing 会话的新工作替旧工具重新取得授权。入队前的一次判断不足以保证队列等待期间的取消。
6. 原任务暂停、改目标、取消、预算到限、单项工作停止及成员返工，均释放对应原会话租约。不能释放另一成员的租约，也不能使队列中的旧动作在源工作结束后发生。效果不明的动作继续按已有策略要求重新观察，不自动重复。

## 协作成员的受保护问题

computer_request_sign_in 不能继续调用主任务的 saveQuestion。主任务 Questions 属于 root，原成员问题属于 AssistantPeers.work.questions；把成员请求写入 root 会改变 Goal 状态并触发成员退场，把请求留在子会话又会使 owner 入口读不到。

在 ComputerBridge 的同一个原工具实现中提供问题保存的薄绑定：主任务保持旧行为，成员沿原 work/question/notice/input 链保存浏览器请求及指纹。原问题通知只携带说明和原标识，不携带密码、验证码、cookie 或驱动环境。它不把整个主任务切到 waiting_user，不中止仍有独立工作的其他成员。

computer_request_sign_in 保留 callers=['model'] 和单独调用约束。Pi 的嵌套调用不传播终止控制，不能让普通脚本或另一工具通过嵌套调用制造受保护待答后继续执行。

owner 用专门的 takeover/continue/decline 操作处理原 work/question。普通 assistant_answer、assistant_guide 和终端自由文本不能代答浏览器请求；专用答复仍使用原输入任务及稳定回执，不能新建替代工作。continue 要求该原问题已经取得用户控制、仍处于 user 模式且驱动指纹一致。重复操作只重放原结果；互相冲突或停止后的操作明确失败。

BrowserHold 仍按 session 保存控制权，增加可选的工作/会话身份以区分原 root 和成员请求。旧 root 记录继续可读，不新增另一套 hold。重启按原问题及持有者恢复 user 模式；回交后释放原 hold，并要求成员取得新租约和重新观察。用户持有控制权期间，预算到限或源工作结束不得自动把浏览器交给 Agent。

## 群组的完整路径

群组需要沿 RoomState 的原 turn、stage 和 speaker 固定浏览器身份。只有本机 owner 授权的回合可以使用角色范围内的电脑工具；配对设备发言及其交棒链继续沿独立 seat，不因同一角色已有默认而借用本机 owner 的浏览器能力。

受保护待答保存于原私有 turn，公开 RoomMessage 不保存原始电脑工具结果、登录问题详情或接管回执。owner 通过本机入口读取和处理原回合的问题；配对读取、群组公开历史、附件路由和可见角色目录必须明确测试这些字段不会泄露。

Deliver 对等待浏览器的回合保持原阶段和排队身份，不能把工具终止当成公开最终答复或提前启动下一位成员。沿原 Deliver 增加等待状态，保存原 turn/stage、待答和稳定答复请求；回交后以同一 speaker 的后续 Pi submission 接回，不建立第二个队列。currentStage 和最终答复读取同时识别该阶段当前的原输入，不能继续只查询初次 stageRequest。答复回执和待派发事实先在原事务中保存，再由原任务先清理匹配的 hold、后派发后续输入；强杀后沿同一个请求接回。交棒只在当前回合按现有范围完成后推进。成员移除、目录编辑、队列取消、预算到限和原回合结束均使旧待答失效，同时保留已有用户接管的安全状态及可手动回交入口。

## 用户入口与改动范围

复用现有 owner API 的 assistant-work 和 assistant-rooms 命名空间、原终端查看/控制命令以及任务视图增加受保护问题操作。需要 capability 时先检查新后台能力，不能让旧服务静默忽略参数。配对 API 不提供这些本机操作。

预计落点：src/computer.ts、assistant-peers.ts、assistant-peer-state.ts、assistant-peer-inputs.ts、assistant-rooms.ts、runtime.ts、server.ts、cli.ts、task-view.ts，及相关使用文档、能力矩阵、既有决策说明和测试夹具。优先在原模块补必要业务数据及绑定；不按每种入口建立新的执行服务。

## 验收

| 场景 | 必须观察到的结果 |
| --- | --- |
| 两名成员选择不同 profile | 实际原生 Pi 工具调用只进入各自驱动；结果和任务文件归原工作 |
| 同 profile、多会话及 root 竞争 | 一个相依流程独占；其他成员不能使用它的 lease，释放后重新观察 |
| standing/new、返工和角色编辑 | 新会话各有归属；旧工作重开/返工保持原选择和原回执 |
| 未授权及扩展别名 | 普通 workers、准备、聊天、配对和越界成员实际不能派发驱动 |
| 原成员请求登录 | owner 从正常终端/API 取得原问题；普通回答及指导拒绝，另一成员可继续独立工作 |
| takeover/continue/decline | 仅处理原问题；密码不进入模型或普通消息；回交后重新观察；冲突与重复请求有明确回执 |
| 强杀窗口 | 问题保存、hold 保存、答复已保存但未交付等窗口重启后接回原工作，无重复动作或错投 |
| 暂停、改目标、停止与预算 | 队列里旧动作不发生；原租约释放；用户持有控制权不自动回交 |
| 群组本机 owner 回合 | 原 speaker/turn/stage 完成接管与回交后才交棒，等待时不公开伪最终答复 |
| 配对群组 | 发言及交棒不能取得本机浏览器；公开历史和附件读取不泄露受保护信息 |
| 旧数据与指纹变更 | 旧 root hold 可恢复；没有 BrowserPin 的旧任务/群组成员和仅改名的旧群组不获得电脑能力；更换驱动必须恢复原连接或明确失败 |
| 真实驱动 | 已安装 agent-browser 操作两个合成本地页面，验证不同成员、同 profile 互斥、重启接管及停止后无额外页面效果 |

先写可复现的失败测试，再沿原生 Pi 和现有 MCP 夹具验证；真实 Chromium 验收与脚本化模型结果分别记录。完整 check 和源审查通过后才把本项改为 implemented，继续保留实体设备、真实账号、跨主机和组织权限等完整对齐缺口。

## 真实取舍

直接移除 privateExtensions 中的 local_computer 改动最少，但会沿用错误租约及主任务问题归属，也不能处理群组等待，因此不采用。为每个成员重新建立一套模型工具路由能独立选择执行器，但 Pi 已支持会话选择 extension，因此只增加必要的固定业务身份和原问题绑定。

## 当前实现与证据范围

群组沿原 Deliver 和 RoomState 延伸受保护问题及 continuation，保留原排队和预算；电脑扩展只在原 registry 安装，由对应 owner Speaker 选择。模型工具目录不含 driver 环境和凭据。普通群组投影与共享路由保留公开消息，owner 私有查询及接管另走本机受保护入口。

[真实驱动记录](../../experiments/2026-11-28-member-browser-real.json) 验证两个实际浏览器会话、共享配置的租约拒绝、独立成员完成、角色编辑后的原问题重启回交、群组私有等待/排队/交棒、同一角色修订重新授权到新执行器、停止后拒绝继续且页面效果不增加。只用脚本化原生 Pi 模型及合成本地页，未证明模型质量或真实账号登录。

默认 root 与成员/群组共享实际浏览器时，控制权记录统一按实际 session 识别，旧记录冲突保留用户控制。已经保存的答复等待显式清理后接回，普通新消息或协作任务恢复均不能覆盖该原输入。相关修改前失败、修改后通过的原生回归及原任务暂停恢复组合共 28 项通过；这些组合不是全量测试总数，不能累加重叠用例。

[实现计划](../plans/2026-11-28-member-browser-execution.md) 和[完整检查与分段证据](../../experiments/2026-11-28-member-browser-partial.json) 保留提交与证据范围。独立审查覆盖整批主要路径并确认前三类修复；最后的输入调用者修正由主实现者审查、原生回归和上述全量检查证明，没有额外独立最终报告。额外结构化 Autoreview 的模型认证未恢复，原凭据扫描单独通过，不将扫描当成模型审查。真实账号、原生设备、跨主机电脑、组织设备政策和云隔离仍在完整能力对齐范围中待补。
