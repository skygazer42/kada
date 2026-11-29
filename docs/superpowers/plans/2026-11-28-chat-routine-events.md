# Chat routine events implementation plan

> 使用 superpowers:executing-plans，沿当前隔离 worktree 直接完成。

**Goal:** 聊天配置真实事件自动任务并将安全事件身份交到原执行者。

**Architecture:** 扩展原聊天工具 schema 与元数据快照；事件受理/验签/去重继续 LocalRoutines，原身份随已有群组 Turn 和 workflowContext 保存与读取。

**Tech Stack:** TypeScript、Pi 1.4.0、现有 GitHub 签名 HTTP/Owner API。

**Spec:** [事件契约](../specs/2026-11-28-chat-routine-events-design.md)

## 范围

修改 `chat-routines.ts`（schema/历史）、`runtime.ts`（新快照/原传参/连接状态）、`routines.ts`（导出原身份类型）、`assistant-rooms.ts` 与 `workflow-context.ts`/`team-workflows.ts`（身份和模板）。不新增外部授权、不直接发消息、不提交上游 PR。

### Task 1: 完整事件入口与原运行

- [x] 新 `test/chat-routine-events.test.ts` 从原 Pi 聊天与真实签名 HTTP 验证独立报告、原团队事件/人工/文件和恢复，先观察 schema/事件根缺失失败。
- [x] 增加新快照事件参数、完整原日程、显式清除和原历史，连接状态不含秘密。
- [x] 事件身份保存原 Turn，提供成员和流程 event 根、原人工决定摘要，原 input 保持不变。
- [x] 验证旧快照、报告/跨聊天拒绝和编辑边界，运行必要回归/构建/扫描/Note 校验；集中只读复核后提交到 Fork。

## 已执行验证

三项新真实宿主/签名 HTTP 场景通过：原命名助手与原聊天报告，配置状态和原历史，事件更新保留/移除、完整日程及旧聊天/跨聊天边界；原 PR 工作流含机器字段模板/false 条件、人工决定、重启/重复投递和两份独立文件。新增 schema 与事件数据根均已先观察缺失失败。

新场景与原聊天例行、群组、流程上下文、流程例行、GitHub 验签和事件回归共 34 项通过，无跳过；包含既有群组/上下文/流程的实际 SIGKILL。构建、提交扫描、19 篇 Note 三项验证通过。没有新页面；新事件的恢复由真实 daemon close/reopen 验证，既有强杀仅覆盖原共享执行路径。

结构化 autoreview 因缺少 TruffleHog 在模型调用前停止；不宣称门禁通过。未执行全量、真实 GitHub 安装、真实账号写入或模型语言质量对照。连接状态仅表示本机配置与凭据可用，不证明远程来源已经注册或可达。

独立只读源码复核覆盖新旧快照/原用户权限、事件清除、回执、历史归属、配置说明与原事件身份链路，未发现本功能阻断问题；未运行工具、测试或服务，不替代运行证据。
