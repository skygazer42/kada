# G11/G13 原生模板外观展示

状态：二阶段源码已写入；全部未测试、编译、检查、生成工程或运行 App。此前模板安装/版本/主人外观能力见 [模板头像与外观](2026-11-30-template-appearance.md)，本批只接现有手机分享合同的原生展示。

## 真实来源与必要适配

固定 OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e` 的 `shared/package-format.ts` 原 appearanceSchema/avatarSchema/pictureMatchesMime 色名、crop、严格 base64、实际 raster MIME 与 64 KiB 边界，以及原 `package-import.ts` 的头像映射。原 Apache-2.0 源码与许可沿 `third_party/OpenMausBot/APPEARANCE-SOURCES.json` 保留。本批不复制 donor 的 React/吉祥物运行时，使用项目已有 Compose/SwiftUI 和系统图片解码设施。

直接使用当前 TemplateLibrary 和原 `/remote/api/shared-templates` 合同：agents/presets 元数据只有 color/hasAvatar/crop；只有该原配对的文件分享开启时，detail 才返回 canRequestInstall=true 和完整 document。canRequestInstall 在该现有路由中对应当前 files 分享，不是本批新增的权限。

## 正常原生流程

两端“管理 → 模板与页面”的原模板目录增加来源色名摘要。打开模板，agents/presets 每个原 key 的行显示当前来源颜色、头像裁剪和可见性状态：

- 只有元数据时，保留色名、裁剪，显示“头像未共享”或“打开获授权详情查看头像”；不根据 hasAvatar 造图或发图片请求。
- 当前 detail 同时有 canRequestInstall=true 和原 document，才按同类原 key 唯一匹配 agent 或 preset.bot 的 appearance，读取随该响应返回的原头像 bytes。
- 无字节或无当前分享授权时不解码，即使响应中意外混入 document 也不能绕过当前 flag。
- 原 byte/MIME/crop 校验失败、系统不支持格式或无法安全解码时显示“原头像无法显示”，不伪造头像或换外部 URL。

头像用 Compose Image / SwiftUI Image 原生展示，circle/rounded/square 分别裁剪；形象说明只有在实际源文档中可读时显示原有限文本。仅色名枚举进入固定本地色板，不将不可信 CSS/任意颜色指令引入界面。

## 字节和原生命周期

base64 字符集和长度先界定，解码后最多 64 KiB，真实 PNG/JPEG/WebP magic 与原 crop 逐项确认。图片解码前读取尺寸，拒绝超过单边 16384 或 6400 万像素的压缩图片，并按最多 256 像素缩略图解码，避免有界压缩文件占用无限解码内存。字节格式合法而系统解码失败仍明确报不可显示；没有转码或额外依赖。

不添加 URL 图片加载、bearer query/header 转发、服务器、WebView、全局头像存储、文件权限、HTTP 请求或新 Agent。图像仅存当前原生 detail/渲染内存，不加入原安装 command 或加密编辑草稿。原共享授权失效时仍由当前 NativeSharedLibrary 的原 401/403/404 清理原视图；主机/配对/页面退出继续关闭自己原 fork，来源选择、未发输入与原请求回执逻辑不变。

安装请求仍只提交原七类组件选择；手机查看来源外观不等于给主人自动选择安装 appearance，也不修改头像/助手/权限或进行版本操作。主人继续在原安装计划中明确选择来源外观。

## 当前文件与后置验收

Android/iOS 各新增 NativeTemplateAppearance helper，各在现有 NativeSharedLibrary 的目录和原组件行调用。不改 backend、root activity/App、command journal 或配对/轮询/草稿。现有 folder glob 接新 Swift 源码，不生成工程；Android 复用已有 platform 图像/Compose，无新依赖。

两端专属 DeferredTests 仅保存授权 flag 对 source bytes 的门禁、实际图片展示、无效 MIME/超界编码拒绝和精确 key 的后置场景源码；未挂接未执行。Android 场景需原生测试运行环境，iOS 场景需应用 target 的 testable import，留待最终验收配置。

测试、编译、类型/语法/扫描/审查/验证、源码完整性、工程生成/依赖解析、App/模拟器/设备/权限/模型/账号/平台/服务、安装/签名/重启/部署均未执行。手机端外观编辑、完整 mascot、独立团队整体外观和 G11/G13/其他原 G01–G13 的统一验收继续保留。
