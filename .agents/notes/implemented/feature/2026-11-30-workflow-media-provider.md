# Agent Note: 图片执行保留原 provider 合同，由 Pi 持有原请求

Status: implemented

## Problem

现有工作流源只产出文本，媒体字段声明不等于真实图片执行。直接调用兼容 Images API 后失败换供应商或自动重试会产生额外费用；输出 URL 由供应商返回但仍不可信，不能把 API key 或本机网络交给它。

## Decision

逐函数适配固定 Rakazo OpenAIMediaGenerationProvider 的单次生成、prompt/原附件边界、Base64/MIME 和下载政策。导出 standalone provider，配置只用明确 imageModel/baseURL 和 tokenEnv。每次调用冻结 key，无 fallback/retry，派发后不能确认结果时显式 uncertain；父实现继续 Pi durable intent/每次审批/总预算和原文件出版。

下载复用本机既有 publicCredentialAddress 与 CredentialNetwork 的 Node HTTPS 公网 DNS pin/TLS 模式，不导入 donor 整套代理网络/runtime。只读真实原字节并检查 MIME/大小，不将元数据冒充已验收媒体。

## Alternatives considered

- 复制 donor DB/media job/runtime：当前 Pi 已持有执行和回执，重复设施不必要。
- 对不确定结果直接重发/自动换 provider：可能再次收费，保留 unknown。
- 直接 fetch 输出 URL 并转发 API auth：不可信输出会触达私网或收集凭据，复用现有公网 pin 边界并省略所有 auth/cookie。
- 先声明视频完成：原 OpenAI 方法明确 unsupported；真实 Fal queue 仅留原出处，待另行真正接入。

## Consequences

代码/许可/差异见 third_party/Rakazo/MEDIA-SOURCES.json 和 docs/specs/2026-11-30-workflow-media-provider.md，父接线说明在 .harness/media-provider-integration.md。Provider 本身不写文件、不授权、不计价，调用方必须沿原 Pi scope/approval/usage 和 workspace 边界接通。

完全未测试、编译、检查、来源核验、自动审查、浏览器/真实账号/模型/provider/服务运行、安装/重启/部署。仅保存一份后置场景源码；不据此声称工作流媒体已完成或实际可用。
