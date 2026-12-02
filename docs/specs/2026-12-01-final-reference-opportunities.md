# cankao 最后一轮个人助手功能调研

本次任务是回到 `E:/kada/cankao` 阅读参考项目，判断是否还有值得移植的个人助手功能。结论：有六项有实际实现可参考，前四项更贴近日常使用；它们是新发现的增量建议，不代表已移植，也不自动重启开发。

当前功能开发继续停在 `acba6da` 源码检查点。没有运行测试、编译、类型／语法检查、lint、扫描、自动审查或验证脚本；未启动参考程序、模型、账号或服务。本次只读取功能实现与当前相关调用代码，新增本调研文档，不修改生产代码。结论是源码层面的覆盖判断，不能证明现有功能运行正确，也不是全仓完整性审计。

## 建议顺序

| 顺序 | 建议功能 | 日常使用价值 | Kada 当前源码情况 | 建议 |
| --- | --- | --- | --- | --- |
| 1 | PDF／Word／Excel／PPT 附件直接理解 | 发来文件即可提取文字、表格、页／工作表／幻灯片来源，减少用户先转格式和 Agent 临时装库 | 有上传、文件路径和图片输入；没有统一 Office／PDF 文字提取入口 | 优先做输入适配，沿原 Pi 工具与附件归属 |
| 2 | 手机系统“分享给 Kada” | 从浏览器、相册、文件 App 直接发链接、图片和文件给选定助手 | 有 App 内附件选择和结果向外分享；Android 未注册接收分享入口，iOS 未接 Share extension | 优先移植 Codync 两端的接收／选择／发送流程 |
| 3 | 每日简报与离开后回顾 | 集中展示今日会议、重要邮件、昨晚完成内容和待决定事项，减少翻会话 | 有通知收件箱、原定时／事件／日历能力；没有同一份按天更新的跨来源简报卡 | 移植聚合／去重／展示，复用现有任务与提醒，不新建 scheduler |
| 4 | 用户每日总额度 | 多助手和定时任务共用每天的费用上限，避免每项都在限额内、累计却超支 | 有每任务／每次例行预算与 Pi usage；没有跨会话每天的总限额与重置入口 | 采用 Amuse 的日界线／暂停规则，金额仍来自 Pi 原费用记录 |
| 5 | 示范操作生成 Skill 草稿 | 用户在已授权桌面演示一次，整理步骤并确认保存，下次复用 | 有 Skill 管理和从已验证任务提炼方法；没有人类示范事件录制到 Skill 草稿的流程 | 有价值，但比前四项更重，后置；不宣称坐标录制就是可靠自动化 |
| 6 | 模型账号的一次性登录链接 | 模型授权过期时，用户可在手机完成受支持的登录／设备码，无需回终端 | 最新手机 OAuth 面向应用 MCP；模型凭据继续走原电脑／Pi，未提供模型登录网页交互 | 参考 pi-durable-bot，只桥接 Pi `models.login`，不另建 provider auth |

“值得做”与“必须现在补”不同。现有源码已覆盖个人助手的大部分类别，新的主要价值在输入便利、日常聚合、跨任务成本和可复用操作。不要再按供应商数量扩大范围。

## 1. 文档附件直接理解

参考项目：Suparagent，Apache-2.0，固定提交 `f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc`。

- [attachments.py:156](E:/kada/cankao/suparagent/backend/app/services/attachments.py:156)：`extract_document_text` 实际解析 PDF、DOCX、XLSX、PPTX；PDF 带页码、Excel 按工作表输出、PPT 按幻灯片输出。处理加密／损坏文件、ZIP 展开尺寸和文本截断。
- [attachments.py:347](E:/kada/cankao/suparagent/backend/app/services/attachments.py:347)：`save` 分类上传文件，在 document 分支提取文本并把元数据与原字节保存。
- [attachments.py:448](E:/kada/cankao/suparagent/backend/app/services/attachments.py:448)：`prompt_with_text_files` 将提取文本作为文档数据加入输入，明确文件内容不能授予工具权限。

Kada 对照：[src/remote.ts](../../src/remote.ts) 的上传与 `submitMessage` 保存原附件并把本机位置加入 prompt，原生图片另外经过 [input-images.ts](../../src/input-images.ts)；[artifacts.ts](../../src/artifacts.ts) 负责产物保留／交付，不是文档读取器。允许传 PDF 或 `.docx` 原文件并不等于已提供稳定可读内容。

