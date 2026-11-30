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

## Android 原生源码追加

沿固定 Codync 原始 Android `Voice.kt`、`VoiceEngine.kt`、`OpenAIRealtimeEngine.kt`、`GeminiLiveEngine.kt`、`Calls.kt`、`VoiceProvider.kt`、`CallSearchResult.kt`、`VoiceAudioPorts.kt`、`WebRtcPeer.kt`、`VoiceService.kt` 和 `HostCallLink.kt`。原文件已追加保存到同一 VOICE-SOURCES 清单；实际源码按包名和必要协议适配：

- 原 OpenAI WebRTC、Gemini 16 kHz PCM 采集/24 kHz 播放、VAD/转写、重连、播放进度、静音与打断保持原模块逻辑。公开 CallLink/CallSession/CallTool/CallTranscript 使用原合同，不引入 donor BotStore 或 host IPC。
- 新 `KadaCallLink` 将原有序转写/工具/end 队列接到当前配对 API。provider 原工具调用 ID 传到原 Pi 回执；先按批记录原 ASR 行，再以明确 user lineIds 固定本次派活。未知调用按原 body 保留，不用后来新增文字替换；旧浏览器不带 lineIds 时保持旧合同。
- 当前配对可只读 `.../voice-calls/:task/current`，只返回本人的原通话 ID/到期；其他设备仅看到 busy。用户主动再次开始时可接回保留的原通话，不自动延长时限、重跑旧工具或换身份。
- 待续文字、未确认工具 ID/body 沿原 Android Keystore 保护的 DeviceStore 草稿保存，按原电脑/任务/通话隔离，不存 provider credential。后台或进程结束不把未知请求当成功，也不盲目重新派活；已受理 Pi 工作不随通话结束而取消。
- 正常 App 入口只在用户点击后请求麦克风并启动不自动重启的 foreground service。服务沿原音频焦点、耳机/设备变化、麦克风被系统静音、通话模式及释放顺序；通知提供静音与结束并返回原具名会话。后台播放沿同一个服务，不创建后台 Agent。
- 原生控件提供连接状态、静音、打断、结束、音频恢复及本次文字；任务确认、问题与逐次动作审批仍走原手机界面。电脑切换不重定向正在进行的通话，移除该本机配对会停止相应音频。

WebRTC 依赖只在 Gradle 声明 donor 使用的 `io.github.webrtc-sdk:android:125.6422.07`；未解析或下载依赖，未编译/运行应用。Codync LICENSE/NOTICE 另保留为 Android assets，以便后续打包携带。当前尚未提供 iOS 实时引擎接线、系统电话接管/锁屏完整控制或全部原生产品界面。

本批所有测试、编译、检查、原始文件完整性检查、设备/模拟器、麦克风、真实服务及账号调用均未执行；没有安装应用、授予系统权限、签名、重启或部署。Android 真实后台/硬件表现与 iOS 后续实现、原私有/团队语音及完整 G01–G13 验收继续保留。
