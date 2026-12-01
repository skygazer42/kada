# G02 其他桌面系统继续复用原桥

选择固定MIT高Star Cua实际macOS/Linux驱动，不自写原生鼠标/截图/AX/AT-SPI后端；保留原源码、MCP合同、许可和必要适配。只接受用户已有绝对executable、args mcp与明确device/session/platform，不安装不默认启用CuaDriver或请求系统授权。

原ComputerBridge按显式driver分支复用同一Pi授权/工具/lease/队列/接管/恢复。Cua原start/get/end_session只由宿主内部调用，不暴露成模型权限；prompt:false检查原驱动权限，当前截图capture_id、原target和元素token保留在本租约，每次输入清观察。session active是存活而非物理键鼠空闲，不虚构Windows ControlStatus。

复用原Windows ownership的已安装proper-lockfile给Cua图形session，跨dataDir仍同一用户目录。真实end_session与transportclose才清锁，未知保留fence。没有新增DB/运行时/安装器。原物理用户接管/跨进程异常恢复及平台兼容性无运行证据，用户禁止任何测试编译检查审查/真实driver，本批仅源码。
