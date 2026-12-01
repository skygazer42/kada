# G02 手机云桌面接管和回交

后续 BJ 已增加原生加密中继 RFB 实时画面，见 `docs/specs/2026-12-01-native-desktop-relay.md`；本页保留 BF 当时仅直达 HTTPS/WebSocket 的边界，当前范围以 current-port-state.md 为准。

状态：本批源码已接入，未测试、编译、检查、运行 App 或真实云电脑。当前已有 Boat 桌面、noVNC/RFB 和原 Pi 人工持有机制，本批补准确配对授权与 Android/iOS 正常入口，不新增云电脑或另一执行器。

## 真实执行代码参考

固定 OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`，Apache-2.0。原 `server/routes/desktop-viewer.ts` 的准确 target/controlLease/原请求认证、原 `shared/desktop-viewer.ts` 的目标合同，以及 `src/lib/desktop-connection.ts`／`src/components/DesktopViewer.tsx` 的 noVNC、连接／断线／输入／粘贴／页面关闭均已保留在 `third_party/OpenMausBot/computer-source/`。

画面实际使用已保留的 noVNC 1.7.0 原 ES 模块（MPL-2.0，原 LICENSE／源文件和附属许可保留），沿原 Boat endpoint、宿主 WebSocket/RFB 字节过滤器。现有 Codync 固定 `9dae3e2bec9b91a4a42f85a943eb3983f95d0503` 的原生客户端选择电脑、fork 与 Keychain/Keystore 记录模式继续复用。

本机准确配对 grant generation、严格静态 API、原生受限 WebView 与原命令恢复是适配，不声称 donor 拥有同样 Kada 手机协议。逐项出处与差异见 `third_party/OpenMausBot/NATIVE-CLOUD-DESKTOP-SOURCES.json`。不复制云端 JavaScript，不安装新 SDK、不引入新数据库／消息服务／调度器或 Agent runtime。

## 主人独立授权

原 paired device 文件增加可选 `sharedCloudDesktops`，每项固定 `{grantId,workspace,provider,machineId,revision}`。只可分享当前已启用、已连接的原云桌面资源，不能通过 workspace/provider 名字泛化到后来电脑。

原主人 CLI：

```text
remote cloud-desktop-grants ACCOUNT DEVICE
remote share-cloud-desktop ACCOUNT DEVICE TARGET.json
remote unshare-cloud-desktop ACCOUNT DEVICE TARGET.json
```

TARGET 指定原 canonical workspace、provider、machineId 和准确资源 revision。撤回还必须带原显示的 grantId，旧授权页面不能撤回后来新一代 grant。重复分享相同原资源保留当前代次；撤回再分享产生新 grantId，旧画面不能借同一机器重获控制。

对应 authenticated owner API 为 `POST /v1/remote/cloud-desktop-grants`、`/share-cloud-desktop` 和 `/unshare-cloud-desktop`。此授权允许人在该原云桌面看画面、鼠标键盘／剪贴板和回交；不授予云创建／启停／删除、宿主命令、文件 API、工具批准、其他项目或任何模型输入。聊天回复／文件／助手／团队／项目配置授权均不推导云桌面权限。

## 手机正常流程

两端“管理 → 云桌面接管”读取当前有效配对的准确资源目录，展示原 provider/machine/revision/当前电脑模式。用户明确确认后才建立原人工持有，再取一次性画面票据；不会启动、替换或认领另一台云电脑。

原 native PortalClient 仅处理以下配对 API，可沿既有 direct/relay 路由：

- `GET /remote/api/cloud-desktops`：准确授权目录，无宿主路径、厂商凭据、真实云 endpoint。
- `POST /remote/api/cloud-desktops/:scopeId/viewers`：`{requestId,machineId,revision}`。
- `POST /remote/api/cloud-desktops/:scopeId/receipts`：同一完整原 open body，只读原接管状态，不 mint 票据或新建接管。
- `POST /remote/api/cloud-desktops/:scopeId/viewers/:viewId/close`：`{requestId}`，只结束自己的原 viewer。

scopeId 包含准确 grantId 和原资源字段的不可逆摘要；原 open 内部 requestId 另固定实际 account/device/pairing/tokenHash，客户端不能自报身份或 URL。响应同时带原 scopeId/kind/raw requestId，真实 viewId、原 machine 和 held/state；只有新领取票据时附一次性 URL。

Android WebView／iOS WKWebView 内嵌同一原 noVNC 页面。票据 URL 必须为配对原 HTTPS origin、准确 `/remote/cloud-desktop/viewer` 路径、无 userinfo／query 且 fragment 为单次 ticket。页面交换票据后清 URL fragment；长期 paired bearer/provider key 不进 WebView。iOS 使用非持久 Web 数据；Android 禁 file/content/mixed content、第三方 cookie 和 popup，导航／子资源仅限原画面路径。原页面 CSP 继续拒绝外源脚本、框架和云端页面代码。

列表和原命令可走现成加密中继，**实时画面需要手机能够直达该原 HTTPS/WebSocket**。此批没有给原 portal RPC 伪装成透明桌面流中继；未配置 remoteOrigin HTTPS 则不提供 paired viewer 能力，也不自动部署反向代理。

## 画面与原权限持续受理

原 `createCloudDesktopViewer` 同一实现可挂本机 owner 或准确 paired HTTPS 前缀，各自票据空间、Host/Origin、WebSocket channel 和资源路径固定；本机原入口继续原行为。

paired viewer 的 prepare、票据交换／续领、画面 state、WebSocket 初次连接、每段图像和每段输入转发都在同一当前 paired device/组织门禁内核对原 grant generation、workspace、机器与修订。输入／图像有界排队，超过保留字节上限关闭原流，防慢授权／慢手机无限缓存。原 `cloud.viewerAlive/viewerCurrent` 仍约束同一 bridge、厂商凭据／配置、machine、持有者及恢复状态。

撤回／重配对／资源修订变化后不再转发新画面或输入，并清原连接／按键后尝试回交。旧 viewer 只能结束自己的持有，不能回交另一窗口、恢复 grant 或操作后来机器。回交是清理，不重新授予资源读写；当前仍配对的原设备可在 grant 撤回后查自己的最小原状态和结束自己的原持有。

只有原宿主生成／保存的 RFB 字节和输入经过代理，远端不能提供原应用 origin 的任意 HTML/JS。沿用原 `RfbClientFilter` 的键／鼠标释放、有界剪贴板和握手保护；厂商长期 token 不进页面或 native 日志。原临时 VNC 会话密码只在当前已授权页面内存用于同一 RFB 连接。

## 未知请求与回交

完整原 computer/account/device/pairing/scope/kind/body/request 先入 Keychain/Keystore，再发请求。新意图缓存包含完整 machine/revision，未知结果不能换电脑、采用新修订或另建编号重发。URL ticket 只存在当前内存，不保存进草稿或命令。

原记录已存在且本机尚无显示画面时，显式“重开原画面”复用同一 open request，只续领该 viewer 的短期 ticket。画面显示期间禁用原生重开，断线使用原页面内的重连，避免重新加载触发原 pagehide 回交；两端 WebView 的实例归属固定当前 URL。重连不新建云资源。只读 receipt 始终返回 canView=false，不构成当前画面权限；续领仍重新受理当前 grant。

“关闭并交回”先销毁本机画面，再按同一 viewId 提交稳定 return request。页面离开／电脑或配对变化时也使用自己的客户端 fork 尝试清理；若 open 结果未知，先读原 receipt 找回同一 viewer，绝不猜一个新 ID。close 确认原 held=false 才结算，其他持有人仍在控制时不宣称整个电脑已交给模型。未确认结果保留完整 cleanup 命令，原页面和原主人入口都可续办。

viewer/request registry 仍是现有短期业务内存，未额外建设持久会话数据库。宿主重启后原 native journal 保留，但短期 viewer receipt 可能不存在；原 CloudComputers humanHold 仍保持人工模式，不能从缺记录推断未接管或自动抢占。此时需要原宿主明确核对／回交，native 不凭旧 id 认领新的持有。

## 本批具体未完成

- 手机经纯加密中继传输实时桌面流；当前仅列表／命令可用原中继，画面需 HTTPS/WebSocket 直达。
- 手机云端文件上传／下载、后台命令、电脑创建／启停／删除和生命周期完整管理；本批只给准确现有桌面的人工控制。
- Windows 本机桌面的手机画面、macOS/Linux 驱动、更多独立云厂商，以及跨进程／远端硬件身份仍未补齐。
- 宿主重启后的 viewer 跨代持有自动找回；当前保留原人工 hold，需在原宿主核对，未假装已完成恢复。
- Windows 驱动／OS 同意、云平台账号／HTTPS 代理配置、真实手机触摸／键盘／剪贴板／断网和按键释放效果，都未执行验收。

最小后置源码为 `test/shared-cloud-desktops.test.ts` 和两端 `DeferredTests/CloudDesktopContract`，未运行。所有测试、编译、类型／语法／扫描／审查／来源完整性、工程生成、App／浏览器／模型／账号／云电脑／设备／服务调用、依赖安装、启动／重启／签名／部署继续暂停。
