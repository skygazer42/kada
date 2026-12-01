# Agent Note: Android 助手设置冻结原项目修订和原命令

Status: implemented

## Problem

原 Android 缺项目助手设置流程，不能从原获授权项目读取准确模型/Skill/工具定义。未知写入若从当前选择重建，会把旧操作投给新项目或清掉后来草稿。

## Decision

把固定 OpenMaus BotSettings 身份/模型/工具/Skills 表单适配为 Compose，接既有 paired ProjectAssistantSettings 和 Assistants。原 Codync PortalClient fork、安全 DeviceStore 与主菜单模式继续使用，不加另一运行时、目录库或权限副本。

编辑冻结原 projectId/roleId/revision 和目录快照；仅提交真正变化字段，旧不可用选择仍保留。新助手工具空选，模型/Skills/browser 只用真实目录与原默认。头像只读用户明确选中的本机小图片，不生成/下载/自动配色。

完整命令先存原加密 draft，再 POST/PATCH；当前 session 原身份、首次原修订/保护状态和稳定 requestId 都固定。回执读同一原 body，允许原 operation 的 no-op 修订，未知不按当前状态猜成功。匹配后只清自己的缓存/同 body 草稿；损坏日志停止新写入。外层管理器关闭只停自身 fork，不动原语音。

## Alternatives considered

- 手机 WebView 打开 owner 页面：绕开原生目录和安全待续，本次仍 Compose。
- 保存表单全部默认字段：会擦除可选配置，保留原字段且做变更 patch。
- 超时换请求或新项目继续：可能重复/改投，保存原命令和原回执。
- 仅按 id/revision 认定成功：无法证明本次意图，匹配原 project/kind/raw request 及同 body 记录。

## Consequences

详见[Android 原生助手设置规格](../../../../docs/specs/2026-11-30-native-assistant-settings-android.md)和专属固定源码/许可清单。归档/保护字段、供应商凭据/MCP/宿主管理及完整系统体验继续保留。

全部未测试、编译、检查、来源核验、真实 App/设备/平台/账号/模型/服务/浏览器运行、安装、启动/重启或部署。
