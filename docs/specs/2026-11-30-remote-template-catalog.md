# G03/G13 跨电脑模板目录和显式导入

状态：源码已写入，尚未运行测试、编译、检查、浏览器、真实电脑或平台验收。导入只保存到本机原模板目录；实际安装继续使用原逐组件选择、权限和版本操作。

## 真实实现来源

固定 OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`，Apache-2.0。原 LICENSE、NOTICE 保留；完整原文件和适配映射见 `third_party/OpenMausBot/REMOTE-CATALOG-SOURCES.json`、`remote-catalog-source/`。

| 能力 | 原执行代码 | 本机适配 |
| --- | --- | --- |
| 有界目录、来源和精确发布 | `server/org-library.ts` 的 parseOrgLibraryCatalog、visibleEntry、releaseDocument、preview | 只从已配置并绑定原助手的电脑读取原共享模板，固定配对、实际身份和所选摘要 |
| 精确文档及文件合同 | `shared/package-format.ts` 的 parsePackageDocument；`shared/share-folder.ts` 的 readShareFolder/writeShareFolder | 继续使用同一个已移植格式，将远端授权文档恢复为规范目录，再按现有目录摘要受理 |
| 本机目录替换和保留旧目录 | `server/team-templates.ts` 的 createTeamTemplates/add | 原 TemplateLibrary 新增文档预览/导入，复用同一队列、add、摘要 CAS 和旧目录保留 |
| 效果前保存原意图、找回原结果 | `server/org-library.ts` 的 adding/add/resolveInterruptedAdds；`server/package-import.ts` 的原安装归属 | 只为本机导入保存必要业务意图和原文档，原请求重放返回同一回执；不复制 donor Store 或导入执行器 |

这是上述真实目录/发布/导入代码在 Kada 原有跨电脑协议上的适配。没有复制 donor 的组织后台协议、自动 required 安装或其 Store；新网络和凭据边界使用现有 NativeComputerLinks、RemoteDevices、原 HTTPS/direct/relay 路由与组织门禁。

## 用户流程

主人从原模板管理页面选择已配置电脑，查看其当前授权目录，再选择来源版本和本机目标 slug。替换已有模板必须明确选择当前本机版本摘要。预览同时展示来源电脑、原发布摘要、本机旧版本和组件清单，确认后才导入。

目录只有元数据权限的项目仍可查看，但没有当前文件分享的项目不能导入。页面不会根据名称、旧头像、历史目录或后来变更的配对推断文件权限。导入不安装助手、不启用 Skills/连接、不启动日程、不授予工具/组织权限，也不向另一电脑发起工作。

## 接口合同

原 owner daemon 接口：

- `GET /v1/template-sources`
- `GET /v1/template-sources/:computerId/catalog`
- `POST /v1/template-imports/preview`：`{workspace,...source}`
- `POST /v1/template-imports`：`{workspace,...source,requestId}`
- `GET /v1/template-imports/:requestId?workspace=...`

`source` 为 `{computerId,bindingHash,selectionHash,slug,digest,targetSlug,expectedDigest?}`。摘要和电脑编号为原 64 位十六进制；slug 继续原模板规则。`expectedDigest` 仅表示用户实际审阅过的本机目标版本。

原 owner 浏览器通过项目票据使用 `/template-installs/remote-catalogs/:computerId`、`/remote-imports/preview`、`/remote-imports` 和 `/remote-imports/:requestId`；项目取自原会话，不接受网络请求自填项目。所有这些路径均挂在 `/template-installs` 下。

CLI 沿用原 daemon：`templates sources`、`source-catalog COMPUTER_ID`、`import-preview PLAN.json`、`import-source PLAN.json`、`import-receipt REQUEST_ID`。PLAN 为原 source 字段，提交时还需稳定 requestId；workspace 沿用原命令参数。

远端 `GET /remote/api/shared-templates/:slug?digest=...` 使用原配对/组织/文件权限；所选摘要变化则拒绝，不顺着 slug 导入新发布。

## 来源、权限和原请求

电脑必须已有显式 assistant 绑定和凭据引用，当前 session 的 assistantChatTaskId 必须仍是该原任务，且服务明确支持共享模板。选择指纹包含原 binding、凭据摘要、native identity/pairing 和实际 session 的 account/device/pairing；原凭据值不保存到导入记录。

已登记的 native 路由若禁用、退休、待恢复或缺 key，立即拒绝；不借机绕过为另一身份直连。来源读取前后重新确认原配对选择。session 响应限制 128 KiB，模板/目录响应限制 6 MiB，目录最多 500 条；所有文件仍通过原 package 格式和大小限制。

效果前把原输入指纹、源身份、文档及原项目保存到 `<dataDir>/template-library/remote-imports/<sha256([workspace,requestId])>.json`，状态只有 prepared/complete。相同请求改字段拒绝；完成回放只返回原摘要回执，不重新联网或安装。prepared 续办要求恢复同一原来源，使用原文档和原本机摘要继续。若本机目录已成功写入原摘要而回执写入中断，可只完成同一原记录。

页面先把公开的原意图/输入保存到当前 sessionStorage，再发一次导入；未知结果保留同一 requestId/body，提供读原回执和原样续办。结束本机等待不声称远端取消、不撤销已经完成的本机目录保存。没有静默自动同步、自动安装或新后台轮询。

## 后置验收与剩余范围

`test/remote-template-catalog.test.ts` 只保存后置场景源码：精确目录/发布导入、原回执重放、相同请求字段冲突及文件授权撤回。尚未执行。

公开市场、自动跨电脑发布/同步、企业 IdP、跨组织/宿主归属迁移、原生手机跨电脑目录和完整 G01–G13 仍需继续；不能把本批源码写入等同于功能已经可用。所有真实配对/路由/恢复/权限/多端效果和统一验收均未执行。
