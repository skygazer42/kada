# Agent Note: 原生组织管理沿原配对与请求回执接入

Status: implemented

## Problem

Android/iOS 原生客户端已有聊天/审批/文件与通话，但组织、部门、项目和资源只能在网页管理。把手机页面的当前电脑或角色直接用作未知操作的目标，会在切换/断线后把原管理动作投给另一身份。

## Decision

把固定 Rakazo 真实组织/Space 设置和当前 G05 业务字段适配为 Compose/SwiftUI 表单，复用固定 Codync 的原生框架、当前 PortalClient 和现有 Keychain/Keystore。所有真实操作仍由宿主 Organizations/RemoteDevices 受理，没有 WebView、新身份系统、数据库或移动 Agent。

原命令冻结电脑、账户、设备、pairingId、组织、完整 body/requestId/修订和成员/项目代次，在现有加密 draft 中先写再发。页面使用原客户端 fork；内层编辑与原通话不换目标，外层退出/电脑或配对变化才取消 UI 请求并关闭它自己的连接。请求取消不伪称撤销已经受理的宿主动作；状态回调只更新原活跃页面。

回执匹配原组织与下一修订，项目还匹配原项目和下一版，邀请匹配 accepted。明确拒绝先读原 operation，未知仍沿原命令，损坏日志停新写入，用户明确结束本机等待仍保留原记录。权限选项来自宿主原 allowedFlags/maximum 与 canManage，实际每次重新检查；host-only 项目/资源登记和上限不进手机动作白名单。

原资料、账号、模型、预算、任务与工作历史不搬移。数据/字段与边界见[原生组织 spec](../../../../docs/specs/2026-11-30-native-organizations.md)，与[原生传输记录](../architecture/2026-11-30-native-mobile-relay-port.md)及[项目成员记录](2026-11-30-organization-project-membership.md)部分重叠，原权限和执行合同继续有效。

## Alternatives considered

- 用原网页套 WebView：最少界面代码，但不能交付原生管理流程；使用现有 Compose/SwiftUI 及同一业务 API。
- 网络恢复后用当前表单、当前电脑生成新请求：容易让界面继续，却丢失原 actor/revision，可能重复或改投；命令先保存，未知只续办完整原 body。
- 在手机复制权限求值、登记本机资源或新增账户服务：看似完整，却重复后端权威和 host 边界；手机仅显示宿主原 canManage/maximum/allowedFlags，并使用当前原配对。

## Consequences

两端原生入口、组织邀请/成员/部门/项目交接/限定规则编辑源码接入同一原配对与安全存储。后置断言源码不接启动，不假称已验证，当前没有真实账户或设备操作。

完整手机团队/工作项/模板/页面/模型-MCP 设置、企业身份与硬件后台体验继续保留。所有测试、编译、项目生成、依赖解析、语法/类型/扫描/审查/来源完整性检查、App/设备/模拟器/权限/账号/模型/服务、安装/签名/重启/部署均未执行。
