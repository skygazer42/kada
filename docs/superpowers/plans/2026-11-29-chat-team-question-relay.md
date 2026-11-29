# Chat team question relay implementation plan

> 使用 superpowers:executing-plans，沿原隔离 worktree 完成。

**Goal:** 原聊天收到自己团队的待答问题，并以用户新答复接回原成员交付。

**Architecture:** 扩展原 reportTo/问题回执和 ThreadReport room 变体，原队列投递问题数据；新聊天提供范围受限的读取/答复工具，原问答事务继续决定当前性和预算。

**Tech Stack:** TypeScript、Pi 1.4.0、原终端聊天展示，无新增依赖。

**Spec:** [原聊天问答闭环](../specs/2026-11-29-chat-team-question-relay-design.md)

### Task 1: 原问题回传与答复

- [x] 用原 Pi 聊天编写实际问答/重启/文件和权限场景，先观察原工具或回传缺失失败。
- [x] 接新聊天 schema 和原派活归属，复用原问题与 ThreadReports 回执投递；终端区分问题及最终结果。
- [x] 验证自动内容与其他/旧聊天不扩权、过期问题不误投、最终结果独立，运行必要回归及构建/扫描/Note 校验。
- [x] 集中只读复核，更新参考能力表与证据并完成提交准备；沿原功能分支同步 Fork，不提上游 PR。

## 已观察结果

三项新核心与原聊天团队、报告、成员问答及流程例行共 19 项通过，无跳过；原文件、终端渲染、自动代答拒绝、旧来源/其他聊天、过期排队通知均在原宿主执行。独立源码复核发现原派活输入仍可代答，已用原 Pi 输入时间收窄并验证新 owner 回复及相同回执。构建通过。结构化 autoreview 因缺少 TruffleHog 未调用引擎，不记为通过。[执行证据与局限](../../experiments/2026-11-29-chat-team-question-relay.json)

原 Note 树、格式及归档封印检查通过，提交扫描未发现凭据、生成路径或冲突标记。范围仅为原聊天问答闭环；成员逐次动作审批和其他未对齐能力保持原范围。
