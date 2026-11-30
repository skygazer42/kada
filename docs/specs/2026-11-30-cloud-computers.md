# G02 云电脑移植

当前为源码实现，未测试、编译、检查或连接真实供应商。生命周期和助手桌面工具已分别接线，人工画面、文件和后台进程仍单列，不能称为完整云电脑产品。

## 固定代码来源

OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`，Apache-2.0：

- `server/boat.ts`：Boat v1 sandboxes、分页、命名、resume/stop、显式删除确认头。
- `server/boat-create-idempotency.ts`：原创建 key/body 和未知响应恢复。
- `server/boat-delete-journal.ts`：原目标删除记录和结果栅栏。
- `server/cloud-computer-tools.ts`：原九项截图/屏幕尺寸/鼠标键盘/文字/URL 工具 schema 和实际 xdotool/xclip/xdg-open 命令。
- `server/boat.ts`：`isolatedRemoteCommand`、`panelShotCommand`、JPEG 和 files base64 读取。
- `server/cloud-computer-once.ts`：原动作身份与远端原子 mkdir claim；本机适配禁止原先首次无法保存 claim 时仍执行的分支，也不自动删 claim 或重发动作。
- `server/boat-command.ts`：实际同步命令与结果合同；长命令/后台进程尚未接线。

原文件保存在 `third_party/OpenMausBot/computer-source/server/`。没有移植其 Agent、调度器、账号服务或数据库，不使用受额外限制的 enterprise 代码。

## 当前生命周期代码

`src/ports/boat-provider.ts` 连接显式配置的 Boat API；默认 `https://boat.dev/api/v1`，只存环境变量名。`src/cloud-computers.ts` 用本机有界业务记录保留安装身份、原项目、供应商配置摘要、凭据摘要、原电脑 ID/name 和操作回执。

创建固定 `Idempotency-Key` 和 `{ttlSeconds,noEnv:true}`。先保存真实 ID 再命名；丢失命名响应读取同一 ID。24 小时后仍无原 ID 时不盲目重建。启动、停止、删除在网络发送前记下尝试；未知结果只继续读取原目标，不暗中重发。删除要求原 ID/name 和 `X-Ascii-Confirm-Delete`，读到原目标不存在才完成。删除会移除供应商侧磁盘；停止保留磁盘。外部改名、换配置或凭据不接管为新资源。

本机工作台 → 跨电脑派工 → 云电脑，以原项目票据固定范围。供应商库存和回执不含环境、IP、stream token 或 provider 原始错误正文。普通配置默认关闭，不自动启动、安装或申请云资源。

CLI：`computers cloud|cloud-browser|cloud-preview PLAN.json|cloud-apply PLAN.json|cloud-continue OP_ID|cloud-refresh PROVIDER`。owner API 为 `/v1/cloud-computers` 及其 `browser-link`、`preview`、`apply`、`operations/:id/resume`、`providers/:id/refresh`。

## 助手桌面接线

owner 在原资源选择“将原桌面连接给本项目助手”，固定原电脑 ID/修订。`src/boat-desktop.ts` 用已安装 MCP SDK 的 InMemoryTransport 接 `ComputerBridge.connectTransport`，`src/ports/boat-desktop-commands.ts` 保留原工具 schema/命令和环境隔离。没有新服务、Agent、运行器或系统驱动安装。

原名 `browserProfile` 的兼容字段同时承载 `cloud-<原资源摘要>` 电脑配置。新 CLI 会话用 `chat --browser-profile NAME`；具名助手设置列出同项目已连接电脑，成员沿原工具交集和原阶段使用。跨项目选择、换电脑/配置/凭据、未解决生命周期、未就绪机器均拒绝；不自动启动或换机。旧会话不切换设备。

每次原生调用固定 Pi tool task ID、owner、原驱动身份和工具名；变更动作在远端持久目录原子认领后执行，丢失答复或再次认领均不重做。原租约、控制代次、接管等待、预算、unsafe replay 和未知结果约束继续生效；必须截图才算新观察，读取屏幕尺寸不能解锁点击。截图为原生尺寸 JPEG，单帧最多 8 MiB，复用固定临时路径，不累计每步图片。提供的环境不含供应商钥匙。

页面可暂停助手的桌面操作或交回控制，经过原 Runtime.computerControl 队列与固定 driver 摘要；实际人工远程画面仍需供应商入口。空闲停止/删除先停用本机桌面连接，活动租约/用户控制不被抢走。原电脑重连沿同一 ComputerBridge 实例和静态身份；重启仅恢复先前明确启用的本机 MCP 接线，不启动供应商命令。普通未配置状态仍关闭。

CLI `computers cloud-desktop PROVIDER CHANGE.json` 和 POST `/v1/cloud-computers/providers/:id/desktop?workspace=...` 接收 `{enabled,revision,machineId}`。本机原项目页另有 `providers/:id/control`，控制只暂停/回交同一电脑，不提交或批准任务。

## 保留范围

尚需原账号更换/重绑定、创建过期的显式库存找回、完整文件/后台进程及云端人工远程画面。不得自动换机、把钥匙送进沙箱或新增第二个执行内核。原九项工具和接线尚无运行可用结论。

只保存 `test/cloud-computers.test.ts` 和 `test/boat-desktop.test.ts` 验收源码，覆盖丢失创建/命名/删除答复、原 key/body/ID、换凭据拒绝、不可变回执、原租约/截图要求/控制代次、原 Pi claim 和同一电脑重连；本轮不运行，也没有调用真实服务或启动 App。
