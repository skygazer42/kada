# Workflow pattern conditions implementation plan

> 使用 superpowers:executing-plans，沿已有隔离 worktree 内联实施。

**Goal:** 原团队流程可用有时限的正则判断完整输出或 JSON 字段，聊天与原流程图可保存并实际执行。

**Architecture:** 原 when 枚举和原 workflowRoute 增量，Node 固定 vm 代码执行原生匹配并限时；原错误结束和人工恢复保留。新 source 标记限制旧聊天，owner 页面仍沿原服务。

**Spec:** [正则流程契约](../specs/2026-11-29-workflow-patterns-design.md)

## Global Constraints

Pi 1.4.0、无新依赖、Node 原生 ECMAScript i、100 ms 匹配时限、旧 schema 不扩权；原预算/审批不变；仅 Fork 功能分支，无 PR；关键和必要回归。

## Review Focus

非法模式不能覆盖原定义；匹配完整输出而非截断；超时不能走 false 分支；旧来源任务及其日程不能运行新定义；人工恢复后不重算原结果或重复文件效果。

### Task 1: 原流程正则执行与编辑

**Files:** `src/team-workflows.ts`、`src/runtime.ts`、`src/team-workflow-editor.ts`；新增 `test/workflow-patterns.test.ts`，同步原架构 Note、能力表及实验记录。

**Interfaces:** workflowSaveSchema/teamWorkflowExtension 增加仅新 source 的 patterns 参数；原 WorkflowMemberStep.operator 增加 matches_regex；workflowRoute 保持同步函数，超时用原 WorkflowContextError；runtime 原保存/执行/例行来源统一限制。

- [x] 先写原 Pi 聊天/人工/文件及无效模式、旧能力、超时用例，观察原操作符缺失。
- [x] 实现原保存参数、语法检查和固定 vm 匹配；新增 source 标记及必要旧能力拒绝。
- [x] 原编辑器选项与标签，实际浏览器保存/重读/失败保留草稿；必要流程回归和构建。
- [x] 原 Note/Spec/能力证据、作者源码复核与提交扫描完成，沿原功能分支同步 Fork；独立复核未送达，保留该限制。

## 已观察结果

两项新核心原生 Pi 流程通过。相关初轮 18/19，一项旧回归把动作通知当作最终报告；仅收窄该等待到真正最终报告后，整个路由文件三项通过，其他十六项在初轮已通过。构建通过。实际 Chromium 验证非法模式保留草稿、修正保存/重读以及原页面执行后的真实文件。[执行记录](../../experiments/2026-11-29-workflow-patterns.json)

独立审查代理两次未收到任务正文，没有检查文件或给出结论；作者按原范围做源码自检，保留缺少独立复核的限制。结构化 autoreview 缺少 TruffleHog，未进入引擎；不把工具失败称为审查通过。

原 Note 树、格式及归档封印检查通过；768 个提交候选扫描未发现凭据、私有/生成路径或冲突标记。临时浏览器已关闭，合成服务的精确进程与监听端口核对后停止，原文件字节保留在忽略的验收目录。实际提交和推送结果以 Git 为准，整体参考能力对齐目标继续 active。
