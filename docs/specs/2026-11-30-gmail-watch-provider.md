# G06 Gmail 原生 watch 与 Pub/Sub 回调适配

状态：BB provider/callback 源码已写入，未测试、编译、检查或连接真实账号、Google API、证书或回调。注册表、主人页面及原运行时接线由同批其他实现负责；完整 Gmail watch／G06 和原 G01–G13 尚未验收。

## 固定真实代码实现参考

Gogcli `c235e12a7103b25c2bf0c01e21d5246f0e66655b`（MIT，Copyright Peter Steinberger），原 LICENSE 与完整源码已保留在 `third_party/Gogcli/gmail-watch-source/`，出处和差异见 `GMAIL-WATCH-SOURCES.json`。

| 能力 | 原执行实现 | 当前适配 |
| --- | --- | --- |
| watch 开启/续期/停止 | `internal/cmd/gmail_watch_cmds.go` 的 Start/Renew/Stop、requestGmailWatch、buildWatchState | 原 Gmail users/me/watch 的 topicName/labelIds、原 stop POST、真实返回 historyId/expiration；由外部维护 OAuth access token |
| 完整历史分页 | `internal/cmd/gmail_watch_source.go` 的 ListHistory/collectAllPages/historyPageFromGmail | 保留全部页面结束才返回 mailbox 当前 cursor 的原则，转成最小 message ID/entry ID/kind |
| uint64 和游标保护 | `internal/gmailwatch/state.go` ParseHistoryID/FormatHistoryID/IsStaleHistoryID；history.go 的 added/deleted/label 事件 | 原 ID 以十进制字符串和 BigInt 比较，禁止 Number 精度丢失，无部分分页游标 |
| Pub/Sub 解析/账号 | `internal/gmailwatch/http.go` ParsePush/DecodePushPayload/HTTPHandler | 有界 JSON、base64 和原 email/historyId、messageId/publication/subscription 匹配后交同一原注册表 |
| OIDC 原身份验证 | `internal/gmailwatch/auth.go` Authorizer，watch_cmds.go 的 idtoken.NewValidator/原 audience/email | 用 Node 标准 crypto 和固定 Google 证书 API 实现 RS256 验证，保留 exact 原 audience/service account；不移植 Go SDK 或 tokeninfo 转发 |

当前适配没有复制 Gogcli 独立 HTTP server、自动 hook 转发、邮箱正文抓取、OAuth/keyring store、消息队列或循环调度。原 donor 可选择共享 query token 或不验证 OIDC，这些模式不进入当前生产回调；没有弱认证兜底。原 donor 的 stale history 可通过近期消息 resync；当前严格返回 stale404，由原 owner 明确处理，不自动猜近期邮件、清游标或漏过旧范围。

## 明确 profile 合同

`gmailWatchProfilesSchema` 导出当前数组配置：最多 32 个 profile，默认 []，每个 profile 必须有 id、account、accessTokenEnv、topic、subscription、callbackOrigin 和 pushServiceAccountEmail。原 labelIds 默认 []，最多 32 个不同原 ID；renewalMinutes 为 10–1440，默认 1440。未知字段拒绝。

account/service account 规范化为 trim/lowercase，重复 profile id 或规范化账号拒绝；同邮箱只有一条本机原 profile。topic/subscription 必须为明确原 Google resource name，callbackOrigin 必须为无用户信息/path/query/fragment 的 HTTPS origin。配置只存访问 token 的环境变量名，不保存 token 值或创建账号。

Gmail 一个账号只有 account-wide watch，Gmail 不提供可检查 watch 所有者的原接口。即使 profile 已配置，也必须由当前主人在注册表保存/续期/停止表单明确确认独占邮箱 watch；不能把 profile 文件当作拥有别人同邮箱 watch 的证明。起始 watch 和 stop 都可能改变整个邮箱的现存 watch，真实 topic/subscription/IAM 和 OAuth scopes 的创建/授权由用户已有服务负责。本批不执行任何这些操作。

## Provider 公共 API

`GogcliGmailWatchProvider(send=fetch)`：

- `watch(profile,signal)` -> `{historyId:string,expiration:number}`。
- `stop(profile,signal)` -> void，成功可为原 204，无 JSON 解析。
- `history(profile,startHistoryId,signal)` -> `{historyId:string,events:[{historyId,messageId,kind}]}`，kind 为 added/deleted/labels-added/labels-removed。
- `verifyAccount(profile,signal)` -> void，给冻结批次恢复在投原 Pi 前只读核对当前真实邮箱，不重建一批历史。

