# G05 限定资源的外部访客邀请

状态：AY 源码已写入，全部未测试、编译或检查；运行宿主、App 与真实账号未更改。完整 G01–G13 目标继续保留。

## 固定真实执行代码参考

Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be`（Apache-2.0），原文件和许可留存，详见 `third_party/Rakazo/ORGANIZATION-GUEST-SOURCES.json`。

| 能力 | 原代码执行位置 | 本机适配 |
| --- | --- | --- |
| 区分 full member 与 guest | `packages/db/src/spaces/organization-members.ts` 的 memberRole、组织列表/角色变更；`billing/billing.ts` GUEST_ROLE | 原 Organizations 成员记录增加明确 guest，经理/owner/部门/项目成员边界均使用 full member 判断 |
| 外部人仅加入被邀请 Space | `spaces/space-members.ts` 的 acceptSpaceInvite、findInvite、createSpaceInvite | 同一原邀请记录保存明确资源/project 绑定及期限，原 account/invitation/joinId 受理；不自动取得默认或整个组织范围 |
| 消除默认 Space 继承 | acceptSpaceInvite 创建 guest 后删除别的 default-space-member 行 | guest 不走组织/部门 allow 分支，只取原邀请列出的资源；不是把全员广域规则也套给外部人 |
| 不能通过普通成员添加或升权 | addSpaceMember 中的 full-member 检查、requireSpaceOwner、原组织角色管理 | guest 不能加入部门、普通项目成员/owner、组织 admin，不能管理规则或再邀请人 |
| 原范围的邀请/取消/移除界面 | `SpaceMembersSettings.tsx`、`InviteDialog.tsx` | 现有 owner/paired 组织页增加访客范围/期限/撤销表单，保留原修订/请求和未知结果入口 |

原 Prisma/Better Auth/email/link-token 和执行基础设施没有复制。native 只接受已经配对的现有账户，使用当前原身份、单一本机 organizations.json、原 SerialQueue/operation 和资源权限；资源级别 allow/expiry/maxima 是满足 Kada 协议的必要适配，不声称上游已有一模一样的 JSON schema。没有执行来源 blob/hash/完整性检查。

## 成员与邀请合同

原 owner/admin/member 和原动作格式保留。可选的新 guest 成员在同一 members 数组中保存原 accountId、role=guest、active、joinId 和 `guest:{invitationId,expiresAt,resources}`，不是另一套用户或授权数据库。guest 不计入完整组织成员数，另显示 guestCount。

邀请通过既有 changes 路由，使用当前组织 revision 和稳定原 requestId：

```json
{
  "action":"invite-guest",
  "revision":4,
  "requestId":"original-guest-invite",
  "accountId":"existing_paired_account",
  "expiresAt":1796500000000,
  "accessExpiresAt":1799000000000,
  "resources":[
    {"scope":"shared-threads","resourceId":"11111111-1111-4111-8111-111111111111","projectId":"22222222-2222-4222-8222-222222222222","access":{"role":"viewer","files":true}}
  ]
}
```

数字和标识均为示意，实际必须选择未来明确时间。邀请在七天内到期；访问结束时间晚于邀请到期，且最多九十天。每个邀请明确 1–64 个现有已登记资源，禁止重复；projectId 必须与资源现存项目边界完全一致，不能自报其他项目或用项目通配符开放未来新增资源。

host 或当前组织 owner/admin 可邀请。新建/接受时读取同一本机已有 remote/devices.json 的账户身份，确认确实已有当前配对；不暴露 token、不注册账号、不寄邮件、不自动配对或开通外部身份。未配对账户明确拒绝。

同账户新邀请替换该账户旧待接受邀请。已有当前有效成员不能被 guest 邀请覆盖；有效 guest 如需修改范围必须撤销原代次后重新邀请，过期 guest 可收新明确邀请。guest 不能通过 set-member-role 升级，若需完整成员必须先撤销旧 guest，再走明确普通邀请和接受。

接受沿原 `accept {invitationId,requestId}`，必须由原受邀账户本身执行，邀请仍未取消、未到期且原邀请管理者仍有管理权。接受时再次检查当前资源、原 project、权限上限及页面 source version；shared-pages 记录当前最低可读版本，不能借邀请读更老历史。原邀请与 guest 加入同次原串行写入，原 joinId 用于之后撤销/防止旧邀请恢复。

## 有效资源权限

guest 只从原 `guest.resources` 选择当前原 scope/resourceId/projectId，资源/组织或项目被归档时立即失效。选中访问与当前 host maximum 相交，未邀请的额外旗标不会因 maximum 增加而自动出现。

整个组织的 allow、任何部门 allow、普通账户 allow 都不增加 guest 的范围。guest 不加入部门，也不取得 projectMember/projectOwner。guestScope 对某个原项目资源的明确访问是资源例外，不是整个项目管理或目录资格。资源换到不同项目后原 guest scope 不再匹配，必须新明确邀请。

当前组织级 deny 或该账户 deny 仍可关闭对应受邀资源。guestScope 是访问上限与唯一来源，普通 save-grant 禁止为 guest 新增 allow；拒绝与撤销不能被全员允许覆盖。所有实际任务控制、文件、队列、编辑、新助手输入和逐次审批继续现有原会话/设备权限和 budget，不因 guest 身份产生额外动作。

访客的组织 view 仅返回本人最小成员资料、访问到期、可访问资源；没有其他成员、部门、邀请、原 workspace/projectRoot、项目成员/owner 或 grant 目录。列表标明 guest，资源 label/id/明确 projectId 是已邀请资料，不能据此浏览任意本地路径。

## 撤销、到期与原记录

既有 changes 增 `revoke-guest {accountId,joinId,revision,requestId}`，只撤销该准确原成员代次；不同/新代次拒绝。它设 active=false、撤销该账户待接受邀请和账户专属规则，不删除原组织、资源、invitation、operation 或任务/凭据/会话历史。

到期在原 effectiveAccess/activeMember 入口即时判断，不需要新调度器、清理工作或启动服务。过期记录保留给主人撤销或新邀请；新访客接受生成新 joinId。旧邀请、旧接受 request 的再次调用不能恢复被撤销/过期/重建的成员代次；原 operation 接口仍能读取自己的历史受理结果，历史结果不等于恢复未来权限。

原 RemoteDevices.withBindings 本就每次读取当前组织策略，org 管辖资源的旧直接分享不能绕过；访客撤销或到期后此处只给 null access。任务已受理的历史和外部工具副作用不被伪称自动回滚或取消。

## 页面与 API 接线

原本机组织页和远程组织页新增“访客与限定资源”。管理者选择准确已有账户、明确邀请/访问到期、原资源与各自 access；项目下拉只筛选显示，不隐式选整个项目，界面摘要列出含筛选外的全部已选资源。未选择不提交。没有默认全权限或自动账户/头像/电子邮件。

待接受邀请展示原资源、权限和访问结束时间，支持原 request/CAS 撤回。接受页面明确这是限定 guest，不是组织成员管理权。主人可查看有效/已过期 guest 的原范围并按原 joinId 撤销。未知响应继续原 pending/operation/same-body 机制，不创建新访客编号重试。

无需增加 backend URL：现有 owner `/organization-manager/organizations/:id/changes`、`GET .../:id`、operation，以及 paired `/remote/api/organizations/:id/changes`、`accept`、organization-invitations/view 已通到同一 Organizations。CLI 的原 change JSON 也可使用这两种新 action。

AZ 的原生账户候选接线由同一 Organizations.view 为本机主人及当前组织 owner/admin 增加 `pairedAccounts: string[]`，只包含去重排序的当前公开 accountId；普通成员和 guest 没有该字段。读取沿原 devicesPath，不在 Organizations 锁内调用 RemoteDevices 或建立第二名册。缺文件表示当前没有候选，返回空数组；非数组、账户/设备 ID 或 tokenHash 原身份形状损坏时明确报错，不能忽略坏行后冒充完整账户目录。邀请/接受的原 pairedAccount 也共用这个读时校验，仍不复制或返回任何 token、key、deviceId 或路径。

## 兼容边界和后置验收

旧存储和请求没有 guest 字段仍照原解析；旧 ordinary actions 的 fingerprint 不变。owner 永不可改/删。新 guest 对原生手机旧角色表可能显示 raw guest，manageable=false 会避免出现普通管理员提升控件；原生手机专门的访客范围/到期/撤销界面仍需后续接线，不假称完整 native UI 已移植。

仅保存 `test/organization-guests.test.ts` 原 paired account、精确范围/广域不继承、保护目录/管理升权拒绝、原代次撤销/旧接受不恢复和原回执场景源码，未执行。没有测试、编译、语法/类型/扫描/审查/完整性/其他检查，没有操作模型/浏览器/设备/真实账户/平台/服务、安装、启动/重启或部署，不能声称功能可用或 G05 完成。
