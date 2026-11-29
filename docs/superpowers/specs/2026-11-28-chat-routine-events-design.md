# 聊天配置事件自动任务与原事件身份

继续核心对齐：普通本机聊天可为命名助手、原团队成员或保存流程创建、编辑和移除事件条件，查询实际发生项。已配置的原 GitHub 签名入口或认证 Owner 事件入口唤醒同一 Pi 运行，完成结果回原聊天/原团队。

## 固定执行源码参考

- Rakazo `e64d73292179` 的 [routineEventsFor](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/schedule-tools.ts#L323) 校验事件和原 Bot 归属，[实际创建](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/schedule-tools.ts#L625) 区分纯事件与混合定时，[编辑](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/schedule-tools.ts#L1156) 省略保留原事件、显式清除事件。
- [githubEventMetadataPrompt](https://github.com/elie222/rakazo/blob/e64d73292179/apps/api/src/messaging/inbound-delivery.prompt.ts#L43) 只交给模型机器标识，正文/标题不进入事件提示。[原始字节验签入口](https://github.com/elie222/rakazo/blob/e64d73292179/apps/api/src/webhooks/github-webhook.ts#L163) 仍作为已有 Kada Webhook 的参考。
- [RoutineRunHistory](https://github.com/elie222/rakazo/blob/e64d73292179/apps/web/src/pages/routines/RoutineRunHistory.tsx#L21) 从原历史查询真实运行，而非把保存成功当作执行；Kada 将原 LocalRoutines.history 接到同一聊天的 routine_history。
- Kada 复用已安装 Pi 1.4.0 的工具任务、持久业务文档、提交/恢复和原 LocalRoutines；无新调度器、消息系统、数据库、依赖或轮询。

## 聊天契约

新本机聊天保存 `chatRoutineEvents: true`。仅该快照给 routine_create/update 增加 `event: {source,type,equals}` 与纯事件、cron、间隔日程；旧会话继续原 schema。event.equals 为 1–32 个有限标量字段，值与名称限制沿原 LocalRoutines；新聊天一次性日程不混合事件。定时可与事件并存，纯事件必须保留事件条件。更新省略保留，null 明确移除；移除纯事件条件须同时换成定时。目标、输入及预算仍显式固定，后台报告、成员和配对用户不能管理规则。

新增 `routine_history` 读取当前原聊天规则的实际发生项，使用原分页式 offset 返回最多二十条。routines_info 在新快照中显示每条事件规则的连接状态：认证 Owner API 路径、该规则是否已配置 GitHub Webhook/凭据可用，以及是否已选公开 Issue feed。只显示配置状态，不暴露令牌、secret 值或环境变量名。保存条件不自动登记外部入口或声称来源已连通；配置仍由 owner 的现有接口完成。

## 原团队与流程

原发生项已有的安全 `event` 身份沿 RoomWorkAdmission 保存到原 Turn，再传给每个原成员阶段。仅包含 source/type/eventId 和已有 GitHub Issue/PR 机器投影，不复制任意 payload。重启与交棒保持同一身份，后续事件不覆盖已受理工作。

显式 context=true 流程新增 `event` 数据根，成员模板、JSON 条件与人工提示可读取 `event.issue.number`、`event.pullRequest.headSha` 等真实来源；原 input 不被包装或覆盖。非事件执行缺失该根，显式事件变量按原缺值规则停止，不伪造事件。人工决定摘要绑定该身份，应用写入继续逐次审批。原 RoomTurn 查询保留该事件以追溯实际运行。

## 验收

关键验证是聊天保存 → 原签名 HTTP 入口 → 原命名助手/团队流程 → 原结果和文件。覆盖纯事件无初始运行、连接状态、事件过滤与签名、重复投递/重启、原事件模板与人工等待后的原身份、第二条事件独立输入、更新保留/删除与错误、旧聊天 schema 和报告不扩权。只运行新增场景及受影响聊天、群组、工作流上下文、事件和 GitHub 验签回归，不做全仓或真实账号验收。
