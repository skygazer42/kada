# 组织、部门和当前资源授权

G05 本批代码提供本机组织目录、指定配对账户邀请、owner/admin/member 管理、部门层级及跨部门资源授权，接入原会话、群组、工作项和共享模板。早期 checkpoint 曾编译；当前追加源码全部未测试、未编译、未检查，旧结果不外推当前版本。

## 真实来源与适配边界

| 固定来源 | 实际实现 | 本机接入 |
| --- | --- | --- |
| [Rakazo e64d7329](https://github.com/elie222/rakazo/tree/e64d73292179c16b29e4282b4ce6255e6e05d8be) | `packages/contracts/src/spaces/organization.ts` 角色合同；`organization-members.ts` 的 requireManager、唯一 owner、邀请、撤回及旧邀请失效；`billing.ts` 的 isOwnerRole；`space-members.ts` 的成员范围；`apps/api/src/routes/organizations.ts` 的当前身份入口 | 纯角色/owner 判断及邀请时限提取至 `src/ports/organization-policy.ts`，原角色与撤回规则接现有配对账户。没有移植 Prisma、Better Auth、账单或另一身份服务 |
| [Suparagent f2ae9d0f](https://github.com/Anil-matcha/suparagent/tree/f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc) | `backend/app/services/permission_service.py` 的最具体规则优先、未设置时 ask；`team/policy.py` 作为管理范围对照 | 原三个查询优先级移植为纯 `checkPermission`，以当前账户、部门、组织规则代替 SQLAlchemy 查询；ask 不授予访问 |

两者均为 Apache-2.0。原始文件、Git blob 和 SHA-256 保存在各自 `third_party/*/ORGANIZATION-SOURCES.json` 及 `organization-source`；原许可和 Rakazo NOTICE 保留。部门结构、配对/账户映射与业务原子文件是必要的 Kada 适配，不把它们称为复制上游数据库实现。Pi 仍为已安装的 1.4.0，没有新增 Agent、任务调度器或消息总线。

## 正常入口

本机 owner CLI：

```text
organizations list
organizations create CONFIG.json
organizations inspect ORGANIZATION_ID
organizations change ORGANIZATION_ID CHANGE.json
```

创建配置包含 `name`、`ownerAccountId`、稳定 `requestId`。账户 ID 使用本机原 `remote pair` 的精确账户 ID，组织角色不授予配对 token。每次变更带 `revision` 和稳定 `requestId`；先 inspect 读取当前版本。后台 capability 为 `organizations`、`organization-sharing`。

owner API：GET/POST `/v1/organizations`，GET `/v1/organizations/:id`，POST `/v1/organizations/:id/changes`。配对 API：GET `/remote/api/organizations`、GET `/remote/api/organizations/:id`、POST `.../:id/changes`、POST `.../:id/accept`。配对请求的 actor 只取当前设备账户，正文不能伪造。

变更 action：`rename`、`archive`、`invite`、`cancel-invitation`、`set-member-role`、`remove-member`、`save-department`、`remove-department`、`register-resource`、`archive-resource`、`save-grant`、`remove-grant`。owner/admin 管理成员、部门和授权；只有组织 owner 改组织名称/归档。登记真实本地资源、修改可委派权限上限及资源归档仅限本机 owner，配对管理员不能靠猜 UUID 接入私有任务。

邀请绑定指定 `accountId`，有效期沿原七天规则，待接受上限沿原实现。响应中的邀请 ID 可由邀请人自行交付；接受还需该账户的当前配对认证，链接本身不能赋予别的账户身份。聊天渠道使用原前缀的 `organizations` 查看组织、`join ORGANIZATION_ID INVITATION_ID` 接受邀请；Telegram/国内渠道为 `/`，Discord/Slack/Teams 为 `!`。owner 不可被移除或改成别的角色；管理员降为 member 或被移除时，其待接受邀请失效。已接受邀请不能重新激活后来移除的成员。

部门 `save-department` 可带 `id` 更新、`parentId` 移动、`members` 修改成员。更新时省略父部门或成员名单保留原值；明确 `null` 把部门移回根，明确 `[]` 清空成员。禁止层级循环，同一父部门下名称唯一；删除前先移走子部门和登记资源。移除组织成员同时清掉其部门成员资格和账户专属授权。

## 资源登记与授权

登记示例，替换为当前真实 ID、revision 和请求 ID：

```json
{
  "action": "register-resource",
  "revision": 3,
  "requestId": "register-original-chat",
  "resource": {
    "scope": "shared-threads",
    "id": "原本地会话的完整小写 UUID",
    "label": "研究助手会话",
    "maximum": { "role": "participant", "files": true, "assistantInput": true }
  }
}
```

支持 `shared-threads`、`shared-rooms`、`shared-work-items` 和 `shared-templates`，模板 ID 是原库 slug。首次登记验证原对象确实存在且类型匹配；远程隔离任务不能作为本地组织会话登记。ID 使用原规范形式，不能通过 Windows 路径大小写变体产生第二份授权身份。修改登记信息不隐式解除资源归档。

授权示例：

```json
{
  "action": "save-grant",
  "revision": 4,
  "requestId": "share-research-department",
  "scope": "shared-threads",
  "resourceId": "原会话 ID",
  "audience": { "kind": "department", "departmentId": "原部门 ID", "descendants": true },
  "decision": "allow",
  "access": { "role": "participant", "files": true, "assistantInput": true }
}
```

audience 也可为 `{ "kind": "organization" }` 或 `{ "kind": "account", "accountId": "原账户" }`。账户规则优先于部门，再到组织；同层多个匹配部门中 deny 优先，其余 allow 合并后受本机 maximum 限制。deny 不携带 access，没有规则不授予访问。部门 descendants 默认 false，跨部门分享必须明确选择受众。

| 范围 | 可明确授予的附加权限 |
| --- | --- |
| 会话 | files、controls、queue、assistantInput、approvals |
| 群组 | files、approvals |
| 工作项 | controls、edits |
| 模板 | files，仅 viewer |

participant 提供原答复/群组消息能力，不能代替独立的 controls、文件或队列权限。assistantInput 允许原具名聊天的一般输入，仍需本机明确 `remote bind-assistant-chat` 选择原会话；组织范围直接沿当前 assistantInput 授权绑定，无需额外写一份旧设备分享。approvals 也不能生成长期动作授权：仍须原设备逐动作共享以及精确 approval ID/digest。

## 撤回与共享模板

登记为组织资源后，组织策略成为该资源的配对访问来源，旧设备/账户分享保留在原配置但不能绕过它。每次请求在原设备 gate 和组织 gate 内读取当前成员、部门、权限及上限，并持有至原操作受理。移除成员、移出部门、改规则、归档组织/资源后，后续历史、问题、下载、工作项操作、具名聊天及逐动作审批重新检查；原本地任务、历史、角色、已确认预算和凭据不因此删除。

资源归档保留归属 fence，避免旧分享重新生效；本批不提供自动解除归属或跨组织搬迁。撤回不倒回已经受理的本机工作，也不收回已经交付的数据。损坏策略明确拒绝，不作为空目录覆盖。

G13 增加 GET `/remote/api/shared-templates` 与 `.../:slug`，只返回当前有权的目录；预览无需文件权限，完整便携 document 需 files。只解析获授权的模板，不因别的私有模板损坏而读取或暴露它。配对端不能调用模板安装、选择本机任意工具或写入本地角色，仍由原 owner 安装入口处理。

`test/organizations.test.ts` 已准备部门/账户覆盖、旧分享不可绕过、邀请/管理员边界、层级及规范 ID、真实 remote 路由和原历史保留场景，未运行。

## 2026-11-30 管理入口追加

沿固定 Rakazo `OrganizationMembersSettings.tsx`、`OrganizationSettingsPanel.tsx` 的成员列表、可管理角色、邀请/撤回、名称与显式变更确认，适配为本机现有 DOM 表单和主题；新增原始源码保留在 `ORGANIZATION-SOURCES.json`，未做完整性检查。部门和权限表单直接调用原 Organizations，最具体权限继续复用已移植的 Suparagent 策略，不在浏览器重算授权。

- 工作台「组织与权限」及 `organizations browser --workspace 原项目` 签发原本机一次性票据；owner API 为 POST `/v1/organizations/browser-link`。页面管理本机组织，资源选择器列出当前项目的原会话、团队、工作项、页面以及本机模板目录，不枚举凭据。
- 本机入口 `/organization-manager` 支持创建、改名、归档/恢复、邀请/撤回、成员升降级/移除、部门父级/成员、登记资源和修改委派上限、资源停用/恢复、组织/部门/下级部门/账户允许或拒绝规则。登记首次切换组织策略需明确选择，初始无规则不授予访问。
- 配对入口 `/remote/organizations` 使用原设备 token；普通成员查看成员、部门和本人有效资源，owner/admin 编辑其允许管理的成员/部门/规则。本机登记资源与上限的权限不会给远程管理员。
- GET `/remote/api/organization-invitations` 仅返回当前配对账户未接受、未过期且邀请人仍可管理的邀请；从原 `.../:id/accept` 明确加入，不在链接或请求正文建立另一身份。
- owner/配对 GET `.../organizations/:id/access/:account` 由原策略计算当前成员每项资源的有效权限，仅管理者可读；结果仍不能替代原设备、助手、预算与逐动作受理限制。
- owner/配对 GET `.../organizations/:id/operations/:request` 仅查同一 actor 的原回执；host 创建另用 GET `/v1/organizations/operations/:request`。请求未返回时保留原字段、revision、requestId，先重试或读回执。管理资格后来撤回也能读取自己已保存的结果，不恢复旧管理权限。组织入口沿原 device identity gate 后进入组织 gate，避免重复取得组织锁。

追加源码全部未测试、未编译、未检查、未启动或部署；旧编译记录不适用于当前版本。当前仍是单本机配对账户的组织资源权限：企业 SSO、跨主机组织同步、完整原生管理、项目设置整体归属及跨组织资源搬迁继续待接，不把此批称为完整参考产品或 G05 统一验收完成。


AQ 增加本机 workspace 项目登记、独立项目 owner/成员代次、交接/退出/移除、项目归档和原资源 membership fence，正常本机/配对管理页及原 API/CLI 已接线。原组织 owner 合同不改，Pi/历史/凭据不搬运；实际来源、字段和仍待范围见[项目归属规格](2026-11-30-organization-projects.md)。全部是未验证源码。
