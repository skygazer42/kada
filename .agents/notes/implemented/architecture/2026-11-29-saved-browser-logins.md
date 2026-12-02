# Agent Note: 登录资料留在保护存储并由原浏览器填充

Status: implemented

## Problem

已有受保护 API 凭据和浏览器接管，不提供可保存的网页登录资料。把密码写入模型参数、普通 CLI 参数或任意桌面输入会让来源和实际接收页面脱离。

## Decision

提取固定 OpenMausBot 登录 origin/loopback 规则，并核对其 host 填充只在原浏览器、原 turn、当前目标生效的实现。实际表单发现、输入和提交复用已安装 agent-browser 0.38.1 原 auth 命令；原始源码、许可证及差异在各自 third_party 清单。[来源与当前接口](../../../../docs/specs/2026-11-29-saved-browser-logins.md)

登录资料按原项目、精确 origin、浏览器配置和修订保存；沿原 WindowsCredentialProtection，使用独立 AAD，保持旧应用凭据默认上下文不变。密码仅通过受保护 owner 输入及私有 stdio/子进程 stdin，模型工具目录、Goal 和输出不携带值。没有用户名/密码读取 API，也不因缺少保护后端写明文。

填充要求当前原根任务的 login 问题、项目、driver/session/profile 与预算。原 ComputerBridge 租约串行受理，不抢人类或其他任务控制；原生 no-navigate 对实时 tab、scheme、host 和端口重新校验。私有填充不新增模型工具或自动跟随旧任务获得凭据权限。正常动作后删除临时驱动记录、清空密码框，普通操作/截图拒绝读取未清空密码框；快照只在已证实的 origin/保护状态下返回脱敏状态观察，保留空白页首次观察后打开原页的流程，不把无法读取的状态伪装为成功。

发送前的 unknown 回执持久保存，同一原请求不因断线或密码后来变化重发。填充不自动声称已认证，不回答原登录问题，不增加预算；继续沿原接管和回交。当前仍限制已选择的合成本地页面，不为 G07 自动扩大电脑驱动或生产账号授权。

与[具名助手范围](2026-11-26-named-assistant-scope.md)、[成员应用范围](2026-11-28-member-application-scope.md)部分重叠：原记录继续负责角色与应用能力，本篇只接 owner 的保存及原待办登录问题；同事/群组扩展尚未接。既有 API 凭据记录仍独立，没有被替换或过时提案需要归档。

## Alternatives considered

直接复制 OpenMausBot 的完整 login-fill/host/vault 能获得其邮件码和密码库支持，但重复现成驱动功能并带入不同 host、provider 和会话归属。现有 agent-browser 已有精确 no-navigate 校验与 stdin 密码入口，因此只移植必要规则及主机适配。把密码作为普通 fill 的参数最短，却落入进程参数和模型工具历史，故不采用。

在未知响应后再发一次可让部分故障自动恢复，却可能再次提交登录或使用轮换后的另一个值。保留原 unknown 状态和只读查询，交由原浏览器步骤核对。提交成功也不能证明已登录，所以不自动完成原问题。

## Consequences

代码接入 owner API/CLI、原待处理登录请求和现成浏览器；原角色/Goal/历史/预算及应用凭据文件不改写。早期 checkpoint 的主程序与适配脚本曾分别编译；后续源码全部未测试、未编译、未检查，旧结果不适用于当前版本，真实账号没有使用。

当前保护后端仅 Windows，自动填充适配仅原本地测试页/直接根任务，生产站点、成员/群组、MFA/外部密码库和其他 OS 留待后续。正常清理路径不等于已经证明硬终止清理；驱动的临时加密记录在极端中断可能残留，未知状态不得当作成功。浏览器 Cookie 仍随原实际 session 共享，不提供新的 OS 隔离。


AO 的显式 HTTPS 配置、原成员/群组填充和精确原问题回执追加见[新 owner 填充记录](../feature/2026-11-30-scoped-member-browser-login.md)。它保留原本地默认与私有填充边界；新源码没有启用真实网站或扩大正在运行的驱动配置，全部未验证。

Linux／macOS 的独立 0600 文件密钥保护及原存储兼容见[便携存储增量](2026-12-01-native-accounts-and-portable-secrets.md)；Windows 和原填充范围不变，Keychain／libsecret 仍属于未引入的可选后端。
