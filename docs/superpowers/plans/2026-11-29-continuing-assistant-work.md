# Continuing assistant work implementation plan

> 内联使用 superpowers:executing-plans；沿用户“核心功能、减少测试和小修补”的要求，不重复不可用评审配置。

**Goal:** 同一原助手 Pi 历史接后续工作，重新准备/确认，独立预算和核验报告。
**Architecture:** continue_thread 薄工具；原 GoalDoc 请求/本项预算起点与 outbox 原子受理；原 ThreadReports 逐工作回传。
**Tech Stack:** TypeScript，已安装 Pi 1.4.0，无新依赖。
**Spec:** [同一助手后续工作](../specs/2026-11-29-continuing-assistant-work-design.md)

## Global constraints

保留历史/角色/模型/Skills 和固定项目；每项方案确认与单次应用审批不变；旧来源/目标不扩权。原生 Pi 持有会话、执行与恢复。只改隔离工作区。

## Task 1: 原线程接工作并逐次交付

**Files:** src/task-threads.ts（工具/报告），src/goal.ts（最少当前工作及回执），src/preparation.ts（当前预算默认），src/runtime.ts（受理/恢复/预算/报告），test/continuing-assistant-work.test.ts；已有 Note、能力矩阵及验收记录。
**Interfaces:** continueThread(sourceId,input,ThreadInvocation)；threadTools 条件 continuation；原 Goal outbox、confirm/configureStage、threadReportKey。

- [x] 原生流程：两次交付/历史/新确认；受理重放与重启、关键范围及极小预算。实际工具缺失 RED。
- [x] 原生事务受理、本项预算和只读准备切换、逐次报告，旧字段合同保留。
- [x] 新核心最终 3/3，既有相关 46 项通过，构建通过；首次组合的两项新夹具额度不足及诊断修正保留。
- [x] 原 Note/能力矩阵、真实验收及限制同步；文档/提交候选通过，随实现提交推送 Fork，不提 PR。

## Review focus

旧确认或旧预算不得批准新项；在事务保存和 submit 之间恢复；目录编辑不换原 pin；未送报告不得被新项覆盖；源报告不得发起第三项。上述路径纳入核心与已有相关回归。独立审查可用性不重复折腾，不把作者复核当独立通过。
