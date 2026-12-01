# G02 E2B 云桌面适配（代码移植，未验证）

本批按用户要求只读取源码、下载公开源码并修改实现。没有运行测试、构建、类型/语法/lint/扫描/审查/验证脚本，没有安装依赖，没有启动应用、浏览器、驱动、真实模型、E2B 服务或账号操作。

## 实际来源与许可

- E2B SDK：`e2b-dev/E2B@409068c865cdbc38c968088f6a274d1421b712c2`。获取时 GitHub API 报告 15,092 stars。仓库根许可证是 Apache-2.0，实际移植的 `packages/desktop-js` 与 `packages/js-sdk` 各自明确为 MIT，保留两份包许可证与根许可证。
- 桌面模板项目：`e2b-dev/desktop@91f23acaab7312e847596acc44e6f7763f56917f`。获取时 1,579 stars；其 README 明确 SDK 已迁入 E2B monorepo。本批不复制或运行模板构建代码。
- Connect framing：`connectrpc/connect-es@b1df1ff6ba45f1d18be7e65ba35376920f265eb7`，Apache-2.0。保留原始 `envelope.ts`、`end-stream.ts`、`transport.ts` 和 LICENSE；只移植 JSON envelope 与结束帧约束，不增加 RPC 库依赖。

完整原始文件和固定提交记录见 `third_party/E2BDesktop/`。没有计算源码哈希或执行源码完整性检查。

## 对父主线的接口

`src/ports/e2b-provider.ts` 导出：

```ts
e2bProviderSchema // { id, name, provider:'e2b', tokenEnv, api, domain, template }
e2bId // 原始 DNS label sandbox ID，不添加或替换 Boat bx_ 前缀
e2bMachineSchema // { id, state:'running'|'paused', name, templateId, metadata, createdAt? }
e2bReady(state:string): boolean
class E2BError extends BoatError { processId?:number }
class E2BProvider {
  constructor(config:E2BProviderConfig, send?:typeof fetch)
  readonly config:E2BProviderConfig
  readonly credentialHash:string
  credentialCurrent():boolean
  account(signal?:AbortSignal):Promise<null>
  get(id:string, signal?:AbortSignal):Promise<E2BMachine|null>
  list(signal?:AbortSignal):Promise<E2BMachine[]>
  create(ttlSeconds:number, idempotencyKey:string, signal?:AbortSignal, expectedName?:string):Promise<E2BMachine>
  rename(id:string, name:string, signal?:AbortSignal):Promise<void>
  resume(id:string, signal?:AbortSignal):Promise<void>
  stop(id:string, signal?:AbortSignal):Promise<void>
  remove(id:string, signal?:AbortSignal):Promise<void>
  runCommand(id:string, command:string, signal?:AbortSignal, background?:boolean):Promise<E2BCommandResult>
  readCommand(id:string, pid:number, signal?:AbortSignal, waitSeconds?:number):Promise<E2BCommandResult>
  readFile(id:string, path:string, signal?:AbortSignal, maxBytes?:number):Promise<Buffer>
  prepareDesktop(id:string, actionId:string, signal?:AbortSignal):Promise<E2BCommandResult>
  request(path:string, init?:RequestInit, signal?:AbortSignal, maxBytes?:number):Promise<unknown>
  transfer(link:string, init:RequestInit, signal:AbortSignal):Promise<Response>
  viewer(id:string, actionId:string, signal:AbortSignal):Promise<{socket:URL; password:string; origin:string}>
}
```

`create` 的第四参数必须是原业务回执已保存的 `expectedName`；在 native create 请求中一次发送 `metadata.kada_name`。返回原始 sandbox ID 后，父主线必须先持久化 ID，再单独记录并调用 `prepareDesktop(id, actionId, signal)`。`prepareDesktop` 的 actionId 必须来自原始持久化操作的 SHA-256，不应临时生成、在不确定结果后更换或自动重试。该阶段失败不得丢失或自动删除刚创建的 sandbox。

`rename` 没有伪造请求：仅 GET 观察已经存在的 `metadata.kada_name` 与期望值相等；无标记的外部 sandbox 不可走原 Boat 的“adopt 后 rename”流程。`name` 是 Kada 创建 metadata，不是 E2B 的 template alias，也不是账户所有权证明。

原云电脑后端已写入共用 provider 配置与机器 schema、client factory、readiness/pause、创建和桌面初始化阶段、命令/文件/phone-chunks 原回执以及私有 `viewer` 分支，仍使用原 `cloud-computers.json`。owner HTML、共享桌面/管理入口、native ID 两端由父主线接线；这里不声称整合已验证。

## 真正使用的 E2B 协议

