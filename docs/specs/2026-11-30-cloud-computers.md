# G02 云电脑移植

当前为源码实现，未测试、编译、检查或连接真实供应商。生命周期、桌面、云终端、文件与 owner 远程画面已分别接线；账号/过期创建找回和完整运行验收仍单列，不能称为完整云电脑产品已可用。

## 固定代码来源

OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`，Apache-2.0：

- `server/boat.ts`：Boat v1 sandboxes、分页、命名、resume/stop、显式删除确认头。
- `server/boat-create-idempotency.ts`：原创建 key/body 和未知响应恢复。
- `server/boat-delete-journal.ts`：原目标删除记录和结果栅栏。
- `server/cloud-computer-tools.ts`：原九项截图/屏幕尺寸/鼠标键盘/文字/URL 工具 schema 和实际 xdotool/xclip/xdg-open 命令。
- `server/boat.ts`：`isolatedRemoteCommand`、`panelShotCommand`、JPEG 和 files base64 读取。
- `server/cloud-computer-once.ts`：原动作身份与远端原子 mkdir claim；本机适配禁止原先首次无法保存 claim 时仍执行的分支，也不自动删 claim 或重发动作。
- `server/boat-command.ts`：原 detached 命令、processId 状态读取和有界前台等待。
- `server/cloud-computer-background.ts`：原后台命令、状态/丢失/非零退出、Unicode 日志尾部和等待合同。
- `server/cloud-computer-files.ts`：原 2 GiB 流传输、签名 GET/PUT、300 秒链接、256 MiB 磁盘余量和临时文件发布；适配原 Workspace、私密数据目录和相同内容复用，保留不同的已有本地文件。
- `server/routes/desktop-viewer.ts`、`server/browser/desktop/views.ts`、`rfb-filter.ts`：同源 owner 画面、原目标/控制归属、RFB 分片解析/按键释放、双向流与背压。RFB 原始 MIT 来源和许可证一并保留。
- `src/lib/desktop-connection.ts`、`src/components/DesktopViewer.tsx`、`computer-takeover.ts`、`remote-desktop-panel.tsx`：真实 noVNC、Unicode 按键/粘贴、移动输入、页面生命周期、唯一接管及失败回交。
- 与 donor 相同的 noVNC `v1.7.0`：原 `core/` 与 `vendor/` ES 模块保存在 `third_party/noVNC`，MPL-2.0 及各组件许可证/原文件头保留；没有安装依赖或改仓库整体许可。

原文件保存在 `third_party/OpenMausBot/computer-source/server/`。没有移植其 Agent、调度器、账号服务或数据库，不使用受额外限制的 enterprise 代码。

## 当前生命周期代码

`src/ports/boat-provider.ts` 连接显式配置的 Boat API；默认 `https://boat.dev/api/v1`，只存环境变量名。`src/cloud-computers.ts` 用本机有界业务记录保留安装身份、原项目、供应商配置摘要、凭据摘要、原电脑 ID/name 和操作回执。

创建固定 `Idempotency-Key` 和 `{ttlSeconds,noEnv:true}`。先保存真实 ID 再命名；丢失命名响应读取同一 ID。24 小时后仍无原 ID 时不盲目重建。启动、停止、删除在网络发送前记下尝试；未知结果只继续读取原目标，不暗中重发。删除要求原 ID/name 和 `X-Ascii-Confirm-Delete`，读到原目标不存在才完成。删除会移除供应商侧磁盘；停止保留磁盘。外部改名、换配置或凭据不接管为新资源。

本机工作台 → 跨电脑派工 → 云电脑，以原项目票据固定范围。供应商库存和回执不含环境、IP、stream token 或 provider 原始错误正文。普通配置默认关闭，不自动启动、安装或申请云资源。

CLI：`computers cloud|cloud-browser|cloud-preview PLAN.json|cloud-apply PLAN.json|cloud-continue OP_ID|cloud-refresh PROVIDER`。owner API 为 `/v1/cloud-computers` 及其 `browser-link`、`preview`、`apply`、`operations/:id/resume`、`providers/:id/refresh`。

## 助手桌面接线

owner 在原资源选择“将原桌面连接给本项目助手”，固定原电脑 ID/修订。`src/boat-desktop.ts` 用已安装 MCP SDK 的 InMemoryTransport 接 `ComputerBridge.connectTransport`，`src/ports/boat-desktop-commands.ts` 保留原工具 schema/命令和环境隔离。没有新服务、Agent、运行器或系统驱动安装。

