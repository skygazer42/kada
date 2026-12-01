# Agent Note: 原生模板与页面继续使用原受理和原回执

Status: implemented

## Problem

原生手机缺少模板目录和共享页面工作流；从当前 installed/cancelled/数据修订推测一次断线请求成功，会把其他操作当作自己的回执。全包快照也不应作为手机编辑草稿保存。

## Decision

将固定 OpenMaus 包选择/依赖映射及 Rakazo PageReviewComments/版本/协作协议适配至 Compose/SwiftUI，继续既有 TemplateInstallRequests、SavedPages、PortalClient 和安全 draft。完整命令在效果前保存原身份/资源/body/request，未知只读或明确续办原命令；只处理当前原选择，关闭取消自己的 fork，不改原 Pi 或通话。

页面最小回执从同一本原 comments/commentReceipts/data.receipts 比对请求取得，不加新的记录文件或执行入口；仍须当前页面可读分享。模板撤回摘要直接带原 decision 的 requestId/输入 revision，不从后来 cancelled 状态虚构确认。草稿只存编辑所需元数据/用户输入，保留原版本和冲突，不保存完整模板源文档或自动迁移输入。

## Alternatives considered

- 直接将整个模板/共享站点包成手机 WebView：接线少，但没有补原生目录、编辑与安全待续；保留原生界面，仅交互产物用原隔离浏览器。
- 自动重发或换编号：可能重复原申请/评论，采用原命令和原记录。
- 根据当前状态结算：不能证明原操作，继续原不可变回执。
- 新建手机数据库/页面执行器/浏览器代理：重复现有实现，且扩大运行和权限面；当前原生直连/中继复用，交互预览明确需要原 HTTPS 直达。

## Consequences

详见[原生模板与页面规格](../../../../docs/specs/2026-11-30-native-shared-library.md)。保留三份原 Apache-2.0 源码清单和许可，新增代码是必要原生协议适配；不宣称 donor UI 跨语言原文移植、整项能力完成或真实可用。

全部未测试、编译、检查、来源核验、App/设备/浏览器/账号/模型/服务运行、安装/重启/部署；仅留后置断言源码。模型/MCP/宿主设置、完整原生后台、其他原 G01–G13 与统一验收继续保留。
