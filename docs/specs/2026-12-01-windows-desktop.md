# G02 Windows 通用桌面应用

状态：本批源码接线已写入，未测试、编译、检查、安装或启动驱动。Windows-MCP 是明确选择的可选驱动，普通配置继续默认关闭；首个已选择 agent-browser、本地测试网页和原有云桌面不自动改成通用系统权限。

## 实际执行代码出处

固定 CursorTouch/Windows-MCP `10c2564cc8c3f27e0f753050839c165c036f1667`，MIT，原 LICENSE.md／copyright 和实际 Python 模块保留在 `third_party/WindowsMCP/desktop-source/`。逐文件和适配映射见 `third_party/WindowsMCP/SOURCES.json`。

| 能力 | 原执行代码 | 接入位置 |
| --- | --- | --- |
| 截图、UIA 和坐标 | `tools/snapshot.py`、`_snapshot_helpers.py` 的 capture/build_snapshot_response，原 scale/origin/virtual desktop 输出 | 原 MCP 直接返回 screenshot/UI Tree；ComputerBridge 仅承认完整 capture 元数据和实际图像／UIA 作为新观察 |
| 应用与窗口 | `tools/app.py` 的 App launch/switch/resize | 直接调用现成驱动，不另建窗口自动化；绝对 executable/argv 启动不由本 profile 授予 |
| 鼠标／键盘／等待 | `tools/input.py` 的 Click/Type/Scroll/Move/Shortcut/Wait/WaitFor 与原 label 解析 | 原输入 schema 和真实执行沿原 MCP，现有 Pi lease/role pin/task origin 仍约束调用 |
| 实际人工控制 | `tools/control_status.py` 的 release 和 `desktop/control.py` 的 state/generation/input ledger | 起用／每次调用前读原 ControlStatus；结束／接管／关闭明确 release=true，原驱动保持 balanced/strict 控制与用户优先 |
| 传输身份 | 原 `__main__.py` 的 windows-mcp FastMCP、stdio/streamable-http 与 `infrastructure/auth.py` 的 Bearer | 原 Client/Stdio/HTTP Transport；本地 launcher 或原 endpoint/credential 引用固定，不安装 SDK 或第二个 Agent |

真实 UI 执行继续 Windows-MCP，Kada 只为当前 Pi 工具／任务归属、固定设备／会话、原租约和接管恢复作薄适配，不复制 Windows UIA 引擎、其调度／控制线程或模型运行时。

## 配置与正常入口

在原 `computer` 或 `browserProfiles.名称` 增加明确 desktop 描述。推荐使用已有命名 profile，让新任务显式选它：

```json
{
  "browserProfiles": {
    "windows": {
      "transport": "stdio",
      "command": "C:/Existing/WindowsMCP/windows-mcp.exe",
      "args": ["serve", "--transport", "stdio", "--control", "--control-policy", "balanced"],
      "desktop": {
        "driver": "windows-mcp",
        "deviceId": "original-windows-host",
        "sessionId": "original-interactive-session"
      },
      "tools": ["Screenshot", "Snapshot", "App", "Click", "Type", "Scroll", "Move", "Shortcut", "Wait", "WaitFor"],
      "observationTools": ["Screenshot", "Snapshot"],
      "leaseMs": 120000
    }
  }
}
```

示例路径必须替换为已安装 launcher 的真实绝对路径，不运行 uvx/pip 或其他隐式安装。固定上游当前要求 Python >=3.14 和自己的 UIA/Win32 依赖；本批没有安装或确认本机环境满足这些条件。也可连接原 HTTP MCP URL；公网 HTTPS endpoint 必须有 tokenEnv，保持原 Bearer 验证，不转发到另一个 endpoint。

新 `chat/run --browser-profile windows`、原项目助手 browserProfile 和原团队成员均复用现有 ComputerBridge。保留原命名字段是为了沿已有角色和 Pi pin，不是新浏览器执行器；状态新增 kind=windows-desktop、实际 driver/device/session、最后确认的 driverControl/时间和控制故障原因。

`computer profiles`、`computer status|takeover|return --browser-profile windows` 使用原主人入口；助手设置仍只保存原准确工具名单，角色必须明确选择新的 computer 工具。新增 desktop 绝不让旧 agent-browser 任务或无驱动 pin 的历史会话自动获得系统桌面能力。

