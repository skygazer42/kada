# Agent Note: 项目成员与 owner 沿原组织资源受理接入

Status: implemented

## Problem

原组织/部门规则没有 workspace 项目成员边界，加入组织可能继承更广规则；单独改列表中的 owner 又不会撤回旧资源访问。项目交接不能变成凭据、已确认工作或另一执行内核的迁移。

## Decision

固定 Apache-2.0 Rakazo spaces.ts/space-members.ts 的 owner/member/离开、原子 handOwnership 与原项目设置表单适配同一 Organizations JSON。项目先由本机 host 绑定原 canonical workspace/memoryProject 与当前组织成员；之后只在本机明确登记的资源上加入 projectId。旧组织没有 projects 时保持原受理，不扫描或导入整个工作区。

资源先通过原项目成员/组织成员代次和归档状态，再按原账户/部门/组织规则与本机 maximum 决定权限。原 RemoteDevices 仍只读这一权威策略；原资源的 projectId 不可在普通编辑中解除，归档留 fence，成员移除不回到旧直接分享。项目 owner 只获得其既有资源的限定规则管理；不能登记 UUID、改本机委派上限、组织成员角色或获得密码/执行预算。

原 JSON 增加 project membership joinId 与 organizationJoinId，owner 绑定同一代次。明确交接保留旧 owner 为成员，不能将旧表单用于新资格；从组织移除 owner 时，按原创建时间/ID 选择仍有效的最早项目成员，否则由当前组织管理者/本机指定组织 owner 承接。归属变更与移除同写不可变原操作回执；不重放 Pi 工作、不复制模型账户/凭据、不移动实际目录。

本机和配对原管理页面接同一 change/operation 协议。配对返回逻辑项目/成员权限，filesystem 路径只给本机 host。来源/接口和真实边界见[项目规格](../../../../docs/specs/2026-11-30-organization-projects.md)。本篇与[原组织资源边界](../architecture/2026-11-29-organization-resource-access.md)部分重叠，原 most-specific/deny/paired gate 与角色规则保留。

## Alternatives considered

- 把组织 owner 直接转让给另一人：可少一层归属，但 donor 明确保护该 owner；项目 owner 是独立身份，只接项目 handOwnership 规则。
- 只增加 owner/project 标签：字段少，却不阻止旧设备或组织规则绕过项目移除；在现有受理策略加入 membership fence。
- 完整复制 Prisma/Better Auth/Space 运行器与所有用户资源转移：能覆盖云服务结构，却重复当前 Pi/账户/存储，并可能把旧 prompt、来源账号和工作带给新 owner；只保存必要管理状态，原任务和凭据仍由原本机执行边界持有。

## Consequences

项目归属/成员/交接和本机/配对 UI/API/CLI 源码接到原真实资源与 RemoteDevices，原历史和文件不删。更改组织成员会留下具体项目承接回执。外部企业 IdP、guest、跨宿主/跨组织迁移、完整项目配置委派与原生管理仍待，不声称完整 G05 或 OS 隔离。

本批未测试、编译、语法/类型/扫描/审查/来源完整性检查，没有浏览器/模型/账号/服务/设备运行、安装、重启或部署。仅保留后置验收源码，不能声称可用。
