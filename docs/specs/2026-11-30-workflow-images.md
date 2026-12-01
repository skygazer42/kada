# G08 实际图片工作流节点

状态：AW 源码已写入，全部未测试、编译、检查或调用真实模型；运行服务和 App 未更新。此前 Suparagent 节点只产出文字的边界仍有效，本批另接真实 Rakazo 图片执行代码。

## 真实参考与本地落点

Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be`（Apache-2.0）的 `packages/adapters/src/providers/media/openai/openai-media.ts` 实际调用 Images API；同项目 `media-generation-provider.ts`、`image-mime-type.ts`、adapter-kit media-generation 合同和 `web-ssrf.ts` 提供大小、格式与下载边界。完整固定源码、原 LICENSE/NOTICE 和差异清单见 `third_party/Rakazo/MEDIA-SOURCES.json`、[provider 规格](2026-11-30-workflow-media-provider.md)。

原工作流沿固定 Suparagent 的节点/连线/审批模型，执行继续既有 `assistant-rooms.ts` 中 Pi Deliver task 的 control phase，不复制另一个工作流运行器。读取了本机 Pi durable 1.4.0 的公开 UsageDoc、TaskRuntime.commit/sleepUntil、任务恢复和 tools usage 合同；费用进入同一 Pi UsageDoc，不新增数据库、队列、调度器或账本。

## 配置和正常入口

```json
{
  "workflowImages": {
    "tokenEnv": "KADA_IMAGE_API_KEY",
    "imageModel": "owner-selected-image-model",
    "baseUrl": "https://owner-selected-image-api.example/v1",
    "estimatedCostUsd": 0.1
  }
}
```

配置和例子都不执行。默认关闭，key 仅存环境变量；模型、endpoint 和每次费用估算只能来自宿主配置。base URL 沿原 HTTPS/显式 loopback 配置边界。估算须为正数，表示每次派发的原预算扣计，不能声称等于供应商账单或供应商硬消费上限。

原 owner 团队画布有“增加图片节点”，只在已配置服务时提供新节点选择。节点只有 `{type:"image",title,prompt,next?}`，prompt 最多 4000 字，禁止节点内 key、endpoint、模型、费用、预算、文件路径或 approval override。保留原 maxVisits、位置、连线、变量重映射和保存/运行 requestId。每次访问计入原访问/总时长限制。

启用 context 时，prompt 可用既有 input/steps/event/previous 模板；只按原 JSON 引用解析一次。真实发送前冻结渲染后的原 prompt、provider/model/base URL、估算和当前凭据摘要，改变配置或 key 后不能采用旧批准。供应商返回的正文、URL 或图片不能扩大工具、成员、工作区或执行权限。

本地主聊天只有创建时固定 `chatWorkflowImages:true` 且宿主仍配置服务才提供 image 节点；旧会话没有该能力则不自动加权。owner 保存、聊天保存/派工和原例行工作流受理都使用同一能力与原团队版本边界。保存本身不调用模型，自动触发也不跳过每次图片审批。

## 每次批准、恢复和费用

image 是独立 control 节点，不要求某个 LLM 自觉调用工具。到达节点后使用现有 workflow.approvals、原 `approval-<visit>`/digest、原 waiting_user 页面和批准/拒绝 API。审批显示实际 prompt、原 provider/model/endpoint、配置估算及其含义。之前的流程人工决定不代替本次付费批准；每次循环访问都有不同的原审批。

批准后先在同一 Pi commit 保存 dispatching 和 UsageDoc.tools.workflow_generate_image 的估算，再发送一次真实 POST。工作流和宿主预算须覆盖该估算，等待时限继续原 deadline；预算已预扣的本次请求可以返回并保存产物，但不允许启动额外节点或模型。明确拒绝的 4xx 可以撤回该次估算；丢答、5xx、取消、恢复时仍为 dispatching、下载失败或结果无法确认则保留估算和 unknown，不自动重发、换编号或换服务。

中断恢复重读原 Pi task/原工作流固定定义和原审批；已保存 completed 文件记录直接继续原路由。仍为 dispatching 的请求改成 uncertain 并结束为未完成，不推测供应商有没有生成/收费。host 停止、旧 work 取消或过期，晚到结果不会交给后来节点。没有新增持续轮询或异步服务。

## 真实输出和交付

实际 PNG/JPEG/WebP、有界原 bytes 通过现有 Workspace/publishAssistantBytes 写入 `agents/assistant-work/<原工作ID>/outputs/workflow-image-<step>-<visit>.<实际后缀>`，不覆盖其他字节。原 RoomState 附件与原 RoomMessage 同一 commit 保存来源、长度和摘要，沿原共享文件权限交付；生成文件可在原 10 MiB 上限内下载/保存，原普通输入上限不扩大。

节点输出为实际 `{attachmentId,name,bytes,path,mimeType,sha256}` JSON；后续可用 `steps.N.json.path` 等原上下文字段，保留原成员文件工具和授权。读/保存仍核对实际 bytes/hash，不能把路径或一段 Base64 文字当作已经存在的图片。生成只代表产物可交付，不表示内容质量已验收。

## 当前范围

本批接通单张 OpenAI-compatible 图片节点的配置、画布、原聊天/例行受理、逐次批准、原 Pi 费用/恢复与团队文件交付。Fal 图片/视频的 submit/poll 适配器另已写入，见[对应规格](2026-11-30-fal-media-provider.md)；其工作流 job checkpoint/视频节点接线属于后续批次，不按 adapter 存在宣称视频流程完成。音频/编辑/更多供应商和完整 G08、G01–G13 继续。

`test/workflow-images.test.ts` 仅保存节点字段拒绝和原批准/拒绝、凭据变化的后置场景源码，未运行。所有测试、编译、语法/类型/lint/扫描/审查/来源完整性及其他检查、浏览器/手机/模型/账号/provider/真实文件交付/服务、安装、重启、部署均未执行；实际可用性仍未验证。


后续 AX 已接 Fal 图片／视频的完整原工作流 job/checkpoint/approval/usage/交付源码，见[视频工作流](2026-11-30-workflow-video.md)。本篇 AW 的“Fal 工作流待接”是历史批次边界，全部源码仍未编译、测试或检查。
