# G11 原生助手设置的原操作回执

状态：后端源码已写入，完全未测试、编译或检查；原生 Android/iOS 界面由并行增量接入。没有服务启动、真实账户/模型或运行版本更新。

## 对应真实代码

固定 OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`（Apache-2.0）的 BotSettingsDialog、bot-settings/ModelSection、PermissionsSection、SkillsSection 原始完整代码保留在 `third_party/OpenMausBot/native-assistant-source/`；它们提供真实分区设置、准确 bot 目标/模型/推理、权限边界和 Skills 选择的产品执行参考。

本批补手机原请求回执，是对 Kada 原协议的必要适配：原实现位于 `src/assistants.ts` 的 Assistants.create/update、StoredAssistant.operations、replay 和同一请求指纹。不是声称上游 UI 中有不可变回执代码，更不复制 donor store/dispatch/React/Agent runtime。

来源与差异见 `third_party/OpenMausBot/NATIVE-ASSISTANT-SOURCES.json`。已阅读本机 Pi 1.4.0 持久工具/任务文档，本批不另写任务执行或消息循环，只读原生助手业务操作记录。

## 原手机入口和权限

继续原 `sharedAssistantProjects` 显式设备授权：目录 `GET /remote/api/assistant-projects` 只返回当前原配对的项目，projectId 仍为原 canonical project 路径 SHA-256。state/role/create/update 原路径不变，项目 canonical 解析不创建目录。

新增 `POST /remote/api/assistant-projects/:projectId/receipts`，在同一个 withPairedDevice 与当前项目分享门禁内处理。请求只允许：

```json
{
  "kind":"update",
  "requestId":"original_raw_mobile_request",
  "roleId":"11111111-1111-4111-8111-111111111111",
  "body":{"requestId":"original_raw_mobile_request","revision":4,"description":"Original edit"}
}
```

create 不带 roleId，update 必须带原 roleId；body 是完整原 create/update 字段并带同一 raw requestId。额外 accountId/pairingId/workspace/permission 或任意方法路径拒绝，原字段边界仍由同一 native 解析器约束。受保护值继续只在本机主人入口处理，不能通过回执查询上传秘密。

保存和回执共同使用原 namespace：先 `sha256(JSON.stringify([currentPairingId,canonicalProject,rawRequestId]))`，再由原 settings 层加 phone-。当前 actor 不来自 body，自报另一个设备或旧 pairing 不会读取旧操作。

## 原记录匹配

Assistants.create 的 createInput 保持原规范化/指纹；updateInput 抽出原更新字段规范化与指纹，保存和只读查询共用，不改变历史 JSON/回执格式。对 model/null、Skills 继承/null、browserProfile 清除、thinkingLevel 省略/清除、外观的原语义一致，不把之后的当前助手配置当作原请求。

读取在原助手 SerialQueue 中解析同一本 operations。找到原 request 后按同一 fingerprint 核对，匹配才返回：

```json
{
  "projectId":"64hex",
  "kind":"update",
  "requestId":"original_raw_mobile_request",
  "roleId":"11111111-1111-4111-8111-111111111111",
  "result":{"id":"11111111-1111-4111-8111-111111111111","revision":5,"recorded":true}
}
```

没有原记录时 result 为 null；同一请求号但不同 kind/目标/原修订/规范字段则 409。结果只给原 ID/修订/recorded，不给指令、工具配置、外观、凭据或路径。查询不调用 create/update、不改变元数据、不派发 Agent，也不新增账本、文件或迁移。

原生 update 对无实质变更保留同一 revision，但仍有原 operation；实际变更才加一。手机只接受原 id 与 input revision 或 +1，且当前 raw projectId/kind/requestId 完全匹配；不能靠“现在是下一个版本”推测某次未知保存成功。

后续主人编辑、归档或目录变化不破坏原操作结果；查询不先读取当前 role 正文，所以后来出现受保护文字也不会把原最小回执误转成正文读取。但仍须当前原项目授权和存在的 canonical project，撤销分享/配对后拒绝。旧记录保留，不向重新配对或另一设备转移。

## 原成功响应

create/update 成功仍返回完整原 Assistant，追加 projectId、kind 与 raw requestId。旧调用方忽略新字段即可；浏览器主人保存行为不变。仅字段规范化 helper 抽出共用，不改工具、预算、权限、既有运行 pin 或任何助手历史。

手机写入与完整原 body 回执统一允许 256 KiB JSON，容纳原 64 KiB avatar 与现有有界 instructions/tools；每个实际字段仍由原合同处理，大小提升不是路径、能力或任意 payload 授权。

## 后置场景与剩余范围

仅保存 `test/native-assistant-receipts.test.ts` 源码，涵盖真实 paired route、create/update/no-op 原记录、后续归档、字段错配、原权限/原 pairing/未知记录和无新执行。没有启动其假服务器或执行测试。原 Assistants/共享设置场景保留，未来用户要求验证时再统一进行。

本批只补原生编辑所需 backend 回执；手机原编辑界面、加密待续命令、模型/MCP/宿主设置、完整系统后台和其他原 G01–G13 仍按各自增量推进。测试、编译、类型/语法/扫描/自动审查/来源完整性/其他检查、真实模型/账号/平台/浏览器/设备/服务、安装、重启或部署均未执行，不能声称接口或原生端已可用。


## 同批原生入口

同批 AX 已另接[Android 原生助手设置](2026-11-30-native-assistant-settings-android.md)和[iOS 原生助手设置](2026-11-30-native-assistant-settings-ios.md)，使用本篇原项目授权和实际操作回执。全部代码仍未测试、编译、检查或设备运行；iOS 外观写入、模型/MCP/宿主配置和其他完整范围继续保留。
