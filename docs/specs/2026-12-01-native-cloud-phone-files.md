# G02 手机文件与云电脑直接传输

后续 BI 已增加独立手机恢复页，见 `docs/specs/2026-12-01-native-cloud-recovery.md`，BL 增加2GiB手机分段，见 `docs/specs/2026-12-01-native-cloud-phone-chunks.md`。本规格保留 BH 当时5MiB单次范围和后置缺口，当前总范围以 current-port-state.md 为准。

本批只写源码，不运行测试、编译、检查、审查、来源完整性验证、原生工程生成或任何真实 App／云账号／驱动／设备／服务。原 Pi 与 Boat 执行、原 cloud-computers.json work 记录和原 PortalClient direct／relay 继续复用。

## 固定来源与边界

复用已保留 OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`（Apache-2.0）的 `server/cloud-computer-files.ts`、`server/boat.ts`、原云工具和准确电脑／原请求实现，沿现有 `src/ports/boat-desktop-files.ts` 的 transferLink／remotePath／refusal 和 BoatProvider.transfer。原 LICENSE／NOTICE 保留。复用固定 Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503`（Apache-2.0）和现有原生 PortalClient／安全命令模式，Android 使用系统 OpenDocument／CreateDocument，iOS 使用现有 fileImporter 与文件分享保存模式。原平台文件选择／保存是系统 API，不声称 donor 提供相同 Kada 云文件协议。

手机 direct 与现有加密 relay 统一限制单文件 5 MiB，原项目↔云电脑 2 GiB 流式传输不变。文件内容不进入 Keychain／Keystore 命令草稿、聊天历史或模型输入；原草稿只保存准确电脑／账号／设备／配对／scope／原预览／命令及 name、bytes、sha256。进程退出后可重选同一摘要文件，不能用另一个文件续办。

## 原管理协议增加两个文件动作

沿当前 files 管理能力，不推导聊天／看屏／终端权限。

- `{kind:'phone_upload',path,name,bytes,sha256}`，path 为原允许的普通云端文件，name 为无目录／控制字符的安全文件名，bytes 为 0..5242880 整数，sha256 为 64 位十六进制摘要。
- `{kind:'phone_download',path,name}`，name 为手机保存的建议安全文件名。

继续使用原 `/:scopeId/preview`、`/apply`、`/receipts`。完整 apply body 固定 `{requestId,revision,previewDigest,input}`，原 actor、scope、body 摘要在同一 work 记录保存，不新建文件数据库或任务运行时。

phone_upload 的 apply 只登记和确认原准确目标，返回原 work 的 `status:'awaiting_content'`；不上传云端内容。phone_download 的 apply 按原机器读取文件，最多 5 MiB，成功后将准确摘要快照保存在原 dataDir 的私有文件缓存中，再返回 complete。重复 apply 读取原记录，不重新发送上传或下载。

phone_download 完成的 result.file 固定 `{name,bytes,sha256}`，可附 path，但手机不采用 path／URL；手机由原 scopeId/workId 构造唯一 `/phone-files/:workId` 路径。下载内容读接口的 file 也使用同样的 name／bytes／sha256。phone_upload 的 result 至少含同一 work id/status，客户端不把任何未知字段作为新目标。

原 BoatWork 仍用 copy_to_computer／copy_from_computer 和原 unknown／complete／refused／lost 状态，管理 metadata 可增加必要的 phone 文件身份与 phase。awaiting_content 只是 metadata 明确尚未开始传输时的公开状态，不从未知状态猜测。

## 二进制路由与父任务接口

以下路径仍以 `/remote/api/cloud-management/:scopeId` 为前缀：

- `POST /phone-uploads/:workId/content`：普通二进制 body，最多 5 MiB；原 PortalClient.bytes 可附既有 X-Kada-Filename／X-Kada-SHA256，不新增任意头转发。内容必须与原记录的 name／bytes／sha256 完全匹配，再按原机器／账号／权限受理。返回与原管理 apply 相同的 `{scopeId,kind:'phone_upload',requestId,result}`。
- `POST /phone-uploads/:workId/cancel`：body `{}`；只取消自己的明确 awaiting_content 记录，返回同一 envelope。原记录已 sent／unknown／complete 时仅读原事实，不宣称取消外部效果；此清理允许仍是同一有效配对的原身份在撤权后使用。
- `GET /phone-files/:workId`：仅当前 files 授权可读自己的原 complete phone_download 快照；返回既有 Content-Disposition／Content-Length／X-Kada-SHA256。不能接受任意路径、URL 或其他 work 的文件，也不自动重新下载消失的快照。

SharedCloudManagement 增加：

```text
uploadContent(actor,scopeId,workId,bytes:Buffer)
cancelUpload(actor,scopeId,workId)
downloadFile(actor,scopeId,workId) -> {file:{name,bytes,sha256},content:Buffer}
```

原机／grant 配置凭据代次、actor／scope／work 身份必须受理。原生断线可能发生在接受数据之后；实际云 PUT 前将 sent phase 保存到原 work 文件，已 sent 的 content 请求重放仅读原记录，绝不自动重传。上传错误仍沿原明确拒绝／未知事实区分。取消等待不重获资源权限，不清除未知事实。

## 两端完整流程

在原“云电脑管理”内增加手机上传和保存到手机动作。选择文件后在手机内存中有界读取并计算摘要，填写原云端路径，读取原预览并确认，再先保存完整原命令。apply 确认 awaiting_content 后才使用相同 work ID 发送原内容。原文件数据丢失时显示重选入口，只接受原 name／bytes／sha256；也可明确取消尚未发送的原等待。

download 成功只表示原宿主已有准确快照；用户明确选择手机保存位置后，手机从原 href 取字节并同时验证长度、命令对应 work／scope、响应摘要与原 file.sha256，再通过系统 CreateDocument 或 iOS 文件分享保存。失败保留原下载描述与可重新保存入口，不重新拉取云端文件。

上传文件内容和一次性云传输 URL 不写安全草稿或业务命令；厂商 URL／长期凭据始终留在宿主。原 native 客户端仍使用独立 fork，电脑／配对变化结束本地请求并保留原未知命令，不改投另一电脑。

## 具体未完成

- 超过 5 MiB 的手机直传、分片续传、文件夹和批量选择。
- 原生云电脑恢复页、纯中继实时画面、Windows 本机手机画面。
- macOS／Linux 驱动、更多云厂商、跨进程／硬件身份与重启后 viewer 自动找回。
- 全部实际文件选择／保存／断网／撤权／未知效果／设备和云平台验收；仍未运行任何检查。
