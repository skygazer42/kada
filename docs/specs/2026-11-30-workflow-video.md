# G08 Fal 图片／视频工作流

状态：AX 源码已接线，全部未测试、编译或检查，没有调用真实模型、启动服务或更新运行中的 App。AW 的 Fal adapter 已落入 `4a21f1e`；本批将其接入原 Pi 工作流，而不是以 adapter 存在宣称整个流程已完成。

## 固定代码参考

固定 Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be`（Apache-2.0）的 `packages/adapters/src/media/media-generation-provider.ts` 中 FalMediaGenerationProvider 的 submit、poll、request、download 是真实执行来源；adapter-kit media-generation 合同、原附件大小及 web-ssrf 下载策略一并保留。路径、原文件和许可见 `third_party/Rakazo/FAL-MEDIA-SOURCES.json` 与 [Fal provider 规格](2026-11-30-fal-media-provider.md)。

本机继续原 `assistant-rooms.ts` 的 Pi Deliver task、RoomState、workflow.approvals、UsageDoc、Workspace/publishAssistantBytes。读取已安装 Pi durable 1.4.0 的 task commit、sleepUntil、恢复和 UsageDoc 合同；没有另建后台消费者、数据库、任务执行器、轮询服务或费用账本。

## 配置与入口

```json
{
  "workflowFal": {
    "tokenEnv": "KADA_FAL_API_KEY",
    "videoModel": "owner/model-video",
    "estimatedVideoCostUsd": 0.5,
    "imageModel": "owner/model-image",
    "estimatedImageCostUsd": 0.1
  }
}
```

这是不执行的占位示例。baseUrl 可显式配置，默认原 `https://queue.fal.run`；每个启用的原模型都必须给正数估算。key 仅在环境变量，节点不接受 key、endpoint、模型、费用、参数覆盖、工作区或权限。原 source 固定的单张图片参数和短视频参数继续 provider 默认，不伪造通用模型参数编辑器。

图片来源明确二选一：原 workflowImages 或 workflowFal.imageModel。Fal videoModel 可与独立 workflowImages 共存；不自动切供应商、不按错误回退另一个付费 API。

原团队画布在宿主配置相应模型后显示“生成图片／生成视频”。节点 `{type:"video",title,prompt,next?}` 及 image 节点使用相同原 routing/context/maxVisits/团队固定版本，每次循环访问仍是独立付费动作。主聊天在新建时记录对应的 chatWorkflowImages/chatWorkflowVideo 与审批能力，旧会话不自动扩权。owner 保存、聊天保存/读取/派工和例行受理继续原权限边界。

## 批准与原任务恢复

到达媒体节点先保存原 workflow approval，展示实际渲染 prompt、provider/model/base URL 和本地每次估算。原 input/前步结果、工作流固定版本、visit、配置和凭据摘要进入 digest，既有原人工节点不批准后来媒体调用。每次访问都必须经原 owner 决定；自动触发不会绕过本次审批。

批准后在同一 Pi commit 预扣 UsageDoc 的配置估算并保存 dispatching，再发送一次 submit。只有取得真实 requestId/statusUrl/responseUrl，才把完整原 FalMediaJob 保存在同一本 RoomState 中并转为 polling。响应丢失或未保存 job 的恢复继续 uncertain，停止原工作而不重发 POST。

polling 每次 invocation 只查询同一原 job；queued/running 通过原 Pi sleeping checkpoint 等待两秒再查。读失败保留原 job 和问题标记，在原 deadline 内十秒后只读重查，不创建新任务；终止、归档、停止、预算/时间耗尽或配置/key 不符时保留原记录并停止本机跟随。没有自己的循环或新 scheduler。

原已知 job 的 status/result 必须保持原 requestId、configScope、credentialScope 和媒体种类。provider 返回 failed 时记录未完成，保留预估扣计；不能据失败状态宣称供应商退款。更换模型、endpoint、key 或估算不能悄悄接管旧 job。

本机停止不调用未经移植的 cancel API，也不宣称供应商已取消或不再收费。原 job 仍在已受理 work 的历史；跨新预算/新 work 继续旧 job 的显式产品入口仍属剩余范围，不从另一节点自动迁移。

## 结果、预算和交付

完成状态读取原 responseUrl，再按原 provider 防护下载实际 PNG/MP4：公网 DNS/TLS pin、禁止重定向和凭据转发、原 MIME/签名和 10 MiB 限制。图片节点不能接 MP4，视频节点不能接文本/图片或仅 URL。

实际 bytes 通过原 Workspace/publishAssistantBytes 写入本次固定输出位置，再在 Pi commit 追加同一 work 的原附件/RoomMessage 和 completed 记录。下载或发布结果不明不会创建替代付费 job。已保存 completed 记录恢复直接沿原输出继续路由。

结果 JSON 只含实际 attachmentId/name/bytes/path/mimeType/sha256，后续节点使用原 steps.N.json 引用与本身已有文件权限。读/保存媒体附件继续核对实际文件摘要；普通输入上限保持原值。节点结果附最小媒体状态/provider/model/原 job ID 供 owner 查看，不返回 credential 摘要、队列 URL 或完整供应商响应。

所有调用共用原 Pi 总时长、总访问次数和费用预算。估算在原 UsageDoc 工具 bucket 中只扣一次，已有 job 查询不再次扣提交估算；明确未受理拒绝才撤回对应预扣。未知已提交或 provider job failed 保留扣计。估算不等于实际供应商账单或供应商硬消费上限。

## 后置场景和剩余范围

`test/workflow-video.test.ts` 只留下节点边界与原 Fal 费用/key 作用域的后置场景源码，未运行；原 provider 假服务和 Pi 工作流验收源码也没有执行。需要用户允许后再验收真实原 job 恢复、取消、权限、预算、媒体交付和平台合同。

本批不包含音频生成、图像编辑、任意 Fal 模型参数、原生媒体播放器、跨 work/新预算采用旧 job、更多供应商及完整 G08/G01–G13 验收。测试、编译、语法/类型/lint/扫描/自动审查/源码完整性及其他检查、真实 provider/账号/key/模型/浏览器/手机/服务运行、安装、重启或部署全部未执行；不能声称实际可用或已验收。
