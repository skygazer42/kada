# G02 云电脑移植

当前为源码实现，未测试、编译、检查或连接真实供应商。生命周期与助手桌面操作分开记录，不能将管理页面当作完整云电脑执行能力。

## 固定代码来源

OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`，Apache-2.0：

- `server/boat.ts`：Boat v1 sandboxes、分页、命名、resume/stop、显式删除确认头。
- `server/boat-create-idempotency.ts`：原创建 key/body 和未知响应恢复。
- `server/boat-delete-journal.ts`：原目标删除记录和结果栅栏。
- `server/cloud-computer-tools.ts`、`cloud-computer-once.ts`、`boat-command.ts`：后续桌面操作、隔离环境、原动作身份和命令结果接线来源。

原文件保存在 `third_party/OpenMausBot/computer-source/server/`。没有移植其 Agent、调度器、账号服务或数据库，不使用受额外限制的 enterprise 代码。

## 当前生命周期代码

`src/ports/boat-provider.ts` 连接显式配置的 Boat API；默认 `https://boat.dev/api/v1`，只存环境变量名。`src/cloud-computers.ts` 用本机有界业务记录保留安装身份、原项目、供应商配置摘要、凭据摘要、原电脑 ID/name 和操作回执。

创建固定 `Idempotency-Key` 和 `{ttlSeconds,noEnv:true}`。先保存真实 ID 再命名；丢失命名响应读取同一 ID。24 小时后仍无原 ID 时不盲目重建。启动、停止、删除在网络发送前记下尝试；未知结果只继续读取原目标，不暗中重发。删除要求原 ID/name 和 `X-Ascii-Confirm-Delete`，读到原目标不存在才完成。删除会移除供应商侧磁盘；停止保留磁盘。外部改名、换配置或凭据不接管为新资源。

本机工作台 → 跨电脑派工 → 云电脑，以原项目票据固定范围。供应商库存和回执不含环境、IP、stream token 或 provider 原始错误正文。普通配置默认关闭，不自动启动、安装或申请云资源。

CLI：`computers cloud|cloud-browser|cloud-preview PLAN.json|cloud-apply PLAN.json|cloud-continue OP_ID|cloud-refresh PROVIDER`。owner API 为 `/v1/cloud-computers` 及其 `browser-link`、`preview`、`apply`、`operations/:id/resume`、`providers/:id/refresh`。

## 保留范围

尚需把原电脑的操作工具接到现有 ComputerBridge、原任务/成员绑定、租约、接管/回交、观察和预算；还需原账号更换/重绑定、创建过期的显式库存找回、完整文件/后台进程及云端人工操作入口。不得自动换机、把钥匙送进沙箱或新增第二个执行内核。

只保存 `test/cloud-computers.test.ts` 验收源码，覆盖丢失创建/命名/删除答复、原 key/body/ID、换凭据拒绝和不可变回执；本轮不运行。
