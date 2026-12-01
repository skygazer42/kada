# Agent Note: 原生 guest 管理只接原范围和原组织回执

Status: implemented

## Problem

AY 服务端已区分 guest，但两端普通组织管理没有原 scope/期限摘要，也未提供访客邀请与撤销；旧普通 member 表单还可能把 guest 当成可升角色或可加项目的人。

## Decision

沿固定 Rakazo Space/guest 的真实邀请/移除控件和既有 Codync 原生组织管理，追加独立 guest 表单和原 scope/两种到期时间摘要。候选和 access 来自原目录/allowedFlags/maximum，guest 排除普通部门/项目/allow 候选。既有 guest account 检查仍由服务端完成，不注册或传递外部邀请。

原 OrganizationCommand 加两种 guest 动作，完整 body/原 actor 与版本在效果前写原 journal。相同未解决字段用原安全存储缓存 ID，匹配结果才释放。原 operation 查找继续 authoritative，guest 回执额外核对 scope/期限/原 joinId，不从当前状态推断旧效果。

## Alternatives considered

- 原生仅显示 guest 标签：没有范围判断和可执行管理，本批接真实原 API。
- guest 同 ordinary member 提升/项目选择：扩大身份语义，显式分开并保留后端 full-member 边界。
- 超时重新生成 UUID：可能重复邀请并取消原待接受记录；复用原意图与完整命令。
- 新建手机号/邮箱邀请系统：重复原身份且不在当前授权，继续已有配对账户。

## Consequences

详见[原生 guest 规格](../../../../docs/specs/2026-11-30-native-organization-guests.md)和独立原生出处说明。无需新 root App 路由，parent 仅补授权经理的公开配对账户列表即可；旧宿主精确 ID 输入仍由真实后端验证。

全部未测试、编译、检查、源码核验、App/设备/浏览器/真实平台/账号/模型/服务运行、安装、启动/重启或部署。