每个方法冻结当前原环境 token，先 GET 固定 Gmail users/me/profile 比对真实 emailAddress，再用同一个值进行 watch/stop/全部历史页。token 值可为同真实邮箱正常刷新；若变成另一账号，409 拒绝，不能自动换 mailbox。只向 `https://gmail.googleapis.com/gmail/v1/users/me` 固定路径发送 bearer，无自定义 URL、重定向、自动 mutation 重试或后台 OAuth 刷新。

每次网络请求 30 秒、redirect:error、原 JSON 返回上限明确。watch 只 POST `{topicName,labelIds?}`，n/a body 或 credentials 不入 source config；返回有效 decimal uint64 historyId 和未来真实 expiration。网络失败、408/5xx 或成功但无法读到正确返回都标 uncertain=true，必须原请求保持 unknown，不再自动开 watch。400/401/403/404/422/429 等明确拒绝不是受理证明；429 保留有界 retryAt。profile 验证失败发生在效果前，uncertain=false。

history 从准确原 cursor 读取，单页最多 500 条历史、最多 20 页、最多 5000 个去重后的事件身份。页 token 循环、关键字段丢失、cursor/entry 退回或越界、超限都抛出，不返回部分结果或 cursor；原消费方只能在完整批次持久化／受理后推进。404 原样 stale，不改走 messages.list。返回不含邮件主题、发件人、正文、snippet、label 资料或账号私密原载荷。

Gmail watch 的 labelIds 是原供应商通知筛选，并非新邮件读取权限；本批 history 只保留同一邮箱的最小变更身份，不抓正文或推导更大权限。native routine 的 equals／原修订、预算和动作能力仍由同一注册表和 LocalRoutines 受理。

## 回调认证与受理

`gmailWatchWebhook(req,path,profiles,registry)` 处理 `/hooks/gmail/:profileId`，由父 server 在 owner bearer 和 generic GitHub `/hooks/` handler 前调用。Host 必须为原 callbackOrigin，POST、无压缩 application/json、原 body ≤128 KiB。未知 profile/Host 为404，不接 query secret 或 bearer 以外替代身份。

Pub/Sub identity JWT 限 RS256 和有界 kid/token，签名密钥只从固定 `https://www.googleapis.com/oauth2/v1/certs` 读取；无 Authorization、tokeninfo 或 provider token 转发。证书 JSON ≤256 KiB、最多32 keys、只收 ≥2048-bit RSA；原 cache-control TTL 有界缓存与合并并发读取，证书网络失败明确503，未凭旧 key/匿名身份继续。

JWT 逐项核对原签名、accounts.google.com/https issuer、exact aud=`callbackOrigin + /hooks/gmail/:id`、exp/iat/nbf 时间、email_verified=true 和配置的准确服务账户邮箱。未知 alg/header URL/不匹配 kid、过期或另一个 audience/email 拒绝401；不会因 payload 看起来正确跳过签名。

Pub/Sub envelope.subscription 必须准确等于 profile.subscription；data 按严格原标准 base64/最大64 KiB 解码为只含 emailAddress/historyId 的 JSON。historyId 若是 JSON number，使用 Node≥24 原 JSON reviver source 保存完整十进制词面，不能经过 Number 四舍五入；decimal string 同样检查 uint64。messageId 有界，publishTime 是有效原时间且不能超未来窗口，邮箱必须匹配原 account。

完成全部验证后仅调用 `registry.receive(profile.id,{messageId,historyId,account,publishedAt})`；回调本身不注册 watch、不发邮件、不派任意工具、不批准动作或提供额外预算。精确原配置/账号不符为409，invalid400/401/404，未知证书／原消费受理为503，以便平台重交同一原 delivery；不把错误吞成已执行成功。

## 未验证范围

仅写 `test/gmail-watch-provider.test.ts` 和 `test/gmail-watch-webhook.test.ts` 的后置场景：真实账户核对、原 uint64／完整分页、stop204、unknown/stale 语义、签名/audience/email/证书缓存和最小推送字段；未运行。没有测试、编译、type/syntax/lint/扫描/审查/完整性或其他检查命令；没有真实 Google证书／账号／Gmail/PubSub/模型/浏览器/设备/服务、安装、启动/重启或部署。

真实 OAuth/IAM/topic/push subscription/callback 路由、凭据刷新、到期续期、stale cursor、配额、撤权、重启和原 Pi 端到端验收仍待用户允许统一验证。Calendar/Graph 原生 watch、跨主机所有权协调和原完整 G01–G13 scope 继续保留。
