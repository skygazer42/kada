# G13 模板头像与外观

状态：源码已写入，未测试、编译、检查或启动页面。当前运行服务、手机应用和桌面 App 未更新；完整 G01–G13 仍待继续。

## 真实代码实现参考

固定 OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`，Apache-2.0。原文件与路径见 `third_party/OpenMausBot/APPEARANCE-SOURCES.json`，完整副本在 `appearance-source/`，原 LICENSE/NOTICE 保留。

| 能力 | 原执行代码 | 本机适配 |
| --- | --- | --- |
| 来源外观/头像约束 | `shared/package-format.ts` 的 appearanceSchema/avatarSchema/pictureMatchesMime、原色名和裁剪枚举 | 原已移植 schema 导出，`assistant-appearance.ts` 在原助手持久化/API 边界复用；不另建图像服务 |
| 安装头像和色彩 | `server/package-import.ts` 的 memberFromAgent、decodeBase64/images.save、avatarCrop，以及 look 基线 | 模板主人明确选择 `appearance:"source"`，将原色彩、形象说明、头像和裁剪写入同一个原生助手配置和 baseline |
| 外观所有权指纹 | `server/package-parts.ts` 的 releaseLook/pair/partHash，头像按实际解码字节摘要而不是 URL 标识 | `assistantAppearanceValue` 复用原 releaseLook，颜色/形象说明/头像字节摘要/裁剪作为一个外观部件 |
| 版本采用与本地修改保留 | `server/org-library-releases.ts` 的 takesRelease 与逐部件 release/written 所有权；当前 Kada TemplateVersions 的预览/显式 force/CAS/回滚 | 将原规则应用到 native appearance 字段，采用/回滚仍是既有版本操作的一步，原助手修订与回执不变 |
| 展示与主人编辑 | 原 package look/avatar/crop 值，当前 Kada 项目助手及模板管理表单 | 既有 owner/paired 设置页本地选图、调色、裁剪、清除和实际前后预览；仍走原设置 API |

原固定 `org-library-releases.ts` 的 AGENT_UPDATED 没有自动更新 look。本批是采用其真实部件所有权算法和既有 Kada 原生版本操作来实现明确的外观更新，不声称直接复制了 donor 的自动头像升级器，也不复制 donor Store/images DB、React runtime 或吉祥物渲染器。

## 原生数据与配置合同

`Assistant` 增加可选 `appearance`：原 color 枚举、可选 mascotExpression/mascotBody 和可选 `avatar:{mime,data,crop}`。省略表示不改已有字段，null 清除外观，提供对象则替换整个外观字段；其他模型、工具、预算、记忆和历史保持原更新协议。

色名为原 green/blue/red/orange/purple/cyan/pink/yellow/teal/coral/silver/chrome；形象表情说明最多 80 字符、身体说明最多 40 字符，作为展示文字保存，不声称有动态吉祥物渲染。头像只接受真实 PNG/JPEG/WebP 头、严格原 base64 合同、解码后最多 64 KiB，裁剪限 circle/rounded/square。SVG、HTML、外部 URL、任意路径和新增字段不进入配置。

头像以原验证过的有界 bytes 形式随现有助手 JSON/回执保存，页面只产生受限 `data:image/...;base64,...` URL，不向外部取图，也不把模型或平台凭据带给图片地址。模板目录只增加色名、是否有头像和裁剪信息；原头像字节仍仅在已有完整文档分享或原助手设置权限范围中返回。

项目助手页“助手外观”可选择本地图片、色名、裁剪及形象文字，移除头像或恢复默认，再由原“保存助手”按当前 revision/原 requestId 提交。网络失败原输入和原 pending identity 保留；重放仍返回原操作回执，不因此修改另一助手或当前会话。页面 CSP 仅增加 data 图片，不开启外链图像或脚本来源。

## 模板安装和升级

每个选中 agent/preset 的 owner 安装计划可包含 `appearance:"source"`；表单先展示原外观，只有明确勾选才填此项。缺省旧计划不自动采用外观，旧安装的指纹和重放语义不变。原 tools/模型/连接和预算完全沿原选择，外观字段无执行授权效果。

安装实际创建助手时把来源 appearance 一并传给原 `Assistants.create`。原预览可看到完整外观，原安装回执 baseline 保存实际已写入的 appearance；`notInstalled.appearances` 扣除本次确实选择的外观数。预设与普通 agent 使用同一流程，不另建外观目录或数据库。

版本预览新增 `agent:<source-key>:appearance` / `preset:<source-key>:appearance` 管理部件和 force 选项。只有原已选外观、publisher 确实改变该部件且主人没有后来改动时，沿原 takesRelease 采用新值；本地主人换图、换色或清除，都会使 written 指纹不同，默认保留并列明。

旧安装 baseline 或版本 stamp 没有 appearance 的，视为未明确管理该部件，不从当前相似色彩推断拥有权。主人可在原版本预览勾选“明确采用来源值”，重新预览并按精确 previewDigest/revision 采用。已有 pending/unknown 操作仍按原内容继续，不静默给旧批准计划加头像。

头像的 release/written 对比复用 releaseLook 的实际解码摘要、裁剪、色彩和原形象说明，不依赖编码字符串的排列或外部 URL。修改后助手照常增加原修订；原团队/例行任务是否更新成员引用，继续已有明确的目标刷新和工作流迁移规则，不因外观擅自重写正在执行的任务 pin。

回滚只恢复原版本操作实际修改的 appearance，且当前外观仍等于该次 written 值时才恢复；后来手工改变的外观会保留。主人可明确 force 此单一部件，再使用原操作回执和 CAS 恢复操作前外观；原无外观则恢复 null/default，不删除助手、头像历史或其他原任务资料。

## 边界和后置验收

本批补充助手/预设的模板外观安装、原生 metadata、主人编辑、模板预览、版本采用/回滚与只读目录标识。native room 协议没有独立团队整体头像/颜色，不添加与 donor 不同的团队外观体系；团队成员仍是同一个原助手，其个人外观可在原项目设置中查看。原生 Android/iOS 专用外观编辑、动态 mascot 渲染、跨主机模板目录和其余 G13 范围继续保留。

仅保存 `test/template-appearance.test.ts` 后置场景源码：显式安装、来源外观升级、本地定制保留/force rollback、未选择不安装、伪装头像拒绝。没有运行。测试、编译、类型/语法/扫描/审查/验证命令、来源完整性检查、浏览器/App/设备/模型/平台/账号/服务、依赖安装、重启或部署均未执行，不能据此声明功能可用或已验收。
