# Calendar execution watch implementation plan

> 使用 superpowers:executing-plans，沿当前隔离 worktree 完成。

**Goal:** 临近日程实际唤醒原助手或团队流程并交付材料。

**Architecture:** 新聊天版本扩展原 Calendar precheck；原服务校验执行许可与读取范围，匹配身份固定到原任务/团队状态，继续原 Pi 和例行事务。

**Tech Stack:** TypeScript、Pi 1.4.0、原 Google Calendar MCP。

**Spec:** [日历执行契约](../specs/2026-11-28-calendar-execution-watch-design.md)

## 范围

修改 `project-calendars.ts`（读取许可/匹配范围）、`routines.ts`（执行观察/来源/事件类型）、`runtime.ts`（能力、固定任务与团队输入）、`chat-routines.ts`（参数与源目录）、`team-workflows.ts`（模型说明）。不增加依赖或新调度。

### Task 1: 实际日历触发与原交付

- [x] 新 `test/calendar-execution-watch.test.ts` 验证聊天/真实 MCP/原任务与团队流程，先观察旧 schema/通知限制失败。
- [x] 接入明确执行权限、原任务匹配阅读及团队安全元数据，保留原通知行为。
- [x] 聚焦验证原文件/报告、人工/重启/去重、撤权/换绑和旧版本；运行必要回归、构建/扫描及 Note 校验。
- [x] 集中只读复核后，提交并同步 Fork，更新能力表与实际证据。

## 实际结果

三项原生 Pi/真实 stdio MCP 场景通过。初轮 24 项受影响检查中 23 项通过；一项既有审批 fixture 把自动召回的历史 user 提示当作当前动作，现有基线同样取首个 user。只改该脚本化输入选择，保留原精确动作断言，单独复验通过。

默认匹配读取曾返回空事件；服务现按原事件日期/日历时区计算默认范围并过滤原 id/start。跨 UTC 日期、改时不跟随，以及全部七项日历场景/原通知/看板/写入/普通聊天回归最终通过；其余十七项在初轮通过。没有重跑全量。构建与提交扫描通过。新恢复为 close/reopen，不将原共享路径强杀称为本功能新强杀证明。

结构化 autoreview 缺少 TruffleHog 未进入模型评审；真实账号、自动入会/录音与模型质量仍保留差距。详见[实际记录](../../experiments/2026-11-28-calendar-execution-watch.json)。

独立只读源码复核未发现核心流程阻断；随后默认日期/服务范围与历史提示 fixture 修正的限定复核也未发现阻断。复核者没有修改文件或运行测试/服务，不替代实际执行证据。
