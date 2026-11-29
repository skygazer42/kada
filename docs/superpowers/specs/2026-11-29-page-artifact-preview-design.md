# 原任务交付交互页面并打开隔离预览

用户可让本机任务生成报告、看板、对比页等自包含 HTML，用已有 Pi write/edit 修改后再次提交。完成任务后从原文件列表用 `/preview 编号` 或 `files page 任务ID 编号` 打开有限期本机预览，交互沿页面自身脚本运行。交付/修改继续原文件和验收证据，不新增页面数据库、前端编译器或 Agent 工具。

## 固定执行代码参考

- Rakazo `e64d73292179` 的 [save_page 参数和更新流程](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/builtin-conversation.tool-definition.ts#L211) 支持读/保存/明确修改页面；[页面说明](https://github.com/elie222/rakazo/blob/e64d73292179/packages/page-kit/src/guide.ts#L1) 要求自包含数据和交互。Kada 沿已有 Pi 原生文件读写与编辑，不复制其 JSX/React page-kit。
- [SandboxedHtmlViewer](https://github.com/elie222/rakazo/blob/e64d73292179/apps/web/src/components/messages/SandboxedHtmlViewer.tsx#L10) 将生成内容放入隔离 iframe、限制网络和提交；[PageFrame](https://github.com/elie222/rakazo/blob/e64d73292179/apps/web/src/components/pages/PageFrame.tsx#L12) 把页面交互与宿主动作分开。Kada 本项只开放本页交互，不提供脚本到宿主消息或应用动作桥。
- Pi 1.4.0 的原 write/edit/submit 和 Kada artifactTarget 哈希证据仍是唯一文件及交付来源。

## 生成、修改和验收

新本机任务固定 `pageDelivery: true`，执行提示说明原工具可生成最多 1 MiB 的自包含 .html/.htm。内联 CSS/JavaScript 和 data 图片可用；外部脚本、字体、资源和网络访问不可用，数据应从原授权工具取得并写入页面。网页里的按钮、内容和脚本不获得新任务、文件、凭据或应用权限。

模型用原 native write/edit 更新原文件；原精确编辑规则和失败反馈不改变。每次更新后重新 task_submit/原验收，生成新的文件哈希。旧预览固定旧字节，文件修改后未重新验收不能签发新的预览；相同内容的哈希仍可沿原证据使用。页面存在和宿主检查只证明对应结果，布局及脚本行为仍需实际浏览器验证，不能自动声称页面语义正确。

## 本机预览

Owner 认证 `POST /v1/tasks/<id>/artifacts/<index>/page` 先经过原 artifactTarget，再读取同哈希文件，检查 HTML 扩展名、非空和 1 MiB 上限。链接固定原字节，10 分钟失效，进程重启失效；最多保存 16 份近期快照，不保存令牌到文件或任务。Host 必须匹配实际 daemon 地址。没有新公网分享或远程凭据。

外层只显示原文件名和有限期提示，将内容放在独立文档 iframe。iframe 与文档 CSP 双重 sandbox allow-scripts，不允许同源身份、表单、弹窗、下载、顶层导航或设备权限。文档 default-src none，只允许内联脚本/样式、data 图片/字体及本页媒体；外层 frame-src self 阻止框架导航到第三方。链接仅允许本页锚点；不提供父框架消息桥。文档资源仅接受同源 iframe 请求，不能直接作为顶层页面打开。脚本错误可在浏览器看到，不伪造成功结果。

原文档前固定 guard 将 RTC 构造器设为不可重写的 undefined，防止 WebRTC 网络通道绕过普通资源 CSP；DNS 预取在响应头关闭。嵌套框架和设备/剪贴板策略保留拒绝状态。这些保证以实际浏览器检查为证，不把文件或源码检查当浏览器隔离结果。

终端 `/preview` 请求链接并显示可点击 URL，保持当前任务；原 `/open` 的 HTML 文件仍按原文件夹方式处理。CLI files page 使用相同 Owner API。旧任务显式 owner 请求也可查看已验收 HTML，不自动给旧模型会话增加提示或工具。配对/共享文件下载仍沿原字节附件，不加入可执行预览权限。

## 验收与限制

真实 Pi 原生 write → task_submit → Owner API 预览 → 浏览器按钮/筛选有效；原 edit → 重新验收 → 新预览看到新值、旧预览仍原值。验证未验收/哈希变化、错误类型/体积/空值、未经认证/错误 Host/过期令牌及重启失效。浏览器验证父窗口/本机存储隔离、fetch/图片/表单/弹窗和外部框架导航拒绝，宿主页面保持原 URL。

只跑新增与受影响图表/交付/终端检查，不全量重测。JSX page-kit、在线多人编辑、公开分享、远程可执行预览、持久页面状态和真实模型质量继续保留能力差距。任意页面脚本仍可能使自己的渲染框架无响应，这不是操作系统级资源隔离。
