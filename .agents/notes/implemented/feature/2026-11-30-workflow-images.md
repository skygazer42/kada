# Agent Note: 图片执行由原 Pi 工作流、批准和附件持有

Status: implemented

## Problem

原 Suparagent 移植节点只产生文本；增加 image port 声明并不能生成文件。把图片生成作为自由 Agent 工具会依赖模型选择，也会让网络丢答后的付费请求重复。另建媒体执行器或账本又会重复当前 Pi。

## Decision

固定 Rakazo 真实 Images API 适配到原工作流 control 节点，节点只持有原 prompt/next。宿主配置 provider/model/key 引用和明确每次估算，原 workflow approval 每次展示并固定实际 prompt/配置摘要。原 Pi commit 先保存 dispatching 与 UsageDoc 估算，原恢复不自动重复未知付费调用。

原 Workspace/publishAssistantBytes 和 RoomState/RoomMessage 保存实际图片及出处/摘要，不新建媒体存储服务。后续节点只看到原 JSON 文件记录和既有附件，不获得额外工具或 workspace。普通输入上限不变，生成图片下载有自己的原 10 MiB 边界。

## Alternatives considered

- 给原文本 LLM 加 image outputType：不存在真实供应商产物，继续真实 Rakazo provider。
- 让 Agent 自行调用生成工具：无法保证保存的节点就是一次准确生成，使用原 control phase 与独立批准。
- 响应丢失后用新 ID 重发：可能重复计费，保留 uncertain 和估算。
- 新建图片任务库/轮询器/账本：原 Pi 已有任务 checkpoint、审批、文件和 usage；复用这些原记录。

## Consequences

规格见[实际图片工作流](../../../../docs/specs/2026-11-30-workflow-images.md)。估算是本地预算用途，不能当供应商真实账单/硬上限；未知请求不自动退款或撤销供应商工作。

全部源码未测试、编译、检查、来源核验或真实运行。Fal provider 尚需完整视频工作流接线，音频、更多供应商和全部 G01–G13 及统一验收继续保留。
