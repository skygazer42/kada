# App内流程画布编辑与原保存

Status: implemented-source-only

## Problem

原Android／iOS可管理团队和工作项，流程画布只在主人网页。直接重写Compose与SwiftUI两份画布会重复已有Suparagent移植代码和节点协议。必要产品流程是从App选择原团队，编辑图并保存同一Pi流程。

## Decision

两端内嵌同一份 `workflowEditorMarkup/Script/Style`，经 `native-workflow-editor-page.ts` 提供有限的原生传输。底层仍为已保留Suparagent `f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc` 的画布／节点／连接代码和原Kada/Pi定义，不启动React、Python或第二个引擎。出处与Apache-2.0归属见 `third_party/Suparagent/NATIVE-WORKFLOW-EDITOR-SOURCES.json`。

主人通过 `remote share-workflow-editor <account-id> <device-id> <json-file>` 分享准确roomId／workspace／revision；已有grant变更或撤回时带原grantId，`workflow-editor-grants`可读取，`unshare-workflow-editor`撤回。此范围只编辑保存，不授予执行或外部动作审批。默认无授权；团队变版需要重新授权。组织绑定团队另需当前原participant权限。

App入口为“团队与工作项 → 流程画布”。沿原PortalClient直连／加密中继读取目录，再选择原团队。共享SVG提供原拖拽／缩放／端口接线、节点与模型字段、注释／形状／绘制和复制。保存继续原workflow修订、团队修订、字段／模型验证及Pi TeamWorkflows.receipts。

Android原生WebView只加载固定合成地址，iOS WKWebView只加载固定自定义scheme。页面不含配对凭据、provider key或本地目录读取工具，不开放外网、任意路径／HTTP、弹窗或浏览器存储；CSP和随机secret桥限定到原页。原生层仅传state/models/media/definition/save/receipt，不把编辑器变成通用电脑工具。含受保护值的原定义在host编辑，避免把脱敏副本覆盖原资料。

完整原保存命令先存原加密DeviceStore／Keychain，固定computer/account/device/pairing/room/grant/body/request。未知保存可读原Pi回执或显式续办原请求；不可换目标／字段。关闭页面不清除原待续。撤权后原配对仍能读自己原保存的ID／修订／登记标记，不能读取定义；重配对不能继承。仅结束本机等待不声称取消服务器保存。

## Alternatives considered

- 两端各写原生图引擎：可以使用平台图形控件，但会重复已经移植的几何、节点和表单，使用同一受限内嵌画布。
- 把主人网页票据交给WebView：可直接打开原管理页，但会把更大主人权限带进手机，使用单独准确团队授权与原生传输。
- 另建保存日志：Pi已有原子定义／回执，手机已有加密待续命令，因此不增加另一数据库或操作账本。

## Consequences

本批补齐App内编辑与保存；后续独立执行、人工节点／问题答复及原结果／文件接线见 `2026-12-01-native-workflow-runners.md`，原编辑授权没有自动增加执行权限。全目标尚无统一运行验收。内嵌SVG是实际方案，不声称新增了Compose／SwiftUI绘图引擎。

本批只写源码，未新增或运行测试、编译、检查、App、模型、账号、驱动、平台或部署，尚不能声明可构建或真机可用。
