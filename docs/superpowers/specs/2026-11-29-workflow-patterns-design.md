# 原团队流程的正则条件分支

保存的团队流程可按实际完整输出或选定 JSON 字段，用正则判断后走符合/不符分支。复用原 Pi Deliver、路由结果、人工节点、原预算和逐次动作审批，不新增执行器或依赖。

## 固定执行代码参考

Suparagent `f2ae9d0f5cc4` 的 [evaluate_condition](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/workflow_service.py#L62) 提供 matches_regex 并忽略大小写；[正式条件步骤](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/workflow_service.py#L357) 读取原上下文结果选择分支；[编辑器操作符](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/frontend/components/workflows/WorkflowCanvas.tsx#L4573) 暴露正则选择。Kada 独立实现相同用户流程，采用本项目 Node/ECMAScript 正则语法。

## 契约

增加 `when.operator = matches_regex`，value 为最多 2000 字符的 ECMAScript 正则文本，不带 / 分隔符，固定 i 标志。支持分组、字符类、锚点、量词、前后查找等 Node 原生语法；不将表达式当作 JavaScript 代码。未设置 target 时使用当前完整原输出；指定 target 时沿原 workflowValue/valueText，0/false、null/缺失语义不变。仍需原 maxVisits。

新本机普通聊天固定 `chatWorkflowPatterns: true`，其保存工具才出现新操作符。后台在保存、执行及原来源日程选择处核对此能力；旧 context/routes/approvals 聊天不能运行后来保存的正则定义。既有定义没有新操作符时无需迁移，原 owner 页面/服务可明确保存和执行。

保存前编译检查语法，非法模式拒绝且不修改原定义/修订。运行对完整原值匹配，不用截断摘要；固定代码通过 Node vm 执行一次原生 RegExp.test，100 ms 超时，只有模式与原值作为数据进入独立上下文。超时或运行错误沿原 WorkflowContextError 结束为未完成，不伪造 false 分支，也不影响 daemon 的后续工作。原成功路由证据记录模式、原值哈希和选择；无新模型请求或费用。

本机流程图新增正则选项，选中后比较值标签明确“正则表达式（忽略大小写）”，沿原草稿、保存回执和服务器错误保留机制。保存后重读能看到原表达式，其他节点/连线不变。当前页面无需新视觉方案。

## 验收

聊天保存正则流程 → 实际成员长输出在摘要后匹配 → 原人工节点 → 重启 → 原成员写文件；不匹配输入走另一原成员。另核对 JSON 字段及多行/锚点/分组、非法模式不覆盖原修订、旧来源 schema/执行/例行拒绝，以及恶意回溯超时明确结束且不执行假 false 分支。实际本机浏览器选择/保存/重读正则及错误草稿保留。只做核心与受影响流程回归，不以新增测试数代替产品能力。

Python 与 ECMAScript 正则存在语法差异，来源方案不保证逐字迁移。100 ms 是单次匹配保护，仍遵守原总执行预算。JSONPath 通配/过滤、自由画布、真实模型质量和跨设备验收仍待对齐。
