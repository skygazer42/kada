# G06 Gmail 原生 watch 业务生命周期与游标受理

状态：BB 源码已写入，全部未测试、编译或检查；没有调用真实 Google/Gmail/PubSub/OAuth 或更新服务。

## 固定实际代码参考

Gogcli `c235e12a7103b25c2bf0c01e21d5246f0e66655b`（MIT）完整原文件已保留于 `third_party/Gogcli/gmail-watch-source`，原 LICENSE 保留，业务适配清单在 `GMAIL-WATCH-REGISTRY-SOURCES.json`。

| 能力 | 原执行代码 | 本批接线 |
| --- | --- | --- |
| uint64 history 游标、旧通知和原进度 | `internal/gmailwatch/state.go` ParseHistoryID/IsStaleHistoryID/AdvanceHistory/RestoreProgress | 原 cursor 十进制字符串 + BigInt 比较，不转换浮点；原 message/history stale 去重 |
| 原账户/topic/labels/expiration 记录 | state.go State、ApplyWatchRegistration，`cmd/gmail_watch_state.go` 原业务文件 | 同一本机 gmail-watches.json 的明确原 profile/account/config 摘要与生命周期，不保存 OAuth key |
| 原 history 读取与投递失败保留进度 | `gmailwatch/processor.go` Process/Handle、Repository RestoreProgress | 原历史批次在同一业务行冻结后交 LocalRoutines；全部 admissions 完成前不推进 cursor |
| auth/rate limit 业务状态 | `gmailwatch/transitions.go`、processor classifySourceError/checkRateLimitCircuit | 原拒绝/unknown/retryAt 保持可见，未知 watch 不自动重发，历史404需原用户重新同步 |
| 原 watch/renew/stop | `cmd/gmail_watch_cmds.go`、`gmail_watch_source.go` | 同批 provider 真实 API 薄适配，Registry 先写原意图/请求，再调用，原 runtime tick 维护 |

原 Go Repository、进程/HTTP 服务、poller、OAuth 存储、命令行运行器和执行循环不复制。适配器只保存必要业务 scope、原意图、操作回执和游标进度，任务/预算/工具/恢复/幂等执行继续原 Pi LocalRoutines。原 CLI 的 stale-history recent-message resync 在本机不移植：本机旧游标失败必须显式解决，不能自动丢弃历史。没有来源完整性检查。

## 公开 registry API

`GmailWatches(dataDir,profiles,routines,provider?)`，provider 复用真实 `GogcliGmailWatchProvider` 的 watch/stop/history/verifyAccount。list/save/operation/setEnabled/renew/stop/receive/tick/close 依同批 shared contract，无独立服务或调度器。原 runtime 负责一次/分钟调用 tick、close 原 abort；没有新的 timer。

每个显式 profile 绑定原邮箱、OAuth 环境引用、topic/subscription/label/callback/service-account 和 renewalMinutes，规范化完整字段摘要存入原行；值可轮换但实际账户必须仍是该邮箱。缺失/修改 profile、原 workspace 非规范路径或原 routine ID/revision/status/event 不符，停止新投递和续期，不自动接回别的规则。

list(workspace) 返回当前明确 profiles 的公开元数据、该原 workspace 的 watches/状态/游标/expiration/当前 scope 标记/待续或 pendingEvents 计数，以及 problem。不会返回 batch 全部邮件标识或任何 token。profile 公开 metadata 不包含 access token 引用的值。operation(workspace,requestId) 只读同 workspace 原操作的成功 result 或状态；成功回放返回原 result，不读当前类似行作为旧请求证明。

## 登记与独占确认

save 严格 `{requestId,name,profileId,routineId,routineRevision,acknowledgeMailboxWatch:true}`；当前规则必须是同 workspace、scheduled、event-only、source=webhook、type=gmail-watch。equals 只能明确选择 profileId/account/messageId/historyId/kind 的有限字符串，配置 profile/account 字段如存在必须精确相同；不能把整个回调正文当授权。

一个 Gmail 邮箱只有一个账户级 watch，Gmail 无读取当前 watch owner 的接口。配置和表单确认表示用户明确授权该原邮箱账户 watch 的独占管理，可能影响同邮箱外部 watch；本机不伪称能查询或自动采用未知外部 watch。只有明确当前 profile/account 原行未 stopped 时，不允许另建替代行；停止并重新明确 save 才开始新的游标基线。

登记在 provider POST 前先保存原 watch 行和 pending operation/完整请求指纹。原 requestId 作用域为 workspace，错目标/不同字段冲突；成功 result 保存原 id/revision/state/enabled/cursor/expiration。进程中断后 pending 视为 unknown，不自动 watch。普通 save 或相同 save 请求回放不能再次 POST；需要用户核对后明确 renew/stop，不能通过新 save 躲过旧 unknown。

