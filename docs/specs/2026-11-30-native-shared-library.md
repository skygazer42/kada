# G11 原生模板目录与共享页面

状态：AT 源码已写入，全部未测试、编译或检查；没有更新运行中的 App 或宿主。关联 G09 页面协作与 G13 模板目录，不能据此标记三项整体完成。

## 固定实现参考

| 流程 | 真实代码参考 | Kada 接线 |
| --- | --- | --- |
| 原模板/七类组件/依赖/暂停安装 | OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e` 的 `shared/package-format.ts`、`server/package-import.ts` | 已移植的 `src/ports/openmaus-share/install-selection.ts`、TemplateLibrary、TemplateInstallRequests；两端原生选择表单 |
| 原版本评论/同名段落/处理评论 | Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be` 的 `apps/web/src/components/pages/PageReviewComments.tsx`、`packages/core/src/pages/review.ts`、`apps/api/src/content/page-collaboration.ts` | 原 SavedPages 的 version/section/sectionOccurrence/评论及不可变决定记录；Compose/SwiftUI 原生编辑 |
| 共享页面及页面数据 | 同一 Rakazo 的 `apps/api/src/content/pages.ts`、`shared-pages.ts`、`packages/contracts/src/artifacts/page-collaboration.ts` | 原隔离预览、当前权限门禁、数据 revision/version/generation；不复制 donor DB/服务 |
| 原生入口/私有存储/电脑与传输归属 | Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503` 的原 Android/iOS DeviceIdentity、RelayCrypto、Computer/ChooseComputerView | 已移植的 PortalClient fork、Keystore/Keychain draft、原管理入口 |

三者均为 Apache-2.0，原文件与许可证已保留，完整路径见 `third_party/OpenMausBot/SHARE-SOURCES.json`、`third_party/Rakazo/SAVED-PAGE-SOURCES.json`、`third_party/Codync/MOBILE-SOURCES.json`。本批复用已移植的业务实现，原 React 表单按原协议适配为 Compose/SwiftUI；不声称跨语言 UI 原文复制，也没有执行新的来源完整性检查。

## 手机正常入口

Android/iOS 原电脑工具栏的“管理 → 模板与页面”，按原 session 的 sharedTemplates/templateInstalls/sharedPages 展示实际目录。每个管理页固定原电脑/账户/设备/pairing，使用自己的原 PortalClient fork 和原直连/中继。主聊天的重复轮询暂缓，页面只在前台且无编辑/操作时跟随；离页/电脑或配对变化取消并关闭自己的连接，原语音通话目标不变。

模板：查看原共享包的名称、摘要、版本、许可证、digest 和七类组件；只有当前 files 分享及安装能力允许时可选择 agents/skills/playbooks/rooms/routines/connections/presets。提交 `{requestId,digest,selection}`，依赖由现有 resolveTemplateSelection 展开，主人审批完整原计划。目录分享不等于安装或能力授权，不自动选择模型、授予工具或写凭据；原例行任务暂停、原连接关闭。手机没有 owner approve、升级/回滚/删除模板包或本机安装权限。

安装请求：仅列出原真实 peer 的申请，读取原 resolved selection 和 pending/approved/installed/declined/cancelled 状态；pending 时可按原 revision 请求撤回。批准不等于安装完成。撤回的确认必须匹配原 id、下一修订以及 cancelReceipt 的原取消 requestId/原 revision，不能从其他请求产生的 cancelled 状态推断成功。

页面：只读当前获授权目录和原视图允许的版本。生成原版本的短期隔离预览，明确再次点击打开；用户浏览器必须可直达原 HTTPS origin。两端只接受原 origin、固定 `/remote/page-preview/<32-char capability>`、有效期内且无用户信息/query/fragment 的 URL，不拼接 bearer。SafariServices/系统浏览器打开既有沙箱，手机主界面仍为原生 UI。仅中继可达时，原生目录、评论、数据和获授权源码继续通过原中继，交互预览目前仍需直达地址；不声称已实现透明浏览器中继。

评论当前版本时冻结 currentVersion、段落名称、可选 0–79 的同名段落位置和正文；旧版本可预览，有 canComment 才提交当前版本评论。没有源码授权时仍可填写段落名称，不假造自动定位。只对原接口标记 canResolve 的本人评论提供处理/重新打开；原 revision 和决定冻结，宿主继续权限及版本比较。

页面数据：显示原 value/revision，有 canEditData 才打开 JSON 编辑器。请求保留原 revision/version/generation，JSON 值沿原 256 KiB 边界；冲突不自动覆盖、合并或采用新修订。评论和数据草稿放在原安全存储，重新进入仍读原快照，更新目录不改写草稿。模板草稿仅保存展示字段、digest、组件选择，不保存包 document/源文件或任何宿主凭据。

源码：只有原 files 分享授权时显示“查看原源码”，读取所选原 version；新增 canReadSource 只导出既有权限，没有新增共享权限或任意路径。

## 请求、回执和恢复

两端 SharedLibraryCommand 只允许 template-install/template-cancel/page-comment/page-resolve/page-data 的既有固定路径，持久化原 computer/account/device/pairing/resource/comment、完整 body 和 requestId。写入前只读确认原 session，再将完整命令存入 Keystore/Keychain。每个域只保留一个待确认写入；相同未解决意图复用原 DeviceStore 编号缓存，成功仅释放自己的编号。

损坏日志保留并停止新写入。响应丢失/不匹配保留原命令，用户可读原记录或明确按同一 body 续办；没有自动派工、重编号或换目标。确定拒绝仍先查原记录，只有无记录才按未受理返回。仅结束本机等待保留最后原命令、原宿主历史和未发草稿，不远程取消其他动作。匹配结果只清相同原草稿，不清后来输入。

新增只读协议：POST `/remote/api/shared-pages/:id/receipts`，接受 `{kind,requestId,body,commentId?}`。只用真实 actor，不接收账户/配对字段；当前配对仍须有该页面可读分享，撤销全部页面或配对权限后保持未知。正文只用于比对原请求，不执行写入：

- page-comment 读原 account/request 派生的评论，核对原 version/段落/正文，返回创建 id/revision；
- page-resolve 读原 commentReceipts，核对原 commentId 与同一请求指纹，返回不可变决定；
- page-data 读原 data.receipts，核对原 source version/policy generation/修订/value 的指纹，只返回原保存 revision，不返回数据。

没有增加第二本账、数据库、调度器或 Pi 执行器。最小回执可以确认同一页面账户在已撤销写权限前的原输入，但不给新的内容、权限或写入能力。普通页面写响应只追加 pageId/kind/requestId，模板取消摘要仅追加同一原决定的 cancelReceipt；原客户端可忽略新增字段。

## 保留的范围与验证状态

AT 补原生模板浏览/选择申请/撤回、共享页面版本/受限源码/评论处理/数据保存。模板跨主机发布与外观管理、自由协作和离线合并、自动段落锚点选择、模型/MCP/宿主设置、完整 Ticket/团队定义、原生系统后台以及其余 G01–G13 仍继续保留。

两端 DeferredTests/SharedLibraryContract 仅保存原命令/回执/私有 token 排除/同状态不算取消回执/预览 origin 限制的后置断言源码，没有挂接或执行。测试、编译、语法/类型/扫描/审查/来源完整性、Git 状态或 diff 检查、工程生成/依赖解析、App/浏览器/设备/账号/模型/平台/服务运行、安装/签名/重启/部署均未执行。实际设备、双端协议、异常/撤权/恢复和最终统一验收均待用户允许验证后进行。
