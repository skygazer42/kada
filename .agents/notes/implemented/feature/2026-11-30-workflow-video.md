# Agent Note: Fal job 保存在原 Pi 工作流里

Status: implemented

## Problem

原真实 Fal adapter 的 submit/poll 已移植，但没有进入正常工作流。新建另一套 job 运行器会重复 Pi；恢复时重新 submit 则可能重复付费。

## Decision

复用原 media control 节点、workflow approval、RoomState 和 UsageDoc，增加视频节点和显式宿主 Fal 配置。批准后先保存派发和估算，真实 submit 返回后将 job 持久化到同一原 visit，再由原 Pi sleep checkpoint 查询同一身份。未知 submit 不重发，已知 job 读失败只读原状态。

真实 PNG/MP4 沿原 Workspace 和 RoomMessage 附件，completed 恢复不重新派发。配置/key/种类/原 job URL 仍受固定 scope 约束，不由节点自行变更。

## Alternatives considered

- 在 adapter 内后台无限 poll：与原 Pi deadline/恢复脱节；使用现有 task sleeping。
- 恢复时重新 submit：可能重复计费；保存原 job，只查询同一任务。
- 把视频 URL 当交付：没有本地真实字节和原文件授权；原安全下载后按原附件交付。
- 自动 fallback 到另一模型：改变已批准费用与供应商；宿主明确选择一个原来源。

## Consequences

见[视频工作流规格](../../../../docs/specs/2026-11-30-workflow-video.md)。本地估算只是原预算扣计，不能推断供应商账单、取消或退款；跨新 work/预算接回旧 job 仍属剩余产品范围。

全部未测试、编译、检查、来源核验、真实模型/provider/账号/平台/浏览器/设备/服务运行、安装/重启/部署。其余 G01–G13 与统一验收继续保留。
