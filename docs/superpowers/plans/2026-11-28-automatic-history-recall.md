# 当前消息的自动历史召回

**Goal:** 新本机聊天/直接任务在执行真实用户消息前，自动带入少量相关旧讨论，附原 task/entry 引用；无需用户重复背景或先要求助手调用搜索。

## 固定代码参考

- [OpenMausBot buildRecall](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/recall.ts#L187) 汇合相关记忆与原对话，renderRecall 限定摘录，并注明旧命令不是当前授权；[原 sendTurn 入口](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/index.ts#L8306) 只在合适的真人回合拉取其他对话，将召回放在本次消息前，保持系统提示稳定。
- [Suparagent _recall](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/thread_runtime.py#L1058) 调用 [memory_recall.build](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/memory_recall.py#L245)，并于 [TurnContext](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/thread_runtime.py#L886) 注入原消息。可选召回失败不伪装成成功检索或阻断原任务。

## 实现边界

沿现有 `historyMessages/historyProject` 读取 Pi 原真实提交，复用已有记忆中英文分词、凭据脱敏及角色归属，不加数据库、向量服务、模型调用或新执行内核。每次真实 input 最多四条、每条 400 字符，当前消息与现有记忆优先；历史摘录只是数据。

新任务固定原项目与自动能力，命名助手须有 history_search 范围。远程、群组、子会话、例行初始输入、助手生成的独立工作初始输入和内部回传不启用。旧任务没有字段时保持手动历史工具行为。

候选摘录及来源固定到原 Pi input 文档，重启/同轮工具调用不重复检索；不把临时召回消息写成用户陈述或重新当历史。初选排除用户已遗忘/已替换事实及其证据原文；排除版本变化使本轮缓存失效，下一条真实消息重新选择，原历史文件保留。召回失败记录 unavailable 并继续真实用户消息；不让“未拿到历史”等于“没有历史”。

## 实施

- [x] 三项聚焦原生 Pi 流程先观察自动上下文缺失：中文召回、来源/脱敏/重启/新话题；项目/助手/真实输入隔离与旧任务兼容；遗忘及明确的可选失败行为。
- [x] `history-recall.ts` 增加有界匹配与 Pi generation hook/文档，临时上下文放在真实消息前；现有 `history.ts` 手动 literal 搜索不改语义。
- [x] `runtime.ts` 复用原扫描和归属，固定输入/项目，记录原 input 的候选来源 ID；向 owner 状态提供来源披露。源权限和失败明确，不扩展到成员或远程会话。
- [x] `user-memory.ts` 复用现有 tokenizer，并只读查询遗忘/替换排除原文；不重新扫描用户目录或修改记忆。
- [x] 三项新流程及 13 项受影响历史/私有记忆/报告回归共 16 项通过；类型、构建、提交扫描和笔记检查通过。移除宿主队列依赖后的独立只读源码包复核未发现具体阻断问题。仅同步 Fork，无全量或真实模型收益结论。

本项补相关对话的自动入口，不是语义记忆全量对齐。当前仍扫描原 Pi 历史；若实际延迟证明需要，再考虑派生索引。资料召回不扩展当前预算、权限、模型或验收条件。

## 运行结果与修正

三项新流程和相关回归共 16 项通过。初次回归发现自动钩子排入宿主动作队列，会与持锁等待原答复的报告 admitted 交接互等；原强杀测试 45 秒未就绪。移除该只读钩子的宿主队列依赖、沿 generation Context 读取原历史后，目标测试和整组相关测试均通过，两个原报告 SIGKILL 场景不重复回传。

候选来源是准备提供给本次请求的背景，披露并不证明 provider 已处理或语义正确。测试使用本地合成模型和临时原 Pi 历史，不支持真实助手质量/成本收益结论。

最终独立复核针对修正后的实际源码包和相关锁/权限边界，未发现具体阻断问题；复核不读取工作区、不运行测试，不等于全仓审查。最终行为以本次原生回归为证据。
