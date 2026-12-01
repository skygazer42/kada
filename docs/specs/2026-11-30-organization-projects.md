# G05 本机项目归属、成员与资源边界

状态：AQ 源码已写入；全部未测试、未编译、未检查，运行服务未更新。

## 固定实现来源

Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be`，Apache-2.0：

| 原实现 | Kada 适配 |
| --- | --- |
| `packages/db/src/spaces/spaces.ts` 的 createOwnSpace/createSpaceForMember | 明确本机 workspace、项目 owner 和初始成员，固定项目身份；不复制 DB/Auth/默认 bot/调度器 |
| `space-members.ts` 的 addSpaceMember/remove/leave/handOwnership/departSpace | 当前组织及项目成员、唯一 owner、离开/移除边界，按创建时间与 ID 确定承接人，原变更锁和受理身份适配到现有 JSON/请求回执 |
| `packages/contracts/src/spaces/space.ts` | 原项目/成员/owner 界面语义映射现有配对账户和规范本机工作区 |
| `SpaceMembersSettings.tsx`、`SpaceSettingsPanel.tsx` | 当前项目固定的表单、成员添加/移除/退出、原变更结束后重读其项目，在现有组织页面和主题接线 |

完整原文与原 LICENSE/NOTICE 见 `third_party/Rakazo/ORGANIZATION-SOURCES.json`；新增来源未执行 blob/摘要或完整性校验。参考实现的组织 owner 本身不可移除或改角色；本批保持这个合同，只提供独立的项目 owner 身份。显式交接是按原 handOwnership 原子归属规则所作的 Kada 协议适配，不声称 donor 有同名 transfer API。

## 项目与原状态

原 `organizations.json` 的组织行增加有界 `projects`，旧行缺省空数组；不建数据库或第二执行内核。每个项目冻结 UUID、当前修订、规范 workspace、原 memoryProject 根、名字、owner account/成员代次、归档状态、成员和创建时间。同一 workspace 在本机的所有组织/归档记录中仅有一份归属，普通编辑不能把它换成另一目录或组织。

只有本机 owner 登记已经存在的工作区，明确选择一个当前组织成员作为项目 owner；登记只增加归属，不分享文件夹、不自动收纳现有任务/页面、不改变原模型或凭据。之后仍由本机 owner 在原资源登记里明确选择 projectId。原会话/团队/工作项/页面必须报告同一原 workspace/memoryProject；全局便携模板由本机明确选择归属。projectId 只接受同组织的真实项目，原资源已有项目边界不能通过编辑省略、清空或换成另一项目。

项目成员保存独立 joinId 及其原组织成员 joinId。移除后再加入产生新的成员代次；旧移除/交接按钮、旧组织成员代次或旧请求回执不能操作后来加入的人。原 requestId 只重读原结果，不恢复旧资格。项目 owner 必须是项目内当前有效成员且 ownerJoinId 匹配。

## 管理与交接

项目 owner（或本机 host）可改显示名称、归档/恢复项目、添加已有组织成员、移除非 owner 成员及向另一当前项目成员显式交接。普通成员可用本人的 joinId 退出项目。owner 不能直接被移除或退出，先明确交接。项目所有权变化只改变项目管理归属：原 owner 保留成员身份，其独立的组织 owner/admin 权限不被篡改；原 Pi 任务/角色、模型账户、预算、历史、浏览器、资料与凭据不搬运或自动重新授权。

移除组织成员时，在同一原原子 JSON 写入里撤回其所有项目成员资格；其拥有的项目按来源实现的创建时间/成员 ID 顺序选择仍有效的最早项目成员承接，没有其他成员则由当前有资格的组织移除者承接，本机 host 操作用组织 owner 作为 fallback。返回的原操作回执列出 projectChanges、当前项目修订与承接 owner。没有任务重放、账号复制或自动启动来源成员的旧计划；原已受理工作不因管理归属被破坏性回滚。

## 实际资源受理

绑定项目的资源必须先通过当前项目成员代次与未归档条件，才继续按原账户 > 部门 > 组织规则及同层 deny 计算，再受本机 maximum 收窄。项目 owner 不自动获得 task/files/control/action 的数据许可，但可在其项目已登记资源的本机上限内管理规则。仅由本机 owner 登记真实资源或改变委派上限，远程项目 owner/组织管理员不能猜 UUID 接入本机私有资源。

项目成员移除/退出、组织成员移除、项目归档即使仍有更广组织规则或旧原始设备分享，也不给后续访问。移出项目同时清掉该项目资源的账户专属规则；组织、部门共享规则仍是原规则，只有重新明确加入后才可能重新生效。项目归档保留原资源归属 fence，不降回旧分享。所有原 RemoteDevices 受理路径继续通过同一 withBindings 读当前策略，不维护权限副本。

配对端普通成员只见自己项目，组织管理者可读管理目录，项目 owner 可读自己可管理资源的上限/规则；本机 filesystem workspace/projectRoot 仅出现在本机 owner 视图。项目管理不等于 OS 文件权限，也不建立新的企业登录身份。

## 入口与字段

工作台和原 `/organization-manager`、配对 `/remote/organizations` 的“项目归属与成员”接同一原组织 change API。CLI 仍用 `organizations inspect ID` 和 `organizations change ID CHANGE.json`；没有平行管理后端。

新增 actions：

- `register-project`：原 `revision/requestId`、`name/workspace/ownerAccountId`，本机 host only。
- `rename-project`：`projectId/projectRevision/name`。
- `archive-project`：`projectId/projectRevision/archived`。
- `add-project-member`：`projectId/projectRevision/accountId/organizationJoinId`。
- `remove-project-member`：`projectId/projectRevision/accountId/joinId`。
- `leave-project`：`projectId/projectRevision/joinId`，actor 只取当前配对账户。
- `transfer-project`：`projectId/projectRevision/accountId/joinId`。

所有项目变更还带原组织 `revision/requestId`，保存后返回 org id/revision、projectId/projectRevision；交接返回 ownerAccountId/previousOwner。资源登记增加可选 projectId，省略不会移除原绑定。`save-grant/remove-grant` 继续原协议，但额外接受当前项目 owner 管理自己资源；没有其他组织管理员权、资料读取 API或长期动作审批授权。

界面保留稳定原请求，未知时继续原内容或读原 actor operation。项目操作结束后仍回到原组织/项目；失去 owner 后只能按当前身份管理或读取自己的原回执，不能靠旧表单恢复权限。

## 当前边界

本批没有外部企业 SSO/IdP、跨主机组织同步、跨组织项目/资源搬迁、外部 guest 邮件邀请、项目模型/MCP 设置的完整远程委派或完整原生管理页面。源项目的 Better Auth/Prisma/云账号、后台任务暂停与电脑重归属没有当作另一运行时复制；Kada 仍由原 Pi 和当前本机 owner 执行。

仅保存 `test/organization-projects.test.ts` 后置验收源码，涉及项目边界在真实原 RemoteDevices 策略投影里挡住旧分享/更广规则、owner 管理/交接、错 workspace、归档、成员代次、移除承接、旧原请求不恢复资格与原配对保留。尚未执行；所有测试、编译、语法/类型/扫描/审查/来源完整性检查、浏览器/模型/账号/服务与重启/部署均未执行，不能声称整体 G05 完成或可用。
