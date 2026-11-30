# 原生代码来源

Android/iOS 的设备身份、握手、加密帧、Keychain、NSD/Bonjour 与电脑选择依据 Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503`，Apache-2.0。原许可证、NOTICE、完整源文件和逐文件出处位于 `../third_party/Codync/` 及 `MOBILE-SOURCES.json`。

直接复制部分只适配 Kotlin package、Swift 模块/基础类型、服务名和重组上限。Compose/SwiftUI 的 Kada 入口、原 portal API 映射、原生通知注册和宿主 Node 适配是为保持原 Pi、任务、设备授权与摘要文件合同增加的代码；没有复制 Codync Agent/宿主身份服务。

`../relay/` 与 `../push-relay/` 分别移植同一固定项目的 private-relay 和 APNs/FCM 服务，保留原协议标签与服务许可证。产品名为 Kada，不主张来源项目商标权。本批按用户要求没有执行任何源码完整性检查或其他验证。
