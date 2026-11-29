# 普通聊天把独立工作交给指定助手

用户在普通本机聊天说“让研究助手检查这些材料，完成后告诉我”，现有 start_thread 只能继承原助手/模型或选择模型。增加明确助手 ID/修订和本次预算，让原独立线程准备和完成这项工作，结果沿原核验回传。无需创建团队，不引入咨询/执行的新调度器。

## 固定执行源码

- OpenMausBot `3aec210054cd` [coordinate_bots](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L174) 区分 consult 和 work，支持选定 Bot、new/standing 线程、完整要求及返回条件；[实际普通聊天受理](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/index.ts#L13545) 与[目标线程创建及原 enqueue](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/index.ts#L13575) 使用接收助手自己的工作线程；[RuntimeCoordinator.enqueue](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime-coordinator.ts#L263) 固定原来源、模式与去重，结果回原请求。
- Kada 复用已安装 Pi 1.4.0 的 root/configure/submit、原 TaskMeta.createHash/threadTaskId、准备/确认/任务核验与 ThreadReports。参考产品机制独立实现，不复制参考调度/存储。

## 入口与受理

新普通本机聊天保存 chatAssistantThreads=true。原 start_thread 仅在新快照暴露可选 assistant={id,revision} 与 budget；现有 title/message/report_back 和一次原输入只开一个线程的身份保留。通过原 assistants_list/assistant_read 选择同项目角色，传入完整工作要求；使用 assistant 必须有明确预算，不能混用 model_selection，助手采用自己的实际模型/推理默认和固定 Skills。显式 thinking_level 仍使用原 Pi 兼容校验。省略新字段保留旧工具合同、默认继承和哈希。

后端在原 create 受理边界复查本机源聊天、canonical workspace、新能力与准备模式。旧 source、远程、咨询、群组和报告输入不因此获权。原角色 pin 在新任务中保存；已受理同请求先返回原回执，后续目录修改不能换助手或重复工作；同身份改内容拒绝，新请求使用过期/其他项目角色拒绝。

## 执行与交付

这是有交付的工作，保留 Kada 已有用户确认：线程先用指定助手准备原 brief，返回 confirmationRequired=true、原 ID、公开助手身份和模型；原聊天告诉用户接入该线程查看并确认。确认前不写交付、不调用应用动作，确认后沿原 Goal/工具允许表/总预算执行并核验，report_back=true 时原 ThreadReports 只回已核验结果。用户可沿原终端接回、确认、暂停、恢复、取消及下载交付文件；MCP/Gmail/Calendar 写入仍逐次审批。源聊天的历史不自动变成接收助手的用户输入，原自动报告只授权文本回复。

本轮实现选择（由开发方决定）：复用原 start_thread 的字段而不是增加重复派工工具；优先同项目单个助手，保留现有确认流程。跨项目工作继续使用已有显式团队/peer scope；standing 会话复用和成员问题回原聊天另列后续。

## 验收

从真实普通聊天工具派工，独立助手使用自己的不同模型/推理配置和原指令；确认前没有写入，确认后实际写入并核验文件、原报告/终端可接回。改角色/重启/重复受理保留原 pin/任务和单次效果。其他项目/过时角色、缺少预算、混用模型、旧来源及自动报告拒绝，普通旧 start_thread 不变。只关键流程和受影响线程/助手/推理/报告回归，不重复全量或声称真实模型质量收益。

## 实际结果

3 项核心流程及原线程/模型/推理/角色/报告/咨询组合共 29 项通过，无跳过，构建通过。原生文件和实际 provider 推理参数已验证；新恢复采用 close/reopen，原 SIGKILL 覆盖来自共享线程/报告路径。独立 reviewer 及一次补发未收到正文，未读代码；结构化 autoreview 缺 TruffleHog 未启动。没有真实模型、账号或收益对照结论。[实际记录](../../experiments/2026-11-29-assistant-work-threads.json)
