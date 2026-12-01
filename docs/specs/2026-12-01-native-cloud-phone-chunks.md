# G02 手机大文件与断点续传

本批扩展已授权 G02 手机文件主流程，沿原 Boat 文件代码、原 cloud-computers.json work/phone metadata 和现有 Codync 原配对 direct/relay。只写源码，全部测试／编译／检查／审查／来源完整性与真实平台动作暂停。不改变单个原生 RPC 的5MiB envelope，不引入数据库／传输服务／运行时。

## 冻结合同

phone_upload 的完整预览元数据仍是 `{kind,path,name,bytes,sha256}`，phone_download 仍是 `{kind,path,name}`；单文件大小提高到2GiB，name／准确原机器／原授权代次／整文件 SHA-256 固定，旧5MiB单次接口保持兼容。分段每段最多1MiB。

前缀 `/remote/api/cloud-management/:scopeId`：

- `POST /phone-uploads/:workId/parts/:offset`，body 为最多1MiB原二进制内容 → 既有 `{scopeId,kind:'phone_upload',requestId,result}`，result 公开 `receivedBytes`。
- `POST /phone-uploads/:workId/commit {}` → 同一原apply envelope，只有原缓存字节数与整文件摘要准确且原资源／权限仍匹配才能发送云端。原sent写在PUT前，unknown不重传。
- `GET /phone-files/:workId/parts/:offset` → 分段字节，头包括 `X-Kada-SHA256`（此段摘要）、`X-Kada-File-SHA256`（原整文件摘要）、`X-Kada-File-Bytes`、`X-Kada-Offset`、`X-Kada-Next-Offset`；Content-Disposition为原安全name。

SharedCloudManagement方法冻结：`uploadPart(actor,scopeId,workId,offset:number,bytes:Buffer)`、`commitUpload(actor,scopeId,workId)`、`downloadPart(actor,scopeId,workId,offset:number)`；downloadPart 返回 `{file:{name,bytes,sha256},offset,nextOffset,content:Buffer,sha256}`，sha256为此段摘要。原dataDir私有缓存只由宿主生成路径，不接受客户端绝对路径或任意URL。

原phone metadata必要增加receivedBytes，默认旧记录0。连续段按原offset追加；相同已接收offset+字节重放只确认，冲突拒绝，不因未知响应自动向云端写。原缓存持久化后才推进同一work收讫数，崩溃后仅读原缓存／同一请求确认；原content5MiB接口仍只接受最多5MiB。cancel只可清理自己的未sent原等待，并保留原记录。

## 原生策略

手机选择普通文件后有界流式读取并计算整文件摘要，大小最多2GiB，不把整个文件放内存或写Keychain/Keystore。完整原命令先入安全存储；可保存本机私有cache副本或原文件URI引用，但不能用URI字段改投原目标。进程重启重选同一name／大小／digest后，显式读取原receipt和receivedBytes，继续缺失段；每段响应未知先读原记录，不能跳段。全部段确认后明确commit同一原工作。

下载先在原宿主获取固定整文件快照，手机按offset取段并同时核对段摘要、整文件摘要、总长度和nextOffset，流式写手机私有临时文件；整文件摘要一致后才允许系统保存。中断保留原snapshot描述，重启可从0重新取同一私有快照，不能重新下载云端变化后的文件。恢复/同ID分段不赋予后来账号、电脑或grant内容权限。

Android和iOS系统保存仍由用户明确选择位置。文件夹／批量是本目标剩余独立需求，本批未假称支持；真实2GiB/磁盘余量/弱网/撤权/重启/系统保存/云PUT和所有验证均未执行。
