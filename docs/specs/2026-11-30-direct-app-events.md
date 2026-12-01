# G06 Composio 直连登记与签名回调

状态：AV 源码已写入，完全未测试、编译、检查或调用真实账号/平台。完整 G01–G13 目标继续保留。本批增加独立 Composio 项目直连，不声称已覆盖 Google watch/Graph lease 等各家原生订阅。

## 固定项目代码实现参考

OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`，Apache-2.0。完整原文件位于 `third_party/OpenMausBot/direct-trigger-source/`，原 LICENSE/NOTICE 保留，出处见 `third_party/OpenMausBot/DIRECT-TRIGGER-SOURCES.json`。

| 能力 | 原代码 | 本地执行接线 |
| --- | --- | --- |
| API 与当前用户账户目录 | `cloudflare/composio-broker/src/common.ts` 的 composioRequest/listConnectedAccounts，`wrangler.jsonc` 的原 API v3.1 地址 | `src/ports/composio-triggers.ts`，固定 HTTPS API、当前 user_ids、显式 accountIds、原状态与目录 |
| 事件目录和类型约束 | `triggers.ts` 的 usableType/typesForToolkit/lookupTriggerType | 原 toolkit/config/payload/slug，拒绝 requires_webhook_endpoint_setup 类型；受限分页，完整性不足报错 |
| 登记/维护/移除 | `triggers.ts` 的 createTrigger/listRemoteInstances/setRemoteEnabled/deleteRemote，以及共享 upsert/otherBindings 原则 | 原触发器 upsert、manage PATCH/DELETE；已有 Kada AppEventSubscriptions 记录、未知创建、原 remoteId、清单核对和原 tick |
| 认证和回调路由 | `app-events.ts` 的 signatureHeaders/verifyComposioSignature/composioWebhook/routeEnvelope/messageBody/statusBody | `src/composio-webhook.ts` 的原 UTF-8 HMAC/5 分钟窗口/原 ID、最小状态数据，接原 LocalRoutines.receiveEvent |
| 用户入口 | 原 app-event 工具/请求/编辑器已保留于 SUBSCRIPTION-SOURCES 清单 | 现有 CLI/API/浏览器管理与本地人类主会话，只切换原数据源适配 |

原 D1/Cloudflare 安装库、事件队列、轮询租约、cron 和 MessageBus 不进入本机运行。直连只增加 API/回调薄适配，继续同一订阅业务文件、原运行时维护入口和原 Pi 执行/预算/回执。本批没有执行 blob/hash/来源完整性检查。

## 配置与来源归属

新增可选 appEventComposio，与 appEventBroker 互斥；普通配置默认均未启用。已有 broker 配置、原记录 key/格式、队列 cursor 和历史保留。直连只读明确列出的、在指定原用户下实际查询到的账户，不能靠一个 API key 枚举后自动授权其他用户或账户。

```json
{
  "appEventComposio": {
    "tokenEnv": "KADA_COMPOSIO_API_KEY",
    "webhookSecretEnv": "KADA_COMPOSIO_WEBHOOK_SECRET",
    "userId": "your_original_composio_user",
    "accountIds": ["ca_your_existing_account"],
    "callbackOrigin": "https://your-kada-host.example"
  }
}
```

全部为占位。配置仅有环境引用、原公开 ID 和 HTTPS origin；真实 key/secret 不写配置、事件设置或订阅文件。accountIds 去重并排序，最多 64 个；env 名、用户/账户 ID、origin/未知字段均由同一原 loadConfig 边界处理。

用户须在自己的 Composio 项目中配置 `callbackOrigin + /hooks/composio` 及对应签名密钥，并使该 HTTPS 路径路由到原 Kada 宿主。源码不自动新建 Composio 项目、连接/授权账户、配置公网入口、启动服务或向外部注册回调。本批没有使用任何真实 key，也没有执行这些配置动作。

直连业务 key 包含明确 provider 标记、原用户、排序账户、回调 origin 和凭据引用。切换来源不会接管旧 broker 或另一用户的登记，旧订阅会显示为非当前来源；恢复原配置才能继续管理。API key/签名密钥的值只形成已有 credentialScopes 中的摘要，值变化后原 tick 停下，须明确同步同一原来源；不自动把旧权限转给新凭据。

## 正常使用流程

沿原 `subscriptions browser/catalog/save/inspect/sync/enable/disable/remove/inventory/adopt/operation`、既有 owner API 和原聊天工具。浏览器显示当前来源、项目回调地址及真实账户目录。未知配额返回 null 并显示未提供，不伪造额度或零用量。

先保存同一项目、已批准的 event-only 原生规则及当前修订，明确通知/任务动作、匹配字段、目标和预算；再从实际目录选准确活跃 accountId、toolkit/event slug 和原 config，将每个 native equals 字段映射到供应商载荷的一个有限标量。保存只记期望状态，之后原 runtime tick 维护登记；active 只表示来源接收状态，不表示 Pi 工作完成或验证通过。

ComposioTriggers 使用原 v3.1 trigger API：目录/用户账户/触发器列表按原分页上限读取，重复 cursor、越界分页或缺失关键身份/config 时失败，不把不完整清单当空清单后重建。新登记再次确认当前配置账户仍活跃且事件属于原 toolkit，沿原 `/trigger_instances/:slug/upsert`，正文保持源代码的 16 KiB 创建边界。启停/删除前查询同一原 user/account 归属，PATCH 的已处于该状态 409 和 DELETE 的已不存在 404 沿原协议处理。

完整登记意图先由已有 AppEventSubscriptions 保存 creating 状态，再发请求。未知响应保留原请求与 unknown，不再调用 upsert；主人从现有清单按原 source/account/config 和 bindingHash 核对接回原 remoteId。已存在、尚未由当前本机原记录持有的同配置触发器也先显示 review_existing_direct_trigger，避免 upsert 静默复用后启停另一个客户端的资源。用户可沿原 owner adopt 明确接管。

已登记的原 remoteId 若事件/账户/toolkit 或指定 config 值发生变化，标记 remote_binding_mismatch，停止自动控制和投递。多个本机原生规则明确持有同一上游实例时，继续已有 group-by-remoteId 的任一 live/wanted 规则和最后删除逻辑；不新增共享绑定库。跨宿主对同一 Composio 实例的所有权/租约协调仍属后续范围，不能将该本机适配器称为跨机器所有权管理。

## 签名回调与实际执行

仅 `POST /hooks/composio`，Host 必须是所配置原 callbackOrigin。回调在 daemon bearer 认证前按其独立原签名处理，不开放其他 owner API。要求无压缩 JSON、1 MiB 原 body 上限和有界 header；先核对 header 格式，再读取原字节，之后再次核对时间并验 HMAC。

遵循原 Composio Standard Webhooks 合同：`webhook-id.webhook-timestamp.body`，密钥使用显示 secret 的原 UTF-8 字节，`webhook-signature` 是一个或多个 `v1,<base64>`；不将 secret 当作 base64 解码。时间差最多 300 秒，签名 constant-time 比较；envelope.id 必须与 webhook-id 完全相同。

- `composio.trigger.message`：核对原 metadata.user_id、允许账户（若给出）、当前原 remoteId、事件 slug 和订阅账户。metadata 只保留原五类标识，数据只在内存中用于既有 payloadFilter 和选中标量路径；原生接收只保存所选有限字段。
- `composio.trigger.disabled`：只提取原触发器 ID，沿原 reconnect/停止接收状态，不能自动恢复外部禁用。
- `composio.connected_account.expired`：只提取允许账户 ID，当前原来源标记 reconnect；供应商完整账户和 credentials 不写磁盘、不喂模型。

未知类型、其他用户/账户不会触发执行。未知登记正在受理而无法确认原 triggerId 时保留非 2xx，让供应商重交原事件；缺失字段/当前规则冲突不确认错误投递。当前规则已暂停、删除或修订不符时不会创建替代任务。

回调在现有 subscription SerialQueue 中串行更新业务记录。投递复用同一 `app-<subscriptionId>`/原 event ID 派生 deliveryId 和 LocalRoutines.receiveEvent 的原持久化回执；丢答或 fanout 部分成功后重交同一事件，不使用新事件编号，也不复制 payload 队列。HTTP 成功只表示本次受理结果，未等于任务执行/验证完成。回调不允许模型、工具、预算或新增账户授权。

## 当前范围与后置验收

本批覆盖独立 Composio 项目的原目录/账户、登记/启停/移除/清单核对、原 tick、签名消息/禁用/过期回调及既有 CLI/浏览器/聊天流程。没有增加原生手机设置、公网/项目自动配置、原生 Google/Graph watch lease/续期、其他独立供应商适配、跨主机租约或完整 G06 验收。

`test/composio-direct.test.ts` 仅保留 HMAC/ID/时间/状态数据最小化、账户白名单/不完整清单、原事件回执/无 broker cursor/凭据变化的后置场景源码，未运行。旧 broker、routines 和浏览器验收源码保留，现阶段不执行。

测试、编译、语法/类型/扫描/审查/完整性/其他检查命令、真实平台/模型/账号/回调/事件/服务、浏览器、依赖安装、重启或部署全部未执行；不能声称编译通过、端到端可用或 G06/全部 G01–G13 已完成。
