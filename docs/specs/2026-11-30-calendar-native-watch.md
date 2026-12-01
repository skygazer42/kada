# G06 Google Calendar 原生推送

状态：本批源码已接入，未测试、编译、检查、运行网页或调用真实 Google 服务。日历事件读取／写入继续原 ProjectCalendars；本批只补通知登记、续期、增量受理和具体通道撤销。

## 固定真实代码出处

Google 官方 `googleapis/google-api-nodejs-client` 固定 `93e74520dcababb23642937107e5e6e1b8097405`，Apache-2.0。原 LICENSE、完整 `src/apis/calendar/v3.ts` 和 `src/apis/oauth2/v2.ts` 保留在 `third_party/GoogleApis/`，原 Google copyright 头保持。逐项映射见 `CALENDAR-WATCH-SOURCES.json`。

| 能力 | 原执行代码 | Kada 适配 |
| --- | --- | --- |
| 准确账号／日历 | OAuth2 Resource$Userinfo.get、Calendar Resource$Calendarlist.get | 固定 Google HTTPS endpoint，同一冻结 token 先读 verified email，再确认准确 calendar id 和可读 accessRole |
| 登记通知通道 | Calendar Resource$Events.watch 与 Schema$Channel | 原 URL／POST／id/type/address/token/expiration 合同，先保存本机原通道意图再提交 |
| 增量和完整游标 | Calendar Resource$Events.list、Params$Resource$Events$List 的 syncToken/nextSyncToken/410 合同 | 同一参数分页、原完整 delta，所有页完成才取得 nextSyncToken；不按时间窗口或最近事件猜新基准 |
| 停止具体通知 | Calendar Resource$Channels.stop 与 resourceId 合同 | 原 POST `{id,resourceId}`，只停本机准确通道，不删除日程、不停止其他应用的独立通道 |
| 项目规则／回执／恢复 | 既有 Kada LocalRoutines、原 Gmail owner 页／intent／原操作思想 | 原 Pi 是唯一任务执行器，原生 webhook 事件 ID、规则修订、预算和审批继续权威；不复制官方 SDK runtime 或另装依赖 |

官方客户端提供真实 REST 请求和类型，未提供本项目的恢复状态机；本机原意图／游标／冻结批次／操作回执是必要的原生协议适配，不声称逐字复制了 Google 的任务系统。无需新的 OAuth 服务、数据库、消息总线、调度器或独立 HTTP 进程。

## 显式配置

`calendarWatches` 为最多 32 项 profile：

```json
{
  "id": "work-calendar",
  "account": "owner@example.com",
  "calendarId": "original-calendar-id@example.com",
  "accessTokenEnv": "CALENDAR_OAUTH_ACCESS_TOKEN",
  "callbackSecretEnv": "CALENDAR_CHANNEL_SECRET",
  "callbackOrigin": "https://existing-callback.example.com",
  "channelMinutes": 1440
}
```

profile id 和相同 account/calendarId 组合不得重复。calendarId 使用已选择的真实 ID，禁止随账号变化的 primary 别名；channelMinutes 为 10–1440 分钟，请求期限与 Google 实际返回期限分开。OAuth access token 必须已有 Calendar 读取与 userinfo email 权限，宿主只保留环境引用；本批不进行 OAuth 授权、token 自动刷新或云基础设施创建。

callbackSecretEnv 是至少 32 字符的原独立通道密钥，原值不进入页面、日志、模型、回执或业务文件。实际 channel token 从原 profile/watch/channel 身份派生 HMAC，只放原 watch POST 和回调内存中。配置和原密钥摘要固定，改账号／日历／callback／凭据引用或密钥不能静默接管旧记录。相同账号 OAuth token 正常轮换仍由实际 verified email 和 calendarList 读取复核。

## 正常入口

工作台“项目设置 → 日历推送订阅”，或 `calendar-watches browser --workspace 原项目`。主人先选原 profile，创建仅通知或有明确预算的原生 event 规则，再登记对应准确 rule/revision。规则为原 `webhook/calendar-watch`，精确 equals 所选 profileId；任务仍沿原助手、预算、逐次动作审批和执行记录。

登记／续期／停止输入必须明确 `acknowledgeChannelLifecycle:true`。首次完整读取只建立未来变化基准，不把已有历史日程全部当成新任务；后来旧 token 过期后也不声称重建未来基准能补齐已遗漏事件。本机暂停只关投递，不直接停止远端通道或前移游标。

原 owner daemon 接口：

