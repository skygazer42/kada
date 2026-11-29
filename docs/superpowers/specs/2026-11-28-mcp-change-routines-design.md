# 聊天配置通用 MCP 应用变化观察

用户可在普通本机聊天选择已连接应用的获准只读工具，固定查询参数、检查间隔、执行目标和每次预算。首次读取只建立基线，选定数据变化后让原助手或团队流程工作，完成文件/原报告交付。复用原 MCP 调用、Pi 定时和变化回执，不增加应用平台。

## 固定执行代码参考

- Rakazo `e64d73292179` 的 [readTool](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/routines/routine-watch.ts#L742) 从已授权 connector 发现原工具，并按当前 readOnly/审批规则检查后执行；[validateRoutineWatch](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/routines/routine-watch.ts#L1030) 保存前校验原范围。
- [原基线比较](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/routines/routine-watch.ts#L275) 与 [tracked fields](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/routines/routine-watch.ts#L370) 只在关心的数据变化后唤醒原工作；[聊天真实创建](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/schedule-tools.ts#L829) 保留原 Bot/thread。
- Kada 沿原 McpTools.validatePrecheck/runReadOnly、HTTP/文件变化受理回查与原 Pi 1.4.0 工具/持久任务。JSON 指纹直接复用现有 HTTPS 观察算法，不复制一套比较逻辑。

## 契约

新的 `precheck:{tool:{id,revision,tool,arguments,track?}}` 与原 `precheck.mcp` 分开：新入口首次 baseline 静默，旧预检查首次运行语义保持不变。只允许重复日程，不混合 once 或外部 event；省略保留，null 明确移除。track 为 1–16 个字段名，首项是条目身份，其余是比较字段；原算法在嵌套 JSON 中按原身份收集字段，忽略条目及对象键序变化但保留同身份的所有数据。省略 track 比较完整 JSON 或原文本。

新聊天保存 `chatRoutineWatch:'mcp'`，累加旧观察能力。`routine_watch_tools` 按当前项目分页展示可用原连接 ID/修订、工具名、说明和输入 schema；不输出连接启动命令、环境、凭据或真实查询内容。只有当前获准、明确 readOnly 且不需要审批的工具可选。服务端保存、每次采样和实际受理前仍复查原连接、工具和项目权限；目录展示不能授予权限。历史聊天 schema 不扩大。

检查参数沿原 MCP 严格对象与 16,000 字符限制，结果上限 1 MB。优先对 structuredContent 做 JSON 比较，否则支持单个文本 JSON/文本；track 要求 JSON 数据。错误、超限或非有限/过深 JSON 明确失败，不能推进基线。原响应正文不保存到规则或自动注入模型。

只有原工作受理或通知落盘后推进变化基线；暂停/回执丢失/重启复用既有原宿主回查。发生项保存原查询 id/revision/tool/arguments/track 和采样哈希；独立任务获得 routineToolWatch，团队 event.mcp 获得同一查询身份，原 workflow.input 不变。执行者须用自己的原工具许可重新读取当前应用数据，不能把观察当作增加应用权限或写入审批。当前读取可能与采样不同，原哈希不能冒充原正文快照。

## 验收

实际聊天目录选择 → 真实 stdio MCP 基线/噪声变化不启模型 → 选定字段变化 → 原命名助手查询、实际文件和报告。原流程含原查询模板、人工等待、受理回执丢失/暂停/重启与一次原结果。验证目录/服务拒绝写入、未分类、审批工具，撤权、字段噪声、查询保留/清除、旧 schema。保留原 MCP precheck 与 HTTP/文件变化必要回归；不做全仓、真实 SaaS 或模型质量验收。
