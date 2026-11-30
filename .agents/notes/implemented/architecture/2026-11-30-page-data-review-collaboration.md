# Agent Note: 保存页面的数据、组织审阅与修订沿原协议接入

Status: implemented

## Problem

G09 的组件和源码版本存储还不能保存表单/清单数据，也没有正常页面管理、组织审阅和原助手修订入口。本批按照用户先移植后验证的模式补实现，不运行任何测试、编译或检查。

## Decision

移植 Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be` 的页面评论字段、原稳定 submission 身份、当前版本门槛、每小时评论上限、owner/原作者解决意见，以及修订草稿由 owner 发布的合同。新增参考原文与完整 Git-tree 标识保存在 `third_party/Rakazo/SAVED-PAGE-SOURCES.json`；原 LICENSE/NOTICE 保留。没有复制 Prisma、来源项目身份或任务运行时。

`SavedPages` 在原索引增加可选数据、当前数据策略 generation、评论和修订回执。数据只在 owner 明确开启时提供，严格 JSON 最多 256 KiB，每次写入绑定读取到的数据 revision、源码版本、策略 generation 和稳定请求身份；保存不覆盖并发修改。源码新版仍经原 artifactTarget 与摘要保存。历史索引缺少新字段时不删除历史，原私有/持有者链接保持原入口。

上游 page-kit 本身没有通用可写 app 数据 API，因此这部分不是原样搬服务。这里按已有隔离 iframe/postMessage 及原子版本保存机制增加窄适配：`globalThis.kadaPageData.read/write/subscribe` 只能访问当前已保存页面的有界数据。host 与子 iframe 双方绑定 window source、随机 bridge、请求身份；iframe 无网络、文件、模型、应用或凭据接口。后续数据请求复查当前策略、版本和原配对；持有者链接须 owner 另开 publicRead 且永远不可写。普通 artifact 预览没有数据桥。

`shared-pages` 接到既有 Organizations、RemoteDevices；组织/部门/账户按原优先级、同级 deny 和 owner 授予上限决定访问。participant 才可评论，edits 才能在 owner 允许时写数据，files 单独控制源码导出。people 共享启用时固定源码下界，每条组织允许 grant 记录第一次共享版本；新授权不读更早的评论/源码，撤销后重授不复用旧 grant。每次预览、评论、数据请求沿当前设备和组织门禁，不将 bearer 预览当永久授权。

owner 页面 `/saved-pages` 使用原一次性本机 browser session；同一页面 UI 的 paired 模式从 `/remote/pages` 使用原门户配对。工作台增加页面与小应用入口，CLI pages 增加 browser/comments/data/revisions。owner 界面保存原交付、设置数据与共享、登记组织资源上限、选受众授予/撤回、读取/修改数据、发布版本评论与解决。新本机聊天固定 chatPages 才安装 list/read/save/comment/data 工具；旧快照不自动扩大，工具来源必须是原用户输入，自动报告/远端评论不授权修改。

owner 选择当前未解决评论并给出预算，修订记录固定原源码摘要、评论和任务身份，在原工作区保存只写一次的输入副本，再创建原 Pi prepare 任务。开始执行仍需原 owner 确认，原工具/模型/权限与预算不另建。原交付中的准确 draft 文件才成为 ready；owner 显式发布带当前页面 revision 和草稿 sha256，原 save 回执接新版本，随后结算为 published 并解决原意见。发布意图先保存，响应丢失重用原请求，页面或评论变化取消未发布候选；已有任务与历史文件不破坏性回滚。

本篇部分接管[旧保存页面范围](2026-11-29-saved-pages.md)的可写数据/组织审阅缺口，原 artifact 核验、保存版本、分享撤回与 iframe 隔离仍成立。

## Alternatives considered

- 整体移植 Rakazo Prisma/Realtime/Job 平台：可以保留其完整后台，但重复现有 Pi、身份与存储；本批只移植纯字段和真实审阅/草稿发布逻辑，在原服务边界适配。
- iframe 开放网络或 localStorage：数据入口更短，但无法实现原项目授权、版本与跨成员一致性；只开放当前页面的数据读写桥。
- 评论自动唤醒助手并发布：少一次 owner 操作，却把外部审阅文字升级成执行和发布权限；这里只允许 owner 明确选定原评论、预算和原任务确认，再显式发布草稿。

- 新增实时 fanout 或另一消息服务：推送延迟更小，但重复本机存储与原授权边界；共享数据跟随复用现有页面读接口和修订，保留来源项目的变更后重读、拒绝退出及取消语义，不建新的后端通信设施。

## Consequences

本批是代码接线，没有测试、编译、类型/语法/源码完整性或审查结论；没有启动模型、浏览器、服务器、真实账户或平台服务。提交跳过 hooks/CI，运行服务器和主目录未更新。

G09 的页面有界数据、组织审阅、owner 修订草稿和正常工作台/门户/聊天入口已写入。仍缺独立生产数据模型、实时共同编辑/离线合并、逐成员独立历史授权完整产品、原生成员页面 UI 和真实使用/恢复验收，不能据此标记整项完成。已加载到浏览器的内容仍不能远程收回，撤权阻止后续服务请求。


## 2026-11-30 自动跟随共享数据追加

固定 Rakazo 的 follow-stream/board-live/PageReviewHost 变更后重读、拒绝退出与取消生命周期适配到原 page-data 读取。subscribe 的所有 iframe 订阅者共用一条修订读取循环，读取失败退避，明确访问/版本/策略拒绝即停，最后订阅解除/页面退出不再读；写入不重放，原 window/bridge/source/generation/原配对 gate 不变。模型按需指南给出真实 API，不更改上游原组件或伪称 useSource 支持自动来源刷新。

原 owner 和 paired 数据编辑器从明确读取后跟随原数据。草稿、待确认写入或正在操作时不自动采用外部高修订，保留观察到的新快照和冲突提示；原写入基线不变，只有明确重读才重置草稿。无本地改动时采用新值；拒绝停止、切页清理和迟到结果边界共用同一小 port。完整规格见[共享数据自动同步](../../../../docs/specs/2026-11-30-page-data-live.md)。

本批只写源实现、原出处与后置验收源码。没有测试、编译、语法/类型/扫描/审查/来源完整性检查、浏览器/多端/模型/服务执行、重启或部署。按键级共编、离线合并、实时评论/源码与原生界面仍保留，不将自动重读等同于完整 G09。
