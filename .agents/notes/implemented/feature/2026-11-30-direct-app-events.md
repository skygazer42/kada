# Agent Note: 直连事件仍由原订阅业务文件和 Pi 受理

Status: implemented

## Problem

原事件订阅只通过已部署 OpenMaus 风格 broker，未提供自己的 Composio 项目直连。照搬 Worker 的队列/DB/安装库会重复本机运行时；从相同 upsert 配置或新 key 推测已有授权，也会误接原客户端和未知登记。

## Decision

逐函数适配固定 OpenMaus common.ts/triggers.ts/app-events.ts 的真实 REST/类型/账户/管理/UTF-8 HMAC/envelope 路由，保留原 wrangler 的 API v3.1 地址依据。ComposioTriggers 实现已有 AppTriggerBroker 的生命周期接口，事件走独立签名 callback，direct 分支不创建 broker cursor 或轮询一个伪造空队列。

同一本 AppEventSubscriptions 原格式保存业务来源/登记/未知/credential 摘要，原 runtime tick 负责维护；同一 SerialQueue 和 LocalRoutines.receiveEvent 保存每条原输入/预算/执行回执。当前用户和账户明确配置，完整远端清单/当前账户归属先于效果；未知创建和未被本机持有的同配置远端资源继续原 owner inventory/adopt，不盲目 upsert。

原 broker key 与 cursor 保留；direct key 包含明确 provider/用户/排序账户/回调和凭据引用。API/签名 key 的值变化需明确同步，状态回调提取最小 ID，不保存原完整账号。native record 继续匹配原修订、字段和预算，不给回调派发新权限。

## Alternatives considered

- 部署原 Cloudflare broker/D1：用户当前只授权源码移植，且本机已有业务记录与 Pi；保存原源码用于出处，适配原 API/回调即可。
- 原样复制 Worker poll/lease/queue：与当前 native 受理重复；direct 回调直接走原串行门禁及幂等回执。
- 复用看到的任意同配置 trigger：upsert 可共享已有实例，不能自动获得控制权；沿原 inventory/hash/adopt。
- 用零和无限配额填充旧 DTO：会误导用户；direct 的未知额度返回 null，页面明确未提供。

## Consequences

详见[直连应用事件规格](../../../../docs/specs/2026-11-30-direct-app-events.md)，原代码/许可证与固定出处清单已保留。普通配置仍关闭；用户后续须配置自己的项目、原账户、HTTPS 路由和签名密钥。没有使用真实 key、平台或服务操作。

全部未测试、编译、检查、来源核验、浏览器/账号/模型/平台/服务运行、安装/重启/部署。其他独立 provider/原生 watch 续期、跨主机所有权、原生设置、全部 G01–G13 及统一验收继续保留。
