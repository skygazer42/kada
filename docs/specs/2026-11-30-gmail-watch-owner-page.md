# G06 Gmail 原生 watch 主人管理页

状态：源码已写入，未测试、编译、检查或打开页面。父级继续将原 runtime、配置、server/CLI/工作台接线；源码不代表真实 Google 配置或邮箱监听已生效。

## 真实代码实现参考

固定 Gogcli `c235e12a7103b25c2bf0c01e21d5246f0e66655b`，MIT，原 LICENSE 保留。实际 `internal/cmd/gmail_watch_cmds.go` 的 Start/Status/Renew/Stop 参数和确认边界，`gmail_watch_state.go` 账户状态、`internal/gmailwatch/state.go` / `transitions.go` 的原精确 history/到期/更新状态字段，是本页管理行为的参考。完整原文件沿 `third_party/Gogcli/gmail-watch-source/`，映射见 `GMAIL-WATCH-UI-SOURCES.json`。

Gogcli 是真实命令实现，没有本页这样的浏览器前端。本批只把原操作和状态字段适配到 Kada 已有 DOM/主题/owner 票据，继续调用同一原 GmailWatches、LocalRoutines、Assistants；不复制 Go OAuth store、服务器、消息循环或创建新数据库。

## 正常用户流程

原工作台打开本机票据页面，项目固定 canonical Workspace。页面只展示配置过的邮箱 profile、真实账号、Pub/Sub topic/subscription、callback、标签、renewalMinutes 和公开推送服务账号。不接收 OAuth token、私钥或 token 环境变量值；也不假装已经创建 Google Cloud 项目、主题、订阅或服务账户。

先选择本项目已经安排的 `webhook / gmail-watch` 原生规则。页面也可创建 notify/task 原生 event 规则，固定 equals.profileId；任务需要明确每次费用/时长与可选的当前项目助手版本，通知不使用助手或任务预算。这里只创建本机规则，不登记远端 watch、不执行任务或批准动作。

登记时展示所选原邮箱和云资源，必须明确确认 Gmail 邮箱级 watch 的独占影响。Gmail 每个账号只有一个 watch，登记/续期可能影响别的应用，而且没有独立查询接口证明旧 watch 归属。本页不会靠“同名来源”自动接管。

## 当前原状态和控制

本项目列表展示 watch 名称、原修订、真实 provider/业务状态、精确十进制游标、确认的 expiration、固定 rule ID/revision、原接收/过滤计数及未知/来源变化/过期游标原因。

- 暂停/恢复只改变原本机 delivery gate，不调用 Gmail stop。
- 续期必须另行明确同原账号的邮箱级授权，保持原游标。
- 停止须明确确认调用 Gmail users.stop，会影响此账号的整个 watch，不能写成“只取消一个本项目订阅”。

原配置或原 rule 变化、pending mutation、过期游标按后端权威拒绝，不静默换新账号、rule revision 或历史基准。`resync-required` 明确说明遗漏事件尚未处理，页面没有“清空游标即可恢复”的伪成功动作。

## 项目和原请求

`createGmailWatchAccess(runtime,origin,readBody)` 复用原 createLocalBrowserSessions。Host/Origin、owner token、相同原 workspace 在每次读取/写入重新确认；浏览器不能通过 body 指定另一 workspace。CSP 只有原 nonce/self，DOM 值只用 textContent，不给外部页面、脚本或图片载荷权限。

`/gmail-watches/state` 合并原 registry `{profiles,watches,problem}`、当前同项目 Gmail 规则与最小助手目录；不返回凭据。原写路由为 `/watches`、`/watches/:id/enabled|renew|stop`，回执读取 `/operations/:requestId`。完整 owner CLI/daemon 接线由父级承担。

浏览器在效果前将原公开 body、稳定 requestId、kind/path/project 写入当前 sessionStorage。完整字段指纹作为未决编号缓存键，A→B→A 回到原字段时仍沿 A 原编号；收到迟到响应也只能结算相同 pending。损坏或并发改变的原记录停止新写入，表单输入保留。

未知结果始终保留原输入和编号，提供读原回执或明确同内容续办。原 initial save 的未知 watch 不会因此重新 POST Google，registry 只返回旧原未知事实。仅结束本机等待保留 last 原命令和编号缓存，并刷新原记录供主人决定明确续期/停止；不声称取消或撤销远端效果。

## 本机规则的原创建回执

规则 ID 从原 workspace 与 raw UUID 派生，不根据后来列表内容编造随机目标。`/rules/receipt` 携带完整原 body，通过原 LocalRoutines.createReceipt 读取同一 Pi 文档的原创建字段指纹和初始结果；原请求不同字段则 409，当前规则后来变更或取消仍返回原初始回执。

本入口调用 LocalRoutines.create 的可选第四参数保留原创建回执，与原 rule 同一事务保存，其他原调用默认不变。原记录缺回执时不从当前规则补造成功，不另建 ledger。原 Gmail watch 操作仍使用其原不可变 operation 结果。

## 后置场景和剩余范围

只保存 `test/gmail-watch-access.test.ts`：owner session/project、无凭据元数据、只创建本机 event rule、notify 不带预算、未知字段/错项目拒绝、准确原创建回执在后来修订仍可读取、原字段冲突拒绝。未运行、未启动测试服务器或平台。

没有配置 Google/OAuth、读取真实账号、启动 callback、认证 JWKS、执行真实 watch/history/Pi/浏览器、多端恢复或部署。测试、编译、类型/语法/扫描/自动审查/来源完整性/验证脚本、依赖安装、服务启动/重启全部未执行。真实平台和完整 G01–G13 统一验收继续保留。
