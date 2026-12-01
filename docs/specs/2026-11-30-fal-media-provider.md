# G08 Fal 图片/视频队列 provider 移植

状态：独立 provider 源码已写入，全部未测试、编译、检查或调用真实模型。主实现仍负责原 Pi checkpoint、逐次审批/预算、轮询时机和文件交付；本篇不声称整条工作流视频流程已可用。

## 真实实现参考

固定 Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be`（Apache-2.0）。原始完整文件已保留在 `third_party/Rakazo/media-source/`，本批独立清单 `third_party/Rakazo/FAL-MEDIA-SOURCES.json` 记录引用，不复制或更改另一智能体负责的媒体/工作流共享文件。

| 能力 | 原执行代码 | 适配落点 |
| --- | --- | --- |
| Fal 模型路径/能力/请求 | `packages/adapters/src/media/media-generation-provider.ts` 的 FalMediaGenerationProvider constructor/path/request | `src/ports/rakazo-fal-media-provider.ts` 的显式模型配置、同源 URL 和有界原 HTTP 请求 |
| 原付费提交 | 同类 submit | 单次 POST，保留 prompt、图片 num_images/image_size/output_format，视频 num_frames/frames_per_second/resolution |
| 原状态与结果 | 同类 poll、generateVideo/pollVideo | 原 IN_QUEUE/IN_PROGRESS/COMPLETED、error 和 result endpoint，适配一次 poll 返回原 job |
| 图片/视频交付 | 同类 download、validateGeneratedMedia；contracts/threads/attachments.ts | 原 PNG/MP4 MIME、非空和 10 MiB 边界，追加真实 PNG/ftyp 文件头；无 API key 的公网下载 |
| 公网 egress | 原 web/web-ssrf.ts 的 public DNS/pin/无重定向 | 复用本机 publicCredentialAddress、CredentialNetwork/Node HTTPS TLS pin 约定 |

没有复制 donor Prisma、MediaVideoDeps、JobPublisher、externalEffect 表、队列或轮询服务。原源码中的自动图片循环拆成 submit/poll，便于原 Pi 持久化原 job 后继续同一工作，避免新的运行设施。

## 配置与导出

`falMediaProviderSchema` 为 strict schema：tokenEnv、baseUrl、可选 imageModel/videoModel，至少显式配置一种模型。baseUrl 默认 `https://queue.fal.run`，允许配置 HTTPS 或明确 loopback HTTP，不接受 URL 凭据、query/fragment。模型路径沿原多段端点模式。凭据实际值只在环境变量，schema 不接受 apiKey 或任意 headers。

```ts
const provider = new RakazoFalMediaProvider(falMediaProviderSchema.parse({
  tokenEnv: 'KADA_FAL_API_KEY',
  imageModel: 'fal-ai/owner-selected-image-model',
  videoModel: 'fal-ai/owner-selected-video-model',
}));
const job = await provider.submit('video', 'The requested video', originalSignal);
// Save job in the original Pi task before calling poll.
const progress = await provider.poll(job, originalSignal);
```

仅示例，不执行。job schema 保存 version、kind、原 requestId、model、statusUrl、responseUrl、configScope 和 credentialScope，值均为原公开标识/地址和摘要，不保存 API key。父实现只能从原 Pi 保存的同一受理记录读取 job，不能允许模型或网页任意给一个 job 指向别的远端请求。

submit 仅发送一次原 POST；图片沿原 `{num_images:1,image_size:'square',output_format:'png'}`，视频沿原 `{num_frames:65,frames_per_second:16,resolution:'480p'}`。成功响应必须带真实 request_id 及同一原 base origin 下的 status_url/response_url，后者必须是对应 `/requests/<request_id>` 和 `/status`。不从假想模型路径重建 URL，原例子中的缩短模型路径由实际供应商返回。

同一调用固定一个环境 key。job 的 config/model/credential 摘要在 poll 前再次匹配；更换 key、模型、endpoint 或配置不能悄悄拿新身份续办旧 job。原 token 或编码 token 被回显到 URL/job ID 时拒绝。原媒体动作可能已经受理，不能以配置更换为理由创建替代 job。

## 单次查询与文件边界

poll 只读取一次原状态，返回 queued/running/failed；只有 COMPLETED 才读取原 responseUrl，并下载原结果。图片必须恰好一个 images URL，视频必须一个 video URL。没有内部 sleep/poll loop、自动提交、重试、结果存储或新轮询调度；父实现按原 Pi deadline/checkpoint/usage 和本回合授权决定何时查询。

队列 POST/GET 均使用 30 秒上限，JSON 不超过源代码 100000 字节，禁止自动重定向。字段只保留明确合同；provider 原错误正文不回显，error 状态只返回 failed。

输出 URL 是不可信数据，仅允许公网 HTTPS 443，无 URL 凭据/fragment、无 token 回显；所有 DNS 地址必须经现有 publicCredentialAddress 判定为公网，同一地址批次 pin 到实际 TLS 请求，保持原 hostname/servername。GET 不带 Authorization、Cookie 或 queue key，不跟随重定向，拒绝压缩载荷，下载限 60 秒及原 10 MiB。PNG 需原 MIME 和真实 PNG 标识，MP4 需原 MIME 和 ftyp 标识；这不是完整解码或媒体内容验收。

## 不确定结果与 Pi 接线责任

复用同一 `MediaGenerationError`。submit 的明确 401/403/429 或 4xx 拒绝携带原状态；408/5xx、网络丢答、非法/超大提交响应或错原 job 地址保持 uncertain。未知提交不得重发 POST、改 prompt 换 job 或换 provider。原 job 成功保存后，poll 的读取失败不会重新生成；父实现保留原 job 并明确继续同一状态查询。

父实现负责审批、成本预留与真实 Pi usage、当前工作流成员/原授权、原 job durable 存储、取消/关闭/预算耗尽时停止本地跟随，以及原 workspace 文件发布。取消本地等待不等于取消供应商已受理渲染，也不说明不计费。适配器没有凭空提供远端 cancel、价格估算或自动退款能力。

## 后置场景与剩余范围

仅保存 `test/workflow-fal-media-provider.test.ts` 源码，覆盖单提交/多次原 job 查询、配置 key 改变、错来源/原 ID URL、丢响应不重发、公网 TLS pin 无 key 下载、私网拒绝和显式未配置能力。没有执行其中的本地假服务或任何测试。

原 OpenAI 图片 provider 保持不变，其 unsupported 视频仅指该 provider；本适配器另提供真实 Fal 视频 submit/poll 能力。Pi/工作流/预算/可恢复等待/交付仍须主实现完成。音频、图像编辑、其他供应商、原生媒体播放器和全部 G01–G13 验收继续保留。

测试、编译、类型/语法/扫描/审查/完整性/其他检查、浏览器、真实账号/模型/Fal 服务、依赖安装、启动/重启或部署全部未执行，不能据此宣称可用或验收完成。


## AX 原工作流接线追加

主实现已接原 image/video control 节点、逐次 workflow approval、Pi UsageDoc 估算、原 job/sleep checkpoint 恢复和真实 Workspace/RoomState 附件交付，见[视频工作流规格](2026-11-30-workflow-video.md)。本篇先前“由父实现接线”是 provider 分工当时边界，当前整个源码仍未验证。跨 work/新预算接回旧 job、音频/编辑/更多供应商和统一验收继续保留。