原名 `browserProfile` 的兼容字段同时承载 `cloud-<原资源摘要>` 电脑配置。新 CLI 会话用 `chat --browser-profile NAME`；具名助手设置列出同项目已连接电脑，成员沿原工具交集和原阶段使用。跨项目选择、换电脑/配置/凭据、未解决生命周期、未就绪机器均拒绝；不自动启动或换机。旧会话不切换设备。

每次原生调用固定 Pi tool task ID、owner、原驱动身份和工具名；变更动作在远端持久目录原子认领后执行，丢失答复或再次认领均不重做。原租约、控制代次、接管等待、预算、unsafe replay 和未知结果约束继续生效；必须截图才算新观察，读取屏幕尺寸不能解锁点击。截图为原生尺寸 JPEG，单帧最多 8 MiB，复用固定临时路径，不累计每步图片。提供的环境不含供应商钥匙。

页面可暂停助手的桌面操作或交回控制，经过原 Runtime.computerControl 队列与固定 driver 摘要；人工远程画面经同一持有者进入宿主代理。空闲停止/删除先停用本机桌面连接，活动租约/用户控制不被抢走。原电脑重连沿同一 ComputerBridge 实例和静态身份；重启仅恢复先前明确启用的本机 MCP 接线和未回交的 user 控制，不启动供应商命令。普通未配置状态仍关闭。

CLI `computers cloud-desktop PROVIDER CHANGE.json` 和 POST `/v1/cloud-computers/providers/:id/desktop?workspace=...` 接收 `{enabled,revision,machineId}`。本机原项目页另有 `providers/:id/control`，控制只暂停/回交同一电脑，不提交或批准任务。

## 云终端与双向文件

原连接默认仍为九项桌面工具。owner 在同一资源明确启用“云终端与文件传输”，或向 desktop 接口传 `capabilities:"workspace"`，才加入原 `exec`、`exec_status`、`copy_from_computer`、`copy_to_computer`。完整工具列表保持 donor 顺序，原九项索引不变。权限范围属于 driver 身份；改动范围会使旧 pin 失效，旧会话不自动获得终端或文件能力，新会话/助手修订明确采用。

执行和传输回执在同一 `cloud-computers.json` 的有界 `work` 数组保存，不建第二个运行时或数据库。每项固定原 Pi tool task ID、actor/成员摘要、原项目/provider/电脑/driver、输入摘要和修订。完整命令正文仍由 Pi 原工具记录保存，业务元数据不复制正文、凭据或签名 URL。原结果最多保留 512 项；满额保留历史并拒绝新项。

`exec` 保存发送意图后 POST 原 `commands` 的 `detached:true`，保存实际 provider processId，再答复固定 `bg-<原调用摘要>`。普通前台调用只在当前工具调用内读取最多 25 秒；未结束按运行中返回，同一原句柄继续读取。`background:true` 立即交回原句柄。`exec_status` 按原项目/actor/driver/机器查原回执，只 GET 已知进程，最多等待 60 秒；不会开始或重发命令。实际非零退出、丢失进程、缺失退出码和读取失败分开保留，旧输出带 observedAt，stdout/stderr 分别限 4000/2000 UTF-16 单位并避开半个代理字符，凭据行沿原工具规则遮盖。后台完成不新增自动唤醒、计费保活、通知或 Agent；电脑寿命沿 owner 原 TTL/启停配置。

文件直接流式收发最多 2 GiB，不把整份文件放入内存。签名链接只在宿主短暂使用，GET/PUT 不附供应商 Authorization/Cookie，不跟随重定向，不把链接写入日志、回执、模型或云环境。HTTP 只允许配置为本机 HTTP 的同主机测试 provider。provider 先确认同一文件 path 和方法，远端路径限 `/home/user/` 或 `/tmp/`。

本机文件限原 Workspace 内的普通相对路径，不接受符号链接逃逸、Kada dataDir、私密状态/凭据目录、`.env` 或私钥文件。下载写到同目录独占临时文件，保留 256 MiB 磁盘余量，流量/声明长度有界，完成后以原子链接发布；相同字节可复用，已有不同字节保留并报冲突。上传按原源文件长度流出，完成才由 provider 替换原远端路径；本机源发生变化或答复丢失则保留未知，不暗中再 PUT。回执只留真实 path/bytes/sha256。

