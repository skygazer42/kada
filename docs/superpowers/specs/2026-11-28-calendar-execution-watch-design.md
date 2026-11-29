# 日历触发实际助手工作

用户在普通聊天配置“会议开始前准备材料”，轮询项目已绑定日历的临近事件，让指定助手或原团队流程完成真实工作。沿现有 Calendar precheck、LocalRoutines 与 Pi，不增加日历同步平台或任务调度器。

## 固定执行代码参考

- Rakazo `e64d73292179` 的 [CalendarService.sync](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/meetings/calendar/calendar-service.ts#L321) 按原连接 reconciliation，[reserve](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/meetings/calendar/calendar-service.ts#L701) 以原 event ID/startsAt 固定工作，[upcomingWindow/eligible](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/meetings/calendar/calendar-service.ts#L910) 筛选有效临近事件。这里吸收账号归属、原事件身份和实际派发，自动入会/录音仍是差距。
- [Rakazo 聊天保存观察](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/schedule-tools.ts#L829) 和[变化后唤醒](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/routines/routine-watch.ts#L275) 对应原聊天到实际工作。
- [Kada 原日历适配](../plans/2026-11-27-project-calendar.md) 保留项目账号、时区、分页完整性、MCP 只读检查和逐次写入审批。Pi 1.4.0 继续承载工具、定时和恢复。

## 契约

新本机聊天保存 `chatRoutineWatch: 'calendar'`，累加 Gmail 与 `precheck:{calendar:{withinMinutes}}`。历史 true 仍只提供 Gmail，不自动扩展。routines_info 显示原项目日历的连接/修订、账号昵称、日历 ID、时区和是否允许助手读取，不展示凭据。

withinMinutes 为 1–1440，必须使用重复日程和明确每次预算；不与外部事件或单次混用。省略保留原观察，null 明确清除。时间筛选、跨时区、取消/全天过滤、每批上限和原 id/start 去重继续沿原日历机制；与 Gmail 不同，首次成功检查中已临近的合法事件也会触发。改变开始时间按原 id+start 形成新发生身份，不能覆盖已受理运行。

通知规则保留原权限，不要求新增助手授权。执行规则在保存、采样与实际受理前要求当前绑定明确 `allowAssistant: true`、原 fingerprint 和当前只读 MCP 许可；撤回或换绑明确失败，不能把旧 IDs 用到新账号。

独立任务保存 `routineCalendar` 的连接、fingerprint 和匹配 id/start，用已有 project_calendar_list 阅读，只返回本次匹配且开始时间相同的原事件。默认按原开始时间和日历时区选择日期，避免跨 UTC 日期或重启后误读“今天”；显式范围也继续过滤原匹配。查询使用原日期范围与当前来源校验；原事件取消/改时后不跟随新对象。原连接的已知通用日历读写工具不作为旁路注入该任务，未获得新的写入或空闲时间读取权限。其他原角色权限不变。

团队/流程沿已有事件数据根收到 `event.calendar.events:[{id,start}]`，标题/描述不自动注入；原 input 保持不变，人工摘要绑定原身份。成员读取沿原固定应用 pin，不能把已有广读取权限说成只读匹配项；写入仍走原逐次审批。取消未来规则不撤销已受理工作。

## 验收与范围

实际聊天保存 → 合成只读 Calendar MCP → 原助手读取匹配日程 → 真实材料文件及原报告；重复与重启不重复处理。原团队流程用原 id/start 模板、人工等待、重启与原文件交付。核对账号/取消/全天/改时范围、助手授权撤回、受理前换绑、旧 schema 和原通知兼容。只做核心和受影响回归，不做全量、真实日历、自动入会或录音验收。
