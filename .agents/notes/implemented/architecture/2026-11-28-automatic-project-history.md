# Agent Note: 自动历史只是当前输入的有界背景

Status: implemented

## Problem

手动历史工具已经能找回原讨论，但普通问答仍依赖模型先想到搜索；用户容易反复解释先前决策。自动带入原文若不保留来源、归属和输入边界，又会把私有讨论、过期信息或旧指令混进当前请求。

## Decision

新本机直接聊天/任务保存 `automaticHistory.project`，沿原 `historyProject/historyMessages` 查询同项目、同记忆归属的真实 initial/user 输入及最终答复。远程、群组、子会话、自动初始输入和内部回传不获得这个自动入口；命名助手须允许 history_search。旧任务无字段时保持手动工具行为。

召回复用原记忆 tokenizer、凭据脱敏和历史字面片段器，最多四条、每条 400 字符。Pi generation hook 在本次真实用户消息前临时提供 JSON 数据，注明历史不是当前授权或已验证事实；不改系统提示、原用户提交、模型或预算。临时消息没有存成用户条目，因此不会进入后续历史或 user_remember 的用户陈述证据。

候选与原 task/entry 身份保存在原 input 的 Pi 文档。一次输入不反复全量查找；新输入重新选择。排除已有 forgotten/superseded 事实及证据原文；排除版本发生变化会使当前缓存整体失效，防止被截成短片段的长旧事实重新注入。下一条真实输入重新检索。原历史文件保留，明确请求原文的手动工具仍可读取。

可选来源损坏时记录 unavailable，真实消息继续；同一输入不隐式重试。owner 状态仅披露当前选取的来源 ID 和状态，不能当作模型已处理或真实质量收益的证明。原历史读取使用该 generation 的 Context，清理使用不可取消的后台 Context。

钩子不进入宿主动作队列：独立报告投递可以持有该队列并等待已受理的原答复；再次排队会形成循环等待。只读来源和 Pi 自己的文档提交不需要宿主动作锁。这个边界由原报告 admitted 强杀回归先暴露超时，再验证修正。

固定参考为 [OpenMausBot buildRecall 与原消息注入](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/index.ts#L8306)、[Suparagent _recall](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/thread_runtime.py#L1058)；实际机制及范围见[实施计划](../../../../docs/superpowers/plans/2026-11-28-automatic-history-recall.md)。

## Alternatives considered

仅提醒模型使用 history_search 不改变普通问答先想到搜索的依赖，因此增加自动的有界上下文，手动原文查询保留。

向量服务、新历史数据库或额外模型召回会重复现有 Pi 存储与词项匹配；当前没有测得需要新增索引的延迟，沿原历史读取。使用系统提示或持久用户条目注入旧内容会污染后续用户证据，因此只改当前 provider 请求。

## Consequences

相关旧讨论能在首次答复前出现并带有可追溯来源；词项匹配仍可能遗漏或给出弱相关内容，现有记忆纠正与当前用户请求优先。当前扫描原历史，未来只有实际延迟证明需要才加派生索引；未证明真实质量、成本或时延收益。

## Testing

三项新流程与相关历史/私有记忆/报告共 16 项通过，覆盖中文背景、脱敏、重启、新话题、项目/助手/真实输入隔离、旧任务兼容、长事实遗忘后的缓存失效，以及原来源损坏。报告 admitted 恢复先出现 45 秒超时，移除宿主队列依赖后两个原 SIGKILL 场景均通过。未跑全量或真实模型验收。

修正后的独立只读源码包复核未发现具体阻断问题；复核未执行测试或全仓读取。类型、构建、提交扫描及笔记检查通过。
