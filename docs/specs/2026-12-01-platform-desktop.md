# G02 macOS / Linux 原生桌面适配（实现草稿，未验证）

父接线已写入：`ComputerConfig.desktop` 现在接受原 Windows 与 Cua descriptor，`ComputerBridge` 共用原工具／Pi lease／接管／回交／关闭路径；Cua 使用原 start/get/end_session 和无 prompt 的权限读取，截图观察只留当前租约。原跨进程 ownership 也接受 Cua 图形会话 key，确认 end_session 和 transport close 才释放。未修改默认配置、未安装／启动 CuaDriver，未请求系统授权；以下实现仍未编译或运行验收。

本批将已有高星项目 [trycua/cua](https://github.com/trycua/cua) 的 MIT Cua Driver 接入边界移植为 `src/ports/platform-desktop.ts`，原始执行仍交给用户另行安装并显式选择的 `cua-driver mcp`。固定提交为 `ae482616f98007fe9d895b9bdd8a47e580bce7a2`，Driver workspace 版本为 `0.70.6`。选择时 GitHub 元数据为 33,586 stars；该数字只解释来源选择，不代表本项目已验收。原始 contract、MCP wire、会话实现与两平台截图/输入实现，以及原始许可证、归属和修改说明，保留在 `third_party/CuaDriverDesktop/`。

没有新增 Agent loop、调度、数据库、安装器或原生桌面执行器。现有 Pi 和 `ComputerBridge` 继续承担任务工具与租约。适配只接受现有可执行文件的绝对路径和 `args:["mcp"]`，不启用默认配置，不调用 CuaDriver 安装流程、`--direct`、权限授予或审批绕过。

## 原始执行能力与收窄边界

公开工具为 `get_desktop_state`、`get_window_state`、`list_windows`、`get_screen_size`、`get_cursor_position`、`click`、`drag`、`scroll`、`move_cursor`、`type_text`、`press_key`、`hotkey`。原 Driver 的 `target` union 与 `action_target.rs` 决定每次输入是主桌面还是精确 `(pid, window_id)`，不创造私有端点或假接口。

模型不能提供 `session`、文件输出路径、legacy scope/pid/window 输入组合或新的 action target。适配将配置会话和刚观察目标传给原 Driver。窗口观察请求同时取 PNG 和结构化 `elements`。点击像素携带原 `capture_id`；元素点击只接受本次原快照实际返回的完整 token。拖动、滚动、移动限定在本次截图边界内，坐标缩放和原生 frame 校准继续由 Driver 实现。每次输入、接管、回交、断线或租约变更后，调用方必须丢弃该观察；下一次输入前重新截图。

`get_screen_size`、`get_cursor_position`、`list_windows` 不授予输入观察。桌面点击/滚动必须明确 `delivery_mode:"foreground"`，窗口保持原 Driver 的显式 background/foreground 语义。`platformDesktopAction` 保留 `confirmed`、`partial`、`unverifiable`、`suspected_noop`、`refused`，不把已发送但未证实的输入自动重试或当作完成。

## 权限、存活和回交

内部控制工具仅由宿主调用，不暴露成模型权限配置：`check_permissions`、`start_session`、`get_session`、`end_session`。macOS 权限读取始终 `prompt:false, probe_direct_capture:false`，要求原 Driver 自身 `driver-daemon` 身份具有 Accessibility 与 Screen Recording。启动者终端/IDE 的 grants 不能替代所选 Driver app 的原始身份，直接模式不在本 profile 范围。

Linux 保留原 Driver 的 X11 连接、AT-SPI 和 Wayland enabled 报告。适配不设置 Wayland 开关，不创建 portal grant、不改系统配置；只有原驱动已报告可用图形会话才继续，截图和输入的具体支持仍依照原驱动返回。AT-SPI 不可用时不声明元素树可操作。Linux 不同 compositor/app 的兼容性仍待用户允许的真实平台验收。

会话使用配置 `sessionId` 作为原 Driver 公共 label，跨调用保持一致，仍受 Driver 的 transport ownership 隔离。开始/存活/释放分别解析原生 `start_session`、`get_session`、`end_session` 回复。只有 `active:false` 的清理回复才确认释放；pending/partial cleanup 保持未确认。`get_session` 的 active/expiry 是 Driver 会话存活，不是物理键鼠接管、OS 锁屏或全系统空闲检测。跨进程互斥与用户接管仍归现有宿主控制边界，不能以此取代。

## ComputerBridge 最小接线契约

1. `ComputerConfig.desktop` 扩展为现有 Windows target 与 `PlatformDesktopTarget` 联合；Cua descriptor 为 `{driver:"cua-driver",platform:"macos"|"linux",deviceId,sessionId}`。仅显式匹配时调用 `validatePlatformConnection`。现有浏览器 profile 和未声明 desktop 的 Cua 连接不能借用桌面授权。
2. 连接后要求原 server name 为 `cua-driver`、version 为 `0.70.6`，包含配置 UI tools 和 `platformDesktopControlTools`。`platformDesktopIdentity` 绑定原 executable/args/env、主机图形 session、目标 descriptor、版本和原工具 schema；由宿主现有共享租约继续保持跨进程互斥。
3. 使用 `platformDesktopTool` 发布收窄的原工具 schema；每次 call 前调用 `platformDesktopArguments(name,args,desktop,lease.platformObservation)`。调用原 MCP 后，截图将 `platformDesktopObservation` 保存到当前 lease，输入将观察失效并保留 `platformDesktopAction` 的实际 effect。
4. 连接/新建原会话/回交后调用 `platformDesktopPermissionRequest` → `platformDesktopPermissions`，以及 `platformDesktopControlRequest(desktop,"start")` → `platformDesktopControl(...,"start")`；每次动作前用 `"observe"` 确认原会话依然 active。接管/释放/关闭序列在完成当前 call 后用 `"release"`，拒绝未确认清理。回交后重新显式 start 并要求新截图。
5. tools/call 和 grant 校验顺序继续由 `ComputerBridge` 与既有持久授权处理；以上函数不发起进程或网络调用。

## 待运行断言与状态

`test/platform-desktop.test.ts` 仅写入断言源码，覆盖 profile 禁止 shell/截图写文件、当前 capture/token/坐标绑定、无关只读工具不授予观察、原权限身份、会话清理未确认与实际 action effect。按用户要求，本批没有运行测试、编译、类型/语法/静态检查、审查、源码完整性命令或任何桌面运行验证，也未修改真实驱动/应用/Provider/账号/设备/服务或安装配置；没有提交、推送或运行版本整合。上述“实现”只表示代码已经写入，不能宣称流程可用。
