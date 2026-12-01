# Agent Note: 主人按准确原资源确认恢复保留桌面锁

Status: implemented

## Problem

原 G02 连接在异常断线时保留本机进程锁，避免把未知输入当作已释放；但没有正常恢复入口，主人只能直接处理文件。单独按 PID 或 mtime 清锁无法证明原司机输入已停止，也可能触碰后来归属。这里补只基于明确主人 attestation 的准确资源恢复。

## Decision

`DesktopOwnershipRecovery` 使用原 owner schema、原 win／cua session 路径和已安装 `proper-lockfile`。preview 仅读取原记录和锁快照，产生固定 review revision／nonce。apply 要求主人重复同一 session、instance、driver 并明确原实例停止、原司机输入释放；本进程同一 session 仍活动时由必填 callback 拒绝。

源码先持久化必要意图，再用原子非空标记占住准确原锁，避免普通 rmdir 在移动 owner 的中途开放会话。原 owner 和 lock 依次移入保留归档，不执行递归删除；最后保存明确 `owner-attested` 的回执。未完成意图继续同一 review，已归档资源仅补原回执，不触碰后来 owner。原锁的 heartbeat、无输出或 PID 都不作为恢复授权。

这补充[原本机归属决定](2026-12-01-windows-desktop-process-ownership.md)，保留它的默认关闭、真实司机控制和未知结果边界；不改写正常 ComputerBridge、Pi 角色、预算或人工 hold。来源与接口见[恢复 spec](../../../../docs/specs/2026-12-01-desktop-ownership-recovery.md)及[来源清单](../../../../third_party/WindowsMCP/OWNERSHIP-RECOVERY-SOURCES.json)。该原决定与本篇部分重叠，不覆盖它的正常生命周期规则。

## Alternatives considered

- 直接删原 `.lock`：实现最短，却没有固定 review、主人 attestation、原 owner 归档或半途回执，可能在 owner 尚未移走时重新开放同一桌面。
- 按 PID／heartbeat 自动恢复：减少人工步骤，却不能证明原司机输入已释放；未知输入仍要由原主人独立确认。
- 在恢复模块启动司机并调用 release：可以获得更多实时输入状态，但会越过本批不启动司机的授权边界，并混淆“恢复本机保留锁”与“实际司机释放”。正常驱动调用仍归原 ComputerBridge。
- 新建控制服务或恢复数据库：可集中协调，但原文件锁、固定原资源与少量意图／回执已足够表达当前边界，不再增加运行时。

## Consequences

主人可对原实例给出具体确认后隔离保留锁，完成后仍显式重连；每次恢复保留可追溯的原记录与明确人工确认依据。代价是模块不能技术证明外部进程已停止或司机输入已释放，也不自动修复损坏记录、恶意同用户修改和历史 dataDir 人工持有迁移。鉴权和正常主人 CLI／API 由父任务接入。

只保存最小合成目录断言；没有运行恢复、测试、编译、类型／语法／lint、扫描、审查、来源校验、Git 验证或真实服务。本篇 implemented 仅表示源码写入，用户禁止的验证门禁没有执行。
