# 国内聊天渠道源码移植

G12 首批代码提供飞书、钉钉和企业微信的指定用户私聊入口，沿原配对与 Pi 会话投递，配置缺省关闭。当前证据是 TypeScript 编译通过；下列行为仍待整批统一验收，尚未连接真实平台账号。

## 来源与实际接入

固定 [HKUDS/nanobot 7379c99f](https://github.com/HKUDS/nanobot/tree/7379c99f71413bdf13bc6644d5a478fda6be990b)，MIT。原始 `nanobot/channels/{feishu,dingtalk,wecom}/runtime.py`、许可证与逐文件 Git blob/SHA-256 清单保留在 `third_party/nanobot`。

| 接入部分 | 实际参考实现 | Kada 接线 |
| --- | --- | --- |
| 飞书 | `_extract_post_content`、`_on_message`、`_send_message_sync`、`_upload_file_sync`、`_download_file_sync` | 原富文本块/语言选择及文字、图片、文件顺序转为 TypeScript；平台连接、上传和消息资源下载使用 `@larksuiteoapi/node-sdk` 1.77.0 |
| 钉钉 | `NanobotDingTalkHandler.process`、`_send_batch_message`、`_send_markdown_text`、`_download_dingtalk_file` | 保留 richText 文字和 downloadCode 的独立解析，原 robotCode/userIds/msgKey/msgParam 协议；Stream 使用 `dingtalk-stream` 2.1.6-beta.1 |
| 企业微信 | `_process_message`、`send`、`_download_and_save_media`、`_sanitize_filename` | 原 mixed/voice/加密附件解析；连接、主动发信、分片上传和 AES 解密使用 `@wecom/aibot-node-sdk` 1.0.7 |

实际适配在 `src/ports/nanobot-channels.ts` 与 `src/domestic-channels.ts`。原 Python 文件是可核对的源码依据，没有启动第二个 Agent、MessageBus 或 Python 服务。飞书文件上传按现成 SDK 实际合同读取直接 `file_key`，不能套用消息 API 的 `code/data` 返回形状。

## 入口

在原配置文件按需增加对应一项，字段含义相同，`appId` 分别使用飞书 App ID、钉钉 Client ID、企业微信 Bot ID：

```json
{
  "feishu": {
    "appId": "cli_replace_with_app_id",
    "userId": "ou_replace_with_private_user_id",
    "secretEnv": "KADA_FEISHU_SECRET",
    "pairingTokenEnv": "KADA_FEISHU_PAIR"
  }
}
```

配置只保存环境变量名，不保存密钥。完成平台自身的机器人/长连接权限配置后，分别运行 `npm run harness -- feishu`、`dingtalk` 或 `wecom`。账号 ID、授权范围与平台权限由用户自己的平台配置提供，此批未进行真实账号设置。

要接回已有具名助手，先在本机运行 `remote share-thread TASK ACCOUNT DEVICE` 及 `remote share-thread-replies TASK ACCOUNT DEVICE`，再 `remote bind-assistant-chat ACCOUNT DEVICE TASK`。原会话文件下载还需 `remote share-thread-files TASK ACCOUNT DEVICE`；原执行确认还需 `remote share-thread-controls TASK ACCOUNT DEVICE`。不绑定时继续使用原配对私有聊天，已经撤回的具名别名不会自动回落到新私有任务。

中继用原消息末尾的 `/confirm <原请求标识>` 和 `/answer <原请求标识> <答复>` 接回精确确认或问题。没有引用消息 ID 的平台也能沿原 outbox 找到目标，不猜测“最近一个”问题。飞书同时保留原 parent message 引用。`/status`、`/delivery` 和 `/new` 沿现有中继合同。

## 当前边界与待验

入站先核对指定真人用户、私聊及平台身份，群组与其他用户不启动任务、不下载附件。回执和待处理消息使用原原子文件与队列，消息 ID 以稳定摘要进入原 remote 受理记录；出站结果未知时沿原 outbox 记录，不自动重发。文件下载仅允许平台域名、HTTPS、禁止重定向和携带第三方凭据，沿原 5 MiB 附件限制及 SHA-256/安全路径检查。企业微信媒体密钥只用于本地解密，不进入模型文本。

准备了 `test/domestic-channels.test.ts` 的三平台解析/身份拒绝与原具名会话投递用例，未运行。真实连接、断网/重启、各平台文件额度、确认/问题码、撤回和旧渠道回归留待统一验收。首批没有群组入口、全部飞书卡片/音视频格式或平台登录/订阅自动配置；这些仍是后续能力，不能把当前私聊接线称为完整参考项目对齐。
