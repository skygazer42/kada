# 跨电脑原请求的离线续办

G03 本批补固定 HTTPS 电脑/具名助手之间的离线和繁忙续办，复用现有 RemoteComputerWork、配对入口、Pi user request、维护循环和原请求结果。新增代码未运行测试、编译、检查、浏览器、真实电脑/模型、服务重启或部署，不能据此声称可用或完整 G03 完成。

## 源码及适配

固定 Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503` 的 `host/crates/network/src/node/outbox.rs`：保留原 envelope、每电脑顺序、断开/稍后处理时留队、30 秒重连及 24 小时/200 条等待上限。完整原始 Rust 源码另存，TypeScript 的常量和队头选择适配在 `src/ports/computer-outbox.ts`；重连/投递使用现有维护循环，不运行第二个 Rust host、Iroh 节点或 Agent。

OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e` 的 `server/channel-queue.ts` 原 queued/fixed sendId、重启恢复和执行前保留意图亦保留。Kada 不搬它的 MessageDB/队列服务，不合并不同任务的文字；原 Pi durable 继续独立维护受理和执行。本批只读取并保留固定提交原文，没有运行新源码的摘要或完整性校验。许可和适配清单见 `third_party/Codync/OUTBOX-SOURCES.json` 与原 COMPUTER-SOURCES。

## 新派工、等待和受理

新派工先持久化完整原文字、目标 bindingHash、凭据摘要、messageId 和等待窗口，再立即返回 queued。本机无需等远端上线才保存意图。每电脑只推进第一个未结束投递，后面的记录不越过队头；30 秒后按原 ID 继续，24 小时到期后留记录并停止补投，需明确续办。整体历史仍沿原 512 条上限，不删除旧记录。

发送前先读原回执，已提交、已有执行结果或原提交已中断的请求不重建；目标曾回应而后来丢失回执也保留原请求并停止补投。未找到原回执或明确等待空闲时，再核对原 Source Pi 会话、期限、电脑/助手绑定和相同凭据，才发完全相同的 messageId/文字。传输中断只继续投递，执行失败不当成“没做过”自动重跑。

目标端在原配对消息回执中保存 dispatchPending 和等待状态。当前工作、提问、确认或暂停未结束时，原文字不进入 transcript，也不作为问题答案或控制动作；发送端之后按同一请求继续。原 Pi 受理后沿同一 user request 返回，重连不重新驱动已受理的执行。没有目标端新定时器，来源停止后目标不会自行消费这条等待意图。双端需使用本批协议；旧目标的中断结果保留，不换请求模拟成功。

新 computer dispatch 的原生 requestId 由原 pairing 世代、目标会话及 messageId 固定派生，旧回执仍沿已保存的 UUID。查询缺少电脑回执时可按该固定 requestId 读取原 Pi 受理记录，不另起请求；本机及目标的原意图和消息正文始终不能换字冒充重试。目标明确取消时停止补投，不把取消状态当成空闲重新启动。

Source 重启按原 task ID 打开原 Pi 会话，复用原模型、工具、权限、预算和截止，不选择另一角色。来源取消/归档、目标或凭据变更、权限拒绝、协议身份不符时停止补投；不会改派其他电脑、改绑会话或采用新的 pairing 继续原工作。原配对、MCP 每次动作审批、目标确认和凭据输入继续留在原授权入口。

## 管理和结果

`computer_result` 仍只读取；新 `computer_delivery_control` 仅在用户明确要求后 resume/stop 原投递。stop 只停止后续补投，不能声称撤销已经发出的动作；已被受理或中断的执行不由 resume 重新运行。恢复不换原电脑、原文字或消息 ID，重复恢复不延长正在等待的原窗口。

等待输入、确认、暂停、预算受限等结果沿原报告回到来源会话，之后完成可继续报告。报告明确区分本机投递阻塞和远端执行结果，仍是不可授权新动作的数据。文件继续受原结果 current、原目标文件权限、交付摘要、25 MiB 和原本地不覆盖边界约束；原回执不能可靠读取时不按过期结果收文件。

原 owner `/v1/computer-work` 列出当前项目的原派工，包括聊天来源；读取、补投和收文件由服务端按原记录确定 sourceTaskId，不从客户端另给来源。聊天 tools 仍只接本会话的原记录，不能用 owner 的跨来源接口越权。

- CLI：`computers browser`、`jobs`、`send WORK.json`、`result ID`、`resume-delivery ID`、`stop-delivery ID`、`collect ID FILE.json`。
- owner POST `/v1/computers/browser-link`，工作台“跨电脑派工”进入同一项目的 `/computer-work` 页面。
- owner POST `/v1/computer-work/:id/delivery?workspace=ROOT`，body 为 `action: resume|stop`。

页面用原本机票据、项目 scope、Host/Origin/CSP，保存未知结果对应的原请求，不因网络错误重建任务。列表显示本机缓存及记录时间；读取原电脑结果是单独只读操作，新派工不会因离线等待请求卡住页面。可查看原文字/目标、继续或停止补投，以及收回明确的原文件。敏感文本显示沿原 redaction，不回传 pairing token。

## 剩余范围

本批之后的固定身份、地址和中继接线见 [原生电脑路由](2026-11-30-native-computer-routing.md)，同样没有运行验证。跨主机组织权限、完整上行附件/目录回收、供应商云生命周期和完整 roster 等仍需继续，不把 outbox 或新路由源码等同于全部 G03。所有统一验收等待用户明确要求。
