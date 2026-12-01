# Agent Note: Gmail history 先冻结原批次，再推进原游标

Status: implemented

## Problem

原应用事件 broker 已接通，但独立原生 Gmail watch 续期/stop/history 未接原例行任务。续期直接覆盖游标、丢答时重建 watch、投递失败后重算批次会丢事件或重复工作。

## Decision

沿固定 MIT Gogcli uint64/state/processor/transitions 的真实进度与通知去重，保持独占原 profile/account/config 和完整原请求回执；同一本地业务文件保存 lifecycle/expiration/cursor/frozen batch/next，原 runtime tick 维护，原 LocalRoutines 保存任务/预算/事件执行回执。

POST前先记 pending，未知不自动重发，stop未知只同原请求；明确新 renew 保留旧 cursor，不能自动修 stale404。批次先原子冻结，每条固定 watch/history/message/kind 身份，全部 admissions 完成再推进 cursor。frozen batch replay 先只读确认当前 OAuth 实际账户；原 token不存业务文件。

## Alternatives considered

- 移植原 Go service/Repository/poller/OAuth：重复 Pi和本机服务，保留原源码，接薄 provider/原 tick 即可。
- 续期取新 historyId 作 cursor：会跳过未读变化，只有首次基线可设。
- stale404 按最近邮件 resync：会静默丢失用户未授权范围，明确 resync-required 由原人类处理。
- 中断后重读 history 换新 event IDs：可能重复受理，保存 bounded原批次并复用原 native receipts。

## Consequences

见[原生 watch registry规格](../../../../docs/specs/2026-11-30-gmail-watch-registry.md)和专属MIT出处说明。同一 Gmail账户级 watch独占由用户明确确认，无法伪造检测外部owner；topic/OAuth/public callback与Calendar/Graph仍后续。

全部未测试、编译、检查、来源核验、真实Gmail/PubSub/证书/账号/模型/浏览器/设备/服务操作、安装、启动/重启或部署。