长工具仍用原 ComputerBridge 队列、租约和 Pi 取消信号；单次文件调用上限九分钟，只在活动调用内延长原租约。接管立即取消云调用并等待原队列，尚可能已执行的 provider 效果保留未知。网络流不占全局业务记录队列；状态与回执短事务使用原修订比较，迟到结果不能覆盖生命周期已经改变的记录。关闭时取消并等待活动调用，避免宿主释放数据锁后再写旧回执。

owner 页面展示原命令、文件和未知记录，可只读查询同一进程。CLI `computers cloud-work WORK_ID` / POST `/v1/cloud-computers/work/:id/status?workspace=...` 共用原状态。停止/删除预览列出未结束或未知的原工作，原确认仍是唯一生命周期写入；停止保留完成未确认状态，删除保留丢失记录，均不自动重跑工作。

## 人工远程画面

项目云电脑页提供“接管并打开远程画面”。`machineId/revision/requestId` 固定同一项目和电脑，先沿原 Runtime/ComputerBridge 获取属于该页面的人工控制，再领取同源一次性票据。打开响应丢失时沿原请求续办，弹窗关闭、join 失败或页面退出只释放该页面的原 hold；不能交回另一页面后来取得的控制。

`src/ports/boat-viewer.ts` 只对原 ready 电脑请求 `desktop?vnc=1`，有界等待 VNC provisioning；不 create/resume，不自动切换 WebRTC。`src/cloud-desktop-viewer.ts` 将标准 noVNC `vnc.html` 的原 path/`_token` 或直接 WSS 接到固定宿主 WebSocket 代理。只允许 HTTPS/WSS，显式 loopback 测试 provider 才接受同主机 HTTP/WS。provider URL/token 留在宿主，不放页面、模型、日志或业务 JSON，不向上游转发本机 bearer/Cookie。只有画面协议跨边界，云端页面脚本不在本机 origin 执行。

`/cloud-computers/viewer` 直接加载与 donor 相同的原 noVNC 1.7.0 ES 源码，支持真实画面、缩放/鼠标/触控、Unicode 文字、Tab/Esc/Ctrl+Alt+Delete、Ctrl/⌘V、显式剪贴板、全屏和同一电脑重连。远端剪贴板只显示在该页，不自动读取本机系统剪贴板或申请权限。没有安装系统驱动、CuaDriver、依赖或启动本机服务。

RFB 分片按原消息边界解析，支持 3.7/3.8 None/VNC-password 握手，输入每次仍核对原 holder/driver/账号与来源会话。画面归属失效即停止转发。关闭前释放该连接按住的键和鼠标按钮，`ComputerBridge.returnControl` 等待注册画面关闭屏障后才允许 Agent 重新拿租约。旧票据和迟到旧页面不能接回或释放新 holder。

同一 cloud 业务记录只增加原 `humanHold`。重启仅恢复本机桥和原 user 控制，不连接 provider 或自动回交；明确交回才清除同一 holder/driver。关闭失败或原回交未知时如实保留，由 owner 从原项目处理。64 项短期视图、16 条 Socket、心跳/存活重查、背压及有限断线宽限只负责 UI 资源。原手机通道和画面按路径共享现有 HTTP server，不新增监听端口或 Agent 调度器。

CLI `computers cloud-viewer PROVIDER VIEW.json` / POST `/v1/cloud-computers/providers/:id/viewer-link?workspace=...` 使用 `{machineId,revision,requestId}`，只返回本机票据链接。noVNC `core/` 与 `vendor/` 原文件、MPL-2.0 和组件许可证保存在 `third_party/noVNC`；RFB 原 MIT 来源许可证亦保留，不改变整个仓库许可。

标准 noVNC URL/path/token 映射、真实 RFB/音频外的画面、触控、剪贴板、断线与原手机通道共存均未运行验证。WebRTC-only 页面及非标准 provider 私有 Socket 不能算已支持。

## 保留范围

尚需原账号更换/重绑定、创建过期的显式库存找回及全部实际运行验收。命令启动答复丢失且没有 provider processId 时，保留原回执未知，由 owner 查看原机器/实际文件；没有猜测 PID、盲目再启动或自动替换。不得把钥匙送进沙箱或新增第二个执行内核。全部工具和接线尚无运行可用结论。

只保存 `test/cloud-computers.test.ts`、`test/boat-desktop.test.ts`、`test/boat-desktop-work.test.ts`、`test/cloud-desktop-viewer.test.ts` 验收源码，涉及原创建/命名/删除回执、账号/项目/actor、进程与文件、VNC 链接/分片/按键释放、原画面关闭屏障、迟到 holder 和未回交状态恢复；本轮不运行，没有调用真实服务或启动 App。
