# Agent Note: 通话固定原会话/成员，原 Pi 受理和结果跟随

Status: implemented

## Problem

现有语音只支持一个本地普通会话。把 UI 后来的成员选择、provider 复述或整个团队历史当作当前语音目标，会改投旧通话或把别人的工作结果念出；每句派工重新授予完整预算也会扩大原额度。

## Decision

复用固定 Codync CallLink/session/tools 的真实 call/bot/owner 和原转写串行合同，在同一个 Pi RealtimeVoiceCalls doc 保存原 room/member revision、明确 owner 总工作预算或已有 paired host ceiling、原 Pi usageStart。重连固定原 target，原修订变化停止新工具；旧普通调用兼容。

真正派工继续原 followUpTask 或 sendRoomMessage/RoomState，稳定原 binding/call/tool request ID，不另建运行器/队列/预算账本。已受理原输入优先查原记录，未知结果不换编号；新增团队工作使用冻结总预算减原 Pi 实际用量/时间，call 先前工作待人时不追加。语音不能确认动作、回答保护问题、授权 workspace 或新预算。

结果从本 call 原工具保存的消息映射到准确 native submission/turn，只读原 answerEntry，不读其他当前工作或团队公共历史。owner 浏览器提供真实成员/修订/项目和预算选择，起呼冻结值；停止只结束当前麦克风和 call。

## Alternatives considered

- 随 UI 选择继续原 call：少一次 pin，却可能改投后来对象；原 call 一次选择直到结束。
- 复制原 donor voice runtime 和队列：与本机 Pi/RoomState 重复；只移植合同及原 API 薄适配。
- 整个 roomTranscript 当语音回读：范围大而混入别人工作；只查本 call 原请求。
- 每条句子新建完整预算：突破原总额度；用现有 Pi usage ledger 和冻结 call ceiling。

## Consequences

详细 API/父集成片段见[通话 scope 规格](../../../../docs/specs/2026-11-30-voice-scopes.md)及 `.harness/voice-scopes-integration.md`。父智能体负责 remote 当前 sharedThreads/grant.replies 和 shared-rooms gate，没有新 permission、文件授权或自报 actor。

全部未测试、编译、检查、来源核验或调用真实麦克风/账号/provider/模型/浏览器/服务。paired 路由集成、原生 mobile 目标 UI、完整系统语音和原 G01–G13 统一验收继续保留。
