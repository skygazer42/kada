# Agent Note: 应用事件订阅复用原例行任务受理

Status: implemented

## Problem

已有签名 Webhook 只能接收外部已配置的推送，不能登记或维护第三方应用订阅。订阅响应丢失时盲目重试会重复创建远端资源；规则变化后继续投递会把旧授权带入新任务。

## Decision

`src/ports/app-trigger-broker.ts` 移植 OpenMausBot 固定提交 `3aec210054cdbafec0701100796335f0de1a5b8e` 的现有服务客户端，`app-trigger-config.ts` 提取原必填及未知设置校验。早期三份原文件的 Git blob/SHA-256 和后续未校验的固定源码、许可与适配说明保存在 `third_party/OpenMausBot/SUBSCRIPTION-SOURCES.json`；不复制其 Agent 或消息运行时。

`AppEventSubscriptions` 只保存订阅业务状态、原服务游标与请求回执。现有 runtime tick 在原恢复完成后维护创建、启停、丢失订阅及撤销；原 `LocalRoutines.receiveEvent` 持有发生项去重和执行。每份绑定固定原规则修订与事件类型，规则暂停或变化即停止受理，并关闭对应远端订阅。共享远端身份在还有有效本地绑定时不被其他绑定的撤销删除。

创建前持久保存结果未知标记；网络中断或非确定失败后不自动再次创建。owner 通过 inventory 核对原应用、账号、配置和完整绑定哈希，再显式 adopt 原身份。凭据更换后自动维护暂停，须显式 sync 核对服务范围。远端账号过期显示重新连接要求；不伪造成功。

配置 `appEventBroker` 只保存 HTTPS 服务 origin 与 `tokenEnv`。凭据留在进程环境，不进设置、模型或回执。服务响应有大小、时限及游标检查；只投递用户选定的有界标量字段，沿原凭据遮盖与过滤规则处理。外部事件是业务数据，不能批准新工具或应用写入。

本机 owner API `/v1/app-event-subscriptions` 与 CLI `subscriptions` 共享同一服务。`catalog` 查看事件类型与实际连接账户，`save` 保存原规则绑定，`sync` 维护与接收，`inventory`/`adopt` 处理未知创建结果，`remove` 明确撤销。普通配置不自动开通外部服务。

## Alternatives considered

- 完整移植上游订阅运行器：可保留其长轮询与队列，但会与现有 Pi 和例行受理重叠；只移植客户端及纯校验，原 tick 驱动业务维护。
- 创建失败自动重试：实现更短，但无法区分远端未创建和成功后响应丢失；未知结果保留原身份核对入口。
- 每种应用直接接入供应商：可绕过已有 broker，但要分别复制登录、订阅及回调协议；当前复用现成服务协议。

- 复制上游直接应用后的消息卡片与撤销存储：能保留原 UI，却会平行建持久化消息/授权状态；聊天接原 Pi 工具 taskId 和 AppEventSubscriptions 操作回执，只提供精确来源状态、保存及生命周期控制，历史仍由原 LocalRoutines/聊天持有。

## Consequences

本机订阅与原规则、账号、请求和事件身份连通。真实第三方服务仍需用户已有连接及 token；本轮没有配置或调用真实账号，也没有发布服务。

早期批次曾编译；2026-11-30 的追加源码全部未测试、未编译、未检查或执行，旧编译结果不适用于当前代码。Gmail/Calendar 特定供应商续期与直连回调仍需补齐。

追加固定 OpenMaus `app-event-catalog.ts` 纯描述函数及 AppEventEditor/app-actions 原始出处。工作台、CLI 浏览器票据与本机页面把原生任务创建、预算、当前修订订阅、字段过滤、启停撤销及未知身份 inventory/adopt 连接到原服务。不复制 donor React/store/auth；新增事件任务由 LocalRoutines 原稳定 ID 去重，不在创建页面启动工作。

选择暂停不应要求重新批准已经失配的任务，因此新增精确 revision/requestId 的原订阅启停操作；停用保留原 spec，启用依旧要求原固定已安排规则。移除后未知远端身份继续允许核对接回以完成清理，不能因为列表显示撤销就遗弃远端资源。未知浏览器写入保存原请求，operations 只读取原本机回执；不盲目重建 provider 注册。

完整来源、入口和当前限制见[应用事件管理 spec](../../../../docs/specs/2026-11-30-app-subscriptions-browser.md)。本轮没有真实服务请求、浏览器、账号、模型、重启或部署；不对功能可用性作通过结论。

历史决策检索：原个人助手服务与聊天例行任务笔记部分重叠，继续保留其 Pi、推送与签名入口约束；本篇只负责新增供应商订阅业务状态。

## 2026-11-30 G08 触发接线依赖

团队原生 webhook/workflow 规则可由同一订阅选择入口绑定。原生 event filter 需要至少一项明确匹配，因此事件任务创建页/API 增加 equals 选择，后续订阅 fields 映射同名交付字段，不用空过滤绕过原合同。全部只是追加源码，未做测试、编译、检查或真实服务执行；旧通过/未通过记录均不外推当前可用性。


## 2026-11-30 聊天接线与账户目录追加

固定 OpenMaus 原聊天 trigger request、工具归属及实际服务 connectionStatus 源码保留。broker 客户端沿真实 `/v1/connectors?services=` 读取指定应用的账户，catalog/网页/CLI/模型提供原 ID、别名和当前状态；保存新来源必须命中有效精确账户，每个 Native Routine 匹配字段都须选择标量映射。既有已记录请求直接返回原回执，不因账户变化重发。没有增加开通账户、provider token 输入、另一套事件服务、数据库或执行队列。

`chatAppSubscriptionsExtension` 复用原 Pi 事件例行能力和 `assertThreadInput`，只对本地主会话真实用户输入开放目录、当前来源、保存和暂停/恢复/撤销。关联范围来自原 workspace/reportTo/originChat；模型不能改另一聊天、成员子会话、外部报告、源任务或远端 inventory。保存沿原 chat/tool task 稳定请求，原维护才完成登记，结果执行沿原规则修订、目标和预算/动作审批。provider/account/config 仍不在旧绑定上切换，未知创建继续原 owner 核对接回。

这批只写接线和后置验收源码，未运行测试、编译、类型/语法/扫描/审查/来源完整性检查、浏览器/模型/账户/供应商或服务操作，也未重启/部署。直接供应商续期/回调与全部跨平台/恢复/统一验收继续保留。
