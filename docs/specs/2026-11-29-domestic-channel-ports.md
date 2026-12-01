# 国内聊天渠道源码移植

G12 代码提供飞书、钉钉和企业微信的指定用户私聊，以及显式配置的单群入口，沿原配对与 Pi 会话投递，配置缺省关闭。群聊批次仅写入源码，未运行测试、编译或检查，未连接真实平台账号；早期私聊编译记录不代表当前代码。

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

入站先核对配置的私聊/群目标、真人成员及平台身份，不匹配时不启动任务、不下载附件。回执和待处理消息使用原原子文件与队列，消息 ID 以稳定摘要进入原 remote 受理记录；出站结果未知时沿原 outbox 记录，不自动重发。文件下载仅允许平台域名、HTTPS、禁止重定向和携带第三方凭据，沿原 5 MiB 附件限制及 SHA-256/安全路径检查。企业微信媒体密钥只用于本地解密，不进入模型文本。

之前准备的 `test/domestic-channels.test.ts` 不覆盖全部群流程。真实连接、断网/重启、文件额度、确认/问题码、撤回和旧渠道回归留待统一验收。多群与媒体/卡片源码追加见下文；平台登录/订阅自动配置、完整交互卡片和其他后续边界仍未齐全，不能称为完整参考项目对齐。

## 显式单群配置

沿 nanobot 飞书 `_is_group_message_for_bot`、钉钉 `_send_batch_message` 群分支及企业微信 `_process_message` 的 `chatid/chattype` 路由移植。每个连接器选择一个私聊或一个群，设置 `group` 后只接该群。

为群使用单独的配对设备和 token，沿原共享/绑定入口选择用于该群的具名助手会话。`assistantChatTaskId` 必须与 session 的原绑定完全一致；明确选择的会话历史和结果会进入该群，改绑或撤回时停止原群投递。在原渠道配置中增加以下字段，示例标识均须替换：

```json
{
  "userId": "ou_group_approver",
  "pairingTokenEnv": "KADA_FEISHU_GROUP_PAIR",
  "group": {
    "chatId": "oc_target_group",
    "allowedUserIds": ["ou_group_approver", "ou_group_member"],
    "assistantChatTaskId": "11111111-1111-4111-8111-111111111111",
    "botOpenId": "ou_target_bot"
  }
}
```

钉钉 `chatId` 使用 `conversationId/openConversationId`，企业微信使用 `chatid`，二者不提供 `botOpenId`。飞书要求明确 @ 配置的机器人，去掉开头 bot mention；钉钉要求 `isInAtList`，企业微信沿机器人回调的身份和群字段。飞书另接原 `_extract_post_attachments` 的顶层/语言块 `files`，普通文件进入原下载流程，文件夹只报告名称。

成员名单必须包含 `userId`；成员可交付文本/附件，普通文本标注平台成员 ID。只有 `userId` 能使用群内 `/confirm` 和 `/answer` 码；群内不展示账户组织目录或受理 `/join`，组织管理留在原工作台/私聊。私聊状态文件名保留，群状态按群和明确共享会话隔离，不迁入旧私聊 outbox；未处理入站消息再次核对当前成员名单。

## 2026-11-30 多群路由追加

继续沿固定 nanobot `7379c99f71413bdf13bc6644d5a478fda6be990b` 的飞书原群/mention 判断、钉钉 `handle_message` 的 `group:conversationId` 和 `_send_batch_message` 目标选择，以及企业微信 `_process_message` 的 `chatid/chattype` 与 `send` 原接收者协议。原 MIT 源码和适配位置沿 `third_party/nanobot/SOURCES.json` 保存，本批未执行完整性检查。

原 `group` 可改成 1–32 项的 `groups`，两者不能同时使用；群 ID 必须唯一。每群保留显式成员名单、准确具名会话和飞书机器人 ID，可另设本群 `approverUserId`、`pairingTokenEnv`；省略时沿连接器原 `userId` 和 `pairingTokenEnv`。有效审批人必须在本群成员名单中。配置仍只存环境变量名。

```json
{
  "feishu": {
    "appId": "cli_replace_app",
    "userId": "ou_default_approver",
    "secretEnv": "KADA_FEISHU_SECRET",
    "pairingTokenEnv": "KADA_FEISHU_DEFAULT_PAIR",
    "groups": [
      {
        "chatId": "oc_research",
        "allowedUserIds": ["ou_research_owner", "ou_research_member"],
        "approverUserId": "ou_research_owner",
        "pairingTokenEnv": "KADA_FEISHU_RESEARCH_PAIR",
        "assistantChatTaskId": "11111111-1111-4111-8111-111111111111",
        "botOpenId": "ou_target_bot"
      },
      {
        "chatId": "oc_delivery",
        "allowedUserIds": ["ou_delivery_owner"],
        "approverUserId": "ou_delivery_owner",
        "pairingTokenEnv": "KADA_FEISHU_DELIVERY_PAIR",
        "assistantChatTaskId": "22222222-2222-4222-8222-222222222222",
        "botOpenId": "ou_target_bot"
      }
    ]
  }
}
```

这些示例均为占位标识。每个群 token 对应原已配对、已共享且绑定完全一致的具名会话；为不同群建立独立设备 token。全部群已覆盖 token 引用时不读取未使用的默认 token 值。选择相同会话意味着明确复用该会话历史；需要历史隔离时选择不同具名会话，不能把共享一个会话宣称为隔离副本。