可借用的是成熟分类、提取和来源标记，现有 Python 实现依赖 pypdf/python-docx/openpyxl，不能无说明地直接变成 TypeScript。后续应选现成读取能力／有限适配，保留原附件 hash、文字上限与不可信文档边界。当前不安装这些依赖，不运行文档解析。扫描型 PDF 的 OCR 是另一项能力，不把参考实现的“无文字层”提示冒充 OCR。

## 2. 手机系统分享入口

参考项目：Codync，Apache-2.0，固定提交 `9dae3e2bec9b91a4a42f85a943eb3983f95d0503`。

- [ShareActivity.kt:11](E:/kada/cankao/Codync/apps/android/app/src/main/kotlin/com/codync/android/ShareActivity.kt:11)：接收系统分享，把临时文件读权限和内容转交应用主任务。
- [SharedContent.kt:49](E:/kada/cankao/Codync/apps/android/app/src/main/kotlin/com/codync/android/SharedContent.kt:49)：`from` 解析 Intent 中的文本、链接和 URI。
- [ShareToBot.kt:43](E:/kada/cankao/Codync/apps/android/app/src/main/kotlin/com/codync/android/ShareToBot.kt:43)：编辑消息、预览文件、选择原电脑和助手后发送；文本可沿原离线通路，文件需要电脑在线。
- [SharedItems.swift:39](E:/kada/cankao/Codync/apps/ios/Share/SharedItems.swift:39)：`load` 区分链接／文本／文件，系统短期授予的文件先复制进扩展私有目录。
- [ShareModel.swift:53](E:/kada/cankao/Codync/apps/ios/Share/ShareModel.swift:53)：`send` 使用固定 nonce 与选定收件人，交给原 `ShareDelivery.deliver` 上传后发送；来源文本单独记录为 pasted，避免误当用户偏好。
- [ShareDelivery.swift](E:/kada/cankao/Codync/apps/ios/Share/ShareDelivery.swift)：连到选定原电脑，文件先上传，消息再提交；原 nonce 贯穿重试。

Kada 对照：[AndroidManifest.xml](../../mobile/android/app/src/main/AndroidManifest.xml) 目前只有主入口和 pair 链接；[MainActivity.kt](../../mobile/android/app/src/main/kotlin/app/kada/mobile/MainActivity.kt) 的 ACTION_SEND 用于向外分享产物；[KadaApp.swift](../../mobile/ios/Kada/KadaApp.swift) 通过 fileImporter 从 App 内选文件，[project.yml](../../mobile/ios/project.yml) 没有系统分享扩展 target。

只借用入口、临时文件生命周期、准确目标、来源与重试语义；不复制 Codync 的账号／中继运行时。临时读取授权不能扩为任意文件访问，系统分享也不自动发送给默认助手，用户需确认收件人。

## 3. 每日简报／离开后回顾

参考项目：OpenMausBot，Apache-2.0 社区源码，固定提交 `3aec210054cdbafec0701100796335f0de1a5b8e`。

- [host/brief.ts:165](E:/kada/cankao/OpenMausBot/server/host/brief.ts:165)：`createBrief` 从原提醒／例行／邮件／会议派生简报；保存主要是原 ID 与时间。
- [host/brief.ts:345](E:/kada/cankao/OpenMausBot/server/host/brief.ts:345)：`render` 根据真实数据生成同一天的卡片，已有卡片原位更新，以签名去重通知，不为每次更新新调模型。
- [host/brief.ts:514](E:/kada/cankao/OpenMausBot/server/host/brief.ts:514)：`morning` 按用户时区与已设置的晨间时间处理当天简报，包含离开期间已完成内容。
- [host/proactive.ts:145](E:/kada/cankao/OpenMausBot/server/host/proactive.ts:145)：把原连接读取、needsYou、例行结果、notify 和 briefing routine 接入；同文件 `start` 的 tick 调用能看到其执行入口。

Kada 对照：[notifications.ts](../../src/notifications.ts) 已有任务／例行通知与变化去重，[workbench-page.ts:323](../../src/workbench-page.ts:323) 的 `renderInbox` 是逐条通知收件箱，[routines.ts](../../src/routines.ts) 已有原日程与触发。差距是信息聚合和一份每天持续更新的可操作回顾，不是“再造心跳／闹钟”。

初次只合并已有可见待办、已完成、会议、获授权邮件；延后源中自动建议助手、自动撰写邮件等不同能力。信息过期可回原来源，不把摘要当另一个事实存储。

## 4. 每日总额度

