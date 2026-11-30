# 固定原电脑身份的派工路由

G03 本批将 G11 已保留的 Codync 原生握手、分帧和私有中继接到现有跨电脑派工。配置中的原 origin 仍是逻辑绑定和首次登记入口，既有 job ID、bindingHash、具名助手及原凭据摘要不重写；地址变化后只寻址同一原电脑身份，不改派其他电脑。所有实现、API 和页面接线尚未测试、编译、检查、运行或部署。

## 原代码和协议

固定 Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503`，Apache-2.0：原 `Handshake/Frames/RelayCrypto` 和 host crypto/channel/relay/discovery 已在 MOBILE-SOURCES 保留。本批另保留完整 `ChannelTransport+Connection.swift` 与 `HostConnector.swift`，直接参考其固定 host key、直连认证竞速、非认证 reject 不撤销原身份，以及私有 relay 连接合同；新文件未运行摘要或完整性校验，映射见 `NATIVE-COMPUTER-SOURCES.json`。

Node 客户端在同一 crypto port 增加原 h1/h2 proof 和反向 d2h/h2d 派生，保留原 nonce、连续帧计数与 256 KiB 块。主机/客户端各自按原业务边界发送和接收，源请求 8 MiB、目标响应 40 MiB 加密上限继续对应原 portal 的 5 MiB 上传/25 MiB 原文件。没有另建 Agent、主机运行时、调度器或消息数据库。

## 首次登记和原权限

源电脑仍先明确配置 `remoteComputers` 的 HTTPS origin 与 `assistant: { taskId, tokenEnv }`。目标需已配置原 `nativeMobile` 服务及当前配对，源环境变量中保留原 pairing token。首次登记必须能通过原 HTTPS 入口读取身份、原配对 session 和绑定，再注册本机 Ed25519 客户端公钥；它沿已有 TLS/origin 信任进行，不向未经认证的发现地址发送首次配对凭据。

目标 `/remote/api/native-clients` 以当前配对认证，在原 NativeMobile 锁和 RemoteDevices 身份门禁中验证客户端签名。签名绑定目标 computerId、原 pairing 世代和客户端公钥；只给同一原 token 增加加密传输身份，不换 token、覆盖手机公钥或授予新项目/工具/审批。旧 pairing 撤回后相关公钥都失效，私有 relay ACL 继续由原目标签名发布。单 pairing 16 个 key/总 1024 个 key 上限，满时保留原记录并拒绝新增。

源登记保存在 dataDir `native-computer-links.json`，按原电脑、具名助手绑定和 credential hash 分代；私钥只留本机原受保护数据目录，不进入模型输出或 API。私钥在远端注册前落盘，未知登记结果重试沿原 key；变更配对需明确登记新一代，旧派工不继承新凭据。原身份不同或签名 key 变化时拒绝，不按相同名称自动采用新电脑。

## 地址、直连和中继

后续 portal 请求先尝试同一 computerId 的已认证入口、原电脑经加密响应给出的地址、owner 地址提示和 LAN 提示。提示不代表信任：每个候选先完成对原 host signing key 的握手，只有认证成功且赢得本次请求的一个通道才得到加密 RPC/原 token。直连认证共享约 1.5 秒窗口，未证明身份时可继续原私有 relay；原 Codync-Sig/ACL 和端到端分帧继续生效。

通过加密 portal 响应得到的电脑身份、当前 origin 和 relay 更新地址册，不修改原派工的逻辑 origin。目标后来只剩回环 HTTP portal 时，该地址不会当作源电脑的直连入口，仍可走原已登记中继。LAN 浏览器的活动列表保持发现记录更新；Tailscale 地址仍不在 LAN 公布，但显式启用的本机发现可继续读取其他设备。普通配置缺省不启用发现或服务。

只要 RPC 已经可能发出，传输层就返回原未知结果，不在另一条路上直接重发；原 RemoteComputerWork 下一轮先核对相同消息/原 Pi 回执，再决定是否续办。首次登记后的路由被停用、配对不匹配、身份/协议错误均不降级为把凭据发往原明文或其他主机。没有登记的旧绑定仍沿其原 HTTPS 行为，当前配置不会静默被改成别的协议。

## 入口

原工作台“跨电脑派工”新增“电脑连接”：显示原入口、具名会话、固定身份、已认证地址、当前公布入口、中继与最近响应，可登记当前配对、读取原连接、本机启停或添加地址提示。停用仅关闭本机后续路由，不声称撤销已发出的执行或撤回目标所有设备授权。连接登记也不等于助手可执行：每次 portal 请求仍沿目标当前原配对及业务权限。

CLI：`computers native-links`、`computers enroll-native COMPUTER_ID BINDING.json`、`computers native-control LINK_ID CHANGE.json`。登记 body 为当前 `bindingHash`；控制 body 为原 `revision`、`action: enable|disable|hint`，hint 另含候选 HTTPS `origin`。owner API 为 GET `/v1/computers/native-links`、POST `/v1/computers/:id/native-enroll`、POST `/v1/computer-links/:id/control`；本机项目页面使用同一数据和门禁，聊天 tools 没有新增设备登记权限。

## 名册、归属与传输端钥匙

固定 Codync 同提交的 `host/src/api/devices.rs`（Local-only devices/revoke 与当前授权）、`host/src/store/devices.rs`（原账户归属/原设备/touch/remove）、`remote/identity.rs` 和 `remote/channel/pairing.rs` 已保留。Node 继续使用原 NativeMobile/RemoteDevices/NativeComputerLinks JSON 和原握手；没有移植其 SQLite、云账号/网络证书服务或另一套主机运行时。换钥匙是以这些设备/撤销/原 key 合同和 Kada 现有签名协议实现的薄适配，不声称 donor 存在同名业务 API。

名册按固定电脑编号归并当前已登记入口、原具名助手/配对绑定与发现提示。不同 binding 保留各自 ID/助手/权限，不自动合成授权；LAN 提示始终未信任，每个真实路由仍做原 host key 握手。本机 owner 可查看自己的配对和原生公钥、原代次、修订、创建/最近已认证握手与通道数，给原生端命名或撤销某把钥匙。未配置 nativeMobile 时不会为了读取名册新建宿主密钥或启动发现。

逐 key 撤销保存 tombstone、关闭相应通道并更新原 relay ACL。每次 proxy 开始和交付前仍核对当前原配对与未撤销 key；旧 bind proof 和已成功旧 offer 不能复活撤销的钥匙。相同成功 offer 的正常重试直接返回原配对，不删除后来加入的其他端。NativeMobile 的 lastSeen 仅由真实签名握手更新，不把发现/在线猜测当认证。

传输 key 与配对 bearer 是两层：撤销 key 只停止原生加密端；“撤销整个配对”才同时撤销该配对的网页和业务访问，并关闭全部对应原生端。owner 请求固定 `accountId/deviceId/pairingId`，key 动作还固定 `key/revision/requestId`。重新配对后旧按钮、旧代次和晚到请求都不能撤销新代次；权限与原任务历史不随 key 操作复制或删除。

发送端先准备 `{revision,requestId}`，在联系目标之前保存新私钥、原/新公钥和双签名计划；UI 只显示原身份/配对/公钥。明确采用后，只对同一固定 host、原 pairing/token、原账户/设备，签署 `kada/native-key-replace/v1` 的原 requestId/oldKey/newKey。目标原 NativeMobile 在同一原配对 gate 下验证双私钥持有证明，把旧 key 撤销、新 key 和不可变回执原子同写；新 key 已存在于其他记录则拒绝。

旧通道在撤销时关闭，因此发送端可用已保存的新 key 找回同一幂等身份回执。该确认只重复原签名 key 变更，不重发 Pi 工作；普通派工仍在可能发送后停止跨路盲重试。完成前暂缓该连接的新工作，完成后仅替换这条原记录的传输私钥，原 `job/messageId/taskId/tokenEnv`、pairing、助手、预算与逐次审批不变；本机停用状态不自动打开。未知结果不换生成第二个新 key，重启沿原计划继续；已停用连接也可只继续原未知身份回执，完成后仍保持停用；尚未采用可取消，未知/已发送只能继续原记录或停用连接，不能假装恢复旧 key。

“电脑连接”新增归并名册、本机配对/公钥管理和原 key 计划采用/继续/停止。GET `/v1/computers/roster`、`/v1/native-mobile/clients`；POST `/v1/native-mobile/clients/control`、`pairings/revoke`；POST `/v1/computer-links/:id/key-changes` 准备，`/v1/computer-key-changes/:id/apply|stop` 采用/停止。当前配对的双签名业务入口为 `/remote/api/native-clients/replace`，不向配对端开放其他设备完整名册或 owner 撤销接口。

CLI：`computers roster|native-clients`、`native-client-control CHANGE.json`、`revoke-native-pair PAIR.json`、`native-key-prepare LINK_ID CHANGE.json`、`native-key-apply CHANGE_ID`、`native-key-stop CHANGE_ID`。新增数据仅为原两份身份文件内有界 keyReceipts/keyChanges，私钥不进 API/页面/模型。关闭时取消并等原登记/换 key 调用，晚到身份观察不写已关闭的记录。

## 边界和剩余

目前名册包含本机/静态原绑定与 LAN 提示，原生端 key 轮换/撤销和完整配对撤销已写入；尚未复制 Codync cloud 账户、组织证书、设备 claim。跨主机组织/账号的完整 roster 同步、首次离线登记、宿主主身份更换与丢失客户端私钥恢复的 owner 流程见下节；首次离线配对、完整账户/组织身份同步、更多原生设置入口与其余 G 项继续保留。私有 relay 原源码已有独立部署目录，本批没有启动、注册或部署真实服务，也没有生成真实设备 offer、申请系统权限或安装驱动。

测试、编译、类型/语法检查、扫描、审查、源码校验、浏览器与真实两端通信均按用户要求未运行。代码接线不等于本机互通或完整 G03 验收。

仅保存 `test/native-client-management.test.ts` 的后置验收源码，涉及原计划私钥先保存、双签名/幂等回执、原权限不变、撤销 key/旧 offer 不复活，以及旧代次不能撤销新配对；尚未运行。真实新旧通道切换、旧连接关闭时回执找回、relay ACL、并发/重启和原派工恢复仍待统一阶段。


## 主机身份更换和客户端私钥恢复（AL，源码未验证）

固定参考仍为 Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503` 的 `remote/identity.rs`、`remote/channel/pairing.rs`、`api/devices.rs` 及原 Android/iOS Pairing。`identity.rs` 把损坏的宿主主密钥视为错误；删除后是新电脑，所有端重新配对。Kada 保留该边界。恢复 API 是按现有 Pi/配对协议适配的 owner 业务操作，不声称参考项目存在同名恢复接口。

