# Gmail watch 页面复用原 owner 与例行任务

采用固定 MIT Gogcli 实际 start/status/renew/stop 及 state/transition 字段，接原 owner ticket/Host-Origin/canonical workspace 与已有 DOM/主题。底层 provider、registry、Pi/LocalRoutines 为唯一执行与原状态，页面不创建 OAuth store、Google 资源或新事件服务。

邮箱级 register/renew/stop 与仅本机 enabled 的影响不同，因此明确展示并要求原账号范围授权。未知远端结果保留原 UUID/body/原 operation，不能新编号重发；当前浏览器只保存公开意图和字段指纹，不存凭据。

本机规则用 workspace+raw request UUID 派生 ID，精确 profileId event 匹配、原任务预算/助手版本。原 LocalRoutines 不提供历史不可变创建回执，后改规则无法证明原创建；本页保守保留未知并明示，而不新建 ledger 或拿当前近似状态当成功。

用户要求任何测试/编译/检查/审查/来源核验均暂缓。只有后置断言源码，未执行；真实 Google/PubSub/OIDC/账号/浏览器/恢复与完整集成效果未验收。

Parent follow-through: original LocalRoutines gained optional same-document immutable creation receipts. This owner access uses them and no longer relies on a revision1 current-rule snapshot. Later edits/cancel still return original initial result under exact original input; no additional ledger. Source only, no verification.