平台连接只建立一次；等待各群的原配对状态接入后开始接收，再由现成解析器匹配准确群和成员。各群沿原 `withPairedChannel`、原子 inbox/outbox、消息/动作 ID 与恢复文件分别处理。出站文本、文件和精确确认/答复来自固定本群适配器，缺少群目标时不猜第一个群。Feishu chat_id、DingTalk groupMessages/openConversationId、WeCom chatid 均沿原协议回到对应群。

某一群的配对被撤回、权限/原绑定失效或状态不可受理时，仅停用该群并保留待处理记录，其他群继续使用共同连接；平台连接本身失败则影响其所有当前群。被停群恢复配置后重新启动原连接器续办，不自动换 token、换会话或重发未知出站结果。

旧私聊与单群的状态身份算法保持原样；迁入 `groups` 且实际 App、审批人、token、群 ID 和会话都相同时沿用原群文件。改审批人、token 或目标会话使用不同原状态身份，旧历史和未知 outbox 仍留在原处。配置 `groups` 后只接显式群，不额外开放私聊、未列出的群或企业目录；群成员仍不是自动取得组织管理身份。

本批全部未测试、未编译、未检查、未运行连接器、未调用真实平台/账号/模型、未重启或部署。`test/domestic-multi-group.test.ts` 仅保留后续验收场景，未执行。媒体/卡片增量见下节；平台自动设置、多私聊/群私聊同时接入及企业成员映射继续保留为后续范围。

## 媒体与卡片增量

继续使用同一固定 MIT nanobot 原始源码，不新增 Python 服务、转码器或识别供应商。实际参考与适配：

| 能力 | 原代码参考 | 当前源码接线 |
| --- | --- | --- |
| 飞书音视频入站 | `feishu/runtime.py` `_on_message`、`_download_and_save_media` 的 audio/media 分支与 Ogg 文件名 | 原 `file_key` 沿消息资源 API 下载；语音保留 `.ogg/.opus/.oga`，视频保留原文件名或 mp4 默认名，继续走原附件回执 |
| 飞书媒体出站 | 同文件 `_IMAGE_EXTS/_AUDIO_EXTS/_VIDEO_EXTS`、`_FILE_TYPE_MAP`、`_upload_image_sync/_upload_file_sync`、`send` | 图片用原 image_key；Opus 用 audio，视频用 media，文档沿原文件类型映射；由现成 SDK 实际返回合同取回 key |
| 飞书卡片/分享内容 | 同文件 `_extract_share_card_content`、`_extract_interactive_content`、`_extract_element_content` | 原 user_dsl 优先、schema 2.0 body、标题、列、字段、链接、图片 alt 和表格转为可读正文，不执行按钮值或拉取转发历史 |
| 钉钉媒体 | `dingtalk/runtime.py` `NanobotDingTalkHandler.process`、`_guess_upload_type`、`_send_media_ref` | 入站 downloadCode 扩展音视频并保留平台 recognition；上传用 image/voice/video/file，图片用 sampleImageMsg，其他仍沿原 sampleFile |
| 企业微信媒体 | `wecom/runtime.py` `_process_message`、`send` 的 upload.media_type 分支 | 出站 SDK 显式类型为 image/voice/video/file；按现成协议仅 AMR 作为 voice、MP4 作为 video，其他音视频以原文件形式交付，未转码；入站继续保留原 mixed/image/file 与平台语音转写 |

媒体仍从原准确群/私聊路由收发，sender/群/机器人及原配对授权先于下载。原下载域名、HTTPS、禁止重定向、5 MiB/四附件限制、文件名安全、摘要和原 outbox 未知结果不变。识别图片/PDF 的实际文件头仅用于填充已有 `ChannelDocument.mime`，图片因此接回原 `input-images` 通道；音视频保持原二进制附件，不把传输成功称为模型已经听懂或看懂。原 AES 密钥、downloadCode、file/image key 不进入正文。

卡片只提取显示字段；不读取 button.value 等动作载荷，不把共享用户/群标识当作平台授权。卡片正文带来源前缀，平台语音转写同样带来源标记，不能直接匹配原 `/confirm` 等输入命令。动作批准继续由原明确文本命令及精确回执决定。既有持久化 inbox/回执不重写，新来源处理不会改变原请求内容。

卡片读取最多 12 层、512 个读取单元和约 16000 字符；超限明确标记需要另发原文，不静默假装提取完整。所有媒体上传失败或结果未知沿原错误和投递记录处理，不复制 donor 的“图片发送失败后再发文件”重试分支，以免在原出站结果未知时重复交付。

本批验收用例源码覆盖可见卡片正文/表格/链接、隐藏动作值不外泄、来源标记、音视频原下载身份、平台类型映射和真实图片头识别，全部未执行。真实平台支持、权限、格式额度、旧会话/群恢复、播放、独立 ASR/转码、出站完整交互卡片和自动平台注册仍需后续处理；当前不代表完整 G12 或整批验收通过。


## 2026-11-30 多私聊/群同时接入与原飞书富文本追加

AU 已补显式 privateChats 与原 group/groups 共用连接，每个私聊明确用户、原配对环境引用和具名助手；旧私聊/群状态规则保留。固定同一 nanobot 的实际 detect/post/card/headings/table/code 方法移植到 TypeScript 并接现成 SDK message.create，逐接收者/多卡片编号仍沿原 outbox，不自动降级重发。详见[多私聊与富文本规格](2026-11-30-domestic-private-rich.md)。原段落“多私聊/群私聊同时接入待做”是先前批次边界；按钮动作/平台设置/企业映射、ASR/转码和统一验收继续。全部未测试、编译、检查、来源完整性或真实平台运行。
