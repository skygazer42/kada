# Agent Note: 保存登录按原主会话、成员和群组阶段填充

Status: implemented

## Problem

保存登录只有直接根任务和合成本地网页入口，不能满足已选成员或群组阶段的实际网页登录。取消、换工作、换阶段和浏览器断线后沿旧问题发秘密，会把原授权带入另一个执行者；长期持 runtime 队列会阻塞主人的接管。

## Decision

沿固定 OpenMaus 当前站点、当前 turn、原浏览器和私密填充合同，以及已安装 agent-browser 的 auth/no-navigate 实现增加薄适配。原默认本地 scope 不变，HTTPS 仅在 adapter 明确收到规范的 --login-origin 时可用；外部 HTTP 和通用 HTTP/云桌面 driver 不接密码。没有启动真实网站/浏览器或扩大正在运行的配置。

root、AssistantPeers work 与 room turn 使用原 Pi 身份和预算，各自从原角色/工作区选匹配保护记录。scope 写入同一加密填充回执，保存原 conversation/work/stage；换人或阶段不是同一请求。owner API/CLI 只返回公开元数据和状态，输入秘密和填充仍留在保护存储/私有 MCP/stdin。每次填充先存 unknown，再在 driver 队列内重读当前身份，原 member/room admission 锁不跨浏览器效果持有；不自动回答登录已完成、不放大角色、预算或逐次审批。

runtime 队列在准备后释放，driver 内的复核不再申请 runtime 队列；主人可按原接管流程改变控制。关闭的 abort 及剩余时限进入私有 MCP 调用，关机等待原填充状态记录。未知结果只读同一回执，不按新执行者重试。原布尔 secret guard/清理适配来源项目开放 ShadowRoot 遍历，并遮挡非空 one-time-code；脚本不携带密码。

本篇扩展[原保存登录边界](../architecture/2026-11-29-saved-browser-logins.md)，不更换 Windows 保护、普通 driver 默认、原登录任务或原成员应用能力。具体原代码、API 与 CLI 见[登录 spec](../../../../docs/specs/2026-11-29-saved-browser-logins.md)。

## Alternatives considered

- 在成员私有工具中直接提供 fill_login/name：调用短，但会在后来角色或外部消息里获得保存密码能力；这里只提供主人逐次选择的原问题入口。
- 复制原项目完整 vault/浏览器 host：能获得密码库和邮箱验证码，却引入另一主机和秘密系统；继续复用当前 Windows 保护与已安装原 auth。
- 持有 runtime/member 队列等待私有填充：表面上简化身份检查，却会挡住同一浏览器的人类接管；原状态先准备，driver 内短暂复核，效果完成后记同一回执。

## Consequences

root/member/room 的精确 owner 填充和只读回执源码接到同一原服务，旧格式 root 数据保留。HTTPS 只增加明确配置入口，没有启用、登录或测试真实站点。正常工作台界面、外部密码库/其他系统保护与完整 G07 继续保留。

本批未测试、编译、类型/语法/扫描/审查/来源完整性检查，没有启动驱动、浏览器、模型、账号或服务，也没有安装、重启或部署。仅保留后置验收源码，不能声称可运行或登录成功。硬终止可能保留 driver 原加密临时记录，unknown 不当作成功；原实际 Cookie/session 不具有新增 OS 隔离。


## AP 本机主人界面接线

固定 OpenMaus LoginForm/private field 生命周期、原 profile 的 owner 入口与 sign-in card API 适配到 `/browser-logins`。原本机 ticket 冻结 workspace/project，Host/Origin/CSP、16 KiB 正文及 self/无 redirect 请求守住 private 表单。用户名/密码只在主人表单内存，成功/关闭/离页即清除；sessionStorage 只保留公开待续身份，不存秘密。原 save operation 只读查询保证未知保存可找回，不把后来输入当旧密码已保存。

工作台和 CLI 可管理原项目资料、选择原 root/member/room 及 exact login revision、逐次填充和只读原回执；验证码只给原 protected handoff。跨项目只从仍有效原目标派生新项目票据，不相信正文自报路径。未知填充继续原身份，不自动再次登录；关闭本页等待不表示已取消或成功。原浏览器控制、成员/阶段/预算和原 Windows 保护继续权威。

这批追加 source/UI/API/CLI 和一份未执行的 owner HTTP/secret-boundary 验收源码，未测试、编译、检查、来源核验、浏览器/账号/模型/驱动/服务运行、重启或部署。外部密码库、自动 MFA、其他系统保护和真实产品/恢复验收继续保留。
