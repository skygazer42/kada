# Agent Note: 交互页面预览绑定原任务交付字节

Status: implemented

## Problem

原生 Pi 可以写入或修改 HTML，任务也能验收该文件，但本机打开只显示所在文件夹。用户无法在原任务中打开交互报告、看板或对比页；直接把模型 HTML 放到 daemon 同源页面会把应用身份交给生成脚本。

## Decision

页面内容沿原 Pi write/edit 和 task_submit 保存、更新并重新验收，没有新保存工具、源代码数据库或 JSX 编译器。新本机任务固定 pageDelivery 执行提示，已有角色工具范围不变。Owner 显式预览旧任务不需要迁移，但旧模型会话不追补新提示。实际保存文件和交付条件仍由原任务负责。

新 page-preview 服务复用 artifactTarget 与 Workspace.readSnapshot，检查同一已验收哈希、HTML 后缀、非空及 1 MiB 限额。预览保留原字节，16 份近期内存快照、10 分钟期限和重启失效限制状态规模。文件后来修改不能签发新链接，既有链接不跟随可变文件；重新提交验收后可签发新版。图表仍使用原受控绘制路径，[图表预览决定](2026-11-26-chart-preview.md)只部分重叠，保留并互链。

预览外层只显示原文件名与期限。独立文档 iframe 和 HTTP CSP 均设置 sandbox allow-scripts，无 allow-same-origin 或宿主消息桥。外层 frame-src self 限制框架导航，文档 default-src none/显式内联脚本样式与 data 图片字体限制资源；原字节前固定 guard 关闭 RTC 构造器、外部链接及提交。文档只接受同源 iframe Fetch Metadata，Host 与实际 daemon 相符，顶层打开原文档拒绝。Permissions-Policy 关闭设备/剪贴板能力，DNS 预取关闭；这些限制不作为操作系统级资源隔离。

终端 /preview 和 CLI files page 都使用原 owner 认证 API，以原 artifact 编号签发链接并保留当前任务。原 /open 不运行 HTML，仍显示文件夹。配对/共享下载继续原字节和权限，不新增可执行预览。[固定源码参考与契约](../../../../docs/superpowers/specs/2026-11-29-page-artifact-preview-design.md)

## Alternatives considered

复制 Rakazo JSX/React page-kit 可直接复用组件和独立页面 ID，却会新增前端编译/运行依赖、另一份页面数据与修改机制。当前原生 Pi write/edit 已能生成交互文档，缺口是交付后打开；先补原文件链路并明确 JSX/公开分享差距。

直接用系统浏览器打开 file:// HTML 最省宿主代码，也允许文件带着本机浏览器身份访问网络和存储。生成 HTML 直接放到 daemon 同源路由同样无法区分 owner 与页面脚本。两层 CSP/sandbox 隔离保留本页交互，原文档和 owner API 分开。

通用化图表与页面预览能合并令牌创建，但两者执行权限不同：图表只运行宿主可信代码，页面需要 opaque origin 和额外框架限制。复用原交付字节验证即可，不为两处薄服务创建通用预览框架。

## Consequences

本机用户可从原任务打开交互页面，并在修改/重新验收后查看新版；原链接保留原版。预览没有持久页面状态、公共分享、应用桥或第三方资源加载，依赖 CDN 的页面需要在生成时改为自包含内容。

内存链接可被持有者在本机期限内使用，最多 16 份，重启后须重新签发。任意脚本仍可能使自己的渲染框架无响应，浏览器行为/布局不由文件验收自动证明；页面语义和真实模型质量仍要独立验收。JSX 套件、多用户编辑、远程可执行预览和公开分享继续保留差距。

## Testing

两项核心通过原 Pi write/edit/submit、真实 owner HTTP 和 ChatSession 验证原文件更新/重新验收、旧快照、哈希变化拒绝、错误类型/大小/空内容、缺认证/错误 Host/文档顶层拒绝、期限、缓存和重启失效。相关图表/产物/终端共 21 项通过，无跳过；追加 DNS 预取头后核心两项及构建再次通过。

实际 Chromium 计数按钮有效，父页面、存储、外部 fetch/图片、owner 请求、弹窗、顶层导航、链接/表单和外部框架导航检查均未向合成接收器发出请求。RTC 为 undefined，嵌套框架不能获得该能力；390px 外层无横向溢出，桌面/窄屏截图已检查。原 CLI files page 返回同一路径链接。临时服务通过自己的关闭入口停止，未碰真实用户 daemon。[实际证据及局限](../../../../docs/experiments/2026-11-29-page-artifact-preview.json)

独立复核任务两次未送达，代理未检查文件或给出结论；本轮只有作者源码复核及行为证据。结构化 autoreview 因缺少 TruffleHog 未调用引擎。没有全量、真实模型或外部账号验收。
