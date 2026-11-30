# Kada 原生移动端源码

当前为未验证的源码移植批次。按用户要求没有执行测试、编译、检查、模拟器、实机、签名、安装或发布，不代表应用已经可用。

Android 在 `android/`，使用 Kotlin/Compose、Keystore 与 WorkManager；iOS 在 `ios/`，使用 SwiftUI、Keychain、Bonjour、BGAppRefresh 与 APNs。两端通过原 `/remote/api/` 读取和继续 Kada 会话；目标模型、Pi 运行与预算仍在原电脑，不在手机另建 Agent。直接电脑连接只用 HTTPS，不静默降级到不安全地址。

## 已写入的移植路径

- Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503`：设备身份、Ed25519/X25519、ChaCha20-Poly1305 加密帧、逐帧计数、握手、电脑选择规则与 NSD/Bonjour 发现；原文和修改记录保存在 `third_party/Codync/MOBILE-SOURCES.json`。
- 显式配对一台原电脑、保存到本机安全存储、选择电脑、读取原会话及具名助手绑定；切换前的每个会话草稿保留，发送重试复用稳定消息身份。
- 原任务说明与摘要确认、问题和子任务答复、单次动作审批、原暂停/继续/取消入口、附件上传，以及原交付文件摘要下载和系统分享。
- 私有加密中继采用原 Codync 线协议，服务位于 `../relay/`；宿主只把已配对设备的 `portal` RPC 转入原 Kada remote API。设备撤回同时影响新 API 受理和原加密通道。
- 通知采用通用文案，不附任务正文/模型历史。Android 写入 FCM 票据注册及 WorkManager 路径，iOS 写入 APNs 票据注册和 BGAppRefresh；点击回到保存的原电脑与原会话。平台的实际触发时机与后台持续性尚未验收。

## 宿主配置

宿主首先有自己的 HTTPS 代理和 `remoteOrigin`，然后显式配置：

```json
{
  "remoteOrigin": "https://your-kada-host.example",
  "nativeMobile": {
    "name": "My computer",
    "discovery": true,
    "relayOrigin": "https://your-private-relay.example",
    "relayTokenEnv": "KADA_RELAY_ENROLLMENT_TOKEN",
    "pushRelayOrigin": "https://your-native-push.example"
  }
}
```

所有可选地址与发现均由 owner 选择，不自动部署、开通或请求系统授权。发现结果是未信任地址候选，不能代替配对。宿主用 `computers pair-native ACCOUNT DEVICE` 生成两分钟 `kada://pair` 链接，手机粘贴或系统深链接接入。此配对沿原设备权限，默认不获得本机私有任务；具名助手仍需原 `share-thread`、`share-thread-replies`、明确绑定与独立文件/确认授权。

Android 的可选 Firebase 文件由使用者以后放入 `android/app/google-services.json`，该文件已排除 Git；没有 Firebase 配置时保留后台轮询入口。iOS 的 bundle 为 `app.kada.mobile`，需要日后配置自己的 Apple 团队与 APNs 能力。推送中继 `../push-relay/` 的长期 APNs/FCM 服务凭据留在该服务，宿主只拿票据。具体原生构建与签名操作均未执行。

## 保留缺口

原生实时通话 UI/音频引擎接入、完整工作项/团队/组织管理、扫描二维码与相机、原生锁屏/Live Activity、自动地址择优、完整离线交互与打包发布仍待补齐。现有 `ios/project.yml` 为 XcodeGen 工程源；尚未生成 Xcode 工程。两端源码、Gradle wrapper 与依赖声明已写入，但不据此作编译或功能通过结论。
