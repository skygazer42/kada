# G06 应用事件订阅管理入口

状态：源码已写入；全部未测试、未编译、未检查，运行服务未更新。

固定源码为 [OpenMausBot 3aec210054cdbafec0701100796335f0de1a5b8e](https://github.com/milind-soni/OpenMausBot/tree/3aec210054cdbafec0701100796335f0de1a5b8e)：

| 原执行代码 | 当前适配 |
| --- | --- |
| `server/app-event-catalog.ts` 的 `eventType` | `src/ports/app-event-catalog.ts` 提取原配置字段、必填/默认值、交付类型和字段参考；本地导出和返回类型推导适配 |
| `src/components/automations/AppEventEditor.tsx` | `src/subscription-page.ts` 的应用/事件/账号/设置选择、过滤字段与本机任务选择；复用现有 DOM、主题与票据 |
| `src/components/automations/app-actions.ts` | 启停/撤销接原 AppEventSubscriptions 的当前修订与稳定请求 ID，不复制 React store 或另一自动化运行器 |
| 既有 `server/app-trigger-broker.ts`、`app-triggers.ts`、`app-trigger-host.ts` 移植 | 继续负责现有服务的登记、维护、远端清单、事件游标和原 LocalRoutines 投递；本批不替换 |

原文件、Apache-2.0 许可及适配说明保留在 `third_party/OpenMausBot/SUBSCRIPTION-SOURCES.json`。本批新增来源未执行完整性检查。

## 用户流程

工作台「应用事件订阅」或 `subscriptions browser --workspace 原项目` 打开 `/app-subscriptions`。通过原本机一次性票据进入，无 daemon token 暴露给页面。页面管理本机订阅，任务选择限制为当前项目的原生 webhook 事件任务。

没有事件任务时，可选择当前项目助手、填写要求和每次成本/时长预算，创建原生事件任务；通知任务不使用助手和执行预算。使用稳定 `app-event-请求UUID` 原生 ID，任务创建重试复用原 Pi 记录。此时不运行任务，没有订阅/事件不会启动工作。

G08 触发接线追加时，事件任务创建页补入原 Native Routine 必需的非空精确匹配字段；每项名称须在订阅交付字段中映射，不使用空 equals 绕过原事件合同。团队页创建的 workflow/webhook event 规则也可沿同一订阅选择入口接收，不新增 provider 运行器。追加源码同样全未验证。

新增订阅时明确选择原任务及其当前修订，填写应用名，读取已配置服务的事件目录与真实已连接账户，选择原账户 ID。原目录转换函数生成必填/默认设置及交付类型说明。选择交给任务的有界标量字段和精确过滤条件，勾选启用后保存。账号连接、服务 token 和 provider 凭据仍由原服务管理，设置不能存储凭据。

现有订阅可改名称、选定当前任务修订、修改交付字段/过滤条件或启停。服务端 `setEnabled` 允许停止已经失配的旧原生规则绑定；恢复仍必须核对原固定规则修订和已安排状态，不因停止而自动改绑。更换应用/账号/服务设置需新建替代并明确撤销旧绑定。

创建结果未知时，原后端继续保留 `creating`，不重新创建。页面读取原服务 inventory，列出对应应用、事件、账号、配置、完整 bindingHash，明确确认后调用原 adopt。已撤销但未知远端身份的绑定也可先接回用于远端清理，不恢复接收；共享远端身份仍按原后端其他有效本地绑定决定是否删除。

浏览器未知写入结果保留原请求和字段，在同一结果确认前不提交替代写入。原生任务读其稳定 ID，订阅读原 operations 回执。同步仍由原维护和游标/发生项回执处理，明确操作会维护本机全部当前服务订阅；没有新增调度器、队列或 Agent。

## 接口

- owner POST `/v1/app-event-subscriptions/browser-link`，正文 `workspace`。
- owner POST `/v1/app-event-subscriptions/:id/enabled`，正文 `revision`、`requestId`、`enabled`。
- owner GET `/v1/app-event-subscriptions/operations/:requestId`。
- `subscriptions enable/disable ID REVISION REQUEST_ID` 和 `subscriptions operation REQUEST_ID`。
- `/app-subscriptions` 的 state/catalog/inventory/rules/subscriptions/operations/sync 适配复用相同服务，项目身份取票据会话，不接受正文覆盖。

## 范围

本批不部署或请求真实 broker，不连接账号，不运行模型/浏览器、重启服务或安装依赖。供应商特定的 Gmail/Calendar 直连续期与回调仍待接，已有 broker 的内部供应商维护不冒充 Kada 新增的直连能力。远程普通成员不能打开这一本机管理入口；完整 G06 及 G01–G13 统一验收继续挂起。


## AM：聊天登记与真实账户目录（源码未验证）

继续参考同一 Apache-2.0 固定提交的 `server/app-trigger-requests.ts`（聊天创建/修改/暂停/恢复/删除）、`server/trigger-tools.ts`（按原 bot 的触发目录与目标归属）、`app-triggers.ts.resolveAccount`（有效账户及多账户显式选择），以及 `cloudflare/composio-broker/src/index.ts.connectionStatus` 的真实 `/v1/connectors?services=...` 响应。新增原文件完整保留在 subscription-source，来源清单只记录固定 commit/路径，未执行 blob/摘要校验。

原 broker 客户端增加读取明确选定应用的账户目录；原订阅 catalog 仍按应用返回事件类型，新增 `connection` 的真实状态和账户 ID/alias/status，不返回 token，不创建账户或开通服务。工作台从这个目录提供账户选择，多账户不猜默认目标。新建/尚未登记的不同来源 spec 必须命中同一应用下的有效账户精确 ID；别名仅展示，不用名称跨账户归属。Native Routine 的每个 equals 字段必须有对应的 provider 标量映射，缺项保存即拒绝，避免规则永不匹配。原已保存请求先按原回执返回，不因之后账户过期重新发起创建。

普通本地主会话在原 `chatRoutines/chatRoutineEvents` 能力和显式 appEventBroker 配置下得到四个工具：

- `app_events_catalog {apps}`：读取明确应用的实际事件/配置元数据和已连接账户；不连接、授权或创建订阅。
- `app_subscriptions_info {id?,offset?}`：仅显示此原会话所拥有原生规则的订阅、实际登记状态和当前规则修订；不返回其他聊天的目录或全局远端库存。
- `app_subscription_save {id?,revision?,name,enabled,spec}`：把当前会话已经存在的原生 webhook 规则接到明确 app/event/account/config 和 fields/payloadFilter。先沿 `routine_create` 保存用户要求、目标、匹配条件和每次预算，再绑定原规则；编辑须保留原 routineId，provider/account/config 的变更仍需要明确新来源。
- `app_subscription_control {id,revision,action:pause|resume|remove}`：原 requestId 稳定保存，只影响此来源未来接收，不取消已受理任务。

四个工具都使用原 Pi 主会话和 `assertThreadInput`：必须是本机、活跃、未归档原聊天的原主会话用户输入；成员/子会话、配对远程、自动报告、停用或其他聊天不能授权。工具 key 固定于原 chatId/Pi taskId，服务继续持有其同一操作回执。任务归属来自原 LocalRoutines 的 workspace/reportTo/originChat，模型不能自行填来源会话或扩大到别人的规则。团队/工作流依然用原 room/workflow 角色、预算与每次审批。

保存仅表示本机目标状态，原 runtime tick 登记和维护第三方来源，active 表示当前接收状态；具体执行须读原 routines_info/routine_history。没有注册时即时执行、自动 test event、run_now、批量 sync、连接授权、未知 inventory adoption 或自动 undo 工具。未知远端创建仍由现有主人清单流程核对，聊天不能通过新订阅重试。

这是原 connected-apps 服务链路的聊天/账户接线，未新增独立供应商登录/续期或公开 callback；Gmail/Calendar 直连依旧是明确剩余范围。现有 HTTP/CLI `catalog` 增加账户信息，其他原 API、业务回执和事件游标不改。后置验收源码只保存了实际账户/过期/缺映射拒绝、已保存回执、原聊天与真实输入门禁；没有执行测试、编译、语法/类型/扫描/审查/完整性检查、浏览器/模型/账号/订阅/真实服务或重启/部署。


## AV 独立 Composio 来源追加

后续 AV 已接固定 OpenMaus 的原 Composio v3.1 账户/类型/upsert/manage 与签名消息/禁用/过期回调，来源配置为显式 appEventComposio，与原 appEventBroker 互斥。现有浏览器、API、CLI、本地主聊天和原维护/事件回执继续使用同一 native 入口；direct 不创建 broker cursor 或额外队列。配置地址/真实账户与未知配额在原管理页说明，未知创建/未接管同配置实例须原 inventory/hash/adopt。详见[直连事件规格](2026-11-30-direct-app-events.md)。本篇早先“没有公开 callback”是当时批次边界；其他 provider 原生 watch/续期、项目/公网设置、跨主机所有权和统一验收仍待做。全部未测试、编译、检查、来源核验或真实服务运行。
