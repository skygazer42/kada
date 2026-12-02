# Agent Note: 手机账号授权与便携加密存储沿原服务收口

Status: implemented

## Problem

手机已有项目模型／工具选择，却仍需回电脑完成已登记应用的账号授权。网页登录存储只支持 Windows，另一套账号服务或密钥库会超出当前 Pi 薄扩展和先移植再验证的范围。

## Decision

手机应用连接使用独立原设备授权，固定原 HTTP／SSE 连接定义和允许工具名。账号 OAuth、目录发现、启停仍使用现有 McpTools/McpOAuth 与 MCP SDK；不把 project settings 或聊天权限扩为账号管理。原本机回调保留，新 HTTPS 回调额外绑定原配对和 grant generation，回调核对当前授权。工具启用由用户明确选择，写操作仍逐次审批。

完整公开命令沿现有受保护 native journal；unknown／完成回执随原 MCP 配置原子保存。原 OAuth URL、PKCE、令牌沿原材料文件并密封，手机仅在打开时短暂接收授权 URL。未知结果读原记录，同一请求不重发。

Linux／macOS 复用 OpenMaus VaultStore 的独立 0600 随机密钥文件，与 Kada 原 AES-GCM envelope／AAD 结合。Windows DPAPI 格式和当前用户归属不变。旧应用凭据、OAuth 文件在原读取路径兼容，下一次明确的原操作写入时密封；缺少原密钥或密文无效就拒绝，不采用 donor 的损坏文件覆盖。

与 [Windows 密钥保护](2026-11-26-windows-application-credential-protection.md)、[原网页登录](2026-11-29-saved-browser-logins.md)、[原生项目配置](../feature/2026-11-30-native-project-settings.md) 部分重叠：旧文继续分别负责 DPAPI、私有填充、项目选择，新增内容仅负责跨平台密钥及独立账号管理，不替换其原归属。[本批范围与固定来源](../../../../docs/specs/2026-12-01-personal-assistant-source-freeze.md)。

## Alternatives considered

完整移植 donor 账号／宿主／数据库可获得更多预设服务，但会重复 Pi、MCP SDK 和当前配对／存储；保留成熟服务，只加协议及原生入口适配。

OS Keychain／libsecret 能提供额外系统隔离，但需新增原生接口、依赖或宿主安装配置；当前以已选 OpenMaus 实际独立密钥代码收口，明确文件权限方案的边界，不冒充硬件绑定。只保留非 Windows 明文写入最省代码，却不能满足保存登录资料的保护要求，故改用相同密封封装。

让手机任意编辑连接定义、直接输入模型密钥或自动启用发现的工具更方便，却扩大到进程执行和凭据管理。原电脑配置继续承担这些动作，独立 owner grant 限定手机账号与工具范围。

## Consequences

本轮源码移植完成后暂停，测试／编译／检查由用户决定，未执行任何验证或真实账号／服务动作。0600 密钥文件与密文一同被有权限者取得时仍能解密；缺少原私有密钥不能恢复。手机 OAuth 需要原已配置 HTTPS 门户，提供方也需接受原 callback URI；这项部署前提未在本轮配置。
