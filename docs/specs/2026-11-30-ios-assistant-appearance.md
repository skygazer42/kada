# G11 iOS 原生助手外观编辑

状态：源码写入，尚未测试、编译、检查、生成工程或运行设备。沿原已授权项目助手设置保存，不增加权限、图片服务或运行时。

固定 OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`（Apache-2.0）原 `shared/package-format.ts` 的 appearanceSchema/avatarSchema/pictureMatchesMime，及 `server/package-import.ts` 的原 appearance/avatar/crop 语义。真实原文件、许可和适配映射沿 `third_party/OpenMausBot/APPEARANCE-SOURCES.json` 与 `NATIVE-ASSISTANT-IOS-SOURCES.json`。原生表单继续既有 SwiftUI、PortalClient 和 Keychain，不复制 React/store/images DB。

原“管理 → 助手设置 → 编辑”增加颜色、形象说明、系统文件选择本地头像、裁剪、移除头像和恢复默认。选择文件只读取最多 65537 字节，拒绝超过 64 KiB、错误图片头或不支持格式；不自动压缩、转码、联网取图。PNG/JPEG/WebP 识别与原 12 色、circle/rounded/square 合同一致，原展示继续现有有界 ImageIO 缩略图解码。文件选择时固定原 draft id，回调不能把图片写到后来选择的另一助手。

同一个原表单提交全部改动，图片本身没有独立上传操作。原 appearance 对象随原 Keychain 草稿和精确 AssistantSettingsCommand 保存；未改不提交，null 清除整个外观，移除 avatar 保留其他原字段。旧草稿未携带 appearance 时保持原值，不能从缺字段推断清除。

KadaKit AssistantAppearance 只承担相同原颜色、文本、真实 raster MIME/base64/64 KiB/crop 边界，宿主原 Assistants parser 继续权威。命令 payload 有界 256 KiB 与既有远端 settings body 合同一致；不接受 URL、路径、HTML、额外字段或隐式权限。含 avatar 的原 body、requestId、project/role/revision 和配对身份在效果前入同一原日志；未知结果仍读同一原 operations 或明确原样续办。

仅新增 `DeferredTests/AssistantAppearanceContractTests.swift` 的 MIME/大小/清除/非法字段场景源码，未挂接未运行。真实文件提供者、UI/裁剪、完整图片解码、Keychain 容量、网络 body、撤权/恢复/多端/设备和其他 G01–G13 统一验收仍未验证；本批不声明完整 G11 已完成。
