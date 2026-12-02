# 移动端工作项与工作流连续操作补齐

状态：源码写入，未运行测试、编译、检查或真实 App／模型／账号。此批接续 `4c28273`，不表示 G01–G13 已验收。未新增测试文件。

## 本批范围与移植出处

| 用户流程 | 原项目固定出处 | 本批适配 |
| --- | --- | --- |
| 手机工作项生成计划、核对总预算、明确确认执行 | Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be` 的 `apps/web/src/pages/space/Board.tsx` 和 ticket 规划合同；现有 Kada WorkItems／Goal | Android／iOS 增加 `item-run`／`run-confirm`，复用原任务准备、确认和结果身份 |
| 后台流程提醒，点击回到原执行 | Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503` 的 `apps/android/app/src/main/kotlin/com/codync/android/PushService.kt` 及已保留移动端推送代码；Suparagent 原 workflow run | 现有 FCM／APNs 和后台轮询增加流程事件，路由固定原电脑／配对／团队／授权／turn |
| 手机创建、编辑、暂停与查看定时／事件流程 | Suparagent `f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc` 的 workflow schema／service／canvas；OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e` 的触发实现；原 Kada team-routines | 复用既有 Pi LocalRoutines 与原流程定义，现有受限 WebView 桥接增加自动运行模式 |

上述来源均为 Apache-2.0，原许可证、署名和保留源码未替换。逐文件记录见 `third_party/Suparagent/NATIVE-WORKFLOW-CONTINUITY-SOURCES.json`。原项目的数据库／后端与 Kada/Pi 不兼容，已有成熟逻辑继续复用，本批新增的是必要协议、权限和原生入口适配；不宣称这些新适配器是上游原生源码的逐字复制。

## 工作项启动与计划确认

- 本机 `work-items share-starts` 单独授予准备权限，查看、答复、控制仍按原授权。
- `POST /remote/api/work-items/:id/runs` 只以原工作项修订生成准备任务，不自动确认。
- 两端展示原计划、输入、范围、验收条件和总预算；确认还要求启动与控制权限。
- `POST .../runs/:runId/confirm` 固定原计划修订、摘要及同一请求，确认绑定原 work item 和 run。
- 完整命令先写入既有受保护记录。未知响应读原任务元数据或原 Goal 确认，不另建任务或操作账本；成功后接回同一个运行。

## 通知与原流程回跳

- 从原 Pi RoomState 推导流程等待／终态事件；不保存提示词、转录或另一个通知数据库。
- 现有原生推送与后台轮询复用原通知游标。旧会话通知格式保留。
- 不透明目标为 `workflow:<pairingId>:<roomId>:<grantId>:<turnId>`，先选择原电脑，再核对当前配对；旧配对或撤回的授权不转到其他会话。
- 点击通知只读取原执行、原人工节点／问题、结果与有权文件。停止／答复仍是明确的原操作；新一轮需用户主动启动。
- 原运行记录包括 browser 与 routine 类型。读取指定原运行不受目录最近 100 条上限影响；目录仍有界。
- 提醒及原结果读取需要独立 runner 授权，文件下载需要原 files 授权。此批仅接原生通知，未增加浏览器 service worker 的流程路由。

## 定时与事件触发

- 本机 `remote workflow-schedule-grants`、`share-workflow-schedule`／`unshare-workflow-schedule`，固定 roomId、workspace、revision 和 grantId；既有 editor／runner 授权不自动扩为自动运行。
- 手机“管理 → 流程自动运行”独立进入目录。两端共用现有隔离桥接和自动运行页面，不开放任意路径或请求，也不向页面暴露 bearer、凭据、存储或网络。
- 支持单次、每日、每周、间隔、Cron、签名应用事件和获授权的新用户消息；支持原流程版本／成员范围、每次预算、错过执行和预算不足策略。
- 创建／修改／暂停／恢复／取消／立即运行都沿原 LocalRoutines 与原操作回执。消息触发源须明确分享，绑定后只监听新消息；应用事件仍须在原宿主订阅／Webhook 入口绑定规则，不在手机自动配置账号。
- 未来每个发生项、消息监听都重读原配对及自动运行授权；撤回不默默换授权。已受理工作及历史保留，未来触发拒绝受理。
- 自动运行与画布保存使用分开的原生待续记录键；旧版画布命令按原格式解码。读取回执不会再次登记规则或触发工作。

## 尚未补齐的具体项

1. Android／iOS 的完整第三方账号与连接配置；这批只接已在原电脑配置好的连接、事件和消息源。
2. 非 Windows 宿主的受保护网页登录资料存储；现有 Windows 及已保留密码库适配不代表其他系统已接入。
3. 浏览器 service worker 的工作流通知回跳不在本批原生通知范围。

更多沙盒／云厂商继续收敛，不重复移植已有能力。推送平台配置、签名发行、真实账号／设备验收及整合验证未执行，需用户之后明确启动。

## 实施记录

本批由主 Agent 写入。此前并行任务未产出实现，不计为已完成的并行移植。收尾时一次 PowerShell 单项数组替换误改五个源码文件；两个已有原生页由原 HEAD 源码恢复并重应用本批改动，三个流程适配文件由已记录实现恢复。未用重置覆盖其他文件，未运行任何验证命令。
