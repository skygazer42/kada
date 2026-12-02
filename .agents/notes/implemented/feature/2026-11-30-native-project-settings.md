# 项目配置沿原模型和 MCP 文件

选择：单独 sharedProjectSettings 授权，原 ProviderSettings/McpTools 保存 CAS 和精确操作回执；每种设置独立提交，回执同效果原子保存。手机只选已检查模型和宿主已启用工具，不开放宿主凭据或连接生命周期。

原因：现有模型和 MCP 持久化、scope pin 与逐次审批已存在。另建配置服务或让助手／团队权限隐含项目设置授权，会重复归属并扩大原权限；两个原文件也不应伪装成一个跨文件事务。

保留：MCP 原 flat 格式和 proposals，操作加入同一原 envelope；旧调用行为不变，新客户端完整冻结 actor/project/version/body 与原 keychain/keystore 记录。后来默认／连接变化拒绝旧提交，原成功重放仅读原记录。

未采用：自动模型探测、启用／测试新 MCP、OAuth 或凭据表单、替正在执行的任务换范围。它们继续原宿主流程，原生完整宿主管理仍待开发。

后续已有 HTTP／SSE 应用的账号登录、目录读取和显式启停以独立 connection grant 接入，见[手机账号授权增量](../architecture/2026-12-01-native-accounts-and-portable-secrets.md)。它不由本篇 project settings 授权继承，也不开放连接定义、模型密钥或自动测试；当前批次源码未运行。

固定 OpenMaus 实际 UI 行为与原 Pi 原生设置适配见 NATIVE-PROJECT-SETTINGS-SOURCES.json。用户禁止所有测试／编译／检查／审查／来源校验，后置断言只保存源码；未产生任何真实模型、MCP、账号或设备效果。