参考项目：Amuse，Apache-2.0，固定提交 `a71da98873f05928bed217be1a48f9e0109ad1c4`。

- [agent/usage.ts:23](E:/kada/cankao/amuse/apps/server/src/agent/usage.ts:23)：`record` 按用户时区的自然日累计使用量。
- [agent/usage.ts:49](E:/kada/cankao/amuse/apps/server/src/agent/usage.ts:49)：`getUsage` 返回已用／剩余／重置时间。
- [agent/usage.ts:75](E:/kada/cankao/amuse/apps/server/src/agent/usage.ts:75)：`assertWithinLimit` 在启动工作前拒绝超额。
- [agent/usage.ts:81](E:/kada/cankao/amuse/apps/server/src/agent/usage.ts:81)：`pauseBackgroundJobs` 持久化延后和当日一次通知；[agent/loop.ts](E:/kada/cankao/amuse/apps/server/src/agent/loop.ts) 的 `startRun`、[agent/scheduler.ts](E:/kada/cankao/amuse/apps/server/src/agent/scheduler.ts) 的 `tick` 实际调用额度检查。
- [agent/robustness.ts:70](E:/kada/cankao/amuse/apps/server/src/agent/robustness.ts:70)：`nextLocalMidnight` 按当地日历求下一个日界线，包含夏令时处理。

Kada 对照：[budget.ts](../../src/budget.ts) 聚合 Pi usage，[routines.ts:25](../../src/routines.ts:25) 的 `RoutineBudget` 是每个发生项的预算；[runtime.ts](../../src/runtime.ts) 的 costLimit 绑定原任务／会话。没有现成用户每日总额度的同类入口。

不应复制 Amuse 的 Postgres 账本或以其近似 units 冒充真实美元，也不能承诺硬账单上限。沿 Pi 原 usage 聚合，给并发工作留出在途费用与未知定价边界；超额暂停未来工作，不自动取消已发生的外部动作。

## 5. 示范生成 Skill 草稿

参考项目：Rakazo，Apache-2.0，固定提交 `e64d73292179c16b29e4282b4ce6255e6e05d8be`。

- [core/skills/teach-playbook.ts:23](E:/kada/cankao/rakazo/packages/core/src/skills/teach-playbook.ts:23)：`sanitizeTeachRecordingEvent` 去掉标记敏感的按键／剪贴板内容。
- [core/skills/teach-playbook.ts:88](E:/kada/cankao/rakazo/packages/core/src/skills/teach-playbook.ts:88)：`buildPlaybookFromRecording` 把按键、点击／拖拽、滚动、摘要整理为可读步骤及输入／核对／审批／失败处理字段。
- [adapters/bots/teaching-session.ts:515](E:/kada/cankao/rakazo/packages/adapters/src/bots/teaching-session.ts:515)：`recordTeachingInputEvent` 固定原操作者、机器人、录制身份和过期时间后追加事件；`applyTeachingDesktopInput` 通过原控制租约执行人工输入。
- [db/bots/teaching-recordings.ts:17](E:/kada/cankao/rakazo/packages/db/src/bots/teaching-recordings.ts:17)：`draftTeachingRecordingInTransaction` 在停止／过期时把原事件转成 draft 并交付草稿卡，不自动声称已经学会。

Kada 对照：[chat-skills.ts](../../src/chat-skills.ts)、[skills.ts](../../src/skills.ts) 支持已有 Skill 管理与加载，[learning.ts](../../src/learning.ts) 从原已验证任务提炼方法；没有人工示范录制会话。差距是“用户怎么教”的入口，不是缺少 Skill 运行时。

可移植纯 playbook 整理、录制身份和草稿流程，持久化／控制仍走 Pi 和现成驱动。源里是人工通过其接管界面输入的事件，不是全系统无感录屏，更不是从视频自动学会任意操作。坐标／敏感字段依赖当前页面与驱动，实际执行前仍需确认与后续验证。

## 6. 模型账号登录链接

参考项目：pi-durable-bot（Pots），MIT，固定提交 `38486add7c1f8fbd017e7674fa366f61a672010c`。

