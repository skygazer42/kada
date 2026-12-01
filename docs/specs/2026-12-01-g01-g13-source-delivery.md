# G01–G13 参考实现源码交付范围

本轮按用户最新澄清推进：供应商与无来源扩展保持收敛，必要Android／iOS／画布等产品流程和已选参考的优点继续吸收。已有入口或适配器不能代替完整交付。下表是当前源码入口与来源导航，不是编译、测试、静态审查或真实平台验收报告。之前各批保留的断言源码均未运行，本轮不新增测试工作。

现有记录覆盖13项源码入口，Android／iOS已补工作项创建／助手版本分派／规划修改及归档，原生流程／画布编辑等仍未齐全，继续按实际参考源码接入。Boat/E2B、Bitwarden等现有可选实现保留，不据此扩建更多供应商。所有运行结果仍待用户开启统一验证。具体边界见 `2026-12-01-reference-port-scope.md`。

## 已接入的参考主流程

| 项 | 当前实现入口 | 保留的实际来源 | 本轮保留边界 |
| --- | --- | --- | --- |
| G01 当前会话助手名单 | `src/assistants.ts`、原runtime/chat目录刷新与角色版本采用 | OpenMausBot固定selection/助手合同、原Pi任务归属 | 旧任务不自动扩展工具或换版本；目录刷新与实际采用分开 |
| G02 桌面／独立云电脑 | `src/computer.ts`、`src/cloud-computers.ts`、`src/ports/cloud-provider.ts`、两端电脑接管与管理 | `third_party/OpenMausBot/COMPUTER-SOURCES.json`、WindowsMCP、CuaDriverDesktop、用户指定E2BDesktop | 各原驱动和供应商实际支持的API；不继续造TPM／其他云厂商或没有源实现的接口 |
| G03 跨电脑 | `src/native-mobile.ts`、`src/native-computer-client.ts`、`src/native-computer-links.ts`、`src/remote-computer-work.ts` | `third_party/Codync/NATIVE-COMPUTER-SOURCES.json`、OpenMaus共享电脑 | 明确原host／pairing／assistant派工和结果，不新建跨账号组织控制面 |
| G04 跨渠道同一助手 | `src/paired-channel.ts`、`src/domestic-channels.ts`、原remote assistant-thread | nanobot固定三渠道runtime及既有渠道实现 | 准确接收者／具名助手／原历史和交付，不由渠道消息扩权 |
| G05 组织／部门权限 | `src/organizations.ts`、`src/ports/organization-policy.ts`、`src/organization-access.ts`、两端组织页 | `third_party/Rakazo/ORGANIZATION-SOURCES.json`、Suparagent权限service/policy | 原资源组织／部门／成员／guest范围；IdP或组织迁移没对应代码不补 |
| G06 第三方订阅 | `src/app-event-subscriptions.ts`、`src/gmail-watches.ts`、`src/calendar-watches.ts`、原回调／管理页 | OpenMaus触发代码、Gogcli watch、固定GoogleApis Calendar源码 | 原供应商登记／续期／停止／验签／原规则受理，不猜Graph等新供应商 |
| G07 登录资料 | `src/browser-logins.ts`、`src/ports/bitwarden-logins.ts`、`src/agent-browser-login.ts`、原主人管理和Pi动作绑定 | `third_party/OpenMausBot/LOGIN-SOURCES.json`及`LINKED-LOGIN-SOURCES.json` | 原安全存储／精确站点／浏览器／人工输入，Bitwarden已安装CLI只读连接及填充时读取；其他OS存储、1Password和完整MFA未接入 |
| G08 工作流画布 | `src/team-workflows.ts`、`src/team-workflow-editor.ts`、`src/ports/workflow-canvas.ts`、`src/assistant-rooms.ts` | Suparagent WORKFLOW-SOURCES、Rakazo实际image/Fal video | 只接原有节点和实际媒体提交／原job读取；Rakazo源合同只有image/video，不新造音频或编辑API |
| G09 JSX／页面协作 | `src/rakazo-page-kit.ts`、`src/saved-pages.ts`、原saved-page preview/page-data merge与两端页面管理 | Rakazo page-kit、SAVED-PAGE/PAGE-MERGE来源 | 原持久页面／数据／版本／分享／评论及JSON冲突选择；没有CRDT实现不新建字符协作系统 |
| G10 实时语音 | `src/voice-calls.ts`、`src/ports/voice-call-link.ts`、原OpenAI/Gemini engines与两端NativeVoiceCall | `third_party/Codync/VOICE-SOURCES.json` | 原双向音频／打断／转写／Pi派工／结果；固定参考未提供CallKit/Telecom集成则不自行开发 |
| G11 Android／iOS | `mobile/android/`、`mobile/ios/`、`src/native-mobile.ts`及原native管理合同 | `third_party/Codync/MOBILE-SOURCES.json`、原已移植管理来源 | 配对／电脑选择／聊天文件／问题／通知／后台语音和已有管理入口；未有源的完整Ticket/凭据编辑不新增 |
| G12 国内渠道 | `src/domestic-channels.ts`、`src/ports/nanobot-channels.ts`、`src/ports/nanobot-dingtalk-upload.ts` | `third_party/nanobot/SOURCES.json`、DELIVERY-COMPLETION-SOURCES；原Lark SDK实际卡片 | 飞书／钉钉／企微源代码实际发送和媒体；钉钉HTML按原方法ZIP，没按钮/MFA/企业设置源就不造 |
| G13 共享目录 | `src/template-library.ts`、`src/template-install.ts`、`src/template-versions.ts`、`src/remote-template-catalog.ts` | OpenMaus package/org-library/team-templates、ORG-LIBRARY-COMPLETION-SOURCES | Skills／助手／团队包、原发布摘要／版本采用／明确导入；源没有公共市场服务不扩建 |

