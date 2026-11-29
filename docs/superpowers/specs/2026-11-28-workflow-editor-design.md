# 原团队流程图形编辑

## 目标和真实代码参考

继续用户要求的参考项目核心能力对齐：在现有本机团队页直接创建/编辑保存流程，用可选择节点与真实分支连线核对工作，保存后从原派活入口运行。

参考固定 [Suparagent WorkflowsPanel 创建/更新](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/frontend/components/workflows/WorkflowsPanel.tsx#L153)、[WorkflowCanvas 节点修改/删除](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/frontend/components/workflows/WorkflowCanvas.tsx#L1707)、[连接绑定到原定义](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/frontend/components/workflows/WorkflowCanvas.tsx#L1982) 与 [正式运行入口](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/frontend/components/workflows/WorkflowCanvas.tsx#L2174)。Kada 复用 Pi durable 1.4.0 和原 TeamWorkflows/saveTeamWorkflow/Deliver，不复制参考画布引擎、Agent 循环或状态库。

## 编辑与显示

团队详情提供新建和选择已有流程编辑。新流程自动分配稳定标识，用户填写名称；旧流程读取完整原定义和保存修订，缺失成员保留为不可用原引用，不自动换成默认成员。编辑覆盖 1–8 个成员/人工节点，成员指令和角色、顺序/结束/六种条件及字段 target、人工提示/时限/批准和拒绝去向、context 变量开关与总访问上限。保存不派活、不改变已受理快照或额外授予应用许可。

流程图按原步骤顺序自动排布，明确入口和结束，点击节点或键盘选择后编辑；分支线标明符合/不符、批准/拒绝及目标。修改目标选择即更新真实定义和连线，原返回路径与访问上限可见。可增加、删除和调整节点顺序；数字路由及 context 的 steps 字段/模板引用一起按原节点身份重映射，指向被删节点的引用明确失效并要求修正，不能悄悄变成成功结束。旧无 context 定义的字面模板不被重写。

图形结构复用原生 HTML/SVG，无新 UI 依赖。窄屏时图与节点编辑上下排列，长说明和路径换行。配置以一次显式保存提交；错误保留草稿，刷新和自动状态读取不覆盖正在编辑的定义，切换团队/开始其他编辑前要求先保存或取消。取消不写入。旧隐式顺序/无访问上限/无 context 定义读取和保存时保留这些字段的原语义。

## 原请求、范围与恢复

沿上一增量的短期 workspace 页面会话、Host/Origin 和原本机团队归属；新完整定义读取/写入 API 不开放其他项目根、远程或配对管理。图形保存和聊天工具使用同一份版本化 TypeBox 定义 schema 与已安装 Pi 的参数验证，再进入原业务校验，不分别维护规则。

请求携带原 requestId、流程修订和编辑时的群组修订，原宿主 changes 队列内复查项目，再由原 TeamWorkflows Pi 事务同次保存定义/回执。相同请求先返回原回执，先于后来群组/流程修订变化；不同内容冲突。后续改定义不改变已受理原回合；团队修改后须明确核对成员并保存为当前团队修订，不自动修改原流程/规则。客户端仅保存当前草稿和稳定请求 ID，不建立另一份运行定义库。

## 核心验收

少量真实 Pi/API：新定义保存不执行、完整读取/编辑、过时修订/非法路径/未知字段/混合节点/其他项目拒绝、同请求重放，以及人工等待期间编辑仍沿原定义完成。实际 agent-browser 合成本地页面创建三节点条件/人工流程、操作图上节点和重排/删除引用、保存/重读/执行与原结果；冲突保留草稿、取消不写入及窄屏检查。

本项实现可编辑的自动排布流程图，不宣称具有参考画布的自由绘图、任意空间排布、装饰节点、缩放和平移全部能力。图形定时管理、正则/JSONPath 查询、跨主机和真实账号验证继续保留差距；总能力对齐目标仍 active。