注册成功初次 baseline 仅在 cursor 不存在时设 returned historyId。续期无论返回更大 historyId 都保留旧 cursor，expiration/renewAt 使用原实际响应。续期由 host 明确 acknowledge 或首次登记授权范围内原维护 tick 触发；unknown 注册/续期不会被 tick 自动重试。已知拒绝记录原失败，不假装 provider 已保存。

## 本地暂停、续期、停止

setEnabled `{revision,requestId,enabled}` 仅更改本地接受新事件的 gate，不远程 stop。暂停后 batch/cursor/旧结果仍留在原行；恢复须原当前 profile/rule/cursor 与有效 expiration，不能恢复 stale/unknown。暂停时不自动续期；如果远程过期，用户须明确续期。

renew `{revision,requestId,acknowledgeMailboxWatch:true}` 固定原账户/config/current revision，旧 pending stop 或 resync-required 不允许偷偷复活。用户明确授权的新 renew 可以核对并解决原 unknown watch，但同一 renew 若已成为 unknown，其原请求回放不会盲目再 POST。新明确动作不修改原未知历史回执，也不伪称其已确认。

stop 同样明确 acknowledge 账户级作用，原 stop 意图和 disabled gate 在 provider effect 前保存；unknown stop 只允许同一个原 request/fields 继续，不能用新请求改投。同邮箱显式 stop 可关闭未知 watch registration，仍不删除其原 unknown 历史。成功状态 stopped 保留 cursor、batch、history/operations；不会取消已受理的 Pi 任务或回滚外部邮件动作。

## 通知、history 与原生事件

provider sibling 的认证 webhook 只在 RS256/audience/service-account/subscription/Host/body/account 验证后调用 receive(profileId,{messageId,historyId,account,publishedAt})。Registry 再核对 current profile/account、原有效注册、同一 scheduled rule、publication 不早于原创建。停用/未注册、旧通知、同 push 或通知游标不大于 cursor，不派工。

history 调用由真实 provider 先 GET profile 确认当前 frozen access token 是原账户，再读取从原 cursor 的完整有界分页。历史ID始终 BigInt 字符串。provider 返回404时标记 resync-required，cursor 不动，不猜最近邮件、不自动基线重置。

完整 batch 的 from/to/events/push/publication/next 先在原行原子保存，最多5000个最小原 event identities、2MiB。events 只含 historyId/messageId/kind，没有邮件主题、正文、附件、地址簿或完整 Gmail payload。批次重交/重启继续同一 frozen events/next；重放前 verifyAccount 再确认实际原邮箱。每条投递都重新确认 profile 和原 rule。

原事件 key 是 sha256([watch.id,historyEntryId,messageId,kind])，原 native webhookId 是 gmail-<watch.id>，LocalRoutines.receiveEvent 使用同一 webhook-'+sha256([webhookId,key])，data 只有 profileId/account/messageId/historyId/kind。预期 routineRevision 和原 webhook identity 同传；原 budget、action/assistant/permissions 由原 rule 执行，不接受 PubSub 替代授权。

每条 admission 后保存 batch.next；全部入站确定受理/过滤才推进 cursor=to 并清 batch。中断发生在 native receipt 成功与业务保存之间时，再交完全相同原 event ID，原 LocalRoutines 已有回执去重。不是复制 event queue，也不创建新 poller；pending batch 是原 history 游标的必要进度。

## 故障与后置验收

损坏 registry/schema/重复 mailbox/operation、scope 不一致和不完整 history 明确失败，不返回空成功或新建基线。请求/账号/字段边界保持上限，操作历史保留最多10000、原 watches最多256，不自动删除历史腾位置。OAuth/env secret 不进入 registry/settings/log，错误保存固定可公开原因，未知效果明确标记。

只保存 `test/gmail-watches.test.ts` 的 fake provider 原 batch 中断恢复、游标>JS安全整数、续期保持旧 cursor、unknown不重发及 stale404不重置场景源码，未执行。测试、编译、语法/类型/lint/扫描/审查/完整性或其他检查、Google/Gmail/PubSub/证书/账号/模型/浏览器/设备/服务、安装、启动/重启或部署全未进行，不能声称可用或通过验收。

Calendar/Graph 原生 watch、topic/subscription/OIDC/public endpoint 自动设置、新 OAuth 服务、外部 watch ownership 检测、多 host 独占协调、原生手机页和完整 G01–G13 统一验收继续保留。
