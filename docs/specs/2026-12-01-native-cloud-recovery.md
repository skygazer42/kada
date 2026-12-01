# G02 原生云电脑恢复

本批只写源码，不运行测试、编译、检查、审查、来源完整性、工程生成或真实云平台／App／设备／服务。原 Pi、BoatProvider 和 cloud-computers.json 的 operations／work／recoveries 记录继续使用，不新增运行时或数据库。

## 固定实际代码参考

复用已保留 OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`（Apache-2.0）的 `server/boat-create-idempotency.ts` 中原 created ID 保存／认领／找回／丢弃护栏、`server/boat.ts` 的 listManagedBoats／inspectBoatIdentity 和真实 account／machine 获取；`src/components/CanvasComputers.tsx` 的准确账号／目标／requestId 交互。现有 `CloudComputers.recoveryPlan/recoveryApply/performRecovery/recoveryResume/recoveryStop` 和原主人页面已经移植这些执行方式，本批沿同一实现补原生配对入口。Codync 固定 `9dae3e2bec9b91a4a42f85a943eb3983f95d0503` 的原生客户端与安全命令模式继续使用，原许可证与 NOTICE 保留。

## 独立权限与原身份

现有 sharedCloudManagement.capabilities 允许新值 recovery，非空去重数组最多四项。旧 lifecycle／terminal／files 不含恢复权限，主人通过同一显式 share-cloud-management 单独授予。准确 workspace／provider／当前配置与凭据 bindingKey／grantId 仍固定；授权变化产生新 scopeId。

恢复页可以读取当前配置下的最小原绑定及原 actor 在该 workspace/provider 的生命周期操作，允许同一配对的原请求跨旧 grant 代次被明确选中；不能认领其他设备／重配对／宿主发起的未决请求。当前配置变化后需主人明确重新授予 recovery 才能使用新账号，不从旧 grant 自动采用新凭据。

恢复是独立页面，不要求普通 managementState 先成功，因原绑定凭据变化时普通状态可能按原规则拒绝。父管理未决命令保留，恢复完成后重新读取该原命令回执。

## 冻结静态接口

前缀 `/remote/api/cloud-management/:scopeId/recovery`：

- `GET /state` → `{scopeId,provider,name,revision,resource,operations,recoveries}`。
- `POST /inventory`，body `{}` → `{scopeId,provider,account,machines}`。account 仅原报告的 id／login／displayName；machines 为 `{machineId,name,state,claimedElsewhere,knownHere,matchesOriginal}`，无宿主路径、供应商 endpoint、tokenEnv 或凭据。
- `POST /preview`，body 为 input → `{scopeId,kind,revision,previewDigest,input,account,before,target,proof,rename,operationId,effects}`。
- `POST /apply`、`/receipts`、`/resume`、`/stop`，body 始终为同一完整原 apply `{requestId,revision,previewDigest,input}`。

input 为严格单一对象，不接受 provider／workspace／actor：

```text
{kind:'rebind',machineId}
{kind:'adopt-create',operationId,machineId,confirmUnproven?:true}
{kind:'reconcile',operationId}
{kind:'release-local',operationId?,machineId?,acknowledgeUnconfirmed:true,reason}
```

apply/receipts/resume/stop 响应 `{scopeId,kind,requestId,result}`，result 为 null 或最小原 `{id,status,phase,kind,operationId?,proof?,machineId?,error?}`；status 为 pending／unknown／complete／refused／cancelled。原 apply 重放只读已登记记录，明确 resume 才继续同一恢复；stop 只停止自己的原恢复，不回滚云端事实。receipts／stop 可在 grant 撤回后给仍是同一配对的原身份提供最小回执与停止，不恢复资源内容权限。

SharedCloudManagement 暴露 `recoveryState(actor,scopeId)`、`recoveryInventory(actor,scopeId)`、`recoveryPreview(actor,scopeId,raw)`、`recoveryApply(actor,scopeId,raw)`、`recoveryReceipt(actor,scopeId,raw)`、`recoveryResume(actor,scopeId,raw)`、`recoveryStop(actor,scopeId,raw)`。沿原 CloudComputers methods 做薄适配；元数据存在原 recoveries 同一记录，不使用额外登记文件。

## 执行与界面

两端原云电脑管理目录对含 recovery 的准确行提供“恢复原电脑”，已有管理未决命令不清除，也不把恢复换到另一账号／电脑。恢复独立 fork 和安全草稿固定原 host／account／device／pairing／scope、完整 input／revision／digest／request 与预览快照；手机不接收 provider key 或自填 endpoint。

先读取原状态，明确选择原操作或当前准确机器；库存只读，选库存 ID 不自动认领。未由供应商／原 ID 证明的原创建需显式勾选 confirmUnproven。仅本机解除必须勾选 acknowledgeUnconfirmed 并写原因，明确云电脑可能继续存在和计费。先预览账户／准确前后目标／证据／重命名／影响，再确认；apply 未知不生成新编号或修改 input。

原恢复继续保留 ID-before-rename、已发原启停／删除只读对账、不重新 create/start/stop/delete、准确配置凭据和实际 account 证明。原 Pi 活跃租约、人工持有和其他 actor 未完成工作阻止冲突恢复，原手机动作不能回交别人的桌面或强行中断其他工作。恢复成功后桌面及 shell 授权仍关闭，旧任务不自动接回或改账号。

原生命周期回执可附 `resolvedByRecovery:true,recoveryId,recoveryDisposition`，只有同一原记录确被 complete 恢复明确结算时提供。原 status 仍保留，不能改写 unknown 为 complete。两端以明确恢复结果结算本地等待，显示原状态和恢复去向，不冒充原动作完成。解除本地引用只能标记 released-unknown。

## 仍缺开发与验收

- 重配对／其他设备／宿主发起的未知请求迁移，跨宿主／跨账号归属恢复与凭据设置仍未接入。
- 手机大文件／分片／批量／文件夹，纯中继实时桌面流、Windows 本机手机画面，其他 OS／更多云厂商。
- 跨进程电脑控制、远端硬件身份和跨重启 viewer 自动找回。
- 所有实际账号／库存／认领／重绑／断网／撤权／恢复／设备体验和编译等统一验收均未执行。
