# Chat Gmail watch implementation plan

> 使用 superpowers:executing-plans，沿当前隔离 worktree 执行。

**Goal:** 聊天安排新邮件自动处理并交付原结果。

**Architecture:** 增加固定新聊天参数与源目录；复用原 Gmail precheck 和匹配任务工具，团队只接安全 messageIds，原受理前复查账号。

**Tech Stack:** TypeScript、Pi 1.4.0、现有 Google Workspace MCP。

**Spec:** [Gmail 观察契约](../specs/2026-11-28-chat-gmail-watch-design.md)

## 范围

修改 `chat-routines.ts`（新参数/保留清除）、`runtime.ts`（新快照/源目录/原事件投影与复查）、`routines.ts`（事件类型）、`team-workflows.ts`（模型说明）；保留原 Gmail 服务和观察表。不新增依赖，不发真实邮件。

### Task 1: 完整 Gmail 观察入口

- [x] 先写 `test/chat-gmail-watch.test.ts`，经原聊天与真实 MCP 适配验证独立任务/团队流程交付，并观察旧 schema 缺失失败。
- [x] 接原 precheck 与来源目录，添加原团队安全 Gmail ID 输入及受理前来源检查。
- [x] 验证旧聊天、更新保留/移除与来源换绑、重启/去重和原权限；跑聚焦/受影响回归与构建/扫描/Note 校验。
- [x] 集中只读复核后，以 skygazer42 提交并同步 Fork；更新能力表和实际证据。

## 实际证据

三项新 Pi/真实 stdio MCP 场景通过，涉及基线、限定新邮件阅读、实际文件/原报告、原团队人工等待/重启、条件保留/删除、旧快照和缺少来源。换绑来源的回归在去掉受理检查时实际 started 失败，恢复后 failed 且无新任务。新场景及受影响聊天、Gmail、成员应用、群组和工作流共 23 项通过，无跳过，含原共享路径的强杀。

构建与提交扫描通过；结构化 autoreview 因缺少 TruffleHog 未进入模型评审。没有新 UI、全量、真实邮箱或模型语言质量验收。原 Gmail 匹配工具与成员应用权限保持原范围，不将同一角色的已有宽读取权限误称为按本次 IDs 收窄。[实际记录](../../experiments/2026-11-28-chat-gmail-watch.json)

独立只读源码复核四个源文件、原调用链与设计边界，未发现本次核心流程的阻断问题；未修改文件、运行测试或服务。来源换绑的实际 RED→GREEN 由主执行者的合成 MCP 用例证明，静态复核不代表真实邮箱或所有并发时序验收。
