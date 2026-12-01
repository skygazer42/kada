# Agent Note: Android 团队定义权限与原派工分开

Status: implemented

## Problem

原 Android 仅有共享团队消息/派工，缺同项目团队定义管理；从共享线程或助手设置直接推导管理权会扩大原 grant。编辑若自动用目录最新版本，还会悄悄改变成员行为。

## Decision

沿固定 Rakazo GroupPanel/MemberPicker 与 OpenMaus 显式 group members，接独立 sharedTeamProjects 当前后端合同。原生新 manager 只存名称和最小原 role ID/revision，cross-project readonly；原定义和实际原执行/预算/消息权限继续 backend/Pi。

冻结项目/team/role 版本、字段和 raw ID 写原 Keystore journal，复用稳定请求缓存和原 operation reader。只匹配原 ack/receipt 才结算，不按当前相似定义认定；不自动 rebase/换版本/新编号重发。私有 fork 随父页关闭，原 voice 不动。

## Alternatives considered

- 复用 sharedRooms/assistantSettings 权限：不同管理范围，明确分开。
- 自动选择目录最新版：会改变已保存工作流/团队行为，保留原 pin 并要求明确替换。
- 手机保存后派一条验证消息：新增执行/预算，当前只保存定义。
- 新移动团队库：原 backend 与 room metadata 足够，继续原 Pi/业务回执。

## Consequences

见[Android 团队设置规格](../../../../docs/specs/2026-11-30-native-team-settings-android.md)及专属源码/许可清单。父层 root 入口/互斥/轮询按公开 Composable 接线，后端/其他平台由独立分工完成。

全部未测试、编译、检查、来源核验、真实 App/模型/设备/账号/平台/服务/浏览器运行、安装、启动/重启或部署。
