# Agent Note: 国内渠道复用原配对中继

Status: implemented

## Problem

G12 需要飞书、钉钉和企业微信入口。已有四个渠道和 G04 具名绑定维护任务、问题、附件与投递回执；复制另一个项目的 Agent 或总线会分叉原身份和权限。

## Decision

采用固定 MIT nanobot 三个渠道的实际解析与平台协议，以对应现成 JavaScript SDK 接入原 `withPairedChannel`。源码、许可证及 Git blob/SHA-256 清单保留在 `third_party/nanobot`，移植符号与入口见[源码映射及当前边界](../../../../docs/specs/2026-11-29-domestic-channel-ports.md)。

配置只存 App/Bot ID、指定私聊用户与密钥环境变量名，缺省不启用。授权过滤先于附件下载。接收事件保存到原中继私有 inbox；原 outbox 处理未知出站结果，原 remote/native request ledger 处理入站重放。平台无通用引用消息 ID 时，确认和答复携带精确原 outbox key，不能猜测最近的问题。

飞书 HTTP 适配保留 SDK 的响应解包和 `$return_headers` 合同，并限制连接自己的请求超时和重定向。企业微信使用 SDK 原 AES 解密，但网络下载复用有上限、禁止重定向的现有读取，避免其默认无上限缓冲。文件名按原清理方式适配现有 Windows 安全边界，秘密不写入模型文本或日志。

与[渠道绑定](2026-11-29-assistant-channel-binding.md)部分重叠并互链：绑定和任务授权继续由原服务负责，本篇只负责新增平台协议。其余服务、具名范围和成员应用笔记职责仍独立，没有完全吸收或过时提案。

## Alternatives considered

直接运行原 Python Channel 类可以少翻译解析代码，但会带入 nanobot 的 BaseChannel、MessageBus 和配置/运行依赖。自行重写三个 WebSocket、心跳、分片和 AES 协议可以维持单语言，却重复成熟驱动。保留可核对的实际算法并用官方 SDK，沿原中继适配，能把新增代码限定在平台边界。

## Consequences

新增三个明确的可启动 CLI 入口与 SDK 依赖；原 Pi/助手历史/预算不复制。首批仅指定用户私聊、文字及文件，参考项目群组、全部卡片/音视频和自动平台注册仍未移植。编译通过只证明当前 TypeScript/API 类型合同；准备的功能用例和真实平台连接仍待 G01–G13 统一验收。
