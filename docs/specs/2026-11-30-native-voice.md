# G10/G11 原生实时语音接线

状态：源码开发中；全部未测试、未编译、未检查，不代表可用性验收。

固定来源是 Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503`，Apache-2.0。原有 `third_party/Codync/VOICE-SOURCES.json` 保存 host `chat/calls/session.rs`、`tools.rs`、provider mint 和客户端 CallLink/实时引擎出处；原生音频来源后续追加到同一清单，保留原始文件，不执行完整性检查。

## 已写入的配对入口

`/remote/api/voice-calls/:taskId/:callId/start|lines|tools|state|end` 复用现有 `RealtimeVoiceCalls`、Pi 会话与语音工具。session 的 `realtimeVoice` 标记表示宿主已配置原实时服务，原生端还必须具有明确的 `assistantChatTaskId` 绑定。

每次请求在原设备和组织授权 gate 内核对当前精确具名会话与回复能力；组织 assistantInput 仍决定该绑定能否存在。身份取当前配对，正文不能指定另一个账户。通话记录保存由配对代次、token 指纹、账户/设备、原任务派生的绑定摘要，其他设备、重新配对或 owner 通话不能复用同一 callId。

语音工具只允许投递新用户转写、读取状态和有限公开消息。不能确认任务、回答受保护问题、批准应用写入、接管浏览器或增加预算。实际执行继续用原 follow-up/Pi 输入记录；新增配对请求 ID 带原绑定摘要，未知响应不更换派活身份。旧 owner 通话不加绑定时保持旧请求 ID 和记录合同。

开始时只返回原 provider 的临时 credential；长期 key 继续在宿主配置的环境变量中。手机音频直达用户选择的实时 provider，主机只接收原转写/工具/公开回复，不新增 voice Agent 或音频转发服务。每次会话重新连接仍受原通话时长和 provider-session 上限约束。

结束时带非空末尾转写仍需当前共享权限。发送空 lines 可通过原配对身份结束本人绑定的旧通话，即使已撤回会话共享；此路径不读历史、不派活、不保存新的文字。设备本身已解绑后不能再调用清理入口，宿主记录沿原到期时间失效，不恢复其权限。

## 继续范围

原生 Android/iOS 音频、来电/通话控件、生命周期接线继续本批移植。当前配对语音以明确共享的原具名会话为入口；私有 remote 临时聊天、团队语音和通话接管仍待扩展，不能把此边界称为完整 G10/G11 对齐。平台音频权限、依赖解析、编译签名、真机/后台和真实 provider 全部尚未验证。