| 行为 | 固定源码中的原生接口 |
| --- | --- |
| 创建 | `POST /v2/sandboxes`，`X-API-Key`，`Idempotency-Key`，`templateID/timeout/metadata/envVars/autoPause/autoResume` |
| 查询 | `GET /sandboxes/{sandboxID}` |
| 账户可见列表 | `GET /v2/sandboxes?limit=100&nextToken=...`，`x-next-token` 分页，沿 SDK 默认页大小 |
| 启动/恢复 | `POST /v2/sandboxes/{sandboxID}/connect`，`timeout:300`，不自动 reboot |
| 停止 | `POST /sandboxes/{sandboxID}/pause`，`requireHealthyGuest:true` |
| 删除 | `DELETE /sandboxes/{sandboxID}` |
| 命令 | envd `POST /process.Process/Start` / `/process.Process/Connect`，Connect JSON 五字节 envelope，`process.cmd/args/envs/stdin` 与原始 PID |
| 下载 | envd `GET /files?path=...&username=user` |
| 上传 | envd ≥ 0.5.7 的 `POST /files`，`application/octet-stream`、流式 body |
| 截图/输入 | 复用现有工具的 scrot/xdotool/xclip shell 命令，`request` 翻译成真实 envd 调用；E2B 桌面原 SDK 使用相同 scrot/xdotool/xfce 工具 |
| 桌面初始化 | 原桌面 SDK `_start/startXfce4` 的 Xvfb + startxfce4 + 进程就绪条件，适配为原始 actionId 的 remote once claim |
| VNC | 原桌面 SDK `VNCServer` 的 x11vnc 5900 与 `/opt/noVNC/utils/novnc_proxy` 6080，实际 `https://6080-{sandboxID}.{domain}/vnc.html` 对应 `wss://6080-{sandboxID}.{domain}/websockify` |

`request` 的 `/sandboxes/.../commands/files/...` 是复用现有 Kada 工具的内部翻译入口，不是声明 E2B 提供 Boat API。`transfer` 使用短期、单次、仅宿主内存可解的 `kada-e2b-file:` 句柄；没有捏造远端 signed URL。真实文件请求仅发往原 sandbox envd，上传把内部 PUT 意图翻译成 E2B 的原生 POST。账号密钥不进入 sandbox 请求、命令、结果、文件、VNC 或 URL；只发送原 sandbox scoped `X-Access-Token`。父主线现有路径/凭据隔离、2 GiB、哈希与发布回执继续负责文件边界。

## 账户、恢复与未知结果

公开 SDK/schema 没有稳定账户 `/me` 证明；`clientID` 在原 schema 中明确是已弃用的 client identifier，不能当成 account ID。`account()` 返回 null，不能从 API key 哈希、domain、clientID、template alias 或 metadata 编造账户身份。列表和 GET 仅证明当前凭据能访问这些原始 sandbox；替换凭据或跨账号恢复必须由父主线显式选择原始 ID 并保留“账户身份未证明”的事实。

create、resume、命令 Start、upload 和 VNC startup 都没有自动重试。断线后的 Start 错误保留已经观察到的原始 PID（若已返回）。只读 Connect 在等待期限到达且已收到该原始 PID 的 start event 时返回仍未观察到结束的 running 状态，不能当成完成；404 只标记原进程已无法读取。正常完成要求命令 end event 和 Connect end-stream envelope；截断流保留 unknown。

原生 pause 保存内存/文件，删除是单独的显式动作。创建时采用 E2B 原生 on-timeout pause，关闭按流量自动 resume。scope 内不引入 Agent、循环、调度器、数据库或平台登录。

VNC 密码使用标准八字符密码，仅留在同一 sandbox 的私有文件和宿主 viewer 目标。已有 x11vnc 无 Kada 标记时拒绝接管；同一个原始 managed stream 可复用。父主线必须继续用已有同源代理、签名、排他 holder、release-before-Agent 和原始资源版本约束，不能把 provider endpoint/password 送入模型或浏览器客户端。

## 尚未确认的事实

所有实现和新增延后测试均未执行；没有真实 sandbox、付费/配额、template 可用性、envd 版本、网络、文件传输或 VNC 浏览器验收。当前适配明确要求返回 scoped envd token、`envd ≥ 0.3.0`，流式上传需 `envd ≥ 0.5.7`，sandbox domain 必须与显式配置一致；没有自动降级到公开无认证 envd 或改域名。

viewer 流使用模板原生的单一 5900/6080；不自动抢占其他人的流，不安装或替换组件。VNC 服务器可能继续在 sandbox 内运行，暂停/删除以及原本地 lease 控制仍是显式动作。

本次后端接线在原操作中保留 `desktop-sent` / `desktop-ready` 阶段及已返回的 `desktopProcessId`。E2B create 在发送前先保存 `sent`；返回 ID 后先保存，再 GET 确认原始 metadata，随后保存桌面启动意图。桌面启动中断只读取同一 PID；未收到 PID 或原结果已丢失时保持未知，不盲重发。原 inventory/metadata/原 ID 的显式恢复只认领已存在的目标，不伪造桌面启动或账号证明。

后端改动文件为 `src/ports/cloud-provider.ts`、`src/config.ts`、`src/cloud-computers.ts`、原 `boat-desktop-work/files/processes/commands` 与 `boat-viewer` ports。Boat 原配置输出、原 ID/凭据绑定、运行时 key、创建幂等协议、业务/phone/viewer/nativeRecovery 记录继续保留；没有迁移已有记录或新增数据库。最新范围明确禁止新增测试，本次接线没有修改旧测试或新增测试。
