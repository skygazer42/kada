# Agent Note: 应用事件订阅复用原例行任务受理

Status: implemented

## Problem

已有签名 Webhook 只能接收外部已配置的推送，不能登记或维护第三方应用订阅。订阅响应丢失时盲目重试会重复创建远端资源；规则变化后继续投递会把旧授权带入新任务。

## Decision

`src/ports/app-trigger-broker.ts` 移植 OpenMausBot 固定提交 `3aec210054cdbafec0701100796335f0de1a5b8e` 的现有服务客户端，`app-trigger-config.ts` 提取原必填及未知设置校验。三份原文件、Git blob、SHA-256、许可与适配说明保存在 `third_party/OpenMausBot/SUBSCRIPTION-SOURCES.json`；不复制其 Agent 或消息运行时。

`AppEventSubscriptions` 只保存订阅业务状态、原服务游标与请求回执。现有 runtime tick 在原恢复完成后维护创建、启停、丢失订阅及撤销；原 `LocalRoutines.receiveEvent` 持有发生项去重和执行。每份绑定固定原规则修订与事件类型，规则暂停或变化即停止受理，并关闭对应远端订阅。共享远端身份在还有有效本地绑定时不被其他绑定的撤销删除。

创建前持久保存结果未知标记；网络中断或非确定失败后不自动再次创建。owner 通过 inventory 核对原应用、账号、配置和完整绑定哈希，再显式 adopt 原身份。凭据更换后自动维护暂停，须显式 sync 核对服务范围。远端账号过期显示重新连接要求；不伪造成功。

配置 `appEventBroker` 只保存 HTTPS 服务 origin 与 `tokenEnv`。凭据留在进程环境，不进设置、模型或回执。服务响应有大小、时限及游标检查；只投递用户选定的有界标量字段，沿原凭据遮盖与过滤规则处理。外部事件是业务数据，不能批准新工具或应用写入。

本机 owner API `/v1/app-event-subscriptions` 与 CLI `subscriptions` 共享同一服务。`catalog` 查看事件类型，`save` 保存原规则绑定，`sync` 维护与接收，`inventory`/`adopt` 处理未知创建结果，`remove` 明确撤销。普通配置不自动开通外部服务。

## Alternatives considered

- 完整移植上游订阅运行器：可保留其长轮询与队列，但会与现有 Pi 和例行受理重叠；只移植客户端及纯校验，原 tick 驱动业务维护。
- 创建失败自动重试：实现更短，但无法区分远端未创建和成功后响应丢失；未知结果保留原身份核对入口。
- 每种应用直接接入供应商：可绕过已有 broker，但要分别复制登录、订阅及回调协议；当前复用现成服务协议。

## Consequences

本机订阅与原规则、账号、请求和事件身份连通。真实第三方服务仍需用户已有连接及 token；本轮没有配置或调用真实账号，也没有发布服务。

`npm run build` 已通过。`test/app-event-subscriptions.test.ts` 留有登记/去重、遮盖、暂停/撤销、未知创建、账号变化与凭据变化场景，按用户要求留到 G01–G13 统一验收，当前没有执行，不能据编译声称 G06 功能验收完成。Gmail/Calendar 特定供应商续期与直连回调仍需补齐。

历史决策检索：原个人助手服务与聊天例行任务笔记部分重叠，继续保留其 Pi、推送与签名入口约束；本篇只负责新增供应商订阅业务状态。
