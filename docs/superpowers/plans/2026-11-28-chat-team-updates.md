# Chat Team Updates Implementation Plan

> **For agentic workers:** Continue inline under superpowers:executing-plans and the existing core-capability authorization.

**Goal:** 普通聊天可修改原团队名称和完整成员列表，再沿原群组工作。

**Spec:** [聊天团队修改契约](../specs/2026-11-28-chat-team-updates-design.md)

**Architecture:** 新工具只调用既有 updateRoom；原 task metadata 同时保存配置和编辑回执。成员停止、审批、目录及预算沿原机制。

## Global Constraints

- Pi durable 1.4.0、原 room/turn、原执行和修订；无新基础设施/依赖。
- 旧会话不自动获得编辑能力；保留用户历史和未变更角色快照。
- 同项目补全显示目录不得扩大原成员工具范围；跨项目新选择用精确登记目录。
- 只同步 Fork，不提上游 PR；只跑核心和受影响回归。

## Review Focus

- 回执必须先于过时修订/角色目录检查，同一请求不同内容拒绝。
- 同一配置无变化也可稳定回执，内部回执不得进入公开状态。
- 纯更名不停止旧运行，成员移除仍中断原后续步骤/审批。
- 新角色必须全部验证完才中断原工作，来源在效果前复查。
- 保留无 workspace 的旧成员，不能因 teams_list 补全值而重新固定/扩权。

### Task 1: 接通原配置修改

**Files:** `src/chat-teams.ts` 工具和说明；`src/runtime.ts` 能力、原 updateRoom 回执/归属；`test/chat-team-updates.test.ts` 和恢复 worker；原地同步团队 Note 与能力表。

**Interfaces:** `team_update` 接收原 revision 与完整成员；updateRoom 增加仅内部传递的原 TeamInvocation/sourceTaskId，公开 Owner API/CLI 原调用不改变。

- [x] 写核心聊天修改/范围和 SIGKILL 场景，先观察旧工具缺失失败。
- [x] 实现版本工具、原队列中的来源/成员验证、原子回执及公开字段排除。
- [x] 运行聚焦与必要群组/团队/流程回归、构建/扫描/Note 校验；一次独立源码复核。
- 集成按原 worktree 提交，主目录快进、构建后推送 Fork。

## 实际结果

四项关键场景及原团队/跨项目/成员/流程/人工节点共 20 项通过，无跳过。包括原群组真实跨项目文件、保留目录字段与旧角色配置、等待移除/晚到决定拒绝、旧规则版本、只读报告不能编辑、旧 schema/无效修订/重复成员/非登记子目录和无变化回执。实际 SIGKILL 后当前组修订 3、原工具回执仍为 2，未重复配置或换到后来目录角色。

相关预算终止回归先失败；确定原监督只在停止前收集报告后，增加停止/队列处理后的原收集。独立宿主停止场景 RED→GREEN 验证本轮即可回传，不依赖下一 tick/重启；原短时限人工节点也通过。

构建、提交扫描、19 篇 Note 三项校验通过。独立只读编辑源码包复核返回 NO_BLOCKERS，没有运行工具/测试，也未覆盖全部原执行器/队列实现；后加的收尾修正以作者复核和针对性运行验证，不声称独立重审。结构化 autoreview helper 缺 TruffleHog，未执行其门禁。未跑全量或真实模型/账号验收。