- `GET /v1/calendar-watches?workspace=...`
- `POST /v1/calendar-watches`：`{workspace,requestId,name,profileId,routineId,routineRevision,acknowledgeChannelLifecycle:true}`
- `POST /v1/calendar-watches/:id/enabled`：`{workspace,requestId,revision,enabled}`
- `POST /v1/calendar-watches/:id/renew|stop`：`{workspace,requestId,revision,acknowledgeChannelLifecycle:true}`
- `GET /v1/calendar-watch-operations/:requestId?workspace=...`
- `POST /v1/calendar-watches/browser`：`{workspace}`

浏览器使用原 owner 项目票据、Host/Origin/canonical Workspace；`/calendar-watches` 下有 state/rules/rules/receipt/watches/operations 等对应入口。规则创建及原创建回执继续同一个 Pi routines 文档，后来的修改／取消不冒充旧请求。CLI 提供 list/save/enable/disable/renew/stop/operation；不默认填已确认。

## 通道和原请求

`calendar-watches.json` 只保存必要的原配置指纹／密钥摘要、项目／规则／修订、准确通道和 syncToken、原操作结果及尚待确认的变化批次。原 OAuth/token 值不保存，页面只显示同步 token 的摘要。

初次先保存原操作，再完成全量 metadata 分页取得基准；原 channel UUID／请求期限／派生身份在 POST 前保存。相同 requestId 不同字段冲突；已完成重放返回原结果。网络或 5xx/408 后未知登记不盲目重复 watch，主人可明确续期创建新通道，或按原通道做清理。旧未知操作仍保留未知，不因为新通道成功而改写它。

续期先确认新通道，再按准确 id/resourceId 停旧通道，保留原 syncToken。旧通道停止未确认时保留原身份，后续只继续同一具体 stop。已停止通道移入同一原操作历史，原记录不删除；当前行最多保留 32 个尚待解决通道，原操作最多 10000 条、watch 历史最多 256 条，达到上限时明确停止新动作，不清历史腾位。

如果登记响应丢失且缺 resourceId，原携带通道 token 的回调可提供该通道的资源证据，只记录证据，不伪造原登记成功。主人可用原 stop 请求继续撤销。完全没有响应和有效回调时不能猜资源编号，也不能仅凭本机请求过期时间宣称远端已删除；需要恢复有效回调或在原供应商侧明确处理。

## 回调与权限

`POST /hooks/calendar/:profileId` 在普通 owner bearer 之前处理，限制原 callback Host、POST、无压缩有界正文及 `X-Goog-Channel-Id/Token/Resource-Id/Message-Number/Resource-State`。使用时序安全比较验证从同一原身份派生的通道 token，并匹配原资源；重复／较旧消息编号不重复受理。

Google Calendar 这里使用 watch 时设置的 token 回传，不是 Gmail Pub/Sub 的 OIDC，也不声称有 Google JWT 签名。持有有效通道 token 的通知也只能触发对原 Google 账号／日历的 metadata 增量读取，不能注入通知正文为日历事件或用户授权。

每次 Google 操作固定 HTTPS endpoint、原 token、verified email 与日历 ID；禁重定向，不接受回调自带任意 URL。完整增量最多 20 页／5000 个事件，单页 metadata 有界；中断或格式不完整不返回部分 nextSyncToken。只保留 eventId、原 etag/status 的版本摘要、变化类型和原 updated 时间，不读取标题、正文、参会人或附件。

完整 delta 的原 from/to/events/next 在原文件中先保存，再逐条交原 LocalRoutines.receiveEvent。事件身份固定同一 watch/event/version/change，接原 receiver 预期 webhook ID／deliveryId 关系；每条重新确认原 profile、project、rule revision。全部 admission 确认后才推进 syncToken，失败和重启续交原批次，预算及动作权限不扩展。

Google 410 显示 resync-required，保留原同步 token／批次和缺口，不自动清空、倒灌历史或推断全量恢复。原规则／账号／配置／目录变化阻止投递和自动续期，主人明确停止仍按原具体通道处理。维护和关闭复用原 runtime tick/ready gate/close，不新建周期服务。

## 未完成项与后置验收

本批未做：Graph／其他日历供应商、自动 OAuth／token 刷新、Google 项目／权限／回调部署、跨主机通道归属迁移、原生手机订阅页、过期游标缺口的显式重建与历史回补工具。未知登记且无资源证据的通道清理不能自动保证完成。

`test/calendar-watch-provider.test.ts` 和 `test/calendar-watches.test.ts` 只保存账号／分页／准确 stop、原批次恢复／续期／410／未知登记与认证证据的后置场景源码，未运行。全部测试、编译、类型／语法／扫描／审查／来源完整性、浏览器／Google／账号／证书／模型／设备／服务、依赖安装、启动／重启或部署均未执行，不能声明当前可用或验收通过。
