# Team work stop implementation plan

> 使用 superpowers:executing-plans 在当前隔离 worktree 内联实施，最后集中复核。

**Goal:** 从原聊天、团队页和终端停止选定团队回合，并让原队列继续交付。

**Architecture:** Turn 保存有版本的 stop 请求，Pi 原 abortTask/Conversation.abort 清理原工作，原恢复在队列继续前确认；原 chat/Owner/页面薄入口共用 runtime 服务。

**Tech Stack:** Pi 1.4.0、TypeScript、现有 node:test/tsx、原 HTML 与 agent-browser，无新依赖。

**Spec:** [单次停止契约与固定源码](../specs/2026-11-29-team-work-stop-design.md)

## Global Constraints

复用 Pi 原执行与持久队列，保留预算/逐次审批/历史与用户浏览器控制；只停止指定回合，无自动外部撤销。Fork codex/assistant-plan，提交 skygazer42，无 PR；只核心与必要回归。

## Review Focus

清理前不能放行下一项；停止与新工具/下一阶段竞态须拒绝；重启不能忘记原请求；来源和版本不符不能停止其他工作；已派发动作保持真实不确定性。

### Task 1: 原回合停止闭环

**Files:** src/assistant-rooms.ts、src/runtime.ts、src/chat-teams.ts、src/server.ts、src/cli.ts、src/assistant-teams-access.ts、src/assistant-teams-page.ts、src/remote.ts；test/team-work-stop.test.ts、原共享投影和聊天交付夹具、原 Note/矩阵/实验记录。

**Interfaces:** requestRoomTurnStop/settleRoomTurnStops 保存并清理 Turn.stop；readRoomTurn/roomWorkResults 投影 controlVersion；LocalRuntime.stopRoomWork 统一授权；新 chatTeamStops 提供 team_stop；Owner/scoped 路由使用同一服务。

- [x] 原入口停止缺失 RED，实际队列/恢复/文件及来源边界用例。
- [x] Turn 请求、原取消清理、执行/授权门槛与恢复；原聊天/页面/终端贯通。
- [x] 核心/必要回归、Chromium/HTTP、构建、Note/来源证据与作者集中复核扫描。独立 reviewer 未收到正文；结构化评审缺少 TruffleHog，未取得独立结论。

提交按已授权方式 ff-only 同步 Fork 的 codex/assistant-plan 并核对远端，无 PR；提交及同步结果记录在本次执行 ledger。
