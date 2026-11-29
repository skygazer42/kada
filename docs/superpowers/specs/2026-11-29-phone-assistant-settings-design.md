# 配对手机管理原项目助手配置

本机明确把一个项目的助手配置管理授权给某个已配对设备后，手机可从原远程入口进入同一个项目助手编辑器，创建、完整修改、归档和恢复原角色。字段沿本机已有名称/说明/指令、模型/推理、工具、记忆范围、Skills 固定版本、已有浏览器配置；不新增任务启动入口、模型接入、权限平台或配置副本。旧设备的任务/队列/账户权限不自动获得配置管理。

固定参考 Rakazo `e64d73292179` [原 setChildInstructions 的归属/版本再次检查及提交](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/fleet-tools.ts#L837)、[原模型再次检查](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/fleet-tools.ts#L878)，OpenMausBot `3aec210054cd` [原角色会话撤回](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/cloud-team-roster.ts#L87)。这是对其配置及撤权边界的适配，不声称参考项目有同名手机授权 API。本机原编辑器及 Assistants 服务继续使用已核对的[创建和配置固定源码](../../specs/2026-11-26-named-assistants.md)。Pi 1.4.0 的模型、工具、会话快照与恢复不变。

owner API/CLI 的 share-assistant-settings、unshare-assistant-settings 绑定 canonical 项目和确切 account/device。授权涵盖该项目当前及以后助手的配置管理，包括工具/模型配置；不授予执行、应用动作批准、凭据设置或其他项目/设备权限。撤回、设备注销和重新配对立即使旧请求失效；项目缺失或原路径指向不同项目时拒绝读取/写入，不重建目录。撤回可使用已返回的 canonical 项目路径，原目录不必仍存在。

实际 owner 入口是 POST `/v1/remote/share-assistant-settings` 和 `/v1/remote/unshare-assistant-settings`，body 为 workspace/accountId/deviceId；原 CLI 为 `remote share-assistant-settings|unshare-assistant-settings 项目路径 账户ID 设备ID`。配对 GET `/remote/api/assistant-projects` 返回已授权项目摘要，`/:projectId/state`、`/:projectId/roles` 的 POST及 `/:projectId/roles/:id` 的 GET/PATCH 沿相同项目路由；手机页面 `/remote/assistant-settings?project=:projectId` 使用原配对会话。

设备文档只增加可选 sharedAssistantProjects；旧文件原样保留其他字段。每次配置请求在原 withPairedDevice 串行边界重新读当前授权，项目 ID 是 canonical 路径摘要。角色读写还核对原 project，浏览器表单不得提交 workspace。请求身份由 pairingId 与原 requestId 派生，复用 Assistants.operations 原子保存配置和回执；响应丢失、同参数重放、后来编辑、重启均不另建角色或恢复旧配置，变参和陈旧修订拒绝。授权先于旧回执读取。

配置写入以 128 KiB 容纳原字段上限和 UTF-8 指令；其他远程 JSON 请求维持原 64 KiB。Windows 撤回先选确切保存路径，再允许唯一的大小写变体；歧义须使用确切路径，不能选错项目。

提取现有项目编辑器的 state/role/save 处理供两种已认证入口复用。远程只暴露必要模型目录、Skills 名/版本及浏览器配置名称/连接状态，不提供凭据/密钥、包内容或设备租约。沿原手机脱敏；包含保护值的角色显示脱敏资料并禁止在手机覆盖，原配置保留在本机；手机也不能写入保护值。该限制必须在后端执行。

复用原编辑器而不另建手机字段表单。手机共享项目入口只显示已授权项目，进入时使用原配对会话，不把令牌放 URL。使用当前角色/修订，保存错误和 409 保留输入；响应未知保留同请求 ID，成功后重新读取原角色，不能把旧回执当作当前配置。切换和加载沿原局部忙碌保护；授权撤回后没有修改入口。配置保存本身无 Goal 或模型请求。

验收：旧配对/其他设备/其他项目无配置权限；owner 授权后手机创建、编辑全部设置并回读、归档/恢复，原操作回执与冲突拒绝、丢响应后再次编辑/重启及重新配对保留边界。原已建任务保持旧 pin，新任务用手机保存的修订及实际文件交付。真实 390px 手机页面打开项目、创建/编辑/冲突保留草稿/归档恢复；本机原页面必要回归。只跑核心和受影响回归，不使用真实账户或模型冒充合成验收。
