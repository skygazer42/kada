# Agent Note: 原 Gmail watch 和签名 push 只交原生事件身份

Status: implemented

## Problem

Composio/broker 已有来源适配，但 Gmail 原生 users.watch/history 和 Pub/Sub OIDC 尚未接入。复用跨邮箱 token、丢失 uint64 精度、部分分页就推进、把 stale404 改猜近期邮件，会破坏原事件身份或越过原作用范围。

## Decision

按固定 MIT Gogcli 的 requestGmailWatch/Stop/ListHistory、state uint64 和 HTTP push/account/audience 合同适配当前 TypeScript。只用固定 Google Gmail API，原环境 access token 每次冻结并先读 profile 确认同一真实邮箱；无 OAuth store、刷新服务或自动 mutation 重试。完整历史页结束才返回最小身份和 cursor，unknown watch 保留原请求，stale404 交 owner 明确处理。

回调用固定 Google cert TLS endpoint 和 Node 标准 crypto 验 RS256、准确 issuer/audience/service account/expiry，再核对原 subscription/email/history/message/publication。没有 donor shared query-token 或匿名模式，不转发 JWT 到 tokeninfo；payload 只传原注册表 receive，不直接批准、派工或写预算。

## Alternatives considered

- 复制 Gogcli HTTP server/OAuth/keyring/近期邮件 resync：重复原宿主与原 Pi，且 stale恢复可越过旧范围；只保留真实原 API 和有界身份合同。
- 用 Number 储存 Gmail history ID：超过2^53后原 cursor 改变；用原十进制字符串/BigInt和 JSON reviver source。
- 每次回调读 tokeninfo 或 query shared secret：凭据外传或弱认证；固定证书缓存本地验证签名。
- 只核对配置邮箱、不读实际 profile：凭据换号会改投；每次效果/history及冻结批次前验真实账号。

## Consequences

规范、固定来源和父整合在[provider spec](../../../../docs/specs/2026-11-30-gmail-watch-provider.md)、GMAIL-WATCH-SOURCES 清单及 `.harness/gmail-watch-provider-integration.md`。Gmail 单一账号 watch 不能从接口证明所有权，必须保留 owner 明确 mailbox-wide确认及原单profile lifecycle。

全部未测试、编译、检查、源码完整性或真实 Google/OIDC/Gmail/PubSub/账号/模型/浏览器/设备/服务运行、安装、启动/重启/部署。真实授权、回调路由、续期/过期/stale/恢复与完整 G01–G13 验收继续保留。
