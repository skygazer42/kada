# G02 原桌面宿主和图形会话签名绑定

本批复用Codync原Ed25519宿主身份和现有NativeMobile私钥，不新增设备密钥、凭据存储或加密协议。仅写源码；全部测试／编译／检查／审查／来源核验／真实账号设备服务动作仍按用户要求暂停。

## 签名来源和实际边界

固定Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503`（Apache-2.0）的原crypto/channel/identity代码已保留，当前Node `ports/relay/channel.ts`、Kotlin `RelayCrypto`、Swift CryptoKit均沿原宿主公钥／computerId验证。Windows-MCP固定 `10c2564cc8c3f27e0f753050839c165c036f1667`（MIT）原driver/session与本机ownership提供当前driver来源。

这证明“原已配对软件宿主在此刻持有该本地图形会话和driver绑定”，不证明TPM／远程测量／不可克隆硬件序列号。复制宿主私钥后的恶意软件不在此软件身份协议可抵抗范围，不能把software签名说成hardware attestation。普通裸远端MCP没有此原宿主证明，不能继承原NativeMobile身份。

## 固定接口

`POST /remote/api/system-desktops/:scopeId/proof {nonce}`，nonce为手机新生成32随机字节的43字符base64url。当前准确grant/device/profile/driverKey和本机process ownership都必须有效，且实际browserSession为本地win-hash；远端任意HTTP MCP profile没有本地ownership时拒绝。

返回 `{computerId,signKey,payload,signature}`。payload是规范JSON原字节的base64，签名使用原宿主Ed25519，signature为base64url；内部字段严格为 `{version:1,type:'kada/system-desktop-host/v1',computerId,scopeId,driverKey,deviceId,sessionId,physicalSession,nonce,issuedAt,expiresAt}`，有效期最多30秒。physicalSession仅为现有hostname/user/session摘要，不返回原OS用户名或主机名。

Android／iOS在open/input前和每次显示新frame前从原PortalClient取新nonce证明，验证原配对signKey/computerId、实际签名、准确scope/driver/nonce、时间和先前已固定physicalSession。原绑定保存于已有Keychain/Keystore按computer/pairing/scope分域；变化需原主人重授新scope，不自动采用新电脑。长期paired bearer和宿主私钥不进PNG或model输入。

原holder/物理generation/当前截图/原配对权限仍逐次验证；签名不代替动作授权、截图新鲜度或原MCP接管策略。回执和close清理不要求新grant或新proof，撤权后仍可按同一原配对清理自己的原hold。

## 当前剩余

软件宿主／图形session签名源已接，硬件TPM证明或独立外部Windows-MCP endpoint的原机证明仍需平台支持和主人显式配置。不能假设当前软件签名覆盖这些条件。全部真实网络、时钟偏差、重启／换机／密钥恢复／撤权和真机验收未执行。
