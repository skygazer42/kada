# 手机直接管理原助手工作队列

配对手机在本机明确授予单个原线程的 queue 权限后，查看 current 和每页 20 项原待办，取消/重试/编辑要求与预算/相邻移动/停止当前项。沿原 workQueue/queueOperations/Goal、逐项新方案、原应用审批和历史交付，不新增执行系统。

固定参考 OpenMausBot `3aec210054cd` 的[原队列投影](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/src/components/RoomQueueList.tsx#L7)、[按原 queueId 编辑](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/src/components/ComposerQueuedMessages.tsx#L149)、[逐项取消](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/src/components/ComposerQueuedMessages.tsx#L161)、[选定工作停止](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime/runtime.ts#L659)；排序继续适配已核对的 [Store.reorderGroups](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/store.ts#L1957) 列表持久化机制，不声称上游有同名排序 API。Pi 1.4.0 会话/工具/恢复接口不变。

owner `/v1/tasks/:id/share-thread-queue` 和 unshare 对应原 CLI，必须先分享查看，且只授给原本支持工作队列的本机助手线程。设备 sharedThreads 的 queue?:true 默认为无；旧 controls、账户 participant 或回复权限不自动得到它。queue 不批准方案，确认仍需独立 controls。撤回 queue 或查看、撤销/重新配对立即重新核对，不能先读缓存再授权；不修改用户已有 grant 或 token。

原 `/remote/api/shared-threads/:id` 在有 queue 权限时附加原安全队列投影，支持 queueOffset，与历史 before 独立。POST `.../queue/:workId/:action` 只在当前配对/确切 task grant 的串行边界调用原修改服务。动作和参数与本机一致；requestId 先验证，再以当前 pairingId+原 requestId 派生内部身份，避免不同设备、重新配对或 owner 请求相撞。stateVersion/orderVersion 继续来自原服务，丢回执同请求只生效一次，撤权后旧成功请求也不能读取回执。

要求和错误沿原远程脱敏；含保护值的要求不在手机编辑，原文保留在本机，其他排序/取消等决定仍按原版本处理。不能把已遮盖值作为完整原文写回。

手机沿原共享线程页呈现队列和分页，局部忙碌及错误，成功后更新原页；旧任务/设备/页/响应不得覆盖新选择。稳定请求 ID 在响应未知时保留，确认成功后释放。编辑原生弹窗保留原 work ID/版本和完整草稿，保存失败保留输入；提交中禁取消/Escape，成功保存后关闭。未授权不显示修改控件或待办内容，授权恢复后可重新读取。跨页相邻位置依据完整 orderVersion。

核心验收：旧 view/controls 不得修改；显式 queue 后编辑原 B、新预算、前置 C、取消 D，经独立确认后实际按 C/B 修订版交付。撤权、重新配对、其他设备/线程、变参/旧版本、原请求重放与重启均保留正确范围和一次效果；queue 单独不批准方案。手机实际页面编辑/取消草稿/上下移/停止当前，再确认后续并打开文件，390px 检查。真实模型仍受既有额度限制，不以合成 provider 宣称在线质量。

实际：三项核心及 65 项相关组合通过；真实页面队列操作、409 保留草稿、A 停止和 C/B 修订版独立确认、原文件写入/HTTP 下载通过。初次浏览器下载未通过的事实保留；后续在持续的原上下文下载配置连接和固定原页标签下，原页面按钮下载 UTF-8、二进制与零字节文件，三个完成事件及字节逐项一致，业务下载实现无需修改。不据此保证 CLI 捕获命令或所有 Chrome 配置。[初次事实](../../experiments/2026-11-29-phone-work-queue.json) · [浏览器补验](../../experiments/2026-11-29-browser-file-delivery.json)
