# G10/G11 原生明确私聊与团队语音目标

状态：AZ 源码已写入，未测试、编译、检查或运行 App/麦克风。依赖 AY 原目标 runtime/paired routes，最终父级整合合同见 `.harness/native-voice-targets-integration.md`；不代表端到端可用。

## 真实源码出处

固定 Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503`，Apache-2.0。原 Android `HostCallLink.kt`、iOS `CodyncUI/Call/CallLink.swift` 和 host calls/session/tools 的实际 call/bot/owner 固定、原转写串行提交、重连复用身份、原结束保留语义已在 VOICE-SOURCES / VOICE-SCOPE-SOURCES 下完整保留；本批精确适配见 `third_party/Codync/NATIVE-VOICE-TARGET-SOURCES.json`。

将源 per-bot call scope 接到现有 Kada 原共享会话和团队修订协议，UI 使用现有 Compose/SwiftUI，传输继续原 PortalClient.fork，效果继续原 VoiceCall/Pi/RoomState。没有新 Agent、数据库、队列、定时器服务、图片/音频代理或 WebView。

## 原生流程

两端原通话控件增加“选择私聊或团队实时通话”。读取当前真实配对 session 与 GET `/remote/api/voice-targets` 的获授权项目：`chats:[{id,title}]` 和 `rooms:[{id,title,roomRevision,members:[{id,revision,name}]}]`，每个团队成员作为明确可选项。缺失字段或重复身份报错，不把坏目录当空集合。

用户明确选择目标后才进入原系统麦克风许可流程；起呼前再次核对原 actor。私聊必须当前原 sharedThreads replies；团队必须在原 shared-rooms gate 中具有同一 sharedThreads/taskId/replies。目录不返回工作区、权限内容、预算或不属于此配对的历史；客户端不从名字猜目标或追加默认用户。

新 `VoiceCallTarget` 固定 kind、原 task/team ID、显示名，团队另固定 roomRevision/memberId/memberRevision。新通话卡片显示固定原私聊／团队及成员；后续名单、主界面和电脑选择变化不会改投已开始的音频。当前具名助手默认旧 API 保留兼容。

## 起呼协议和原记录

私聊仍 POST `/remote/api/voice-calls/:taskId/:callId/start`，正文严格 `{}`。团队 POST `/remote/api/shared-rooms/:roomId/voice-calls/:callId/start`，正文严格 `{target:{kind:"room",roomRevision,memberId,memberRevision}}`。手机不能填 budget、scope、凭据或新权限；runtime 固定原宿主已配置工作上限，逐次动作审批仍在原主人界面。

`VoiceCallStartCommand` 保存原 computer/account/device/pairing/call ID/target/完整原 body，排除 bearer/private key。在现有 Keystore/Keychain draft 写 start marker 和原版本 journal 后才发 start；成功响应必须与原 target 匹配，之后才进入原音频 engine。provider reconnect 使用同一原 body/call ID，不能由当前 UI 重新构造另一成员或预算。

起呼响应未知时保留原 start marker，停止音频，不静默换新 call ID。选择同原对象时显示原待续 call ID 和固定旧成员，用户可明确续办原通话或“结束原通话，保留未决工作记录”。结束只用原 call ID 和 empty lines，不取消已交给 Pi 的工作；只有确认 ended 才清同一 start marker，原文字及未知工具 journal 仍保留。

损坏 start/journal 不清空重建；不同配对或不同目标 marker 不被采用。旧单具名通话 journal namespace 不迁移、删除或覆盖，新显式 scope namespace 包含原 actor/pairing/kind/task，独立保存。转写、spoken line IDs、pending tool body 继续原队列和原模型 provider tool ID；没有为恢复变造新输入。

## 生命周期和通知

目录读取用自己的原 client fork 并在完成时关闭，选择返回或 source host 变化清理未起呼选择。当前通话仍由原 Android foreground service / iOS NativeVoiceController 管理，不因目标选择 UI 退出而创建或替换麦克风。

Android 原 service 请求增加可选 target/pairing，旧 start 三参兼容；通知增加 voiceTarget/voiceKind 元数据，不能把团队 ID 伪装成旧 `assistant:` 会话。iOS controller.start 增加可选 target/pairing；旧调用不变，新的通知 context 返回同样的 voiceTarget/voiceKind。父 root 可据此打开固定原目标管理页或通话卡片，禁止自动起呼或改投。

主 root 文件已由父智能体接入：iOS NativeVoiceControls 提供当前原 source，available 基于已连原电脑和 realtimeVoice，不再要求 assistantChatTaskId；Android 控件签名兼容，内部不再依赖 task 非空即可选已授权目标。GET `/remote/api/voice-targets` 分别在原 shared-threads/shared-rooms 门禁里产生当前回复授权目标，返回明确 chats/rooms 数组，不暴露目录、预算或历史。两端通知识别 voiceTarget/voiceKind 后只返回原电脑及现有通话卡片，不发起新音频或把团队伪装成 assistant 历史。

## 后置验收与剩余范围

仅保存两端专属 DeferredTests/NativeVoiceTargetContract 的目标/修订/路由/序列化排除 token/改配对/禁止自报预算场景源码，未挂接、未运行。固定来源清单与 AY 合同记录当前所做的 native 薄适配，不声称 donor 存在相同 Kada 团队权限 API。

未运行测试、编译、类型/语法/扫描/审查/完整性或其他检查；没有工程生成/依赖解析、App/模拟器/设备/麦克风/provider/模型/账号/浏览器/服务、安装/签名/启动/重启/部署。父级目录/root/通知也仅为未验证源码；真实两端权限/未知/重启/音频和完整系统通话体验、其他 G01–G13 仍继续保留。
