# 团队页图形日程管理

在本机项目团队页为原成员或保存流程安排日程，读取实际发生项，支持修改、暂停、恢复、取消和现在执行。复用原 LocalRoutines 和 Pi 持久任务，不增加调度器、数据库或依赖。

## 源码参考

参考 Rakazo 固定版本 `e64d73292179`，采用其面向原 Bot 的真实日程编辑、行内状态操作和原发生项历史：

- [use-routine-editor.ts:210](https://github.com/elie222/rakazo/blob/e64d73292179/apps/web/src/pages/shell/use-routine-editor.ts#L210)：保存真实原目标、创建与更新，保留并发编辑及原事件配置。
- [RoutineList.tsx:59](https://github.com/elie222/rakazo/blob/e64d73292179/apps/web/src/pages/routines/RoutineList.tsx#L59)：读取原日程、暂停状态与下一次发生时间，已完成单次不显示恢复开关。
- [RoutineSchedule.tsx:29](https://github.com/elie222/rakazo/blob/e64d73292179/apps/web/src/pages/routines/RoutineSchedule.tsx#L29)：原日程时间/频率编辑。
- [RoutineRunHistory.tsx:21](https://github.com/elie222/rakazo/blob/e64d73292179/apps/web/src/pages/routines/RoutineRunHistory.tsx#L21)：显示实际原运行历史，读取错误不伪装为空记录。

## 契约

- 页面短期会话继续绑定原 workspace、Host 和 Origin，只能读取或操作该项目下的原团队日程。其他项目、独立任务和提醒规则不进入此 API。
- `GET /assistant-teams/teams/:team/routines` 列出原规则；`GET .../routines/:id` 返回原规则及实际发生项。保存使用 POST 集合或 PATCH 单项，状态操作 POST 单项 `/pause`、`/resume`、`/cancel`、`/run`。
- 保存固定原团队修订、成员、可选流程修订/JSON 输入、完整跨项目成员 scope 和每次预算。未知字段及越权目标拒绝。请求 ID 复用原例行回执，冲突明确报错并保留表单；不把保存视为已执行。
- 新日程支持单次、每日、每周、间隔和 cron。修改原规则可保留原触发器；原事件、预检、活动门槛、拒绝降频、missed/budget/overlap 策略及原聊天归属不因表单保存被清除。
- 暂停/恢复仅对可重复规则开放；取消只停止未来触发，不撤销已受理的原回合。现在执行仍走原预算、防重叠、scope、逐次应用审批与原文件交付。
- 原定义/团队变化后旧规则未来执行按现有校验失败；用户需显式选定新版本。列表和历史保留旧修订，不静默跟随。
- 表单独立于即时派活；错误与刷新保留草稿，切换团队前要求保存或取消。页面只显示最近发生项，但读取原历史，不建立新历史库。

## 验收

通过真实 scoped HTTP 入口保存并按原 Pi 定时唤醒团队流程，到达原人工节点，取消规则后原已受理工作仍能交付一份文件。核对成员日程、更新保留原配置、暂停/恢复/Run now、重复请求、修订冲突与跨项目拒绝。实际 Chromium 操作表单、查看原结果并检查窄屏；只运行受影响的必要回归。
