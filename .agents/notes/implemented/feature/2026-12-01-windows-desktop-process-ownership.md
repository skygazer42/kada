# Agent Note: Windows 本地桌面连接保留跨进程归属

Status: implemented

## Problem

原 ComputerBridge 租约和 SerialQueue 只限制本进程；同一 OS 交互桌面可以从另一个 Kada 进程经 stdio 或 loopback 再连接。原 Windows-MCP ControlCoordinator 负责本司机输入和用户优先，不替各 Kada 进程仲裁。单纯重用不同 dataDir 下的文件不能覆盖这一边界。

## Decision

本地进程互斥直接使用已安装 `proper-lockfile` 4.1.2 的原子锁。连接在启动原 MCP 之前取得锁，使用与原 Windows driver key 相同的 local session 摘要；固定存放 OS user home，避免项目和 profile 别名带来并行控制。握手后记录原 driver digest 和本连接随机实例，每次实际 ControlStatus 前核对。

锁保留到原 Windows 输入释放和 transport 关闭都成功。takeover／return／computer_end 只交还实际输入，当前连接保留互斥。异常退出和未知释放不得删除归属，因此通过依赖公开 fs adapter 阻止其退出自动清锁，并关闭按 mtime 过期抢占；无 PID 生存猜测和自动恢复。跨进程归属不改变原 dataDir 人工持有记录，也不为远端自报 device/session 宣称硬件认证。

本篇补充[原 G02 接入决定](2026-12-01-windows-desktop.md)，保留其 Pi／实际司机边界。来源与细节见[进程归属 spec](../../../../docs/specs/2026-12-01-windows-desktop-process-ownership.md)和[固定来源](../../../../third_party/WindowsMCP/OWNERSHIP-SOURCES.json)。既有记录属于部分重叠；凭据锁和登录秘密记录与本决定无关，不改写历史记录。

## Alternatives considered

- 只用原 SerialQueue／dataDir 人工 hold：没有新增依赖和进程退出遗留，但不能阻止另一个进程控制同一桌面。
- 按 proper-lockfile 默认超时或 PID 删除旧锁：能自动恢复退出后的启动，但时间流逝或宿主退出不证明 Windows 输入线程和未知动作已经结束。
- 新建本地控制服务、Windows 原生 mutex helper 或调度器：能集中仲裁，却重复项目已有运行路径并引入新的安装／进程生命周期；已安装文件锁足够表达当前单连接范围。

## Consequences

正常关闭释放可让下一进程取得同一本机桌面；人工持有和不确定动作期间没有第二个 Kada 连接。未知退出主动保留锁，代价是需要原主人恢复真实司机并在独立确认释放后处理保留记录；本批没有自动清锁入口，远端身份仍未认证。

只保存合成锁冲突／释放／未知退出断言及原合成 MCP 临时目录适配。用户仍禁止全部测试、编译、检查、扫描、审查和验证；未运行任何脚本门禁或真实驱动，也未提交 Git。本记录的 implemented 仅表示源码写入。
