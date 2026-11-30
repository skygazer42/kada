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

## 边界和剩余

本批只复用当前配对建立路由，不复制 Codync cloud 账户、组织证书、设备 claim 或云供应商生命周期；跨主机组织、全 roster 同步、初次配对的离线登记、任意旧地址/身份替换、原生通话与其余 G 项继续保留为范围。私有 relay 原源码已有独立部署目录，本批没有启动、注册或部署真实服务，也没有生成真实设备 offer、申请系统权限或安装驱动。

测试、编译、类型/语法检查、扫描、审查、源码校验、浏览器与真实两端通信均按用户要求未运行。代码接线不等于本机互通或完整 G03 验收。
