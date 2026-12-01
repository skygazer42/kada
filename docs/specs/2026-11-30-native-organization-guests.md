# G11 原生组织访客范围与邀请管理

状态：AZ 源码已写入，全部未测试、编译或检查；没有更新运行宿主、App 或真实平台配置。

## 实现参考

固定 Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be`（Apache-2.0）的 `SpaceMembersSettings.tsx`、`InviteDialog.tsx`、`space-members.ts` 和 `organization-members.ts` 提供真实 guest/精确 Space 受理、邀请/取消/移除和原成员资格边界，原文件完整保留在 `third_party/Rakazo/organization-guest-source/`。原许可与出处在 `ORGANIZATION-GUEST-SOURCES.json`，本批新增原生适配说明在 `NATIVE-GUEST-SOURCES.json`。

本机已移植的 Codync `9dae3e2bec9b91a4a42f85a943eb3983f95d0503`（Apache-2.0）继续提供原 Compose/SwiftUI、PortalClient fork 与 Keystore/Keychain journal，来源见原 `third_party/Codync/MOBILE-SOURCES.json`。本批只是把同一原 Organizations guest 合同接入现有原生组织页，不复制 React/Auth/Prisma 或第二任务、权限、数据库、运行时。

## 正常原生流程

Android 和 iOS 现有“管理 → 组织与项目”沿原 paired 目录和组织 view。owner/admin 才看得到“邀请限定范围访客”；访客与 ordinary member 分开显示，普通角色提升、部门成员与项目成员候选排除 guest，规则 allow 也不能选 guest。服务端仍持有最终 full-member/deny/maximum 判断，不凭隐藏按钮授权。

邀请表单固定进入时的原组织 revision、资源/project 目录及公开 pairedAccounts 候选。选择准确已有配对账户、1–64 项原资源、每项 role/flags、邀请到期和访问到期。邀请七天内到期，访问更晚且九十天内；Android 使用明确带时区 ISO 时间，iOS 日期控件按设备时区显示并保存原绝对毫秒。没有默认全部资源/管理权限；资源选中初始为 viewer 且旗标关闭，participant 与旗标仅限原 allowedFlags/maximum。

项目筛选只显示现有原项目下的资源，不是项目 wildcard 或未来资源授权。两端摘要列出全部已选含筛选外资源。每条提交保留原项目边界，不能换 project 或 workspace。后端没有 pairedAccounts 字段的旧宿主仍可输入准确已有账户 ID，由原 pairedAccount 检查拒绝未知账户；不伪造账号目录、发邀请邮件或创建/配对账户。

待接受 guest 邀请展示原组织、准确原资源与权限、邀请到期及访问到期；确认说明明确只接受这些资源，不获得组织、部门、项目管理或本机路径。接受继续原 invitationId/requestId API，不能改 scope；服务端原邀请保存的范围和期限不可由手机响应改写。

管理者可查看当前及已过期 guest 的原 scope/期限，按原 accountId/joinId 撤销。待接受 guest 可按原 invitationId 撤回。以 guest 身份打开组织时仅显示服务端最小自有资料、到期时间和有效资源，不显示管理表单或内部目录。

## 原命令与回执

原 OrganizationCommand 增 invite-guest/revoke-guest 两个白名单动作，严格字段、账户、资源类型/UUID、重复资源、项目 ID、权限类型和 role/flag 合同；所有动作仍只到原 changes/accept 静态 URL。外观、预算、任意 HTTP、工具名和角色提升不进入 guest command。

原 command 创建先按规范化完整字段（含原 org revision、期限、scope）从原 DeviceStore 请求编号缓存获取相同未解决 ID。提交仍先重新核对电脑/账户/设备/pairing，再把完整命令加密保存于原 journal 后发出。原 synchronous busy admission、受理队列和当前目标固定继续有效，原语音/主会话不改。

未知响应保留原命令，允许读原 operation 或按相同 body/ID 明确续办；没有自动新请求、scope 迁移或重发。HTTP 明确拒绝先读原记录，无记录才按未受理结束当前等待。成功只释放该 raw requestId 的原缓存；结束本机等待不释放未解决缓存，不取消原宿主效果。损坏安全日志仍停止新写入。

invite-guest 的确认除了原组织下一修订，还核对返回原 invitation 的 guest kind、准确 account、邀请/访问到期及同一 resource/project/access（服务端补 firstVersion 不算改选）。revoke-guest 核对原 account/joinId/revoked。仅看“现在有个 guest”或“当前已移除”不能结算旧请求。

## 入口和限制

本批修改两端 organization module/core 和独立 helper，现有原生组织入口自动展示增量。原 Organizations.view 已为主人及当前 owner/admin 追加公开 pairedAccounts：读取同一原设备记录，返回去重排序的公开 accountId。普通成员和 guest 不返回该目录；损坏原文件明确拒绝，不调用 RemoteDevices 锁、不新增账户或路由，也不暴露设备 key、token 或路径。

本批不增加外部邮件/注册/IdP、自动续期、guest 提升、跨主机迁移、任意文本字段权限、组织资源登记或上限修改。原完整 G01–G13 及统一验收继续。

两端 DeferredTests/OrganizationGuestContract 仅保留原命令/配对 token 排除、精确邀请资源回执、错代次与重复资源拒绝的后置源码，未执行。测试、编译、语法/类型/扫描/审查/完整性/其他检查、Gradle/Xcode/工程生成、App/浏览器/设备/账号/模型/平台/服务、安装、启动/重启或部署全部未运行，不能声称可用或验收通过。
