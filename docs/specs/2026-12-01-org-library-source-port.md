# G13：保留源码中的目录条目读取补齐

状态：本批只写入实现和来源说明。未运行测试、编译、语法/类型/静态检查、自动审查、来源完整性检查或真实服务调用；不能据此声称 G13 已可用或验收完成。

固定来源为 OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`，Apache-2.0，Copyright 2026 Milind Soni and OpenMausBot contributors。原许可证和署名保留在 `third_party/OpenMausBot/LICENSE` 与 `NOTICE`；逐项映射见 `third_party/OpenMausBot/ORG-LIBRARY-COMPLETION-SOURCES.json`。

## 本批移植

原 `server/org-library.ts` 的 `parseOrgLibraryCatalog` 先读取有界外层，再逐条调用 schema；损坏条目不会使其余有效目录消失，同一 packageId 只保留首条有效记录。此前 Kada 对整个远端数组一次性校验，任一条目损坏都会拒绝整个目录，也未合并重复身份。

本批把该实际执行算法移入现有 `RemoteTemplateCatalog.catalog`：沿用原 `/remote/api/shared-templates` 数组、条目 schema、500 条与 6 MiB 上限，以当前所选电脑内唯一的 slug 对应 donor 的 packageId。损坏条目跳过，同一 slug 只保留首条有效记录；超出外层条数或响应字节限制仍拒绝。保留 metadata-only 条目，不从目录存在推断文件授权。

入口仍为现有 `/v1/template-sources/:computerId/catalog`、`templates source-catalog` 和模板管理页的目录读取，没有新增入口。后续文档预览与导入继续严格核对当前文件分享、来源配对、选择摘要、发布摘要及本机目标摘要；目录逐条容错不改变导入授权，也不写入安装、版本、配置、凭据或旧回执。

## 已有原路径与边界

| 保留的实际源码 | 当前路径及本批边界 |
| --- | --- |
| `remote-catalog-source/server/org-library.ts`：`parseOrgLibraryCatalog` | 本批移植逐条解析和首条有效身份去重，消费于原 `RemoteTemplateCatalog.catalog`。未复制其组织 envelope，避免接入不存在的管理端。 |
| 同文件：`visibleEntry`、`releaseDocument`、`preview`、`add` | 现有 `RemoteTemplateCatalog.document/preview/import` 与 `TemplateLibrary.previewDocument/importDocument` 已承担精确文档、摘要及原请求导入；本批不再建设另一套导入流程。 |
| `share-source/server/org-library-releases.ts`：`takesRelease`、`InstallUpdate`、`applyUpdates` | 原 `src/ports/openmaus-share/release-merge.ts` 和 `src/template-versions.ts` 已承接 r/w 合并及显式版本操作；继续使用现有路径，不增加自动升级循环。 |
| 同文件：`handleWithdrawn`、`switchOff` | donor 依赖有权组织目录的 `withdrawnReleases`、发布者和原安装归属。Kada 当前共享模板协议不提供这些声明；缺少发布者撤回数据时，不把普通文件分享撤回解释为跨电脑停用已安装组件。 |
| `org-library.ts`：`applyRelay`、`reconcile`、`report` | 依赖组织后台 relayed catalog、blob 布局和 managed-library-state 回传。当前原电脑共享目录不具备这份协议；本批不另造管理端、publisher 服务、轮询或执行运行时。 |

公开市场发布、企业 IdP 和跨宿主组织归属迁移没有这批保留文件可直接移植的服务端执行实现，不列作本批新增功能。`mode=required/available/off`、`offAction` 和撤回发布也不根据同名 metadata 或本机权限猜测映射。

本批未创建测试源码，未提交、推送、启动/重启服务或整合运行版本；当前变更只有源码写入，真实电脑、账号、模型与统一流程验收仍未进行。
