# Agent Note: 原生共享工作保持原目标与原 Pi 记录

Status: implemented

## Problem

原生应用只能处理其直接会话和审批，不能查看/操作原共享团队和工作项。未知响应后换当前资源或生成新请求，会重复派工；仅看状态变化也不能证明哪一次控制已完成。

## Decision

把固定 Rakazo Board/GroupPanel 的真实规划明细和成员选择适配到 Compose/SwiftUI，继续现有 Kada WorkItems/RoomState/原 run/委派问题以及固定 Codync PortalClient/安全 draft。保留原资源/项目/设备权限、版本、执行预算，不复制 DB/Auth/React/Group 执行内核。

SharedWorkCommand 只允许五个固定原业务路径，先保存完整原电脑/账户/设备/配对、资源/run/成员/问题、原版本/字段/request。来源编号缓存复用原 DeviceStore，未知的相同意图不生成新 UUID，匹配确认仅释放该请求缓存；新输入或明确核对新修订才是新意图。队列前同步占用 UI admission，快点击与晚回调不能采用后来资源。

新只读查询只用当前配对派生旧路由的同一内部 key，读原 work-item operation、RoomState 输入、原 native user:shared submission/outbox 或原 ChildQuestions 回执；只返回原身份/recorded，不泄露计划/正文或权限。控制仍是已有 CAS，没有发明控制 ledger；当前状态只可授权观察且始终不能证明旧请求，unknown 不被状态巧合清掉。

团队草稿保留原接收成员/roomRevision，最新历史不重写未发送输入。工作项/问题表单冻结原版本，受保护输入不进入普通答复。两个手机页只在前台只读跟随，离开关闭自己的 fork，原通话目标不改。用户结束本机等待不取消或重放原宿主意图，旧确认不清新草稿。

规格/来源见[原生共享工作](../../../../docs/specs/2026-11-30-native-shared-work.md)，与[原生组织](2026-11-30-native-organization-management.md)、[原生传输](../architecture/2026-11-30-native-mobile-relay-port.md)及原工作项/群组合同部分重叠，原角色/数据/执行仍各自持有。

## Alternatives considered

- 超时后按当前表单/当前 run 重发：接线少，却丢失原作用对象/问题与请求；保存原命令和缓存编号，显式续办原 body。
- 用当前 paused/completed 标记旧控制成功：少写查询，却无法分辨其他操作或后来阶段；明确保留 unknown，当前授权状态仅供核对。
- 新建移动任务/控制数据库及队列：可包装所有效果，却重复 Pi 和已有 WorkItems；只读原回执并使用原受理。
- 复制完整六态 Ticket/Prisma Board/Group runtime：能力更广但不符合当前 native WorkItem/共享授权协议；本批保留 current open/parked/done 原生状态，其他完整 scope 不假称已经移植。

## Consequences

两端原生团队消息/历史/摘要文件、工作项规划、原执行问题/子答复/控制源码与原权限贯通。原接口增加最小 ack 字段和 own-record reader，不创建/重放新执行，也不赋予预算/密码/host-only 设置。

源码全未测试、编译、检查、来源核验、工程生成、解析依赖、App/设备/模拟器/权限/账号/模型/服务、实际消息/文件、安装/签名/重启或部署；只留后置 Node/Kotlin/Swift 源码。host-only native 管理、完整 Ticket/团队编辑、模板/页面/设置、平台和统一验收继续保留，不能当作 G11 完成。
