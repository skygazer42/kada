# Team routines page implementation plan

> 使用 superpowers:executing-plans，在已有隔离 worktree 按步骤完成。

**Goal:** 团队页面直接管理并运行原成员和保存流程的日程。

**Architecture:** scoped 页面路由经薄适配调用 LocalRoutines；原 Pi 负责时间、回执与执行。新增页面模块沿现有 HTML/JS 模式组合，不重建运行时。

**Tech Stack:** TypeScript、现有原生 HTML、Pi 1.4.0、原 agent-browser。

**Spec:** [页面契约](../specs/2026-11-28-team-routines-page-design.md)

## 范围与检查

复用原项目权限与逐次审批，不提交上游 PR，不增加依赖；只运行新入口及原团队页、流程例行和必要例行回归。修改覆盖 `assistant-teams-access.ts`、新增 `team-routines.ts`、页面组合和 `team-routines-page.ts`、新 HTTP 测试与现有决策笔记。

### Task 1: 完整日程入口与表单

- [x] 写 `test/team-routines-page.test.ts`，由真实页面会话验证定时/人工/文件、Run now、配置保留与边界，运行并观察新增路由缺失失败。
- [x] 实现 scoped list/detail/save/control 薄适配，保存显式目标及预算，原回执和冲突沿 LocalRoutines。
- [x] 实现列表、独立编辑表单及原发生项历史，刷新保留草稿；浏览器验证日程保存、修改、状态切换、Run now 与窄屏。
- [x] 运行聚焦回归、构建、提交扫描和 Note 校验，核对固定源码引用，完成一次集中复核后提交及同步 Fork。

## 实际验证与边界

新 HTTP 核心场景与原团队页、流程图、流程例行及受影响的手动/事件回归共 21 项通过，无跳过，包含已有实际 SIGKILL。新 API 拒绝 null 日程输入后，核心场景单独重验通过。原团队/成员/预算/原工具/逐次审批均继续沿原运行，不新增依赖。

真实 Chromium 验证每日流程创建、JSON 输入、跨项目 scope、暂停/修改为指定时区周日程/恢复、Run now、取消未来日程后人工决定与原文件交付、原发生项；cron/间隔/单次均实际保存和读取。冲突保留草稿，窄屏 390px 无横向溢出。集中只读复核发现的三项归属/重试/版本问题已修正，实际页面观察失败切换保留归属、受理后读取故障重试只有一份发生项、旧团队版本必须重选。复核限定修正未发现剩余阻断，未自行执行测试。

结构化 autoreview 在调用模型前因 TruffleHog 未安装停止；未宣称该门禁通过。首次人为延迟超过一分钟原工作预算，后续明确三十分钟预算交付；不改变等待计费/总预算语义。没有全量、真实账号或模型质量对照；详见[记录](../../experiments/2026-11-28-team-routines-page.json)。
