# 同一助手持续咨询

新普通聊天的 assistant_consult 可带原 thread_id，在同一只读 Pi 会话继续新的明确问题。原工具返回线程 ID、原助手 pin、模型及本次请求 ID，问题和预算分别受理；未指定原线程仍按现有方式新开咨询。咨询仍不执行、无 Goal、无应用/命令/再次派活。

固定参考：OpenMausBot `3aec210054cd` [coordinate_bots 的 thread/consult](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L174)、[实际 workThreadFor 复用](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/index.ts#L13564)、[原 standing 归属与去重](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime-coordinator.ts#L263)。Kada 使用 Pi 1.4.0 原 submit/requestId、用量、历史和恢复，不增加会话/队列基础设施。

新 source chatConsultations='threads' 与目标 consultationThreads 标记才允许复用；旧 source/目标保留单次合同。必须原来源、同 canonical workspace、原助手 ID/修订及每次明确预算。目标角色/模型/Skills/只读交集保持初次 pin，不因目录编辑扩大。正在运行、暂停、取消或归档的咨询不接新问题；已答、失败或额度停止后可受理新问题，旧请求不重跑。

复用前先保存旧问题真实结果，按 source 原 Pi tool taskId 派生新 requestId。Pi 原提交条目携带稳定参数摘要，先回已受理同内容，冲突重放拒绝。新问题用现有 chatBudget 的绝对累计额度（已用量+本次预算）和本次截止，不因查询、报告或暂停恢复补充。取消/额度失败保留真实状态。只在服务确认原会话空闲后提交，等待时不轮询或混入第二个预算。

ThreadReports 按原 native input requestId 保存逐问题结果与投递确认；独立 reportId 保证每次回传一次，不覆盖先前未送结果。原结果查询只返回当前问题状态，不能把旧建议冒充新答复。原终端分别显示各次建议，完整历史仍在同一咨询线程；报告和历史均为数据，不授权动作或再问。

验收：同一原线程两次问答有真实历史、第二次不重读前次材料；目录修改/重启/丢回执/重复原调用保持 pin、输入及逐次回传；新问题原预算生效、到限不是成功、忙/暂停/取消/其他来源/旧 schema 拒绝；原 read 与 write/bash 拒绝仍在。仅核心和原咨询/报告/控制回归，无真实模型质量或成本结论。

当前已实现：3 项核心及含核心的 31 项相关组合通过，无跳过，构建通过。恢复新增用例为 close/reopen；新问题专属过程强杀、真实模型/账号和独立审查未验。[验收证据](../../experiments/2026-11-29-continuing-consultations.json)
