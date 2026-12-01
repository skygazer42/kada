# G06 Gmail 原生推送订阅

状态：本批源码已接入，未运行测试、编译、检查或真实 Google／账号／服务操作。本批目标为 Gmail，原日历直接推送和其他供应商仍单列，已有 broker/Composio 事件来源继续原流程。

## 真实实现来源

固定 Gogcli `c235e12a7103b25c2bf0c01e21d5246f0e66655b`，MIT。原 LICENSE 及原 `internal/cmd/gmail_watch_cmds.go`、`gmail_watch_source.go`、`gmail_watch_state.go` 和 `internal/gmailwatch/` 的 auth/history/processor/state/transitions/repository/http 保留在 `third_party/Gogcli/`。具体移植/适配映射由 `GMAIL-WATCH-SOURCES.json`、供应商、registry 和页面专属 spec 记录。

原 watch/start/renew/stop、Gmail profile/history 分页、十进制 uint64 游标、Pub/Sub 身份认证及失败保留处理用于实际供应商协议；本地业务状态和精确原请求沿 Kada 的原 JSON/SerialQueue/LocalRoutines，不移植 Go CLI、其 HTTP 服务或单独 OAuth 存储。原 Pi 是唯一执行器。

## 配置与授权范围

主人可配置 `gmailWatches`，每个 profile 含 `id/account/accessTokenEnv/topic/subscription/callbackOrigin/pushServiceAccountEmail`，可另设明确 labelIds 和 renewalMinutes。profile id 和邮箱不能重复；topic/subscription 使用已有 Google 项目的完整资源名，callbackOrigin 为已配置 HTTPS origin。

OAuth access token 只通过原环境变量引用提供，外部账号接入继续既有服务维护；不保存到 watch 记录、网页、日志、模型或回执。每次供应商请求先从真实 Gmail profile 核对同一邮箱，后续 token 轮换不能把原订阅投到另一账号。不自动创建 Pub/Sub topic/subscription、Google 项目、IAM、OAuth App、用户或网络代理，也不运行后台安装/部署。

Gmail 是邮箱账户级 watch，同一邮箱的新登记/续期可能替换其他集成的 watch。主人必须明确确认 `acknowledgeMailboxWatch:true` 后才登记、续期或停止；当前 API 没有读取远端 watch 归属的接口，本机不能根据“没有本机记录”推断远端未使用。单纯本机暂停只关闭投递，实际停止需单独明确操作。

## 正常入口和原生例行规则

工作台“项目设置 → Gmail 推送订阅”，或 CLI `gmail-watches browser --workspace 原项目` 打开原项目票据页。页面显示显式 profile、当前邮箱和原 topic/subscription/callback，再创建该项目原 notify/task 事件规则并选择其准确修订；task 使用当前选定助手和明确预算，通知不用执行预算。

事件规则仍由原 LocalRoutines.create 保存，`source:webhook/type:gmail-watch`、明确 equals 条件和同项目原角色/预算限制。本入口选择保留原创建回执：第四可选参数 retainCreationReceipt=true，将原规范化字段指纹和初始结果同事务存入原 Pi routines 文档；原 createReceipt 仅读精确原记录，即使后来规则修改或取消也不以当前状态冒充旧请求。其他原调用默认不变，不增加单独回执文件。登记推送只关联原规则，不即时执行任务，也不授予读邮件正文、发信、日历或其他动作权限。

原 owner daemon API：

- `GET /v1/gmail-watches?workspace=...`
- `POST /v1/gmail-watches`：`{workspace,...原登记输入}`
- `POST /v1/gmail-watches/:id/enabled|renew|stop`：`{workspace,...原动作输入}`
- `GET /v1/gmail-watch-operations/:requestId?workspace=...`
- `POST /v1/gmail-watches/browser`：`{workspace}`

CLI 提供 list/save/enable/disable/renew/stop/operation；renew/stop 的 JSON 必须含原 revision、requestId 和账户级 watch 确认，不由参数默认为已确认。未知结果用同一 requestId/body 读原回执或明确续办。

## 回调、恢复和执行

`POST /hooks/gmail/:profileId` 在主人 bearer 认证之外使用 Google RS256 OIDC，验证固定可信证书来源、精确 audience、签名、时效和已验证原推送服务账户，再匹配完整 Pub/Sub subscription 和 payload 原 emailAddress/historyId。没有签名密钥／账户不匹配时拒绝，不给公网调用者本机 owner 权限。

回调仅是“原邮箱可能变化”的信号。宿主通过同一已授权邮箱读取原 history 的所有页，完整批次冻结后才逐项调用原 LocalRoutines.receiveEvent。事件只含 profileId/account/messageId/historyId/kind，不携邮件正文或标题；messageAdded/deleted/labelsChanged 都保持精确原条目身份。原 receiver 的事件 ID 与 webhook delivery 关系不变，重复回调、分页失败和中断不能变造新派工编号。

只有全部原 admission 已确认后才推进游标；尚未确认的原批次和位置保留在同一必要业务记录中。初次登记保存意图后才发 POST；未知登记不能自动重发或以新编号重做。续期保留原已处理游标，停止保存原目标和意图；历史过期的 404 显示 resync-required，不偷偷用最近邮件或当前新游标冒充完整历史。

续期挂在原 runtime 维护 tick 内，关闭等待原业务队列，不增加 scheduler、消息总线、数据库或新网络进程。规则修订／项目／profile 配置／原账户变化会阻止继续投递和维护，不能自动采用新授权。冻结批次续交前复核当前实际 OAuth 邮箱，不为恢复重建变化批次；未知登记／续期可由主人明确发起账户级 stop 清理，原未知操作仍保留，不伪造成已成功。

## 后置验收和剩余

供应商、OIDC、原请求／游标、管理页面的最小后置场景仅保存源码，等待用户明确要求后再统一运行。实际 API、token 续期、Pub/Sub／IAM 配置、Google 证书轮换、断线／重启／撤权、部署与费用效果尚未验收。

本批不实现原生日历 watch、邮件正文同步、自动外部资源创建、独立 OAuth 系统或跨电脑订阅接管。完整 G06 与其余 G01–G13 范围继续。