上述来源的完整固定commit、逐文件位置、原许可证与必要修改以各 `third_party/*/SOURCES.json` 和对应专用清单为准；本轮沿原固定版本，不做版本升级或来源完整性命令。

## 本轮新增源码

1. E2B实际SDK/desktop/Connect接原Boat共用入口，原生ID／running/paused、原create metadata、命令/PID／文件／私有VNC。没有/me和renameAPI时明确保留缺失，不用clientID或metadata冒充稳定账号身份。sent-create未知且无ID不重复新建，原ID先保存后接原桌面初始化。
2. nanobot钉钉 `_zip_bytes/_normalize_upload_payload`：HTML附件按源实现以单文件DEFLATE ZIP上传，原接收者、sendId和outbox不改，未知发送不做替代重发。
3. OpenMaus `parseOrgLibraryCatalog` 逐项处理和首条有效ID保留接原模板目录，不因某个损坏条目丢掉其余有效选择；不引入原组织relay所需的另一管理端。
4. 原始G01–G13范围用本页与 `2026-12-01-reference-port-scope.md`收口，过去附加的无源码愿望不继续作为新开发列表。
5. G07补入同一固定OpenMaus版本的Bitwarden真实CLI／metadata／read-at-use流程，主人连接、引用链接和原逐次填充接原入口；会话只留内存，原保护文件只保存外部引用，不安装、不操作真实密码库或引入第二套凭据存储。
6. G11两端共享工作项补Rakazo实际看板／表格和明确移动状态；G08补Suparagent节点复制，断开副本输出并保留原末尾终止语义。出处和边界见 `2026-12-01-native-workboard-source-port.md`。手机创建工作项、原生画布／流程编辑等继续，不据这些增量认定G08/G11全部完成。

## 必要流程与后续统一验证

最新BV增量：独立原生流程执行入口补本次预算／准确成员范围、原人工节点／信息答复、停止、原结果及独立files授权下的文件交付。源码接线见 `2026-12-01-native-workflow-runners.md`。原Pi记录与手机加密原命令保持权威，未运行统一验证，旧批“执行／答复／结果待接”由本批源码状态更新。

最新BU增量：两端“团队与工作项 → 流程画布”已接同一SVG编辑器和原Pi保存，见 `2026-12-01-native-workflow-editors.md`；原生执行、人工节点／问题答复和原结果交付继续，未把本批编辑保存视作整个流程完成。

最新增量：两端工作项创建／分派／规划修改已经接入，详见 `2026-12-01-native-work-item-planning.md`。旧批记录中的“手机创建工作项待补”由此更新；原生流程／画布编辑保存执行和结果交付继续，不据源码入口或单批功能宣告全部完成。

必要源码仍包括原生流程／画布编辑保存执行，后续沿实际已选来源接入。此页是入口导航，不是已完成清单；不能以全部G已有一行记录代替实现这些流程。

用户仍禁止测试、编译和检查，因此当前集成版本是否能编译、原生能否构建、真实平台主流程／权限撤回／断网恢复／费用与驱动输入释放，均无通过结论。此阶段不安装驱动、不配置真实账号、不启动App/服务、不签名发行或部署。环境配置及平台同意由真实接入阶段处理。

源码导航和引用不能代替功能证据；没有把“文件已写入”或“有提交”换算成完成率。若后续用户要求统一验证，再沿实际入口集中验证，期间不增加无源功能。