- [pages/login.ts:320](E:/kada/cankao/pi-durable-bot/src/pages/login.ts:320)：`BotLogins` 创建短时、浏览器占用的一次性模型登录页，并呈现 Pi 的 AuthInteraction。
- [pages/login.ts:700](E:/kada/cankao/pi-durable-bot/src/pages/login.ts:700)：`#run` 在替换确认和原 provider 登录串行后调用 Pi 原 `models.login`（715 行），成功只回报 provider／可用模型等非秘密信息。
- [pages/login.ts:253](E:/kada/cankao/pi-durable-bot/src/pages/login.ts:253)：`literalKey` 防止把人工输入的 API key 当 Pi 命令／环境引用配置解释。
- [cli/login-link.ts:30](E:/kada/cankao/pi-durable-bot/src/cli/login-link.ts:30)：`loginLink` 提供模型全部失效时的 CLI 入口。其额外 tunnel／page server 不应整套复制。

Kada 对照：[models.ts](../../src/models.ts) 复用 Pi provider 与认证环境，[provider-settings.ts](../../src/provider-settings.ts) 已有模型目录与选择；最新 [native-connections.ts](../../src/native-connections.ts)／[mcp-oauth.ts](../../src/mcp-oauth.ts) 是应用连接 OAuth，不是 provider 的 `models.login`。当前安装 Pi 的 README 也有这个公开 API。

仅接原 Pi 登录交互，复用现有主人入口与已配置的安全门户；不要自动装 tunnel、不读取其他 CLI 的私有令牌。模型凭据通常作用于整个本机 Pi 账户，应独立确认其全局影响，不能继承项目工具配置授权。优先级低于内容输入和成本控制。

## 其余参考项目与排除项

十个参考目录均已定位，本轮对相关功能按需读了入口与实际实现；没有通读全部源码，也没有声称覆盖全部功能。

| 项目 | 本地固定 HEAD | 本轮取舍 |
| --- | --- | --- |
| OpenMausBot | `3aec210054cdbafec0701100796335f0de1a5b8e` | Apache-2.0 社区简报代码有新价值；已有电脑／例行／Vault／团队／目录不重复列 |
| rakazo | `e64d73292179c16b29e4282b4ce6255e6e05d8be` | Apache-2.0；选人工示范草稿；已有工作项／页面／工作流不重复移植 |
| Codync | `9dae3e2bec9b91a4a42f85a943eb3983f95d0503` | Apache-2.0；选系统分享进入助手；原生聊天／推送／中继／语音底层已有 |
| suparagent | `f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc` | Apache-2.0；选文档提取；会话搜索、记忆、工作流读取后有重叠，不再增加运行时 |
| amuse | `a71da98873f05928bed217be1a48f9e0109ad1c4` | Apache-2.0；选每日总额度；其 scheduler／memory／media 与当前原能力重叠 |
| pi-durable-bot | `38486add7c1f8fbd017e7674fa366f61a672010c` | MIT；选 Pi 模型登录交互；不复制 gateway／数据库／定时器 |
| errand | `a20b925b740b8e3ab1f639b53e3adc1e913f39fb` | Apache-2.0；读了实际 Runta client、附件预览与命令面板；主要是另一云厂商及 UI 补强，无本轮新增核心候选 |
| appubot | `e0a25494a7c0d6962ee4cc7e1222a74771fc70cd` | README 明确仓库只发下载、源码不公开。不能把其“演示学习”等宣传当可移植源码，选 Rakazo 的公开实现代替 |
| duskbot | `18df35a445e3c507ccd6cd4dfdd54f79263797fe` | PolyForm Noncommercial 1.0.0；读到 brief 实现，但同类功能已有 OpenMaus Apache 来源，不选受限版本直接移植 |
| nanoMuse | `09850259cab00d27af83786f00faa09b5d8494bf` | GPL-3.0-or-later；读了 GoalStore 与运行策略，计划／定期 check-in 与现有 Goal／例行重叠；不在当前 MIT Fork 直接混入 GPL 实现，后续需单独决定许可策略 |

会话搜索的用户界面、附件预览、系统密钥库、系统通话 UI 也有提升空间，但属于后续体验／平台加强；历史搜索底层、已有图片输入和产物交付不是新的完整能力缺口。更多云厂商、数据库、内核、记忆框架、组织平台和公共市场不推荐继续搬。

## 调研结束点

本次完成的是源码调研和建议排序，未实施上述六项。若后续决定移植，仍优先复用纯函数／现成业务逻辑，只做必要 Pi／Kada 入口适配，逐项保留固定版本与许可证；数据库、队列、凭据或运行时不一并搬入。

此前“没有已确认必须继续移植的核心项”是上一批必要范围收口判断，本轮读到的六项补强应据此区分；不能把原源码收口改称整个产品毫无差距。按用户此前指令保持功能开发和验证暂停，是否继续移植或开始测试另由用户决定。
