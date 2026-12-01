# Agent Note: 飞书按钮只指向原 outbox 动作

Status: implemented

## Problem

原国内渠道只有确认/答复码，尚未接飞书 SDK 的真实按钮回调。把不可信 action.value 直接转成命令会扩大权限；把 unknown send 的 messageId 猜出来也不能作为确认。

## Decision

直接调用固定已安装 Lark SDK 1.77.0 的 normalizeCardAction，并沿其真实 card.action.trigger/button 合同接原 SDK/mux/inbox/outbox。新 sendAction 是原可选输送函数，普通渠道未提供时保持旧行为；没有重复 runtime/DB/队列。

按钮只携带原 sendId、route、kind 和选项序号。群只给原 approver 受理，private 固定原用户，最终必须命中原 outbox 已确认的 messageId 和动作。选项由原 outbox 保存的 question options 取回，禁用命令解析；之后仍由原简报 digest/revision 和原问题 ID/cursor/childId 校验，unknown/冲突/撤权不改投。

## Alternatives considered

- 声称移植 Rakazo Lark 的卡片：其固定 adapter 实际没有卡片 handler，单独保留真实 SDK 代码/许可并记录边界。
- 把按钮 text/value 当成自由命令：会新开工作或绕开原问题，只接受原动作/序号。
- 新建 action registry/回调数据库：已有原 inbox/outbox/action 持久化足够。
- 新写任意文本 form_value：已安装 callback 合同没有该字段，自由答复继续原 /answer，不提供伪实现。

## Consequences

见[飞书原任务卡片规格](../../../../docs/specs/2026-11-30-domestic-card-actions.md)，MIT SDK 真实节选与 Apache-2.0 Rakazo 对照文件均保留。平台回调订阅配置、其他渠道按钮、文本表单和全部统一验收继续留在完整范围。

未测试、编译、检查、源码核验、真实账号/平台/模型/服务/浏览器运行、安装、启动/重启或部署，不能声称已验收或可用。
