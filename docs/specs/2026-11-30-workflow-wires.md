# G08 原生工作流画布连线

状态：源码已写入；全部未测试、未编译、未检查、未启动浏览器或服务。

代码来源是 [Suparagent f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc](https://github.com/Anil-matcha/suparagent/tree/f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc) 的 `frontend/components/workflows/WorkflowCanvas.tsx`：`hasPathInWorkflow`、`validateConnection`、输出/输入端口分派、`handlePortPointerDown`、`handleInputPortPointerDown`、临时曲线与原连接写入。原始文件与 Apache-2.0 许可已保留在 `third_party/Suparagent/WORKFLOW-SOURCES.json`。本批没有再次检查源文件完整性。

## 当前实现

`src/ports/workflow-connections.ts` 将原 BFS、端口选择和目标写入适配为 Kada 原 `WorkflowStep[]` 的索引、`next`、条件与人工决定字段。同一组纯函数供画布使用，没有复制一套 graph 数据或执行器。

`src/team-workflow-editor.ts` 接入原团队工作流页面：

- 普通成员、Agent、动作和 LLM 的单输出，条件的符合/不符，以及人工的批准/拒绝端口，对应原后端字段。
- 从输出拖向输入，或反向从输入拖向输出；也可依次点击或使用 Tab/Enter 选择两端。预览曲线不写入原定义，Escape/指针取消或拖到空白不改旧分支。
- 拖接一个已有输出到另一个输入会替换该输出的目标，不影响另一条件/人工分支。输入可接受原工作流允许的多条来源，不擅自断开其他分支。
- 点击连线选择，再用 Delete/Backspace 或「断开所选连线」。断开写入明确 `null`，使该分支结束，不删除 `next` 后意外恢复顺序执行。
- 重排、删除、改节点类型和改分支模式会清理当前接线选择，再沿既有索引/模板重映射保存。

每次连线修改要求显式 1–64 总访问上限。上游直接拒绝回环；Kada 已有带原预算/访问上限的回环执行，本批沿用该协议，BFS 标记回环并显示其受限执行行为，不改变原运行语义。只支持当前原生步骤结果的文字连接，不把上游图形的 image/file 端口展示为已提供数据转换。

## 受理与范围

连线只编辑当前草稿，随后使用原 `saveBrowserRoomWorkflow` 的团队修订、流程修订和请求回执保存。已受理的原流程定义、成员权限、Pi 会话、人工决定、预算和历史不跟随草稿修改。此批没有自动运行工作流。

`test/workflow-connections.test.ts` 仅保留之后统一验收的场景，没有执行。单节点模型/effort/system prompt 追加源码见同日 `2026-11-30-workflow-node-settings.md`，全未验证；完整触发节点及其余自由绘图/文字形状仍待移植。G08 与完整 G01–G13 均未完成统一验收。
