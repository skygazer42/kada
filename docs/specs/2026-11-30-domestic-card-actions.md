# G12 飞书原任务确认与原问题选项卡片

状态：源码已写入，未测试、编译、检查；运行中的连接器、App 和平台设置未更改。

## 真实实现来源

| 能力 | 真实执行代码 | 本批接线 |
| --- | --- | --- |
| 卡片原消息、聊天与 operator 解析 | 已安装 `@larksuiteoapi/node-sdk` 固定 `1.77.0` 的 `lib/index.js` `normalizeCardAction` | 直接调用原导出函数，不另写一套 Feishu 事件归一化 |
| WS 卡片动作注册与同动作去重 | 同版本 `LarkChannel` 的 `card.action.trigger` handler、`cardActionId` | 原 EventDispatcher 同时注册真实回调，身份映射到原 `DomesticState.inbox/handled`；全元组摘要替代源实现截断 128 字符的 value 标识 |
| 原生卡片按钮 schema | 同版本 `types/index.d.ts` 的 `InteractiveCardButtonActionItem`、`RawCardActionEvent`、`CardActionEvent` | 固定 `tag: button`、文字、原 action value；只传原 sendId/route/动作类型/选项序号 |
| 发送目标、SDK 认证与稳定消息编号 | Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be` 的 LarkAdapter.postMessage/checked/larkDedupeId 及 larkMessaging | 沿本机现成原 SDK `im.message.create` 和原渠道 recipient/UUID，失败不改投或降级重发 |

SDK 的原 MIT 许可、固定版本 package.json、真实 callback/parser/identity/type 节选保留于 `third_party/LarkSdk/card-action-source`，出处见 `third_party/LarkSdk/CARD-ACTION-SOURCES.json`。Rakazo 原 Apache-2.0 文件完整保留于 `third_party/Rakazo/card-transport-source`，出处见 `CARD-TRANSPORT-SOURCES.json`，既有 LICENSE/NOTICE 保留。没有执行版本、摘要或源码完整性检查。

固定 Rakazo 的 Lark adapter 实际只受理 `im.message.receive_v1`，没有按钮回调。因此本批卡片执行参考采用已安装 SDK 的真实实现，不宣称 Rakazo 已有此功能，也不复制其另一运行时。现有 nanobot 富文本处理不变。

## 正常入口

原飞书渠道看到宿主待确认任务简报时，最后一个原消息分片改发一个现成 SDK 交互卡片，附“确认原任务简报”按钮和原 `/confirm <sendId>` 文字码。原等待用户问题若已有选项，则在同一问题卡片显示最多六个原选项按钮；没有选项或用户想自由答复时，仍使用原 `/answer <sendId> <答复内容>`，不丢自由输入入口。

普通正文仍走既有 nanobot text/post/card 富文本，钉钉、企业微信、Telegram、Slack、Discord、Teams 不改按钮行为。`ChannelTransport.sendAction` 和 `DomesticAdapter.action` 仅为可选的原动作发送入口；未提供的适配器继续原 sendText。没有新增配置或权限开关。

原 `presentPending` 将选项与原 questionId/cursor/childId 保存到原 outbox action。卡片只含 `kada: paired-action-v1`、原 routeId/sendId、kind 和可选 0–5 的选项序号；不把全文、修订、预算、工具或凭据放入按钮授权字段。显示文字沿原 credential redaction。卡片关闭转发，其值仍一律不可信。

## 回调与受理

认证由现成 SDK 的原 WSClient appId/appSecret 建立的连接负责。本批只给同一 EventDispatcher 增加原 `card.action.trigger` 注册，不开公网 callback 服务，不创建会话或额外消费者。

先调用原 normalizeCardAction 提取原 messageId/chatId/operator。只接受明确 `button`，严格字段和有界 route/sendId/选项；任何未知字段、任意 budget、正文、工具名和自报账户均拒绝。group 路由须匹配原 chatId 与唯一配置 approverUserId，普通 allowedUserIds 成员不能确认/答复；private 路由须匹配其原指定 userId。回调按原 route 分到既有 mux，群/私聊状态仍分别保存。

事件进入原 `DomesticState.inbox` 后，处理前再次核对平台、原 route/operator 和媒体为空。原 action identity 使用 route/chat/message/operator/原 kind/sendId/option 的完整摘要，重复交付保持同一 id；不同按钮不被去重成同一个动作。没有存另一份动作 registry 或新 DB。

`pairedCardInput` 只能读取当前原 outbox 的原 sendId，必须已经有确定 messageId，且严格等于回调的原 messageId；action kind 也须一致。未知出站结果只有 attempt、没有 messageId，按钮不会推断其成功或清除 unknown。转发/别的卡片/别的路由没有原 outbox 就不能触发动作。

选项答复正文只从原 outbox 已保存的 options[序号] 取回，忽略回调任意 text。该正文是答复数据，禁用 `/new`、`/join`、`/confirm` 等文本命令解析，即使原选项本身长得像命令也不会执行。继续原问题 ID/子问题 ID 或原 cursor 路由；简报确认继续原 revision/digest/当前确认校验。过期、撤权、当前绑定变化和原问题冲突仍由原 paired/portal 边界拒绝，不允许创建替代工作、增加预算或修改工具权限。

回调响应只提示查看原对话，不能把保存 callback inbox 当成原任务已经完成。实际结果由原 paired channel 原响应/状态回到同一对话。原 inbox 在消费完成后写 handled，失败/丢响应保留同一输入身份，原 portal 的幂等受理和原 outbox 防止自动替代效果。原文本操作码继续保留，既有用户历史、配置、配对和未知发送记录不搬迁或清除。

## 范围与后置验证

已接的源码流程是飞书原简报确认按钮与原问题选项答复按钮，含原 group/private、sender、outbox/message/current-version 和稳定 replay 边界。安装的原 SDK RawCardActionEvent 没有 `form_value` 协议，故没有杜撰任意文本表单；自由文字仍由原 `/answer` 受理。飞书平台的按钮回调订阅/权限须后续在原 App 控制台配置，本批不自动注册、安装或启用平台能力。

钉钉/企微按钮、原问题文本表单、任意应用 action-approval 卡片、卡片流式更新、企业身份同步、跨主机动作和其余 G01–G13 不宣称完成。

`test/domestic-card-actions.test.ts` 只保留纯 helper 的原路由/审批人、稳定身份、错字段/错原消息/未知出站拒绝、选项取回和文字码断言源码，未执行。原其他渠道验收源码不变。全部测试、编译、语法/类型/扫描/审查/验证脚本、来源完整性、浏览器、模型、真实账号/平台/消息/服务、安装、启动/重启或部署均未运行。
