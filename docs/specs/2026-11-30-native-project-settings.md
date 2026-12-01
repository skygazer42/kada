# G11 原生项目模型和 MCP 范围配置

状态：源码已接入，未测试、编译、检查、运行服务或 App。本批补两端项目配置，provider 凭据、连接生命周期和宿主全局设置继续原主人入口，完整 G01–G13 未完成。

## 真实源码参考

固定 OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e`（Apache-2.0），实际 `ModelSection.tsx` 的默认模型与当前 thread 分离、`PermissionsSection.tsx` 的明确权限选择、`McpServersPanel.tsx`／`ConnectionDetail.tsx` 的已配置连接与工具展示。固定完整原文件、原 LICENSE/NOTICE 和差异见 `third_party/OpenMausBot/NATIVE-PROJECT-SETTINGS-SOURCES.json`。

其 UI 与配置行为适配到现有 Compose／SwiftUI、原 ProviderSettings、McpTools 和 Pi 工具范围。不复制 React/store/runtime，也不复制自动测试／启用连接、OAuth、供应商凭据传输。原生客户端和安全草稿继续已保留固定 Codync 的 PortalClient/fork/Keychain/Keystore 模式。

## 授权和入口

原 device 记录增加独立可选 `sharedProjectSettings:string[]`。主人通过 `remote share-project-settings|unshare-project-settings 项目绝对路径 账户ID 设备ID` 或 authenticated `/v1/remote/(un)share-project-settings` 明确授予／撤回。旧助手设置、团队、聊天回复、文件和组织权限均不意味着此授权，也不自动登记或分享新资源。

两端“管理 → 项目配置”读取当前原配对的授权项目，再查看原默认模型和已启用 MCP 工具范围。此权限不能输入凭据、添加／测试／启停宿主连接、改动作审批，不能重配正在执行的会话、团队或工作。模型与工具各自一次保存，不宣称跨两个文件的原子事务。

## 实际接口

- `GET /remote/api/settings-projects`：`[{id:sha256(canonicalProject),project}]`。
- `GET /remote/api/settings-projects/:projectId/state`：`{projectId,model,mcp}`，model 含当前 version/override/selected、原目录名称／provider/modelId／价格是否已知／已有 checkStatus；mcp 含 version/tools 与已启用连接 id/revision/工具名、只读及原审批标记。
- `POST .../:projectId/model`：严格 `{requestId,version,model:{provider,modelId}|null}`。
- `POST .../:projectId/mcp-tools`：严格 `{requestId,version,tools:[{id,tool}]|null}`，最多 512 个不同原工具。
- `POST .../:projectId/receipts`：严格 `{kind,requestId,body:完整原输入}`，kind 为 model 或 mcp-tools，body 的 raw requestId 必须相同。

每次 state/save/receipt 都需要原有效配对、独立当前项目配置 grant 和原 canonical Workspace。目录提供原项目识别；state 不返回路径、endpoint、命令、环境变量、OAuth、指令、token 或任意工具 schema。成功仅返回 `{projectId,kind,requestId,version}`；receipt 为同样原身份和 `result:null|{version,recorded:true}`。

## 原设置和回执

模型操作复用 `provider-settings.json` 原 SerialQueue、cached successful check 和项目 override/default。null 表示清除 override、继承宿主；选择模型仍须当前原目录且已有宿主成功检查记录，本入口不调用 probe。版本含原项目 override、全局默认与 fallback，变化后旧请求不能覆盖新值。

MCP 操作复用原项目工具文件和队列，null 跟随宿主明确启用工具，[] 不分配，列表只选当前已启用且在宿主 allowedTools 内的准确名字。scope version 包含当前项目选择、enabled connection revisions、allowedTools 和 approvalTools；连接或审批变化会使旧提交冲突。没有新连接、网络发现或工具执行。

两类操作各自把业务保存和原 request fingerprint/result 同一次原子写入原设置文件。MCP 旧 flat project map 与 proposals envelope 保留，新的 operations 不会在普通项目修改时丢失。原请求重放先读原回执，再处理后来的目录／检查／连接变化；同编号改字段拒绝，不把“现在刚好同值”当成功。回执不包含配置正文，不新增 ledger／数据库。

配对写入命名空间为 `phone-project-` + SHA256(JSON.stringify([pairingId,canonicalProject,rawRequestId]))；客户端只发送原 raw ID，接收对应原 project/kind/request/version。重新配对不能采用旧请求。

## 原生编辑与恢复

编辑时固定原 version 和已读目录。模型只可选宿主已有 successful check 的项，保留显示不可用旧选择并提示原主人处理。MCP 明确区分继承、空选择和原工具列表，审批标记只读，原失效选择不会被后台刷新替换。

完整 actor/project/kind/body/version/request 命令先入现有 Keychain/Keystore，效果未知则读同一原 receipt 或明确相同内容续办。按完整字段保存稳定意图，A→B→A 回到未确认 A 不产生新 ID。匹配响应只释放自己的 pending/draft/cache；仅结束本机等待保留 last 命令与宿主记录。草稿冲突可明确放弃后读取当前，不自动 rebase。

管理器用自己的原客户端 fork；前台只读刷新，编辑期间保留目录快照；离页／电脑或 pairing 变化关闭自己的连接和任务。主页面重复轮询在管理时暂停，原语音目标保持原绑定。

## 未验证和剩余

后置断言仅保存源码，不执行。模型／MCP 权限撤回、CAS／未知结果／旧文件兼容、平台框架、密钥库容量、原生页面和真实恢复均待统一验收。本批无任何测试、编译、检查、审查、来源完整性、模型／provider／MCP／OAuth／账号／设备／浏览器／服务操作、工程生成、依赖安装、启动／重启或部署。

原生 provider 凭据和宿主连接完整生命周期、全局系统设置、完整 Ticket／跨项目团队工作流、其他 G01–G13 仍需继续。
