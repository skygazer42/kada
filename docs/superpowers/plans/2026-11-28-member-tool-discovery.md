# 成员 MCP 工具按需加载

**Goal:** 新选群组成员和固定协作者拥有超过 20 个 MCP 工具时，先看到原生搜索入口，按需加载自己的工具；读取、逐次审批、交棒和恢复保持原权限。

**Reference:** [Rakazo DIRECT_TOOL_LIMIT](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/lazy-tool-catalog.ts#L33) 为 20；[discoverTools](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/mcp/mcp-connector.ts#L429) 超过阈值后返回 lazyCatalogTools。已读实际目录与执行解析代码。Kada 使用已安装 Pi 1.4.0 `deferred` 和 `createToolSearchTool`，不复制 Rakazo 搜索算法或目录状态。

## 实施

- [x] 聚焦原生 Pi 测试先观察当前成员缺少按需目录：验证首次 schema 数量、原生搜索/读取、加载后的单次动作审批、重启保留加载、接棒者仅有自己的工具；固定 peer 的原结果和返工复用已加载工具。
- [x] 新 `MemberAppPin.discovery` 固定选择时的 `MCP tools > 20` 判断，旧 pin 缺少字段时维持原行为。Gmail/Calendar 薄工具数量有限，仍按原授权直接提供。
- [x] `member-apps.ts` 标记该成员的通用 MCP 为 deferred，增加带原回合授权的 Pi 搜索工具。搜索不是新的应用权限；结果只来自 Pi 当前成员启用清单。
- [x] peer 的显式工具上限只对原生搜索控制增加受限例外，所有应用工具仍经过原角色/来源交集；afterTool 继续限制 addTools。群组沿原模型工具配置保存已加载状态，不另存目录或加载列表。
- [x] 两项聚焦及 38 项受影响成员状态/审批/读取/原目录回归共 40 项通过；类型、构建、提交扫描和笔记检查通过。独立只读源码包复核未发现具体阻断问题。仅同步 Fork；无全量或真实账号测试。

搜索不触发外部调用、不变更模型或预算；撤权及连接换绑仍在实际执行时拒绝。原配对 seat 不获得搜索或应用访问，加载写工具不代表动作已获批准。

## 核心验收

两项聚焦验收通过：大清单首次 22 个 MCP schema 不直接提供；加载原读取和写入工具后仍等 owner 审批，重启继续原回合并保留已加载工具；接棒成员只看到自己的 20 个 schema；无 discovery 字段的历史成员仍有直接工具；固定跨项目 peer 的返工复用原会话和已加载工具。服务与模型均为本地合成，未证明真实 token/费用或模型质量收益。

独立复核只检查提供的当前源码包及相关原执行片段，未运行工具或测试；运行行为以上述原生验收为准，不扩大为全仓审查结论。
