# G11 iOS 原生团队定义管理

状态：源码已写入，未测试、编译、检查、生成工程或启动 App。依赖同批原团队管理后端和父级管理菜单接线，不将源文件存在算作功能可用。

## 真实实现参考

固定 Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be`（Apache-2.0）`apps/web/src/pages/space/GroupPanel.tsx` 的 `CreateGroupForm`、`GroupSettings`、`MemberPicker`：明确新建、单次保存、已有成员保持、归档候选过滤、2–8 成员选择、失败保留表单及保存期间禁重复。原始完整文件沿 `third_party/Rakazo/SHARED-WORK-SOURCES.json` 留存，本批映射见 `NATIVE-TEAM-IOS-SOURCES.json`。

沿既有 Codync 原生主机选择/SwiftUI 和已移植 PortalClient.fork、Keychain DeviceStore 模式；其固定 `9dae3e2bec9b91a4a42f85a943eb3983f95d0503` 原文件和 Apache-2.0 许可由 `third_party/Codync/MOBILE-SOURCES.json` 保留。读取已安装 Pi durable README 和现有宿主团队接口，继续让 Pi 承担原执行、持久化与恢复，不创建新的 Agent/会话/调度器/数据库。

Rakazo 原 React/store/group wire 不能直接成为原生 SwiftUI/Pi 团队修订协议。本批只适配真实表单选择与保存行为；原子团队归属、revision、回执和闲置门禁由 Kada 原宿主实现，不能声称 donor 已有相同的 Kada 回执合同。

## 原生用户流程

主人另行授权 `sharedTeamProjects` 后，手机“团队设置”读取准确项目目录，再读该项目团队和公开助手版本。助手设置/团队聊天的既有授权不自动取得此权限。目录不含指令、模型、工具、预算、工作历史或凭据。

进入具体团队可读当前名称、原修订、状态和成员版本。新建/编辑只允许同项目 2–8 个不重复助手 ID/版本与名称。已有跨项目团队显示只读说明，不能在手机把另一个项目的成员悄悄移入当前范围。团队派工/历史/文件/流程与工具动作依旧是另外的授权流程。

编辑器冻结原团队 snapshot 与打开时 role 目录。后台读取暂停，保存冲突和返回都保留原 Keychain 草稿；重开先恢复相同草稿，不把当前名单当作其新基准。已选旧助手版本保持显示，必须明确移除并选择目录版本，不自动升级。当前没有原生“重置为最新修订”能力，遇到旧草稿范围冲突需回原电脑处理。

## 原命令与未知结果

`TeamSettingsCommand` 冻结原电脑/account/device/pairing/project/kind/teamId/requestId 和完整原 body，创建/更新静态路径。只接受原 title/members/可选 update revision，不接受 workspace、任意方法、预算、工具或 scope。每个成员只能 `{id,revision}`，同一名称与成员一次保存。

命令在效果前入既有 Keychain draft。稳定原请求缓存按 project/kind/team 加完整字段摘要区分，原字段在中间改成别的意图再回来也继续原未决编号；确认同一结果后仅释放匹配原缓存。同步 busy 受理避免快速双击把不同命令排队。

响应须匹配原 project/kind/raw request/id、原或下一 revision，且即时 ack 的 title/有序成员 ID/版本一致。原 `/receipts` 发同一完整原 body，只接受同一原不可变 operation 的 recorded 结果；当前团队看起来相同不作为证明。确定拒绝仍先查原记录，未记录才恢复编辑；未知保留原命令，可读原回执或明确原样续办，不换 UUID。

“仅结束本机等待”保留 last 原命令、同字段编号缓存和编辑草稿，未取消宿主效果。匹配原成功只清理完全相同 snapshot/fields 的草稿，不删除后来编辑内容。撤权/错误配对/损坏日志阻止新写入，源历史和凭据保持。

## 生命周期与父接线

新增 `NativeTeamSettingsModel(source:pairingId:)`、`NativeTeamSettingsView(model:)`，公开 model.hostId/pairingId/foreground/stop。独立 `PortalClient.fork`，只在前台、没有编辑器/请求时读取；退出取消 work/poll 并关闭自己的 fork，不停止原语音或改投聊天。

父 `KadaApp.swift` 只需在 session.teamSettings 时提供入口，沿原独占管理 flag 暂停主轮询；创建 model，sheet 关闭、host 或 pairing 改变调用 stop。现有 project.yml/KadaKit 目录包含新文件，不需要生成工程或解析依赖。具体片段见 `.harness/native-team-settings-ios-integration.md`。

## 暂缓验证与剩余范围

仅保存 `mobile/ios/DeferredTests/TeamSettingsContractTests.swift` 后置断言源码，覆盖原身份、序列化不含 token、静态路径、准确 ack/receipt、不同配对、重复成员和未知字段拒绝。未挂接、未运行。

不包含原生跨项目团队变更、删除团队、工作流画布编辑或 host-only 权限管理。所有测试/编译/类型/语法/扫描/自动审查/来源完整性/检查、Xcode/XcodeGen/依赖解析、App/设备/模拟器/账号/模型/provider/服务/浏览器、安装/签名/启动/重启/部署均未执行。完整原生系统体验和原 G01–G13 仍未完成。
