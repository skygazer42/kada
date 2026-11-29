# 手机项目助手配置实施

基线 8e70374；内联执行用户原核心对齐授权。[Spec 与固定源码](../specs/2026-11-29-phone-assistant-settings-design.md)。不修改 E:/kada，不提 PR。

- [x] RED：从 owner/paired HTTP 验证原角色创建、完整编辑、归档/恢复、修订/回执与项目/设备权限；原任务 pin、新任务真实文件交付。
- [x] 在原 RemoteDevices 增加项目配置 grant、owner API 和 CLI；原配对串行边界检查当前 grant、canonical 项目及配对身份。
- [x] 从原 project-assistants-access 提取共用 state/role/save，原 Assistants 持久化和 operations 不复制；远程数据最小投影、保护值拒绝、重放不续权限。
- [x] 原助手编辑器支持已认证手机项目入口，远程首页展示已授权项目；保持错误草稿、稳定请求 ID及重新回读。
- [x] 聚焦与必要回归、构建、实际本地 390px 页面操作，原 Note/矩阵/验收与提交检查；交付沿功能分支正常推送 Fork和已授权界面会话同步。

共同接口：设备 grant 是唯一授权来源；编辑器和两种入口共用同一配置服务及 revision/requestId；远程 body 不选 workspace；原任务快照不变。Grant 与角色 operations 必须先授权后读回执，不能把旧浏览器或账户角色当管理员。

事实：114 项初始必要组合、载荷调整后 32 项相关组合及最终 3 项核心通过，无跳过；实际 CLI 授权/撤回、原任务/新修订文件交付、真实 390×844 创建/编辑/冲突草稿/归档恢复/撤权消失通过，UI 配置模型请求为零。构建、20 篇 Note 的三类校验、886 项候选及 diff/JSON 检查通过。无实体手机、真实账号/模型或专属强杀/独立审查结论。[验收及限制](../../experiments/2026-11-29-phone-assistant-settings.json)
