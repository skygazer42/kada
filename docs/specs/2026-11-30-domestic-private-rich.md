# G04/G12 国内渠道多私聊与飞书富文本

状态：AU 源码已写入，完全未测试、编译、检查或连接真实平台。原 G01–G13 目标继续。

## 实现出处

固定 HKUDS/nanobot `7379c99f71413bdf13bc6644d5a478fda6be990b`（MIT），原文件和 LICENSE 在 `third_party/nanobot/`，路径及适配清单在 `third_party/nanobot/SOURCES.json`。

| 功能 | 真实执行代码参考 | 当前落点 |
| --- | --- | --- |
| 飞书私聊/群识别与准确接收人 | `nanobot/channels/feishu/runtime.py` 的 `_on_message`、`send` 及原 receive_id_type/open_id/chat_id 选择 | 原 feishuMessage、domesticRoutes、同一个官方 SDK 连接与固定 route 接收者 |
| 钉钉私聊/群识别与派送 | `nanobot/channels/dingtalk/runtime.py` 的 `NanobotDingTalkHandler.process`、`handle_message`、`_send_batch_message` | 原 dingTalkMessage、groupMessages/oToMessages 及现有 mux |
| 企业微信私聊/群识别与派送 | `nanobot/channels/wecom/runtime.py` 的 `_process_message`、`send` | 原 wecomMessage 与同一现有 WSClient |
| 飞书实际富文本发送 | `feishu/runtime.py` 的 `_detect_msg_format`、`_markdown_to_post`、`_build_card_elements`、`_split_headings`、`_parse_md_table`、`_strip_md_formatting`、`_split_elements_by_table_limit` 和 `send` | 逐函数适配 `src/ports/nanobot-feishu-outbound.ts`，原 paired 出站接实际 `im.message.create` |

多条独立原生配对的多私聊配置和 mux 是满足 Kada 原授权/持久化协议的薄适配，不复制 donor MessageBus、会话库或执行循环。所有效果继续原 Pi/paired channel、宿主权限、逐次确认和原 outbox。

## 明确配置多个私聊并与群同时工作

在现有平台配置上增加可选 privateChats，每项必须给准确 userId、自己的 pairingTokenEnv 环境变量名、已共享且已经绑定的 assistantChatTaskId；1–32 个私聊用户，用户 ID 不可重复。原 group 或 groups 可与 privateChats 同时使用，群仍为原 1–32 项且原成员/审批人规则不变。配置仅保存环境变量名。

```json
{
  "feishu": {
    "appId": "cli_synthetic_app",
    "userId": "ou_default",
    "secretEnv": "KADA_FEISHU_SECRET",
    "pairingTokenEnv": "KADA_FEISHU_DEFAULT_PAIR",
    "privateChats": [
      {"userId":"ou_alice","pairingTokenEnv":"KADA_FEISHU_ALICE_PAIR","assistantChatTaskId":"11111111-1111-4111-8111-111111111111"},
      {"userId":"ou_bob","pairingTokenEnv":"KADA_FEISHU_BOB_PAIR","assistantChatTaskId":"22222222-2222-4222-8222-222222222222"}
    ],
    "groups": [
      {"chatId":"oc_team","allowedUserIds":["ou_owner"],"approverUserId":"ou_owner","pairingTokenEnv":"KADA_FEISHU_TEAM_PAIR","assistantChatTaskId":"33333333-3333-4333-8333-333333333333","botOpenId":"ou_robot"}
    ]
  }
}
```

示例完全为占位。启用显式 privateChats 后，只接列出的私聊用户，不自动开放顶层默认 userId；没有群/显式私聊的旧配置保留原 private 入口。旧单私聊还可单独设置顶层 assistantChatTaskId 固定其原绑定；显式群/私聊配置必须各写自己的绑定，不能同时设置一个会被忽略的顶层绑定。

平台只建一个原 SDK 连接，各路由使用既有 mux、独立 withPairedChannel/inbox/outbox/原文件锁。未知群、未列用户、错误 chat type/飞书 mention/钉钉 isInAtList/企业微信 aibotid 仍在下载和 Pi 受理前拒绝。指定私聊要求实际 paired session 绑定完全相同助手，绑定改变不改投。

原未固定私聊与原群的状态 identity 算法保持不变；新增私聊 pin 加入明确标记和原 assistant ID，避免继承另一作用域的未知 outbox。旧文件/历史不搬运、删除或覆盖。两条路由若明确选择同一助手及其授权账户，就是明确共享这段助手历史，并非隔离副本；要隔离则由宿主给不同原绑定。

Feishu 新显式私聊和原群的 message uuid 含原接收者，防止同一共享会话输出因跨接收者去重被错误合并；旧单私聊 uuid 规则保留。其他平台按既有准确 recipient API 发送。路由失败只停对应原配对，其他路由继续；没有自动换 token、发新对话或重放未知效果。固定具名渠道的组织管理继续留宿主或另有权限的配对渠道，不凭平台成员身份授予企业账号。

## 原富文本实现接线

飞书按源代码选择短普通 text、链接/中等正文 post 或 Markdown interactive 卡片。post 逐行保留文字和原 HTTP(S) 链接；代码块保护后再识别标题/表格，标题变原 div/lark_md，表格保留原列名、行值与空单元格，去除单元格不支持的强调标记。卡片每张最多一个表格，多表格按原顺序拆成多张，不丢后续表格。

每张卡片使用原 wide_screen_mode/elements 架构与官方 message.create。第一个 part 沿原发送编号，后续 part 从同一编号和原序号派生确定性 UUID；全部发送成功才返回最后原 message ID。仍使用原持久化 attempted-before-send outbox，部分成功/丢响应不自动改 text 重发或创建替代编号。保留现有 `/confirm`、`/answer` 原动作码，不读取卡片按钮值作为授权。

沿原 paired channel 的 2200 字符分片边界发送，过长 Markdown 块仍可能被原分片分开；语义分片后续单独补。这个增量不包含卡片按钮回调/系统交互权限、流式卡片编辑或完整平台自动设置，不把原代码的 interactive 消息类型等同于已经支持按钮动作。

## 后置验收与剩余项

只留 `test/domestic-private-rich.test.ts` 的纯路由/字段保持/陌生人及群拒绝、普通/post/card、代码保护与单表格拆卡场景源码，未运行。既有多群 mux 验收源码保留。没有运行测试、编译、检查、审查、来源完整性、连接器/平台/真实账号/模型/服务、依赖安装、重启或部署。

完整平台事件与按钮回调、第三方应用独立订阅/续期、企业成员映射、富媒体转码/ASR、长文语义分片、原生设置/系统后台和其余原 G01–G13/统一验收继续保留。


后续并行 AW 已另补[飞书卡片动作](2026-11-30-domestic-card-actions.md)与[语义长文分片](2026-11-30-feishu-semantic-chunking.md)。本篇旧“按钮和语义分片待做”是当批边界；真实平台设置/回调和其他完整范围仍待。全部代码未验证。
