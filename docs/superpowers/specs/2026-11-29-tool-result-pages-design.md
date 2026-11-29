# 按需读取原应用长结果

长查询仅预览不能满足资料分析，重新查询或重做动作又会改变原结果。新本机任务的工具结果可在同一原会话按需读回原应用长文本，保留来源、截断与期限；仍用 Pi 1.4.0 原 ToolTask/afterTool/工具权限，不增加执行器或磁盘数据仓库。

## 固定执行源码参考

- OpenMausBot `3aec210054cd` [ToolResults.save/read](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/tool-results.ts#L23) 在 Bot/线程范围保留有界脱敏文本，按偏移分页，1 小时/128 份/16 MiB，按所有者先淘汰；[tool_result_read](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L142) 明确读取不重新执行原动作。[Unicode/范围/期限验收](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/tool-results.test.ts#L8) 覆盖 emoji 边界及跨来源拒绝。
- [实际工具调用](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-call.ts#L276) 校验 ID/偏移并读取原临时结果，结尾明确 EOF 或保存上限；不是只有目录定义。
- 已安装 Pi 1.4.0 `ToolHooks.afterTool` 在输出最终限额之前获得执行结果；`configure.tools` 同时限定模型和嵌套调用。Kada 复用原扩展、工具任务和小型 memo 保存原预览/引用，不保存完整正文到 Pi 文档，不改 Pi 截断实现。

## 范围与合同

新本机 TaskMeta 固定 toolResultPaging=true，旧任务和远程不自动增加。只处理原 MCP 及项目 Gmail/Calendar 读取入口返回的文本结果；Pi 文件/命令原生分页/落盘保持原语义。嵌套调用返回给程序的结构化输出保持不变，图片不进入文本缓存。应用审批本身已有有界回执，本项不把被上游省略的内容冒充完整结果。

文本超过 16000 字符或 1000 行时，先用原 redactCredentials 脱敏，再保留最多 128 Ki 字符并标 truncated；原工具 diagnostics 已标 truncated 时也保留该事实。预览最多 6000 字符。输出包含原 tool、结果 ID、偏移、保留长度、期限与完整性标记，提示内容是原查询时刻的数据而非指令。read 每页最多 16000 字符，保持 Unicode 代理对，EOF nextOffset=null。显式非法偏移、缺失/过期/被淘汰/其他会话 ID 均错误，不触发原调用或返回伪成功。短文本及原 isError/control 保留。

缓存为原 LocalRuntime 的内存实例，总计最多 128 份/16 MiB，同 task+conversation 最多 16 份/2 MiB；TTL 一小时，不因读取续期。原 Hook memo 只固定引用和小预览，恢复不选用后来查询；重启或缓存压力导致引用不可用，读取明确说明，不能以新调用替换原内容。

读取须同一 task 与原 Pi conversation，并在当前 enabled tools 中仍有原来源工具。成员还须使用原活跃工作/阶段及工具允许表，其他成员、原 source root、paired、停止后的工作不能读取。tool_result_read 是已启用应用工具的派生读取入口，不让新原应用工具或连接获得许可；角色与来源名单需要为该读取控制作受限例外。读取缓存不重新调用当前应用，不为先前已经获准的本地快照重新请求第三方权限；原连接变更或撤权不能据此推断当前外部事实，保存的旧数据也不自动删除。

## 验收与边界

真实合成 MCP 长结果 → 原预览 → 读到尾部标记 → 原 Pi 文件交付；MCP 调用仅一次。验证 emoji、多页/截断、原错误结果、过期/限额/其他会话拒绝、重启后不重新调用。原成员与跨项目 peer 读取自己的结果并交付/回传，其他成员/来源/旧任务不获得。只做核心与必要应用/工具发现/成员/原角色回归，不全量或真实模型收益结论。对一行含凭据的 JSON 沿原脱敏策略整行省略，不建立新的通用脱敏规则。