## 原身份、租约与观察

Windows driver key 包含明确 device/session、原 launcher／参数／环境或 HTTP endpoint／credential 摘要、服务版本、准确已选工具 schema、观察范围及 lease。配置复制成原固定快照，后来的 transport token/版本/schema 变化不能悄悄换到另一驱动。

本机 stdio／loopback 的物理会话由原 hostname/user/Windows SESSIONNAME 派生，命名别名不能把同一交互桌面当作两个独立浏览器并行使用。原 server 的 session 去重继续拦重复；远程 profile 使用主人明确的 device/session 边界，不宣称 Windows-MCP 自身提供远端设备密钥认证。

每次 Windows 工具都要准确原 Pi task/owner/driver pin。computer_begin 仍是原唯一租约；只有成功 Screenshot／Snapshot 才解除新租约观察要求。Screenshot 返回图像和原元数据才有效；Snapshot 必须含真实 UI Tree 或图像及原元数据。FastMCP 返回的普通 Error 文本不能因为 MCP isError 缺失而被误当成功观察。

只有本租约最近一次有效 Snapshot UI Tree 可用 label，截图不能继承旧 label。每次输入／等待后清观察与标签，需要重读；原 driver generation 变化也使旧观察失效。截图 scale 和 origin 不被重算，模型按原返回元数据选择坐标。旧 UIA／截图在模型上下文可省略，原 Pi 历史不改写。

未知输入沿原 replay:unsafe，不自动新请求重试。重新观察可以恢复任务判断，但不声称刚才点击／提交已成功。shell、file、registry、process、clipboard、任意 executable/argv、截图 save_path 和司机策略不在本 UI profile；终端／文件继续原 Pi 工具范围，不能借 Snapshot 写任意路径。

## 人工接管与恢复

驱动必须实际启用 balanced/strict 原生人工控制，disabled／relaxed 或控制状态缺失拒绝接入。Kada 不替用户同意 Windows-MCP 的同意窗，不修改其物理输入监测或控制策略，也不假装替 OS 授权。

computer_end、自动任务 lease 释放、人工 takeover／return 和关闭都会调用原 ControlStatus(release=true)。返回仍 ai、UI worker busy、资源未知或超时，标记释放未确认，不对用户报告已经交回；旧 owner 可明确结束或通过原主人控制入口恢复。成功后清 Pi lease，新租约仍要重新观察。

人工持有状态仅在原 dataDir 的 desktop-holds 文件保存必要 driver／mode／owner。重启若原记录为 user，则恢复人工控制，不自动派工输入；司机或 owner 变化不能清另一个原持有记录。文件损坏时保留并拒绝接线，不返回空成功。原 Windows 输入服务实际状态仍由其 ControlStatus 确认，两者不互相伪装。

网页登录／人类验证／系统权限步骤可复用原 computer_request_sign_in 和受保护问题／接管回交，不把密码和验证码送给模型。本 profile 不提供 saved-login 自动填充，原 agent-browser 的 Windows 保护填充路径不改。

## 本批未完成

- Windows-MCP 安装、实际 Python/依赖环境确认、驱动同意／UAC／系统权限和真实 Windows 应用效果，均未执行。
- macOS／Linux 通用桌面驱动、本地 OS 全量权限设置页及更多独立云厂商没有在本批开发。
- Windows 本机跨进程多客户端仲裁、远程设备硬件身份认证、手机实时桌面控制页及系统级文件选择／跨应用数据交付的完整 UX 尚未接齐。
- Boat 已有云桌面／终端／文件／人工画面代码本批未新增供应商，其真实平台生命周期、文件和费用也未验收。

最小后置场景仅保存 `test/windows-desktop.test.ts` 与完全合成的 `test/fixtures/windows-desktop-server.ts`，覆盖固定 driver／scope、新观察／标签、实际 release、旧无 pin 拒绝、未知输入与原人工控制；未执行、不生成截图。全部测试、编译、类型／语法／扫描／审查／来源完整性、真实 driver／浏览器／模型／账号／设备／系统授权／服务、依赖安装、启动／重启或部署仍暂停。
