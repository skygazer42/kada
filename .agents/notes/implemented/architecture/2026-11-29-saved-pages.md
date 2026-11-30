# Agent Note: 已核验页面保存原版本并显式分享

Status: implemented

## Problem

原 HTML/JSX 预览只保留十分钟内存快照。用户需要重开已交付页面、保留版本，并显式开启或撤回分享。页面代码不能借保存或分享获得模型、文件、网络或应用权限。

## Decision

移植 Rakazo 固定提交 `e64d73292179c16b29e4282b4ce6255e6e05d8be` 的标题规范、UTF-8 源码限制、分享 URL/末尾 token 提取及有界网络窗口计数。原页面、协作、修订与共享服务代码已读取；七份原文件、Git blob、SHA-256 和适配说明保存在 `third_party/Rakazo/SAVED-PAGE-SOURCES.json`，原 Apache-2.0 LICENSE/NOTICE 继续保留。Prisma、用户身份和协作运行时不引入。

`SavedPages` 只接受原项目本机任务的已核验文件，入口携带明确 taskId、artifact index、可选历史 deliveryId 及原 sha256。保存再次核对原 `artifactTarget`、工作区、原字节与 UTF-8，JSX 通过原 compiler 检查。源码最多 256 KiB，目录最多 128 页，每页最多 64 个版本。源码先写新版本文件，原子 index 随后保存当前版本、修订与稳定请求回执；失败不移动当前版本，重放成功回执不依赖后来变化的原文件。归档保留历史，不永久删除用户数据。

Owner `/v1/pages` 和 CLI `pages` 提供 list/save/inspect/source/preview/change/link。默认 private；显式 change visibility=link 才开启持有者链接，另一次 owner link 请求才返回实际 URL，目录和回执不含 token。上游随机 token 哈希的合同沿用；本机 token 从原 daemon 私钥作域分离 HMAC，绑定页面和原分享请求，重放无需额外存储明文能力。保存文件只含哈希；原 daemon key 更换使旧链接失效，重新启用需新分享请求。

`/p/<slug>-<token>` 只读当前已分享版本，不返回项目、任务、owner、内部 ID 或原源码路径。复用原 120 次/分钟地址窗口。撤回、归档、换分享请求或 daemon key 后拒绝新打开；归档恢复不恢复旧链接。分享中保存新核验版本会沿原上游语义更新链接当前内容。

原 `createPagePreviews` 提取内部 issueSource 并增加可选 available 检查；原任务文件预览仍是固定内存快照。保存页和分享页的受控预览在每次 shell/document 请求重查原保存版本/当前分享，不让十分钟旧预览绕过撤回或更新。依旧使用原 sandbox allow-scripts、无网络/主机存储/应用桥的 CSP，页面 controls 只改变页面内存。文件、索引或权限不可读取时明确拒绝，不返回空白成功页。

本篇补充[原页面套件移植](2026-11-29-jsx-page-kit-port.md)的版本与显式链接入口。现有源码检索没有通用可写小应用数据协议；Rakazo 参考的持久对象是页面源码/版本及审阅记录。后续[页面数据与审阅增量](2026-11-30-page-data-review-collaboration.md)补入有界 JSON 数据、原组织授权、版本评论和 owner 草稿发布；本篇只说明先前源码保存与链接边界。

## Alternatives considered

- 整体复制 Prisma 页面与账号服务：可保留上游用户/评论，但会另建数据库和身份；原本机存储与现有 owner 认证能完成本批页面版本链路。
- 保存任意文件或模型直接传源码：入口更短，却不能保持原交付核验范围；只复制带原 digest 的已验收 artifact。
- 在 iframe 开放 localStorage 或网络持久化：可快速保存表单值，但扩大原隔离合同，且不能代替可靠的多用户数据与权限协议；此批不开放。
- 每次读取链接重新生成随机 token：无需重放设计，但未知响应后无法返回同一次分享身份；使用原 daemon key 的域分离 HMAC 并仅存哈希。

## Consequences

本机页面版本、原存储重开和可撤回链接代码入口接通，分享只能在本机服务可达范围使用。后续增量已写入组织/部门页面授权、审阅界面、模型保存入口和小应用有界 JSON 数据，均未验证；互联网托管、实时共同编辑、离线合并和完整产品验收仍未完成。已打开的浏览器内存内容无法从用户电脑回收；撤回针对后续服务请求。

以下编译记录仅属于本篇早期提交，不证明后续增量；当前开发模式禁止测试、编译及检查。早期主程序编译、内嵌页面及待验收测试语法检查曾通过。`test/saved-pages.test.ts` 准备原已核验来源/回执/冲突、源文件变化后重开、CSP、显式分享/撤回及受控预览、daemon key 更换和归档恢复场景；按用户要求留到统一阶段，当前没有执行功能/浏览器/真实账号模型验收。新增的 ENOENT 初始索引、缺失源码拒绝、原始请求重放与分享失效分支均来自该持久化/撤回合同，没有额外重试或静默成功降级。
