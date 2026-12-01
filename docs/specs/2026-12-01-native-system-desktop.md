# G02 原生手机接管 Windows 本机应用

后续BP增加原NativeMobile宿主签名与图形会话挑战，见 `docs/specs/2026-12-01-desktop-host-proof.md`；签名基于已有配对公钥的软件身份，不是TPM硬件证明。

只写源码；用户已明确继续暂停全部测试、编译、检查、审查、来源完整性与真实驱动／App／设备／账号／服务操作。保持原 Pi／ComputerBridge、Windows-MCP、持有者／按键释放、native PortalClient direct/relay。普通配置仍关闭，不安装或启动驱动、不请求系统授权。

## 固定真实执行参考

Windows-MCP `10c2564cc8c3f27e0f753050839c165c036f1667`（MIT）原 Snapshot/_snapshot_helpers 的实际 PNG、缩放和虚拟桌面原点；input.py 的 Click/Type/Scroll/Move/Shortcut 与 ControlStatus 的真实释放。原文件／许可证已保留。OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`（Apache-2.0）原准确目标／controlLease／持有者回交及未知动作语义，和 Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503`（Apache-2.0）原生配对／安全命令模式继续复用。PNG显示及手机控件为必要native适配，不声称此驱动提供VNC或连续视频。

## 独立授权和固定目标

paired device 增加可选 sharedSystemDesktops，单项 `{grantId,profile,driverKey,deviceId,sessionId}`，profile 为 null（原默认桌面）或已有准确命名profile。driverKey为现有完整驱动／配置／schema digest，不接受浏览器或云电脑权限推导。只分享已连接Windows桌面；配置或驱动改版需主人显式重授。实际MCP工具仍来自该profile原allowlist，不自动给手机shell／文件／剪贴板或Pi批准权限。

主人CLI和ownerAPI同名 `system-desktop-grants`／`share-system-desktop`／`unshare-system-desktop`，撤回必须原grantId。共享的安全边界是原宿主／profile／真实driver digest／device/session，不从原生自报URL或配置启动其他工具。

## 冻结配对协议

前缀 `/remote/api/system-desktops`：

- `GET /` → `[{scopeId,profile,driverKey,deviceId,sessionId,available}]`。
- `POST /:scopeId/open` → body `{requestId,driverKey}`；返回 `{scopeId,kind:'open',requestId,result}`。
- `POST /:scopeId/receipts` → body 为同一完整原命令 `{kind,requestId,body,viewId?}`，kind为open/input/close；input/close必须带原viewId，body分别为原open/input/close的完整原body；只读自己原记录，不执行输入或重新接管。
- `POST /:scopeId/views/:viewId/frame {}` → `{scopeId,viewId,frame:{id,mimeType,data,width,height,description},held}`。frame.id为当前准确观察，PNG data只在手机内存，不写命令草稿；width/height来自真实PNG，宿主解析原元数据转换缩放／原点。
- `POST /:scopeId/views/:viewId/input` → `{requestId,frameId,input}`；返回 `{scopeId,kind:'input',requestId,result}`。
- `POST /:scopeId/views/:viewId/close` → `{requestId}`；返回 `{scopeId,kind:'close',requestId,result}`。

viewId 为原宿主产生的43字符base64url，scopeId/driverKey/frameId为64字符hex。open result `{id:viewId,status:'open'|'closed'|'unknown'|'refused',held,canView,deviceId,sessionId}`。input result `{id:viewId,status:'returned'|'unknown'|'refused',held,canView:false,deviceId,sessionId}`；returned只指原驱动返回，非业务完成，界面应刷新观察。close result status closed仅在真实原release/原holder确认后成立；否则unknown保留安全草稿，不能假称回交。

input为严格对象：

```text
{kind:'click',x,y,button:'left'|'right',count:1|2}
{kind:'drag',x,y,toX,toY}
{kind:'type',x,y,text,pressEnter:boolean}
{kind:'scroll',x,y,direction:'up'|'down'|'left'|'right',amount:1..10}
{kind:'shortcut',keys:string}
```

x/y/toX/toY为0..1的当前截图内归一化像素位置；宿主以实际PNG宽高、原Screenshot Coordinate Scale和Screenshot Origin转换为原driver loc，客户端不能自报缩放／原点／UIA label。每次输入（包括结果未知）消耗原frame，下一次必须重新frame；物理ControlStatus generation变化后拒绝旧frame。触摸选点、双击／右键、起终点拖拽、所选焦点输入、滚动和组合键复用原执行。

## 业务持有与未知请求

所有结果可带最小error；receipt无记录时result:null。input返回unknown时保留原命令，可读receipt，或明确“以新画面继续观察”把原命令保存为last后重新取frame；不提供重发原input按钮。此操作不把unknown记成功。open未确认时只读原receipt或对同一view明确close，不另起open抢占。

SystemDesktop service只保存必要有界原生操作回执（原actor/scope/request/body digest/viewId/profile/driver/status），沿现有原子JSON/SerialQueue，不新建数据库／执行器。原生完整命令及原预览对象先入Keychain/Keystore；input发送前原宿主持久记unknown，已登记重放只读，绝不重复执行。frame与截图内容不持久化。grant撤回后同一原配对仅读最小原receipt/close，不能新截图／输入。

open通过原runtime.computerControl take原hold，再受限humanDesktop调用，不能绕过原Pi队列或物理用户接管。原DesktopHold继续保存user状态，服务重启不猜已释放；原回执允许原命令查询，重新显示需当前准确grant和同一原holder，不能认领后来窗口。回交和页面离开使用同一viewId/client fork，未确认保留原命令。

## 原生接线契约

Android新增 `NativeSystemDesktops(source:PortalClient,pairingId:String,store:DeviceStore,onClose:()->Unit,modifier:Modifier)`；iOS新增 `NativeSystemDesktops(source:PortalClient,pairingId:String,onClose:()->Void)`。父existing云桌面页面提供“本机应用接管”入口，原活动云viewer或未决close不切换。新页独立fork，准确目录→明确确认open→当前PNG与选点／输入→观察→close；既有语音、云desktop和管理不改目标。

可新增两端 `SystemDesktopCommand`，严格保存computer/account/device/pairing/scope/kind/request/body/viewId及必要公开目标（无bearer／PNG）。receipt查询body.kind及body.body必须与原body完全相同。未知input只能读receipt／观察，不自动续办输入；close可明确续办同一请求。图片按原width/height等比显示，触点只有图片内容区才转换归一化位置。

所有真实截图／输入／键释放／物理接管／多端撤权／重启及系统体验未验收；不将本批源码等同Windows手机远程桌面已可用。
