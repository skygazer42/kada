# 网页登录资料与受保护填充

G07 本批接入保存/替换/删除网页登录资料，以及本机 owner 在原待处理登录请求中发起填充。当前主程序和适配脚本编译通过，未跑功能或真实账号验收。现有 agent-browser 适配仍只操作用户先前选定的合成本地网页；没有安装驱动、启用 CuaDriver 或扩大到通用桌面/生产网站。

## 实际代码来源

| 来源 | 实际实现与本批用途 |
| --- | --- |
| [OpenMausBot 3aec2100 shared/logins.ts](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cdbafec0701100796335f0de1a5b8e/shared/logins.ts) | 提取原字段长度、loopback、host 和 loginPageCheck；保留 HTTPS/本机 HTTP 的基本拒绝规则，Kada 进一步绑定完整 origin 和浏览器配置 |
| 同提交 `server/bot-logins.ts`、`server/login-fill.ts`、`server/host/fill-login-turn.ts` | 核对秘密仅在填充前读取、不能在无法确认站点的通用桌面打密码、原浏览器/当前 turn 归属与不返回值的实际代码。没有复制其 Agent host、密码管理器插件和另一个浏览器引擎 |
| [agent-browser 0.38.1 · aff6125c](https://github.com/vercel-labs/agent-browser/tree/aff6125c023b810ea3f2e5deec5379e9a4270bdc) | 已安装 CLI 原 `auth save --password-stdin` 与 `auth login --no-navigate`。核对 `cli/src/main.rs` 的密码 stdin 读取、`native/auth.rs` 的加密记录，以及 `native/actions.rs` 的活跃 tab/session、scheme/host/effective port 校验。表单发现、输入和提交直接复用驱动，避免再写一套四万字节的填充状态机 |

两者 Apache-2.0。原始文件、固定提交、许可、署名和适配边界在 `third_party/OpenMausBot/LOGIN-SOURCES.json`、`third_party/agent-browser/SOURCES.json`。Rust 浏览器代码未重建或安装；这里只调用已有版本。

## 保存与读取边界

owner API GET/POST/DELETE `/v1/browser-logins?workspace=...`。只返回 name/origin/browserProfile/revision/updatedAt；没有读取密码或用户名值的 API。记录以本机现有项目范围隔离，保存须明确 origin、browserProfile（默认浏览器也需写 null）、username、password、expectedRevision、稳定 requestId。

Windows 存储复用原 `WindowsCredentialProtection`，为新资料使用单独 AAD 命名空间；应用凭据的旧默认 AAD 不变。磁盘只存 DPAPI 包装密钥和 AES-GCM 密文，版本/请求回执也在其中。损坏文件不作为空库覆盖；替换和删除要求当前版本。没有非 Windows 明文回退，其他平台的保护后端尚未接入。

CLI：

```text
logins list --workspace PROJECT
logins save METADATA.json --workspace PROJECT
logins save METADATA.json --password-stdin --workspace PROJECT
logins remove NAME REVISION --workspace PROJECT
```

METADATA.json 只包含公开配置：

```json
{
  "name": "local-test-account",
  "origin": "http://127.0.0.1:替换为测试服务端口",
  "browserProfile": null,
  "username": "synthetic-user",
  "expectedRevision": 0,
  "requestId": "save-local-test-1"
}
```

密码由新的无回显终端输入，或明确的私有标准输入提供，不放在配置文件或命令行参数。stdin 只移除一组行结束符，不修剪密码空格；含换行/NUL、超长或不能保持 UTF-8 字节语义的值明确拒绝。保存与旧请求重放不恢复后来被删除/替换的密码。

## 原任务填充

POST `/v1/tasks/:id/browser-sign-in/:questionId/fill`，正文为 `{name,revision,requestId}`。CLI `logins fill TASK QUESTION REQUEST.json`。只接受原本地项目、直接任务/聊天执行 Goal 的当前 `browserSignIn: login` 问题；远程任务、群组/同事工作、已退休问题、人类验证步骤或耗尽的原预算不复用此入口。

原 browserDriver、browserSession、browserProfile、项目及当前问题必须一致。用户仍控制浏览器或别的任务持有有效租约时拒绝，不抢控制。owner 请求可沿原归属重领已过期租约；驱动通过 `--no-navigate` 重新绑定实际页面和 origin，不能凭旧截图或模型填写的站点发送密码。当前适配明确限原配置的 `127.0.0.1` 测试 origin，scheme/host/port 均匹配，不把另一个本机端口当同一站点。

父进程通过已有 stdio MCP 的私有调用发送值；该调用不出现在模型工具列表。Kada 只经子进程 stdin 交给驱动，不把密码放进 argv 或适配器执行的页面脚本；实际输入由驱动完成。使用独立、内容绑定的临时原生加密 auth profile；正常结束或已处理的错误都会尝试删除该记录，并以固定、不携带密码的脚本清空原站点密码框。普通操作和截图若发现非空密码框或另一 origin 会拒绝；快照只返回实际观察到的 origin/保护状态，不返回页面内容或旧 refs。这样初始空白页仍能提供可信状态观察，随后打开固定原页并重新观察；保护状态本身无法读取时仍报错，不能当作观察成功。

原生 0.38.1 对看似命令参数的用户名不能安全处理时拒绝，不改写用户名；密码以 stdin 传送不受此限制。硬终止、断电和底层断线的清理尚未实测，可能留下驱动自身加密的临时记录，不能声称与正常结束一样清理完成。

## 回执与剩余范围

发送前在受保护存储写 unknown 回执；只有驱动返回并完成清理才记录 submitted。submitted 只表示提交，不表示已认证。未知结果不会自动重发，同一原请求不会因后来密码轮换而发送新值。`logins receipt REQUEST_ID` 或 GET `/v1/browser-logins/receipts/:requestId?workspace=...` 只读状态；原问题、预算和 Goal 不因填充自动确认、回交或重置。

用户须通过原 `browser-sign-in` 接管/回交入口确认实际登录；若遇到 MFA/CAPTCHA，继续用原用户接管，不读取额外邮箱、生成 TOTP 或绕过验证。资料保护绑定当前 Windows 用户；浏览器登录态仍按已选择的实际 session 共享，不声称仅凭项目记录就产生 OS 或浏览器 Cookie 隔离。

`test/browser-logins.test.ts` 准备了 stdin 不泄露到 argv/脚本、临时记录/输入清理、origin 拒绝、Windows 保护命名空间、轮换后的旧 unknown 请求不重发等场景，未运行。生产网站、成员/群组填充、第三方密码库和其他 OS 保护仍未接入，不能据此标记整个 G07 完成。
