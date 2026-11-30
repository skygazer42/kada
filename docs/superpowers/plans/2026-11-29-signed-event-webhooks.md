# Signed event webhooks implementation plan

> 使用 superpowers:executing-plans，沿现有隔离 worktree 内联实施。

**Goal:** 签名外部 JSON 事件触发明确绑定的原助手/团队流程并交付实际结果。

**Architecture:** 本机配置固定 endpoint、规则修订和标量投影；复用原 GitHub rawBody/HMAC 原语和 LocalRoutines.receiveEvent 的原子回执，增加明确 webhook 身份数据沿原任务/流程保存。无新依赖、调度器或消息队列。

**Spec:** [签名事件入口](../specs/2026-11-29-signed-event-webhooks-design.md)

## Global Constraints

Pi 1.4.0、TypeScript；旧事件不自动注入数据；新增入口默认未登记，不改变网络代理；每次写入仍原审批；Fork 功能分支，不提 PR；只做关键和受影响检查。

## Review Focus

同事件 ID 跨 endpoint 必须独立；原规则改版不能通过旧登记启动新目标；原回执在规则编辑后仍去重；投影不读取原型属性或复制未选正文；路径签名和原预算/权限不能被事件内容替代。

### Task 1: 签名外部事件执行闭环

**Files:** 新增 `src/event-webhook.ts`、`test/event-webhook.test.ts`；修改 `src/config.ts`、`src/github-webhook.ts`、`src/server.ts`、`src/routines.ts`、`src/runtime.ts`、`src/chat-routines.ts`、`src/team-workflows.ts`、`src/cli.ts`，同步原 Note/能力表/实验记录。

**Interfaces:** 原 GitHub rawBody/错误类型供新入口复用；`receiveEvent` 额外 host-only webhook 来源参数；原 EventIdentity.webhook 保存选中标量；独立任务 routineWebhook 沿固定创建哈希/元数据/提示恢复。

- [x] 先写真实 HTTP/Pi/原助手文件与团队人工流程用例，观察未登记新入口失败。
- [x] 配置严格路径/字段验证，新 ingress 原字节验签后绑定原 rule/revision；原事件回执复用，不绕过预算/去重。
- [x] 接选中字段到原任务与流程、聊天实际入口状态与 CLI 配置说明；验证失败边界和恢复。
- [x] 关键/必要回归、构建/扫描/Note 校验及集中源码复核完成；沿原功能分支提交并同步 Fork，无上游 PR。

## 已观察结果

三项新 HTTP/Pi 关键流程已通过，实际原助手/团队文件与报告、原人工节点/input/0/false、丢回执和 server 重启均核对。相关初轮 24/25，一项测试把原回执当成新事件，按契约修正后核心三项再次通过；其余 22 项原相关检查已通过，未重复全量。[执行记录](../../experiments/2026-11-29-signed-event-webhooks.json)

独立集中源码复核最终报告无具体阻断，并报告 18 项目标检查通过。早期消息被网关隐藏，没有从中猜测结论。构建通过；结构化 autoreview 缺少 TruffleHog，未进入引擎。真实第三方适配器和公网代理仍未验收，不改变全目标范围。

原 Note 树、格式与归档封印校验通过，764 个提交候选扫描未发现凭据、私有/生成路径或冲突标记。实际提交及推送身份由 Git 保存，整体参考能力对齐目标继续保持未完成。

后续按用户“直接抄成熟代码”要求，原Webhook过滤三函数直接从固定OpenMausBot提取，附许可证/署名且对照函数体。只加原配置/签名入口适配，不复制协调器。原签名自动具名助手回归暴露准备检查误拦已授权发生项，按原发生项/回调/owner来源复核后修正；普通即时派工确认保留。18项必要组合及构建通过。[移植验收与限制](../../experiments/2026-11-29-webhook-filter-port.json)
