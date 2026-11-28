# 助手推理级别 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 用户选择 Pi 支持的思考级别，实际生成、委派和恢复都保持原选择。

**Architecture:** 在现有助手定义/TaskMeta 保存原生取值，以实际模型目录校验，然后使用 Pi configure/root agent 的 thinkingLevel。保持原会话与回执，不增加模型循环。

**Tech Stack:** TypeScript、Node 24、Pi 1.4.0 原生 API。

**Spec:** [行为与固定源码](../specs/2026-11-28-assistant-thinking-levels-design.md)

## Global Constraints

- getSupportedThinkingLevels 是可用级别来源，不静默 clamp 或换模型。
- 字段缺省保持旧行为，null 只用于助手配置清除；任务 off 是显式关闭。
- 原请求重放与已有 Pi generation 不能因后来角色或目录变化被覆盖。
- 配置保存无模型请求，无新依赖或推理运行时。

## Review Focus

- 换模型或 worker 覆盖模型时继承的级别可能不支持，必须在实际调用前失败。
- 缺省成员不能从协调者继承显式高思考级别。
- 原任务及返工、待答、例行任务重启后不能读取新角色设置。
- UI 不兼容选择要可见，失败保留原草稿；目录变动不破坏历史回执。
- 同版本旧后台可能忽略新任务字段，CLI 必须先检查 capability。

## Task 1: 数据与原生执行

**Files:** config.ts/models.ts、assistants.ts、runtime.ts、assistant-peers.ts、assistant-rooms.ts、delegation.ts；相关角色和新增 thinking 测试。

- [x] 先写并运行失败测试：支持集合、保存/清除/回执和实际 reasoning options。
- [x] 添加原字段及模型支持校验，原保存回执先于新检查；TaskMeta 固定实际级别，配置传入 Pi。
- [x] 覆盖准备确认、重启、成员独立与缺省级别、worker 覆盖不兼容以及例行任务/关联意见。

## Task 2: 用户入口、验证与交付

**Files:** chat-assistants.ts、project-assistants-access/page.ts、task-threads.ts、server.ts、cli.ts、chat.ts 与相关测试/文档。

- [x] 工具与项目页返回实际 thinkingLevels，统一保存助手字段；网页验证保存、清除、换模错误与草稿。
- [x] CLI --thinking 只用于新 chat/run；Owner API 与 start_thread 允许显式覆盖；旧后台 capability 前置检查。
- [x] 记录原生 Pi stream options 对照、实际强杀/重启与局限，更新原矩阵和决策说明。
- [x] 聚焦测试、类型/构建/内容检查和独立审查后冻结全量 check；800 项通过，无跳过，源修复 `cf5c478`。
- [x] 仅推送 Fork 并核对远端及本机主目录的相同提交；已验证 `28c1169`，不创建上游 PR。

独立审查的两个问题均已修复并有 red/green 证据。原审查者核对 ownerless 修复，null 摘要修复由主实现者最终复核；不声称额外独立或结构化模型报告。最终证据见[Spec](../specs/2026-11-28-assistant-thinking-levels-design.md)和[验收记录](../../experiments/2026-11-28-thinking-levels.json)。
