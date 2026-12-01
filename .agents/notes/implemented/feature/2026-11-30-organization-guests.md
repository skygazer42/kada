# Agent Note: guest 只有原接受资源，不继承组织允许

Status: implemented

## Problem

原组织只有完整成员，外部协作者若按普通 invite 接入会继承组织/部门的广域 allow；把当前项目成员作为 guest 也会授予未来新增资源或管理目录。

## Decision

沿固定 Rakazo GUEST_ROLE/Space 邀请和去掉默认 Space 继承的实际代码，在同一 native member/invitation 记录保存明确 guest scope/期限/原资源项目。guest effectiveAccess 先走独立原范围与 host maximum/deny，完全跳过普通组织/部门 allow；不加入部门或 projectMember/owner。

既有配对账户、org revision、邀请归属/到期、原 requestId/joinId、同一 SerialQueue/operation 继续授权与持久化，不加 email/signup/Auth 服务。邀请/接受再次确认实际原资源与页面版本。guest view 只给本人及获邀资源，原 workspace 等目录不输出。撤销和时间到期只停未来访问，历史任务/凭据/operation 保留。

## Alternatives considered

- 使用普通 member 加一条 account grant：全组织默认 allow 仍会扩给外部人，明确 guest 角色/原范围才可保持边界。
- 只把 projectId 放邀请：未来该项目新增资源也会暗增资格，本批逐项列原资源并固定原 project。
- 复制原邮件/Prisma/Auth：当前需要已有配对账户协作，继续原身份和原文件，不建第二鉴权运行时。
- 原 guest 直接提升 admin：原范围与组织资格混淆；明确撤销旧 guest 后另走普通邀请接受。

## Consequences

详见[访客规格](../../../../docs/specs/2026-11-30-organization-guests.md)和固定原始源码/许可清单。原 JSON 没 guest 的记录/请求兼容，新增 actions 由原 URL 接受。旧原生管理只读最小 guest 元数据，专门访客控件仍待接，不宣称完整 mobile 支持。

全部未测试、编译、检查、来源核验、真实账户/平台/模型/浏览器/设备/服务运行、安装、启动/重启或部署。
