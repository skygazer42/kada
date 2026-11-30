# Kada 原生通知中继

移植 Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503` 的 APNs/FCM Worker。保留 AES-GCM 票据、APNs 发送与 FCM OAuth/HTTP v1 发送；应用标识改为 `app.kada.mobile`，FCM 使用平台的 token 字段，并增加 Kada 通用通知的原电脑/原会话回跳数据。

长期平台凭据只由服务配置：APNS_TEAM_ID、APNS_KEY_ID、APNS_SIGNING_KEY、TICKET_KEY 与可选 FCM_SERVICE_ACCOUNT。手机先向 `/register` 登记，拿不透明票据交给自己的原配对主机；宿主只向 `/push` 发送通用提醒与原会话身份，不发送正文。票据失效沿原 410 响应撤销。

原固定源码、Apache-2.0 LICENSE/NOTICE 与适配清单在 `../third_party/Codync/MOBILE-SOURCES.json`。本批只写源码和配置；没有提供凭据、部署、运行、构建、检查或测试，也不宣称真实后台通知可用。
