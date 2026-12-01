# G02 本机 Windows 桌面跨进程归属

状态：本批只写入源码及后置断言，未运行测试、编译、类型／语法／lint／扫描／审查、来源完整性或任何验证；未安装／启动司机、应用、服务、模型、账号或系统授权，未提交 Git。

原 G02 接入见[Windows 桌面 spec](2026-12-01-windows-desktop.md)。本批补入同一显式本地 stdio／loopback Windows 交互桌面的进程互斥，原 Pi task、角色、预算、driver pin、ComputerBridge 租约和实际 Windows-MCP 输入控制继续使用原路径。

## 源码来源与适配

真实输入释放复用 CursorTouch/Windows-MCP `10c2564cc8c3f27e0f753050839c165c036f1667`（MIT）的 `ControlStatus(release=true)` 和 `ControlCoordinator.release()`。其执行线程、输入账本、物理用户优先与同意逻辑不在 Kada 重建。

进程互斥直接导入项目已安装 `proper-lockfile` 4.1.2（MIT，Made With MOXY Lda）。其真实 `lib/lockfile.js` 的原子 `mkdir`、mtime 归属检查和 `onCompromised` 执行锁机制；Kada 仅适配连接实例和释放条件。固定发布包、原执行代码、署名、已有 lockfile 的版本标识和修改映射见[独立来源清单](../../third_party/WindowsMCP/OWNERSHIP-SOURCES.json)。未做任何 hash／blob／上游一致性核验，也未拉取或安装依赖。

## 原身份和唯一连接

`windowsDesktopLocalSession` 提取原 `windowsDesktopIdentity` 已使用的 hostname／OS user／Windows SESSIONNAME 摘要。stdio 和精确 `127.0.0.1`／`localhost`／`[::1]` loopback endpoint 使用同一个 session；不同 profile 名、项目目录和 desktop 描述别名不能同时启动第二个 Kada 控制连接。

锁位于 OS 当前用户的真实 home 下 `.kada/desktop-ownership/`，使用原 session 的摘要命名。连接在启动 stdio 司机或接入 loopback HTTP 之前先取得该锁，握手后把原完整 driver 摘要绑定到严格 schema 的随机连接实例记录。记录只保留必要 session／instance／driver，不保存 token、配置环境值、截图或 PID。

锁覆盖原连接整个生命周期。`computer_end`、人工 takeover／return 仍调用原 Windows-MCP 实际 release，且保留当前进程连接的锁，避免人工操作期间另一个进程接走同一桌面。原 `desktop-holds` 继续在原 dataDir 保存 user mode／owner／driver，不新增第二份人工持有权威，也不迁移已有历史。

## 释放与未知结果

每次原 ControlStatus 调用前核对当前连接的归属记录；记录损坏、缺失、换实例、司机不符或依赖报告 compromised 时显式失败并清除当前租约／观察代次。异常 MCP 断线保持 `uncertain` 和释放未确认；不能因本进程失去连接就报告已经交回。

`close` 沿原 handoff 队列串行化，先等待已排队调用和实际 `ControlStatus(release=true)`，再关闭原 transport。两步成功后才移除本连接实例记录和锁；缺少原 client、司机仍 ai、UI worker busy、超时、损坏记录或 transport 关闭失败都保留归属并抛错。初始化在全 driver identity 形成前失败时，只可在仍为原本地 Windows-MCP client 的释放路径调用实际 ControlStatus，不获得输入工具授权。

`proper-lockfile` 默认会在进程退出时删除锁，但退出不能证明司机释放。本适配通过它公开的 `fs` 参数保留未确认锁；不按 PID 猜测死亡，也不把 mtime 超时当作可抢占证据。心跳健康检查仍由原依赖执行。未知结果因此可能需要原主人恢复实际司机，再独立确认无运行中输入后人工修复保留记录；本批不提供自动清锁或后台重试通道。

状态增加 `localProcessOwnership`（held／unconfirmed，包含原 session）。这是当前 Kada 连接的本机互斥状态，不等同于实际 Windows 输入状态；实际输入仍以原 `driverControl` 和 `driverControlObservedAt` 为准。非本地远程 profile 不取得这个用户目录锁，继续保留原主人给出的 device/session 边界；本批不声明具备远端硬件认证或原生 Windows 会话证明。

## 后置验证与剩余边界

只保存 `test/windows-desktop-ownership.test.ts` 的完全合成 session 断言：profile／loopback 同身份、另进程拒绝、确认释放后重获、进程退出保留未知锁。原 `test/windows-desktop.test.ts` 的合成 MCP 场景改用临时归属目录，避免后置测试写入真实用户锁。全部断言未执行。

原 Windows-MCP、OS 权限／同意、真实应用和 Pi 任务入口的整体验收仍未执行；断线后自动恢复、多个历史 dataDir 的人工持有迁移、原生 Windows session attestation 与远端硬件身份认证也不在本批实现内。现有配置仍默认关闭。
