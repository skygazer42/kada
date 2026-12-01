# Agent Note: 同一平台连接接多条准确原配对，富文本仍由原 outbox 交付

Status: implemented

## Problem

原平台配置只能使用单私聊或多个群，无法同时给多位已配对用户接回各自准确具名助手。飞书出站只发 text，已有源代码的标题/链接/代码/表格渲染能力尚未接入。复用跨接收者 UUID 或按状态重发会混淆原交付。

## Decision

固定 nanobot 三个渠道的准确私聊/群判断与原接收人发送规则，增加显式 privateChats，继续一个 SDK/mux 和各自原 withPairedChannel。新的私聊固定实际 session 的原助手 ID，状态身份包含该 pin；老无 pin 私聊/群状态算法不变，历史和未知记录保留。显式配置不隐式开放默认用户或企业目录。

把 nanobot 飞书原 detect/post/card/headings/table/code protection/table-limit 方法适配为独立纯格式函数，再由现成 SDK 发送。新多私聊去重含准确接收人，多卡片使用稳定序号；复用原 attempted-before-send outbox，不加发送数据库、runtime 或自动降级重发。保留原动作码，按钮回调尚未移植。

## Alternatives considered

- 给每个用户重启一套 SDK：重复连接，多个 listener 竞争；继续原 mux。
- 从 platform sender 猜测主账户和助手：授权不成立；每个私聊显式原 token 引用和原 binding。
- 原样复制 Python MessageBus：重复 Pi；只移植格式函数和现有传输所需配置。
- rich 发送失败再发 text：未知效果可能已发送；继续原未知记录供明确恢复。

## Consequences

出处与协议见[国内多私聊及富文本规格](../../../../docs/specs/2026-11-30-domestic-private-rich.md)，原 MIT 文件和许可证保留。原 2200 字符分片仍可能切开过长 Markdown，语义分片后续接；不把卡片消息类型宣称为按钮动作。

全部未测试、编译、检查、来源核验、真实平台/账号/模型/服务运行、安装/重启/部署。原 G01–G13 目标、G06 独立 provider 订阅和其他渠道设置/交互/企业映射/统一验收仍继续。
