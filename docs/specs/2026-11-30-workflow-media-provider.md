# G08 图片生成 provider 移植

状态：独立 provider 源码已写入，全部未测试、编译、检查或调用真实模型。Pi/工作流/逐次审批/预算/文件交付由同批主实现接线；本篇只描述 provider 的实际合同，不能据此声称整个工作流媒体流程已完成。

## 对应项目实现

固定 Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be`（Apache-2.0）：

| 能力 | 原执行代码 | 当前适配 |
| --- | --- | --- |
| 单张图片 API | `packages/adapters/src/providers/media/openai/openai-media.ts` 的 OpenAIMediaGenerationProvider.generateImage | `src/ports/rakazo-media-provider.ts` 的 RakazoMediaProvider.generateImage，单次 POST `/images/generations`、原 `n:1`/模型/prompt/180 秒 deadline |
| 原图片合同 | `packages/adapter-kit/src/media-generation.ts`；`packages/adapters/src/media/media-generation-provider.ts` 的 mediaPromptSchema/validateGeneratedMedia | 同样 1–4000 字 prompt、原错误种类、PNG/JPEG/WebP、非空和 10 MiB 上限 |
| 返回图片解码 | 原 openai-media.ts 的 decodeImage；`image-mime-type.ts` | 原 linewrapped base64 长度/字符/四字节边界，格式从真实 bytes 识别，不相信响应 MIME |
| 输出 URL 防护 | 原 `packages/adapters/src/web/web-ssrf.ts` 的公网解析/pin、无重定向和无凭据下载边界 | 复用本机 ApplicationCredentials.publicCredentialAddress 与已有 CredentialNetwork/HTTPS pin 模式，独立 GET 不带 API auth/cookie，保留 60 秒、字节上限 |

完整原始文件、许可证和本地差异见 `third_party/Rakazo/MEDIA-SOURCES.json`。没有复制 donor 的 Agent、媒体账本、对象存储、DB、HTTP 服务或队列。本批未执行任何来源完整性/blob/hash 检查。

## 配置与调用

严格 `mediaProviderSchema` 只接受 tokenEnv、明确 imageModel 和 baseUrl。baseUrl 默认 `https://api.openai.com/v1`，显式 endpoint 可为 HTTPS 或 loopback HTTP，禁止 URL 凭据、query/fragment；真实凭据仅在环境变量。配置 schema 的未知字段拒绝，不能经 prompt 或节点数据更改 endpoint/账户。

```ts
const provider = new RakazoMediaProvider(mediaProviderSchema.parse({
  tokenEnv: 'KADA_IMAGE_API_KEY',
  imageModel: 'owner-selected-image-model',
  baseUrl: 'https://owner-configured-image-api.example/v1',
}));
const image = await provider.generateImage('Requested picture', originalSignal);
// image: { bytes: Buffer; mimeType: 'image/png' | 'image/jpeg' | 'image/webp' }
```

示例不执行。token 每次调用只读取一次，整个原请求使用该值；结果 URL 中若回显 token 则拒绝。API POST 使用原 redirect:error，不发生自动 retry、fallback 或供应商切换。未知成本、授权和预算必须由调用方在派发前处理；provider 不伪造 Pi usage，不把网络成功等同于工作验收。

返回上游 JSON 和 Base64 均有界；URL 输出限 HTTPS 443、无 URL 凭据/fragment，拒绝内部主机、公网/私网混合 DNS 和保留地址，实际 socket 使用同一批地址及原 TLS servername，关闭共享 agent。GET 不发 API Authorization 或 Cookie，不跟随 Location，拒绝压缩字节并受 60 秒和原总时限约束。原图片实际字节大小与 MIME 检查继续执行，不能以 text/HTML/GIF 冒充支持图片。

## 失败、回放和交付边界

MediaGenerationError.code 保留原 invalid_input/unsupported/authentication/rate_limit/provider_failure/output_limit。status（若有）及 uncertain 供原 Pi 工具状态判定：401/403/429 与明确 4xx 是拒绝；408/5xx、丢响应、无效/超大输出或结果下载失败发生在原 POST 可能已受理之后，保持 uncertain，不暗中生成第二张付费图。HTTP/网络错误文本不回显 token、provider 响应正文或生成 URL。

调用前已取消、参数或凭据缺失不会派发。调用中取消、限时和结果拒绝不自动撤销供应商已受理工作，也不意味着不会计费。调用方仍须使用原 Pi durable tool intent/非安全回放策略、当前成员/工作流作用域/逐次审批和原总预算；生成结果由既有 workspace/publishAssistantBytes 生成准确文件，按实际 bytes/MIME 选择后缀，不由本适配器任意写路径。

## 当前限制与后续

本适配器只支持 OpenAI-compatible Images API；generateVideo/pollVideo 明确 unsupported。真实参考中的 `media-generation-provider.ts` 还包含 Fal image/video queue 的实际 submit/poll/download 代码，此处仅保存原代码出处，尚未移植或配置 Fal，不把源代码“存在”写成产品“已具备”。音频、视频、原工作流 port/图像输入和系统后台由其他明确增量完成。

`test/workflow-media-provider.test.ts` 仅留下后置源码：原请求/冻结 key/真实 MIME、明确拒绝与未知无重试、base64/私网/混合 DNS、原 TLS pin/无凭据 GET/重定向拒绝。全部未执行。测试、编译、检查、审查、浏览器、真实 provider/账号/key/模型、服务启动/安装/重启或部署均未执行；实际 provider 合同和集成可用性仍未验证。


## AW 工作流接线追加

主实现已将本 provider 接到原工作流 image control 节点、每次 workflow approval、原 Pi UsageDoc 估算及原 Workspace/RoomState 文件交付，见[工作流图片规格](2026-11-30-workflow-images.md)。本篇原先“由主实现接线”是 provider 分工时边界；当前全部源码仍未验证。Fal adapter 也已另保留真实实现，视频工作流 job/checkpoint 接线仍继续。
