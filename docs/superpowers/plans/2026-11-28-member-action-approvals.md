# 成员应用动作逐次审批

**Goal:** 群组与固定协作者可以提出已授权应用的具体写入，owner 审核确切参数后执行一次，结果继续原成员回合。批准不产生长期权限。

**Reference:** [Suparagent _execute_checked](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/composio_bridge.py#L358) 消费原 turn 的单次审批，再重读当前应用与账号允许表；[execute_generic](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/composio_bridge.py#L266) 按成员应用范围执行。原代码已读取，沿 Kada 原审批与 MCP/Gmail/Calendar 实现，不引入审批平台或 Agent 内核。

## 实现决定

成员审批复用 `ApprovalDoc`、digest 和原执行任务。新增明确 member 身份，区别根 Goal 的 revision/epoch；身份包含原成员/会话、room turn/stage 或 peer work、原模型工具与应用快照。不得用假 Goal 承接审批。

原 Pi 工具通过原生 durable 子任务等待审批结果，owner 决策不向群组另发一条工作指令。等待、取消、预算及重启保留原工具调用。原执行器在实际 MCP 派发前复查原成员工作、当前项目和账号许可；dispatch intent 后的重启仍记 uncertain，不自动重复动作。原主任务审批保持旧格式和行为。

## 实施与关键验收

- [x] 本地合成 MCP 先观察成员写入缺失，验证群组批准/拒绝、重启和重复决策只有一次效果；撤权或原回合失效不得派发；固定 peer 返回同一原工作。
- [x] `approvals.ts` 扩展成员身份与等待任务，复用原执行/摘要/过期/uncertain；主任务报告不混入成员结果。
- [x] `member-apps.ts` 只固定角色明确允许且项目配置逐次审批的写工具，Gmail/Calendar 复用原账号/附件核对。旧只读快照不自动增加写权限。
- [x] `assistant-rooms.ts/runtime.ts` 捕获与复核原身份；owner 仍从现有审批 API/终端决定，成员和 paired 输入不能代批；公开状态可见成员来源和确切工具，原审批等待不触发交棒或虚假完成。收件箱与 `/approvals` 提供原成员及原工作。
- [x] 六项成员验收、19 项原审批/成员应用/例行回归、三项原 Gmail/Calendar 写入及收件箱回归通过；类型、构建与提交扫描通过。独立只读源码包复核未发现具体重要问题。仅同步 Fork；无真实账号写入或全量测试。

审批以动作参数和原工作为范围；停止成员/群组、修改成员或耗尽预算后不续发旧请求。远程分享成员审批留作后续显式能力，本项不自动开放。

## 已观察结果

六项聚焦验收通过，其中真实 SIGKILL 在合成应用已写入、响应尚未返回时结束进程，重启只保留一次效果、一个原群组请求及 uncertain。旧主任务审批/恢复、成员读取和群组例行共 19 项相关回归通过。类型、构建、提交扫描通过。未跑全量；所有写入是本地合成 MCP，不涉及真实邮箱或日历。

原 Gmail/Calendar 写入默认入口及收件箱读标记三项回归通过。作者沿真实工具任务、scope 捕获/复核、账号换绑、最后派发意图与重启不确定状态检查源码；随后通过已有 CLI 配置完成独立只读源码包复核，未发现具体重要问题。复核仅检查提供的源码包，不进行文件读取、运行测试或启动服务，不能当作真实账号和全仓验证。
