# Agent Note: 渠道绑定原具名助手会话

Status: implemented

## Problem

原四个聊天渠道使用独立远程会话。共享本地会话只允许回答当时的问题，不能把旧授权扩展成任意输入，也不能靠复制摘要表示接回同一助手与历史。

## Decision

G04 在原设备配对记录保存显式 `assistantChatTaskId`，仅绑定现有的本地直接具名聊天。owner 先授予原会话查看和回答，再选择绑定；文件下载和执行确认仍各自授权。每个请求在原配对互斥边界重新读取绑定、直接授权和原任务，撤回查看或回答同时清除绑定。具名助手仍使用原 TaskMeta、Pi 历史、预算及工具范围。

`/remote/api/assistant-threads/:id` 投影原会话的普通用户/助手文本，沿原 Questions 和子任务接口回答，隐藏受保护凭据及浏览器问题。消息、上传、原附件和核验交付复用原 remote 服务；渠道回执放入每次配对独立的 `assistant-channels` 命名空间，避免从旧私有会话接口取得权限。所有具名输入使用稳定的 `user:requestId`，已有历史不能证明本次提交已受理。

原 `paired-channel.ts` 中继识别 `assistant:taskId`，未锚定消息读取当前绑定；回复继续指向原消息的真实会话。撤回或改绑后旧入口拒绝，保留可见拒绝结果；只有未绑定时的明确 `/new` 才回到原私有聊天。所有中继复用原 outbox 和恢复，没有复制另一套 Agent 或消息总线。

## Source

参考 [Pots channel.ts](https://github.com/Crokily/pi-durable-bot/blob/38486add7c1f8fbd017e7674fa366f61a672010c/src/core/channel.ts)、[gateway/channels.ts](https://github.com/Crokily/pi-durable-bot/blob/38486add7c1f8fbd017e7674fa366f61a672010c/src/gateway/channels.ts) 和 `src/bot/definition.ts` 的具名 Bot、平台地址与稳定 sendId 合同，固定 MIT 源码已读取。此批是对现有 Kada 中继的必要适配，没有直接复制 Pots 的 Effect/Fiber 调度和数据库，也不把参考当作整文件移植。

与[具名助手范围](2026-11-26-named-assistant-scope.md)部分重叠并互链：该记录保留角色版本及工具约束，此篇负责设备到原会话的显式选择。其余服务、成员应用及工作流笔记仍保留各自职责，没有完全吸收或过时的提案。

## Alternatives considered

直接扩大 `shared-threads` 的回答权限最省代码，但会让历史授权得到任意模型输入能力。为每个渠道新建一个同名助手易于隔离，却失去原历史和工作身份。复制 Pots gateway 能直接使用其连接管理，却另建了 Pi 之外的运行、持久化与消息总线。因此沿原配对、中继和任务接线，只增加显式绑定及其接口。

## Consequences

明确登记为组织资源的会话还要经过[当前组织受众与权限](2026-11-29-organization-resource-access.md)。旧设备绑定保留选择身份但不能越过成员撤回；一般输入必须有当前 assistantInput，逐动作审批仍需原精确共享。

新增国内平台沿同一绑定和投递，详见[国内渠道协议移植](2026-11-29-domestic-channel-ports.md)，不另外解释具名助手授权。

同一原会话可以被多个明确配对渠道接回，角色、工作区和预算不会分叉。文件上传进入该原会话的真实工作区，保留类型、大小、摘要和独立附件路径校验；本地角色读取图片仍沿 Pi 原工具，不授予额外远程图像能力。

本批仅进行 TypeScript 编译。`test/assistant-channel-binding.test.ts` 已准备双渠道同历史、回执冲突/重放、附件与撤回场景，按用户要求留待 G01–G13 统一验收；尚不能声称真实平台账号、恢复、交付或完整 G04 已通过验收。
