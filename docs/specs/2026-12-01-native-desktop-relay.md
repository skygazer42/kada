# G02 手机纯加密中继实时桌面

本批只写源码，不运行测试、编译、类型／语法检查、审查、来源完整性或真实 App／云账号／设备／服务。原 noVNC 1.7.0、RFB 过滤器、Boat 连接、Pi 电脑归属及 Codync 加密 PortalRelay 继续复用。G02 目标仍为整组完成，本批只减少一个具体缺口，未验收不能标记目标完成。

## 固定实际源码

OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`（Apache-2.0）已保留的 `server/routes/desktop-viewer.ts`、`server/browser/desktop/rfb-filter.ts`、`src/lib/desktop-connection.ts` 与 `src/components/DesktopViewer.tsx` 提供原 target／lease／真实 RFB 代理、输入释放与页面生命周期。noVNC 1.7.0（MPL-2.0）未修改的 `core/rfb.js`／`core/websock.js` 支持自带原 raw channel；直接显示原 RFB 渲染与键鼠／触摸／剪贴板。

固定 Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503`（Apache-2.0）的原握手／FrameSealer／FrameOpener 和已有 PortalRelay 实际运行代码供传输复用。新增 HTTP RPC 的画面序号、原生限域桥属于 Kada 薄协议适配，不声称 donor 提供同样 API；没有新增加密算法、中继服务、数据库、执行内核或依赖。原许可与 NOTICE 保留。

## 原画面流与界面

用户选择原手机“加密中继”连接后，云桌面接管仍先提交同一原 open 命令并获得原人工 hold。画面复用该 viewId，不打开需要手机直达 HTTPS 的页面：Android 在固定 `https://kada-desktop.invalid/index.html` 用 WebViewClient 从原配对客户端取原页／noVNC 文件；iOS 通过 WKURLSchemeHandler 的固定 `kada-desktop://viewer/index.html` 取同样原资源。

两端只映射原页和固定 vendored noVNC 目录，拒绝任意 URL、外部 HTML、弹窗、文件／内容访问；页面 CSP 禁联网 fetch 和外部 frame。原 Portal bearer／设备私钥／供应商 token 不进 JavaScript，原生桥仅持随机页面 secret，且动作和 host/account/device/pairing/scope/viewID 在 native 绑定。

noVNC 的原 raw-channel 接口接一个小传输对象，画面按序读、键鼠／剪贴板按序发；原 VNC 临时密码只为同一原渲染连接保留在页面内存。页面原“重连”只建立同一 viewer 的新流；“回交”走原准确 viewId 的 close。根页面关闭仍由原 native secure journal 尝试清理，未知不伪称已回交。

## 配对静态路由

前缀 `/remote/api/cloud-desktops/:scopeId/viewers/:viewId/relay`：

- `GET /page`，`GET /assets/<固定原 noVNC 相对文件>`。
- `POST /state {}` → 原 held／canView 状态。
- `POST /open {requestId}` → `{relayId,closed}`，同一 connection request 重放得到同一流，已关闭不自动换流。
- `POST /read {relayId,cursor}` → `{relayId,cursor,frames:[{sequence,binary,data}],closed}`；最多等待 10 秒，只返回 512 KiB 批次，单段最多 64 KiB。客户端游标作为确认，上批未确认继续返回原帧。
- `POST /write {relayId,sequence,data}` → `{relayId,sequence,accepted:true}`，只表明原输入已受理，不声称应用动作完成。单帧最多 256 KiB，客户端串行并限 1 MiB 待发；相同最近 sequence 与摘要可重读 ack，不再 feed；改内容／跳号／旧号拒绝。
- `POST /close {relayId}` 只关闭原流，保留同一人工 hold 等待明确重连／回交。原 view 的回交继续使用既有配对 viewer close 路由。

原 viewer 连接现在接共享最小 Peer 接口，WebSocket 和 relay 都走原 connect 的 RFB 输入过滤、按键释放、5 秒实际授权／目标复核、断流和人工持有。每段原输出与输入仍经相同授权门禁；中继 read 等待放在 paired device 锁外，避免长轮询阻止回交／撤权。

输出未确认队列最多 8 MiB／2048 段；慢手机触顶结束流并回交，不无界积压。最多 16 个活跃流，每 viewer 最多保留 32 个流 request 的原记录，不移除原 ID 后允许重放开新流。原中继读 45 秒失联后不再回 pong，原持有将按现有连接释放路径结束。

## 原接管衔接

humanHold 属于控制状态，持有／回交只推进云业务全局 revision，不推进授权资源 revision；资源、账号、desktop/tool scope 的实际变化仍推进资源 revision。否则第一次 takeover 会立刻让同一份精确资源 grant 失效。已确认关闭时原 native open 意图缓存才结算，后续显式接管允许新请求；旧未知 open 仍固定原 ID。

## 未完成与待验收

本批源码接入纯加密中继的云桌面流，实际吞吐、输入／触摸／剪贴板、断网／撤权／背压／释放／多端体验未验收。当前中继采用已有 RPC 批次，连续高帧率和弱网延迟表现需后续真实测量，不能以代码替代结论。

G02 仍缺 Windows 本机手机画面、macOS／Linux 驱动及更多厂商、跨进程／硬件身份、跨重启 viewer 找回、手机大文件／分片／文件夹／批量、跨设备／宿主原请求迁移与手机凭据设置。所有驱动／OS 同意／云账号／HTTPS 基础设置与统一验证继续暂停。
