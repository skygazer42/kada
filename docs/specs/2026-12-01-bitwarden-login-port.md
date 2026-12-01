# G07：参考密码库的只读登录接线

Status: implemented-source-only

## Problem

原 G07 已有主人保存、明确站点／浏览器、逐次填充和人工回交。固定 OpenMausBot 另外提供实际 Bitwarden CLI 与 VaultProvider 代码，可移植其按使用读取登录值的流程；复制密码到本地会改变该来源的存储边界。

## Decision

沿 `OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e` 的 `server/host/bitwarden-cli.ts`、`bitwarden-vault.ts` 和 `server/vault/providers.ts`，接入现有 G07 主人页面和同一个保护存储。原 Apache-2.0 LICENSE／NOTICE 与逐文件出处保留，详见 `third_party/OpenMausBot/LINKED-LOGIN-SOURCES.json`。

`src/ports/bitwarden-logins.ts` 仅接受明确的已安装 CLI 绝对路径和主人提供的已解锁会话；Windows 要求原生 `.exe`。沿来源使用无 shell `execFile`、环境变量传会话、不输出原始 CLI 错误、60 秒超时与 32 MiB 输出上限。运行代码只读 `status`、`list items`、`get item`。不安装、登录、解锁、同步、改服务器或退出既有账号。

连接状态与会话只在进程内存；列表只保留名称、精确 origin 和 `provider/itemId/accountId/server`。列表缓存沿来源为 10 分钟、最多 1000 项，查询与填充都核对实际 unlocked、userId 和 serverUrl。使用前重新读取同一 item 并核对其当前 origin，连接断开或替换使旧读取失效。

`src/browser-logins.ts` 在原保护文件中增加可选外部引用，旧本地条目仍按原格式读取。链接复用原 requestId／HMAC 回执和 expectedRevision；本地保存、外部链接、删除共用同一个名字与版本。列表和回执从不返回密码。填充先保存原 durable unknown，再读外部值并调用原保护填充；外部值读取失败发生在浏览器提交前，记录 refused。浏览器提交结果不明继续 unknown，原请求不重发。

主人页面与 HTTP 入口沿原 workspace／credential project／ticket／Host／Origin 权限接入连接、元数据选择、精确 origin／profile 链接与断开。根任务、具名助手及团队成员继续使用原目标和原填充权限；模型不获得密码库读取工具。运行时关闭时忘记连接。

## Alternatives considered

- 导入密码：可以复用原本地保存入口，但会在本地留存密码副本，违背来源按使用读取的边界，因此保存引用。
- 自动安装／登录／解锁：来源有安装和认证代码，但本轮不运行账号或安装流程，现有 CLI／已解锁会话已覆盖最小接入范围。
- 同时接入 1Password：来源真实使用官方 `@1password/sdk`，当前依赖未引入；保留原始文件和边界，不以假接口或另造 CLI 冒充移植。

## Consequences

G07 增加一个实际来源支持的外部密码库读取路径，仍只有原加密文件和 Pi／原浏览器动作回执。重启后需要主人重新提供会话；链接引用不能自行解锁账号。已有 CLI 配置、账号缓存及本地登录资料不删除。

当前保护存储仍为 Windows；1Password、TOTP／完整 MFA 和其他 OS 存储未接入。本轮未运行测试、编译、检查、真实 CLI／账号／网站或驱动，不能据源码状态断言兼容或可用。
