# 工作台与助手核心整合

将 E:/kada 中用户正在开发的工作台/统一样式快照，以原 Git base 三方合并到最新助手核心的隔离工作区，不改源目录、源索引或源分支。快照文件及 SHA-256 记在本机 .harness/workbench-snapshot-manifest.json。沿用已确定的 DESIGN.md 和工作台设计，收齐可运行链路，不重做视觉方案。

当前快照已能聊天、确认原方案、管理工作区和查看核验文件；缺少原应用动作审批的页面入口。补充当前任务及其同工作区直属独立工作已回传的 root 审批，显示原助手/连接/工具/脱敏参数/期限/状态，用户明确“允许一次”或“拒绝”，复用 runtime.approvals/decideApproval。保持原任务与工作区，不引入批准状态或执行器。

工作台会话只具有已绑定的 canonical workspace 权限。审批读写必须先验证原任务可读，再从原实时审批投影核对 ID/digest；排除 member 请求，拒绝其他工作区、其他来源、伪造复合 ID、保护请求和额外权限字段。当前任务 root 审批及来源已接回的同工作区独立 root 动作可用；群组/跨项目成员审批继续原入口。模型数据和普通聊天答复不能触发 owner 决定。

浏览器按原卡片和操作样式展示，用户操作期间仅禁用该动作按钮；成功重读原对象，失败保留原上下文与参数；切换任务后旧响应不覆盖新任务。目标暂停/过期/撤权及重复决定仍由原审批边界判定。原凭据/浏览器保护请求不因审批入口获得普通文本通道。

固定参考：OpenMausBot `3aec210054cd` [ApprovalCard 展示](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/src/components/ApprovalCard.tsx#L450)；Suparagent `f2ae9d0f5cc4` [原参数单次批准与执行前许可核对](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/composio_bridge.py#L358)。Kada 延续 Pi 1.4.0 原审批/工具/Goal/回执，页面只是薄入口。

验收：快照与最新核心能一同构建，工作台原聊天/交付用例通过；工作区会话查看/允许/拒绝真实合成 MCP 动作，原效果、核验文件和复合来源范围正确。使用已选 agent-browser 在本机合成项目实际点击并核对结果，不使用真实账号。只针对本轮整合和操作范围做检查，不重复全量。

## 实际结果

工作台、共享主题和最新助手核心已在隔离目录三方合并并构建。原方案/独立动作/工作台组合 10 项通过；最终工作台四项（原交付、root/source 审批、旧后台兼容）通过，无跳过。实际其他工作区的有效 pending 请求在本会话令牌下 GET/POST 均拒绝，原决定仍为空。新命令要求 workbench-approvals 能力，旧同版本后台会在签发链接前明确拒绝。

真实 agent-browser 点击已确认“方案→允许一次→单次原效果→核验交付”，390px 无横向溢出。此版本是已实现功能的整合基线；另一会话后来提出的全站视觉和看板重排仍在进行，不将其目标稿视为已完成实现。E:/kada 源工作目录未改动。真实模型/业务账号未验，独立评审传递和 TruffleHog 仍不可用，未重复尝试。[实际记录](../../experiments/2026-11-29-workbench-core-integration.json)
