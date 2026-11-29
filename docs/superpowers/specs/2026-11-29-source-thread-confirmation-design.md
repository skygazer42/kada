# 从原聊天查看和确认独立任务方案

普通聊天把工作交给指定助手后，用户可以留在原聊天用 /plans 查看自己派出的待确认任务，完整核对原任务说明、目标助手/模型和预算，再以 /confirm 任务ID 确认刚展示的确切修订。原任务继续执行并沿原报告交付，无需切换当前聊天。

## 固定执行代码

- Rakazo `e64d73292179` [commitAnswerRunInput](https://github.com/elie222/rakazo/blob/e64d73292179/packages/db/src/threads/thread-ask.ts#L214) 在原 source thread 识别后台工作的等待，只允许原 user 决定；[批准分支](https://github.com/elie222/rakazo/blob/e64d73292179/packages/db/src/threads/thread-ask.ts#L323) 重新绑定原 run 和 intended effect，随后恢复原运行。Kada 沿同一“原来源、当前版本、人作决定”机制复用自己的 TaskBrief revision/digest、原 confirm 与 Pi outbox，不把参考的应用批准变成新的常驻权限。
- OpenMausBot `3aec210054cd` [ApprovalCard](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/src/components/ApprovalCard.tsx#L450) 展示原请求与已决定状态；本轮对应现有终端的原完整 brief 展示和明确确认，不复制其 UI 或执行系统。

## 受理与显示

owner 本机 GET /v1/tasks/:source/thread-plans 返回原来源 reportBack 直属工作中当前 awaiting_confirmation 的方案，明确投影原工作 ID、标题、助手/模型/推理、workspace、完整 brief、digest 和原用量，不返回其他对话历史。源必须是本机普通聊天、原 threadTools 范围和 canonical workspace；目标必须同 workspace、直属 source、reportBack、非远程/群组/咨询且未归档。

/plans 复用原 briefText，显示交付、输入、标准、自动检查、范围、假设、预算和实际模型配置；本机 ChatSession 只有成功显示后才保存该 target 的 revision/digest。来源选择改变时清理显示记录。普通对话、模型输出和自动报告均不能伪造该记录；不新增模型确认工具。

## 确认与恢复

owner POST /v1/tasks/:source/thread-plans/:target 只接收 revision/digest，重新检查原来源/目标关系及来源 active/未归档，再复用原 confirm 的当前 brief、问题、用量、Skills/验证输入和 Pi outbox 检查。/confirm 任务ID 只发送已显示版本；过时或未显示的方案须重新 /plans。无参数 /confirm 和自然确认词仍只作用于当前会话原方案，不自动批准子任务。

原 confirm 的同版本回执和 USER_CONFIRMED_BRIEF outbox 继续负责幂等，丢响应后相同命令可重试，不补充预算或重做效果。暂停/取消/澄清/改版按原确认规则拒绝；应用动作仍逐次审批。

实现选择：这是显式 owner 命令，复用既有本机任务控制权限，不给旧模型 schema 自动新增确认能力，也不增加自动方案报告、第二套批准状态或新 source capability 位。当前只看直属、已开启 reportBack 的独立工作；更广的团队/跨项目方案继续原入口。

验收用真实 owner HTTP/ChatSession，从原聊天显示并确认指定助手，实际文件/核验回传，保持当前 source ID；未显示、普通“可以”及模型输出命令不批准，改版旧 digest/其他来源/暂停取消/未鉴权拒绝；确认丢响应重试与原预算/单次效果保留。只关键及原确认/线程/问答相关回归。

## 实际结果

3 项新核心及原准备/终端/工作/问答/报告组合共 35 项通过，无跳过，构建通过。丢确认响应重试实际复现原 enabled 赋值使 submitted 任务停在核验，已在共享 confirm 修正，原截止/总预算和单次交付保留。独立 reviewer 与一次补发未收到正文，未读代码；结构化 autoreview 缺 TruffleHog 未启动。没有新浏览器界面、专用进程强杀或真实模型/账号验收。[记录](../../experiments/2026-11-29-source-thread-confirmation.json)