原 `native-computer-links.json` 增加有界 `recoveries`，先保存新私钥、公钥、原请求、选定主机、账户/设备、具名助手、当前 binding 和凭据代次，再做联网。API/模型/页面只得到公开元数据；原私钥材料保留在本机恢复记录，不进入输出。私钥缺失或损坏时名册仍可显示，普通登记/派工会明确拒绝，不自动生成替代 key。

`recover-client` 固定原 host signing identity、account/device、pairing/bearer 和助手。目标主人在当前原配对卡片批准发送端已保存的新公钥；批准记录与新增 key 同写，保留撤销 tombstone、请求内容幂等和原配对代次检查。批准只增加传输身份，不复制任何助手、文件或动作授权，真正通道仍用 h1 私钥持有证明。之后发送端采用该恢复记录，以存好的新私钥走原 h1/h2 通道，在目标 signing key 对本次握手认证完成后才发送 bearer，仅读 `/remote/api/session` 确认原账户/设备/配对/助手。成功后更换本机传输 key；原本停用仍停用。旧 key 不自动撤销，主人可在目标名册明确撤销；这不伪称拥有已丢失的旧私钥。

`replace-host` 要求主人明确选择与旧 host 不同的完整公开 descriptor、账户/设备，且原凭据变量已换成一个不属于此逻辑电脑任何历史 pin 的全新 pairing bearer。目标主机须重新授予原具名助手权限，并批准新公钥。确认采用先把原恢复状态保存为 applying，随后在 **不持有 NativeComputerLinks 队列** 时调用 RemoteComputerWork 的原队列，给该逻辑电脑全部现有 job（包括旧 HTTPS/已完成 job）保存不可逆的 `identityRetired`。原 job/messageId、已观察状态、结果、附件信息及已收回文件全部保留，后续读取仅返回本机缓存，resume/collect 拒绝，原维护循环不再发出这些 job 的远端请求。

