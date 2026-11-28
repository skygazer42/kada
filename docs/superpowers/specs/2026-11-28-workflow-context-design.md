# 流程结构化输入、变量与 JSON 条件

## 目标和源码

继续用户要求的核心能力源码对齐：保存流程可接收 JSON 输入，成员说明和人工提示可引用原输入/指定步骤结果，条件可判断原 JSON 字段。参考 [Suparagent render_template](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/workflow_service.py#L21)、[resolve_context_target](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/workflow_service.py#L36)、[正式成员执行](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/workflow_service.py#L266) 与 [实际条件分支](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/workflow_service.py#L357)。复用 Pi durable 1.4.0、原 RoomMessage 来源及 Deliver，不增加查询引擎依赖、运行时或数据库。

## 契约

定义显式保存 `context: true`，新聊天 `chatTeamWorkflows: context` 开放该参数、when.target 和对象输入。旧 true/routes/approvals schema 与运行权限不扩大，旧定义未设 context 时保留字面说明，不插值已有 `{{...}}`。旧定义运行不得接收新的对象输入。每个已受理运行仍固定完整原定义。

`team_workflow_run.input` 可为原字符串或 JSON 对象；对象只允许有限数字/严格 JSON，序列化后最多 8000 字节。例行规则通过可选 `workflow.input` 保存同样的对象；objective 继续是原业务说明，省略对象沿原文本输入。历史/发生项/重启固定该对象，原预算、scope、逐次动作审批不变。

上下文只包含本次 `input` 与 `steps`，不读取环境、文件或别的会话。`steps.0.output` 是原步骤完整公开输出；`steps.0.json.field` 显式解析该输出；还可读取 status/visit，人工步骤有 decision/notes。相同步骤重复访问时选择本次运行的最新已完成访问；判断当前步骤时使用当前实际完整输出，模板只能使用已经提交的结果。原 RoomMessage 是唯一来源，不把截断摘要当作原输出，不复制完整输出到另一个状态库。

路径支持点记法和 JSON Pointer，例如 `input.items.0.name`、`steps.0.json.total`、`/input/key~1with~1slash/a.b`。最多 200 字符/64 段，数组用下标，只读取自有属性；steps 下标必须属于原定义。不可执行表达式、函数、脚本、通配查询或正则。路径在保存前验证。

`when.target` 省略仍判断当前完整输出；指定后使用同样六种文本比较。0/false 保留值，null 与缺失字段按空值比较，并在回执区分 found/type。JSON 对象/数组按 JSON 文本比较。非法 JSON 来源明确停止为未完成，不伪造 false 分支。回执保存原路径、匹配结果/去向、值类型、有限预览与完整比较值哈希。

成员 instructions 和人工 prompt 支持 `{{input.name}}`、`{{steps.0.json.total}}` 等单次插值；字符串作为 JSON 引用值，插入内容中的模板不再次解释。渲染后最多 32000 字符，缺少模板值或非法 JSON 明确停止；不静默改用截断值或字符串 undefined。成员同时看到原模板，变量及原输入依然是数据，不能作为追加权限。人工提示只在原访问创建时渲染一次，并固定在原待审摘要中。

## 验收与限制

少量真实 Pi 场景覆盖长输出字段、0/false、数组/转义键、返回后最新结果、不同输入复用、原结果和实际文件；例行对象输入、人工提示、定义编辑及重启；缺失/非法 JSON/无效路径/旧能力；实际 SIGKILL 固定原对象和效果一次。只运行关键及受影响回归。JSONPath 过滤/通配、正则、画布、真实账号与模型质量不在本增量；总能力对齐目标继续 active。
