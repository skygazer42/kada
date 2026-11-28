# 可复用团队步骤流程

**Goal:** 在聊天保存有名称和版本的成员步骤链，重复运行时输入当次资料，按固定顺序执行、传递上一步公开结果并回传最终状态。创建流程不执行工作。

**Reference:** [Suparagent workflow 创建](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/workflow_service.py#L103)、[start_run](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/workflow_service.py#L173)、[实际 action/agent 步骤执行与结果保存](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/workflow_service.py#L266)。[原启动路由](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/routers/workflows.py#L66) 调正式服务；[OpenMausBot team templates](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/team-templates.ts#L48) 保存和读取可复用配置。只吸收机制，按 Kada 原生实现，不复制它们的数据库/调度代码。

## 实现决定

保存的是原群组的 2–8 个固定成员步骤与完整说明，每次运行固定流程修订和原群组修订。使用原 Pi 文档存储定义/保存回执，运行快照使用原工具 memo 与原 room turn。步骤顺序由现有 `local.assistant_room.deliver` 的持久阶段推进，不新增执行器或调度器。

每个成员在原工具、模型、目录、应用范围内执行。后续步骤的 `message` 来自保存的说明；当次输入与前步原结果单独以 JSON 数据传递，不能作为新增授权。固定流程阶段不提供 `room_handoff`，模型不能绕过指定步骤或改变执行人；同一成员可在后续步骤复核。每步保留实际公开答复及来源，遇到缺失答复/中断/预算停止就不再推进。应用动作沿成员逐次审批，登录沿原私有接管，不代批或重发副作用。

整个步骤链共用一次派活预算及原群组累计上限，等待排队不消耗执行时长；暂停、取消、重启仍沿原 room/turn。最终报告回原聊天，查询原请求可看到步骤结果。定义后来修改不改变已受理的运行；群组变化阻止尚未受理的旧流程，不改投其他成员。

## 实施与验收

- [x] 聚焦流程先观察工具缺失：保存不执行、两次运行不同输入、成员读写及前步结果、逐次审批后重启继续、定义修改不影响原运行；到限不执行后一步，旧聊天不增工具。
- [x] `team-workflows.ts` 保存/查询定义与稳定回执，提供新聊天的保存/查询/运行工具；原工具 memo 固定版本，无新配置服务或依赖。
- [x] `assistant-rooms.ts` 扩展原 turn/Delivery 数据与阶段推进，复用原应用/文件/浏览器、预算和报告；固定链禁用模型交棒，原普通群组保持原行为。
- [x] `runtime.ts` 仅为新本机聊天标记能力，经原输入/项目及跨项目 scope 校验后派活，结果沿既有报告并披露原步骤。
- [x] 四项新流程及 14 项相关群组/团队/审批回归通过，另复核原群组路由和链式 SIGKILL 两项；类型、构建、提交扫描及笔记检查通过。独立只读源码包复核未发现具体阻断问题；仅同步 Fork，不跑全量或真实账号。

此首批完成可复用的顺序成员工作，旧 true 聊天和原运行语义保留。后续[条件与限次返回](2026-11-28-workflow-routing.md)已接通新 routes 会话，定时流程、独立人工流程节点和画布仍保留差距。完整参考能力目标继续保留，公开步骤答复不等于独立 Goal 机械验收通过。

## 已观察证据

四项验收覆盖查询/保存/编辑不运行、真实成员文件效果与前步结果、重复成员复核、一次总预算、原审批等待后重启、定义后来修改与原运行隔离、后续成员被移除时停止、旧聊天工具范围。真实 SIGKILL 在首步结果已提交、下一步正在执行时停止进程，恢复保留原首步公开条目和原下一步 submission，首步不重跑。两次运行输入分别为 42/73，合成应用效果各一次。

独立源码包复核确认固定定义、原受理回执、阶段身份、原答复与推进的原子提交、共享限制及成员移除逻辑未发现具体阻断问题；它未读取工作区或运行测试。以上运行证据来自本次原生 Pi/合成模型和本地应用，不等于真实账号或模型质量验证。
