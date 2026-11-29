# 原待办编辑与顺序调整

原聊天和本机工作台可在未开始的 queued/blocked 项上修改完整要求和预算，或相邻上移/下移，保留原 work ID、角色/模型/项目和请求身份。已 started/completed/cancelled 项不可编辑或移动。暂停可修改记录但不派发，归档不可编辑/移动；每项实际激活后仍准备新方案、host 确认、逐次应用审批。

固定参考：OpenMausBot `3aec210054cd` [原队列编辑回调绑定 queueId](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/src/components/ComposerQueuedMessages.tsx#L149)、[Store.reorderGroups 的 ID 顺序持久化](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/store.ts#L1957) 和[保存失败保留旧顺序](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/store-reorder-groups.test.ts#L14)。顺序控制是把其列表持久化机制适配到 Kada 的既有待办，并不声称上游存在相同的队列移动 API。

QueuedThreadWork.input 是当前有效定义；hash、sourceInput、queueAliases 和原 native queued entry 保持受理身份。编辑不重建任务/排队项，不覆盖旧受理摘要，旧请求/别名回放只回原回执，不恢复旧内容。新的 owner 修改以原 queueOperations 原子保存规范化 payload/hash/结果；预算直到激活才成为本项 grant。blocked 编辑保留阻塞及原错误，须明确 retry；它不冒充一次新的启动尝试。

order 初始来自 native entry，现表示有效顺序。移动只交换相邻未开始项的 order；started 不参与。stateVersion 纳入当前 order/input，orderVersion 绑定完整未开始序列及其状态版本，避免跨页/并发变更时移动错误对象。缓存先于版本检查，重复上移不再换一次；旧顺序、旧要求或同 requestId 变参拒绝。原 attempt version 与阻塞通知含义保留，编辑/移动不假造新失败。

模型仍须原 source 的新 placed owner 输入，先读完整项及 stateVersion/orderVersion，再明确 edit/up/down；owner UI 仍受 workspace scope。编辑弹窗保存完整要求/费用/时限/token，失败保留输入，成功确认保存才关闭；稳定请求 ID 保留丢响应重放，预算注明原请求。上下移使用真实全队列相邻位置，跨 20 项页边界仍正确；单项局部忙碌/错误，旧任务/页/读取响应不能覆盖新选择。

关键验收：真实待办 B/C，B 启动受阻后原 ID 修改成 B_REVISED 及新预算，阻塞不自动解除；重放原 Source 调用不回退，编辑与移动各自丢回执/重复操作只处理一次；移动 C 前置，重启后 C 先准备/确认/交付，之后明确重试 B_REVISED 并按新预算确认/交付。已开始项、旧顺序/状态、变参、越项目拒绝；原聊天实际工具也能编辑/移动。真实页面编辑/取消草稿/保存/上下移与窄屏验证；真实模型仍等待 provider 可用额度，不用脚本化 provider 冒充。

实际结果：owner/native 四项核心与 17 项相关组合通过，重启、跨页邻项、新要求/预算文件交付已验。真实页面取消草稿不保存，重新编辑后保存完整要求和预算，按 C/B 修订版顺序各执行一次并预览新文件。连续上移→下移→再上移先复现旧请求 ID 缓存问题，再以 POST 明确成功后释放客户端 ID 修复；未知响应仍保留同 ID。390×780 无横向溢出。真实模型因此前 402 余额不足未验收。[完整记录与限制](../../experiments/2026-11-29-work-queue-edit.json)
