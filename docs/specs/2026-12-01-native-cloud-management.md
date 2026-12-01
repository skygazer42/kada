# G02 原生云电脑生命周期、终端与项目文件

本规格记录 BG 批范围。后续 BH 的 5 MiB 手机系统文件选择／云电脑直传和保存扩展见 `docs/specs/2026-12-01-native-cloud-phone-files.md`，BI 独立手机恢复页见 `docs/specs/2026-12-01-native-cloud-recovery.md`；以下未接入边界为 BG 当时状态，当前范围以 current-port-state.md 为准。

本批仅移植和适配源码；用户禁止测试、编译、检查、审查和真实平台操作。复用现有 CloudComputers／BoatProvider、原业务记录和原生 PortalClient，不新增执行内核、数据库或调度器。手机直接文件选择器不在本批；文件流程为手机控制原项目与云电脑之间的传输。

## 固定实现来源

OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`（Apache-2.0）已保留的 `server/boat.ts`、`boat-create-idempotency.ts`、`boat-delete-journal.ts`、`cloud-computer-tools.ts`、`cloud-computer-background.ts`、`boat-command.ts`、`cloud-computer-files.ts` 是实际执行参考。原移植实现位于 `src/ports/boat-provider.ts`、`boat-desktop-processes.ts`、`boat-desktop-files.ts` 和 `src/cloud-computers.ts`；原文件／LICENSE／NOTICE 继续保留。Android／iOS 延续固定 Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503` 的原生客户端／安全草稿模式。新增准确配对管理授权与协议属于 Kada 必需适配，不声称 donor 原生提供相同 API。

## 独立管理授权

原设备文件新增可选 sharedCloudManagement，单项固定 `{grantId,workspace,provider,bindingKey,capabilities}`，capabilities 为 lifecycle／terminal／files 的非空唯一子集。bindingKey 固定原配置与凭据代次的摘要，凭据／配置变化后旧授权停止；不以 provider 名字接受后来账号。scopeId 为完整原授权的摘要。

桌面看屏授权、聊天、文件或项目配置授权不隐含管理权限；管理权限也不自动分享桌面、变更 Pi 角色或启用模型工具。主人通过 cloud-management-grants／share-cloud-management／unshare-cloud-management CLI 和同名 owner API 单独管理，撤回必须指定原 grantId。

## 静态原生协议

所有路由位于现有 paired direct／relay API，原身份从认证获得，不接受客户端自报 actor 或宿主路径。

- `GET /remote/api/cloud-management` → `[{scopeId,provider,name,capabilities,available}]`。
- `GET /remote/api/cloud-management/:scopeId/state` → `{scopeId,provider,name,capabilities,revision,resource,operations,work}`；resource 为 null 或 `{machineId,state,revision,desktopEnabled,workspaceTools,humanHeld}`。只回当前准确项目／provider 的公开信息，隐藏 workspace、API 地址、tokenEnv、凭据与内部控制标识。
- `POST /remote/api/cloud-management/:scopeId/preview`，body 为 input。
- `POST /remote/api/cloud-management/:scopeId/apply`，body 为 `{requestId,revision,previewDigest,input}`。
- `POST /remote/api/cloud-management/:scopeId/receipts`，body 与原 apply 完全相同，只读自己原操作。
- `POST /remote/api/cloud-management/:scopeId/work/:workId/status`，body `{}`，只读该原设备／授权代次产生的后台命令，不重启命令；文件传输仅读原 receipt。

input 为严格单一对象：`{kind:'create',ttlSeconds?}`、`{kind:'start'|'stop'|'delete'}`、`{kind:'exec',command,background:true}`、`{kind:'copy_to_computer',from,path}` 或 `{kind:'copy_from_computer',path,to}`。不允许混入另一 provider、workspace、任意 URL、env 或执行宿主命令。

preview 返回 `{scopeId,kind,revision,previewDigest,input,target,effects,activeWork}`。apply／receipts 返回 `{scopeId,kind,requestId,result}`，其中 result 为 null 或 `{id,status,error,...}`；生命周期沿原 pending／unknown／complete／refused，命令沿原 running／finished／unknown／lost／refused，文件沿原 complete／unknown／refused。work status 返回 `{scopeId,id,result}`。终端状态结果包含原输出和退出状态，文件结果为原公开相对路径／字节数／摘要，均不冒充完成。

## 执行与恢复

两端在原“云桌面接管”入口内切到“云电脑管理”。先读独立目录，选择一个准确 scope，再读原状态，填动作，预览准确目标与影响，用户明确确认才保存完整原命令并发送。新意图可取消预览；已发送未知结果不得换目标、改输入或另起请求。读原回执和续办都固定原 host／account／device／pairing／scope／body／request。没有回执时保留原命令，不能从当前机器状态反推原请求成功。

生命周期沿原 CloudComputers 的预览摘要、全局修订、先存原操作／建机幂等键、ID-before-rename、sent-before-effect 和同请求对账。终端／文件沿原 BoatWork 的原 ownerHash、driverKey、意图摘要和先存后执行；已登记未知 start／upload 不自动重发。活跃 Pi 桌面、原人工持有或其他未决动作阻止冲突操作，不通过 API 绕过原控制归属。只读原回执可以在撤回管理授权后向仍然相同的原身份返回最小状态，不能取得输出、文件或恢复权限。

当前手机重放已登记请求只读其原记录。未知生命周期结果的外部对账、原创建认领、原账号重绑和已知不确定上传的人工确认仍由原宿主恢复入口处理，手机未接入该恢复界面。明确 HTTP 拒绝且原宿主确认没有受理记录时，两端清除同一未受理命令并允许重新预览；断线／超时或单独空回执不采用此结论。

文件仍复用原 2 GiB 流式限制、项目路径和私密目录拒绝、磁盘余量、原子发布与不覆盖不同本地文件的规则。原 native 只控制项目文件与云电脑之间的传输，不能自报宿主绝对路径。没有增加手机文件上传内容接口或把云端文件直下手机的能力。

## 具体未完成

- 手机系统文件选择器直接上传，以及云端文件直接保存到手机。
- 手机端原创建认领／生命周期对账／账号重绑等恢复界面；当前需原宿主恢复页处理，未知效果不会自动重发。
- 纯加密中继的实时桌面流、Windows 本机手机画面。
- macOS／Linux 驱动、更多云厂商、跨进程／远端硬件身份和跨重启 viewer 自动找回。
- 驱动依赖／OS 同意、原云账号／HTTPS 设置、真机操作／撤权／未知恢复与全部统一验收。

本批不安装依赖、不生成原生工程、不启动 App／驱动／服务，不调用真实云厂商／账号／模型／设备，不签名或部署。
