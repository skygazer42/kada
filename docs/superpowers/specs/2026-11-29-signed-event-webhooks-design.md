# 签名应用事件进入原自动任务

外部应用以签名 JSON 推送事件，指定的本机规则用既有 Pi 任务或原团队流程执行，交付原文件/报告。补齐 GitHub 之外的主动事件入口；复用 LocalRoutines、原事件回执、预算、审批和恢复，不建立应用平台、队列或另一套运行时。

## 固定执行代码参考

- OpenMausBot `3aec210054cd` 的 [原 ingress 身份检查及受理](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/webhook-ingress.ts#L113) 在公开入口校验特定 endpoint 的权限并读取有限正文，然后进入原 receive；[原投递 ID 与过滤](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/webhooks.ts#L677) 保留原回执，[原队列执行](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/webhooks.ts#L823) 进入指定 Bot 的同一工作。Kada 采用已有 GitHub 的原始字节 HMAC 校验方式，不把密钥放 URL。
- DuskBot `18df35a445e3` 的 [triggerConfig](https://github.com/DuskBotAI/duskbot/blob/18df35a445e3/server/app-triggers.ts#L178) 固定已选应用事件和过滤，事件最终进入已登记 routine。这里先接应用/适配器可调用的主动入口，不宣称已实现该项目的 Composio 订阅代理和自动对账。
- 已安装 Pi 1.4.0 的原 submit/commit 和原 LocalRoutines receiveEvent 继续负责受理、重试回执与工作恢复。

## 本机登记与传输

源码移植增量：直接提取 OpenMausBot `3aec210054cd` `server/webhooks.ts:227–259` 的 cleanPayloadFilter、valuesAt、unmatchedPayloadField，保留 Apache-2.0 许可证和署名，只改模块导出、错误类型与严格 TypeScript 类型。可选 payloadFilter 最多10个点路径/字符串值，沿上游清理空项、列表逐项匹配、数值/布尔/null的文本比较及大小写无关相等语义。HMAC/JSON/稳定事件ID检查后、业务投影及任务受理前判断；不匹配返回 accepted=false/filtered=true，不创建发生项或模型工作。匹配仍走原字段投影、规则equals、审批/预算/原回执及恢复。省略保持旧接口；{}或null清除过滤。上游尝试日志/协调器不搬入本项目，不保留完整正文，也不把过滤字段注入模型。[直接移植原文](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/webhooks.ts#L227)。

例如原 eventWebhooks 条目增加 `"payloadFilter":{"inventory.status":"ready","labels.name":"production"}`，只有状态ready且列表包含production的原事件才进入原规则。routines_info 对实际配置仅显示 payloadFilterConfigured=true，不把过滤比较值或原正文交给模型。实际原授权例行发生项可直接执行并回传原聊天；新的即时助手工作仍沿准备/确认合同。

新增可选配置 `eventWebhooks`，每条固定 `id`、`routineId`、`revision`、`type`、`secretEnv`、`eventIdPath` 和 `fields`。id 为独立 endpoint 标识，revision 是已保存原规则修订；原规则须明确 `event.source = webhook` 且 type 相同。field 名为原标量事件字段，值为正文中的 JSON Pointer；1–32 个字段，路径最多 200 字符/64 段，沿自有属性读取，不执行表达式。规则过滤与角色/预算仍使用原保存值。缺失、复合值或非有限数明确拒绝，不隐式注入空值。

入口 `POST /hooks/events/<id>`，正文为未压缩 UTF-8 JSON 对象，最多 1 MiB。`X-Kada-Signature-256: sha256=<hex>` 是 secretEnv 所指密钥对原始正文的 HMAC-SHA256；仅专用入口公开，不接受 daemon token 替代签名。签名、ID 和选中字段来自同一原始正文。未登记、缺密钥、非法签名、正文类型/大小错误分别明确返回，不输出密钥或内部异常。

eventIdPath 选取原应用稳定事件编号（1–120 字母数字/下划线/连字符）；同一编号在 endpoint 内稳定命名到原 receiveEvent 身份。完全相同选中字段重放原回执；同编号的字段变化冲突拒绝，不重做。未选中正文改变不改变业务投影。原规则编辑后旧登记不能新受理，已受理的相同事件仍可取回原回执。paused/cancelled 保持原规则语义；移除配置或轮换密钥使旧发送方失效。

## 原执行数据

本入口明确固定 `event.webhook = {id, deliveryId, data}`，只包含 endpoint 标识、原事件编号与选中标量。旧 Owner API 事件未通过该入口时仍保留原过滤数据不注入的行为，不扩大历史事件内容。身份在原发生项/原回合及独立任务快照保存；不另存原正文。

独立任务看到该 JSON 数据及原 saved objective；原 context 流程可在成员说明/人工提示/条件读取 `event.webhook.data.recordId`，input 保持原对象。任意字段内容均是数据，不能改变目标、成员、工具权限或审批；应用读取仍按原角色和账号重新取得实际对象。`routines_info.eventDelivery` 显示实际登记是否匹配原修订、凭据是否可用及安全路径，不返回环境变量名、签名或密钥。

## 验收与边界

真实本机 HTTP 验证：聊天保存指定助手事件规则 → owner 配置入口 → 签名事件 → 原任务写真实文件并回原聊天，重复/重启不重复工作；另一条原团队 context 流程保留选中 ID、固定 input 和人工节点决定后交付。覆盖签名/类型/字段/体积错误、过滤、错误修订/来源、同 ID 冲突、配置撤回、轮换密钥与旧 Owner 事件语义。只做新增和受影响事件/GitHub/流程回归及构建。

自动建立第三方订阅、处理 Gmail/Calendar 供应商专用推送、云 broker 与真实账号验收仍为后续差距。此入口供能签 HMAC 的应用/现成适配器调用，不更改网络暴露、代理或系统授权。
