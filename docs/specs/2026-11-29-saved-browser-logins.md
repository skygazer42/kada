# 网页登录资料与受保护填充

G07 本批接入保存/替换/删除网页登录资料，以及本机 owner 在原待处理登录请求中发起填充。早期主程序和适配脚本有编译记录；AO 追加源码全部未测试、未编译、未检查。普通配置仍沿用户先前选定的合成本地网页，AO 另增加明确配置的 HTTPS 入口及原成员/群组 owner 填充接线，没有启动真实浏览器、网站或账号，也没有安装驱动、启用 CuaDriver 或授权通用桌面。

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


## AO：显式 HTTPS 与原成员填充（源码未验证）

仍直接复用 OpenMaus `server/login-fill.ts`、`host/fill-login-turn.ts` 的原站点/浏览器/当前执行归属、私密输入和只返回状态原则，以及已安装 agent-browser 0.38.1 的 no-navigate 精确 scheme/host/port 原实现。没有移植额外主机、秘密数据库、浏览器引擎、自动邮件码或 TOTP。现有本地 loopback 配置不变；真实 HTTPS **仅增加源码配置能力，未启用或操作网站**。

adapter 的四个原参数（安装好的 CLI 路径、固定页面 URL、隔离 session、截图路径）后可明确加 `--login-origin https://所选主机[:端口]`。它必须等于固定 URL 的规范 origin；HTTPS 缺少这个参数拒绝，外部 HTTP 拒绝。固定页面可有真正登录路径。原 native allowed-domain 固定于该主机，open 只接受原固定 URL，真实 origin 仍在私有填充及每次观察时核对。driver 公布 scoped-https 模式，ComputerBridge 只有原 stdio 浏览器 driver 才认这个配置；通用 HTTP/云桌面工具不因此得到保存密码。

填充前先读取布尔 origin/保护状态，已有密码或 one-time-code 不暴露页面内容。OpenMaus 的 deep traversal 适配到已有固定脚本：同时覆盖开放 ShadowRoot 的密码/验证码保护状态和已填密码清理。脚本只携带公开 origin，不携带秘密值。密码仍经私有 MCP/stdin 给现成 auth；native auth 原样负责定位/输入/提交，用户名仍沿原 auth save 的原生参数入口。普通截图/填充不能读取未清理的保护字段。

新增明确 target：`{kind:"root",questionId}`、`{kind:"assistant",workId,questionId}`、`{kind:"room",turnId,questionId}`。源任务必须本地、活跃、未归档、非只读咨询；验证码请求不接受密码填充。独立成员固定原 AssistantPeers work、当前问题、持有 seat/browser 与原 Goal epoch/预算；群组固定原 turn/stage/target、当前角色修订、browser pin 与 turn budget。成员的原 workspace/project 才能读取匹配 name/origin/profile/revision 的保护记录，不能借父任务或另一成员的项目密码。

原 BrowserLoginBinding/回执增加可选 scope，独立成员保存 workId/conversationId，群组保存 turnId/stage/conversationId；旧 root 记录和 HMAC 内容不变。同 requestId 换成员或阶段不能命中原回执或发送另一个秘密。owner 的 target receipt 可在问题完成后只读找到原状态，不要求重新激活旧阶段。

准备时和真正进入原 ComputerBridge 队列发送私有输入前，都重新读取原任务/成员/阶段和预算，再比较原 project/binding/owner/driver。回调不持有 runtime 变更队列，避免主人接管在等待同一 driver 时形成相互等待；浏览器动作也不长期占用 runtime 队列。关闭会取消并等待原受保护填充；未知结果仍先落盘，不能按新问题/新钥匙自动重发。实际调用有原剩余时限和关闭信号，停用/结束后的新输入拒绝。

owner API：GET `/v1/tasks/:id/browser-logins` 列出这个原任务当前 root/member/room 登录待办及匹配公开资料；POST 同路径 `/fill` 正文 `{target,login:{name,revision,requestId}}`；POST `/receipt` 正文 `{target,requestId}`。没有给模型、普通配对用户或成员增加密码读取/填充工具。原 root `/browser-sign-in/:questionId/fill` 继续作为兼容入口，统一使用新原身份门禁。

CLI：`logins targets TASK`、`logins target-fill TASK TARGET.json REQUEST.json`、`logins target-receipt TASK TARGET.json REQUEST_ID`。target 只有原身份选择，REQUEST.json 只有公开 name/revision/requestId。密码保存仍使用原保护输入。填充 submitted 仍不代表认证成功，也不回答登录请求；owner 用原 root/member/room takeover/continue/decline 处理实际浏览器结果。

真实浏览器/站点/DPAPI/ShadowRoot/中断清理、成员及跨项目、群组换阶段、并发、关闭、原问题回交均未运行验证。仅追加后置验收源码；所有测试、编译、语法/类型/扫描/审查/来源完整性检查、浏览器/模型/账号/服务/设备和重启/部署都未执行。正常工作台登录管理界面继续接入；外部密码库、其他系统保护、自动 MFA 和完整 G07 仍保留。