隔离完成后才认证新主机并核对当前 session。确认成功，在原身份文件中原子标记全部旧 link 的 `retiredBy` 并添加一个独立的新 link；不覆盖旧 host 身份，不给旧记录重新启用按钮，也不把旧工作搬到新 host。失败/断线保留 applying/unknown 的原恢复 key 和 request，后续只续办相同确认；新派工继续被挡住。准备阶段可取消，采用后的未知结果不能假装取消并恢复旧投递。宿主/工作两个队列不相互持锁等待。

派工目录增加 `selectionHash`，绑定当前配置、真实 pairing 凭据摘要、固定 host identity 和 pairingId。新的 API/网页/`computer_send` 请求必须携带当前目录值；旧页面/工具参数即使 origin/task/tokenEnv 名称相同，也不能采用换过主机或凭据后的目标。旧版本已保存的同 requestId 派工仍可只读返回原记录，旧缓存请求不需要编造一个新 selectionHash。新 job 保留该快照，继续或收文件时也不切换身份。

新增 owner API：POST `/v1/native-mobile/clients/approve`，GET `/v1/computer-recoveries`，POST `/v1/computer-links/:id/recoveries`，POST `/v1/computer-recoveries/:id/apply|stop`。对应本机工作台 `/computer-work/native/clients/approve`、`links/:id/recoveries`、`recoveries/:id/apply|stop` 仍用原 owner 项目票据。无新增配对端 owner-admin、公开恢复 WebSocket 或独立签名 HTTP 证明接口。

CLI：`computers approve-native-client APPROVAL.json`、`native-recoveries`、`native-recovery-prepare LINK_ID PLAN.json`、`native-recovery-apply ID`、`native-recovery-stop ID`。准备 body 固定 `{revision,requestId,kind}`，replace-host 另带 `host/accountId/deviceId`；批准 body 为 `{requestId,key,accountId,deviceId,pairingId,label?}`。工作台显示原/新电脑身份、公钥、配对和助手，给出公开批准 JSON；未知批准/准备沿原 sessionStorage 请求续办，不把重试改成另一把 key 或另一台主机。

仅保留 `test/native-identity-recovery.test.ts` 的后置验收源码，覆盖损坏 key 不自动登记、原配对批准/撤销回执、换 host 必须用新 bearer、全部旧工作（含旧格式缓存）隔离及 stale selection；没有执行。真实新 key h1/h2、两个宿主/私有 relay、重启/并发、旧任务恢复和全部集成验收仍待用户统一测试。
