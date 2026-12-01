# G11 原生共享团队与工作项

后续 AT 已另补原生模板目录、安装申请和共享页面审阅/数据流程，见[原生模板与页面](2026-11-30-native-shared-library.md)。本篇 AS 的“未做模板/页面”是该批历史边界，其余未做项继续保留。

状态：AS 源码已写入；全部未测试、未编译、未检查，运行 App、手机和服务器未更新。

## 真实来源

固定 Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be`（Apache-2.0）的 `apps/web/src/pages/space/Board.tsx`、`board-views.tsx`、`GroupPanel.tsx`、`packages/contracts/src/artifacts/board.ts` 已完整保留；已保留的 db/artifacts/board.ts 仍提供真实 ticket 读取、规划更新和原事务范围出处。来源见 `third_party/Rakazo/SHARED-WORK-SOURCES.json`，未执行新 blob/摘要/完整性检查。

团队成员选择和 Board/明细/规划字段适配到原生 Compose/SwiftUI。实际业务不是复制 Prisma/React/另一 Group 执行器，而是接 Kada 当前 `/remote/api/shared-rooms`、`work-items`、原 WorkItems/RoomState/ChildQuestions/GoalDoc/原 Pi submissions。Native WorkItems 保留协议支持的 open/parked/done 规划状态和四档优先级；不把 source 的六种 ticket 状态、评论和 host-only Board 操作伪称为已移植。

## 正常手机流程

Android/iOS 原电脑工具栏的“管理 → 团队与工作项”进入原生页面。两个资源目录只来自当前原配对的实际授权，不猜 UUID 或列举本机全部 workspace。每个管理页使用原 PortalClient fork，固定电脑/账户/设备/pairingId；普通聊天重复轮询在页面打开期间暂缓，页面自己的只读刷新仅在前台且非编辑/请求中进行。原通话继续使用其独立原目标。

共享团队：查看当前成员、原团队修订、实际历史和更早/最新翻页；文件只有原 files 权限给出 href 才显示下载。下载绑定当前原团队 attachments 路径，并复用既有摘要/header 校验，返回原文件供用户本机分享；没有新的上传/任意路径读取能力。

发送先由用户明确选择原接收成员，消息与 memberId/roomRevision 存入现有安全草稿。收到团队更新不自动把未发草稿换到新角色/新修订；不匹配时需用户核对当前成员并采用当前修订。真正发送体固定 `{memberId,roomRevision,message,requestId}`，沿原 paired sendRoomMessage 受理、排队和预算；记录/排队不等于执行或验证完成。

工作项：查看获授权的标题、原说明、规划状态、优先级、日期/带时区的时刻及逾期；有 canEdit 才编辑原 revision 的规划字段。保存仍由原 WorkItems 比较并更新，冲突保留输入而不覆盖新数据，不更换 assignee/预算/原运行。关联执行展示原工作项修订、步骤、实际状态、结果和待答问题；工作项 done 是规划状态，不冒充关联 Pi Goal 已验收。

答复只使用原 answerVersion，子问题只使用该原 run/childId/questionId；没有可答 ID/版本时只读，credentials/browserSignIn 标记不展示普通答复入口。暂停/继续/取消仅显示宿主实际 controls，提交原 controlVersion；用户明确确认才操作，不能增加预算、确认任务、批准应用写入或启动替代任务。

## 原请求和手机草稿

SharedWorkCommand 支持 room-message/item-edit/run-answer/child-answer/run-control 五种现成业务路径。它冻结原电脑、账户、设备、配对、资源、执行、完整 body/版本、请求编号与用途，不接受任意 URL/方法/预算/confirmed 参数。字段及长度按原协议，最长消息/说明保持现有原生范围。

完整命令在 POST/PATCH 前保存到现有 Android Keystore/iOS Keychain draft；同一共享工作域只保留一个待确认写入，新字段和新写入暂停。关闭/切换/配对变化不会把未知命令投到新连接，取消后不把晚到结果写回新页面。原原生请求编号缓存按 kind/resource/run/原字段保留，未解决的相同字段不会因重新点击或离页生成新派工 ID；匹配确认后只释放属于该原请求的缓存，用户后续新输入才获得新身份。原回执不会清掉更晚修改的团队草稿。

超时/无效回复/不确定结果保留原 body/revision/request。明确拒绝先读原记录；有原记录只结算原意图，没记录才作为未受理。当前控制接口是版本 CAS，没有独立不可变执行控制回执：网络丢答后只能读当前授权状态，仍保留 unknown，不能从“现在 paused”推断本次请求成功。用户明确结束本机等待会保留最后原命令和宿主历史，不取消/重做原工作。

损坏安全日志显示错误并停新写入，不当作空记录重建；团队草稿损坏也不覆盖原内容。编辑表单的原修订/问题版本来自进入时的准确快照，后台只读刷新不替换其用户输入。新 Android 管理请求在排队前同步占用 busy，旧 UI 回调还须匹配原资源/执行，不把快速点击发给后来选中的目标。

## 新增只读原记录协议

POST `/remote/api/shared-work-receipts` 接受 kind/resourceId/requestId，执行答复/控制另带 runId，子答复另带 childId/questionId。请求只能使用当前真实配对，不能自报 pairingId/accountId：服务按旧原 route 完全相同的 pairingId 域和 requestId 派生内部 key。

- item-edit 只读原 WorkItems.operations，返回原 id/revision，不返回 title/objective/workspace/字段值。
- room-message 只读原 Pi RoomState 对应输入条目，返回 recorded/memberId/messageEntryId，不读或返回当前团队正文、摘要、执行结论。
- run-answer 只读原 root native `user:shared:...` submission 或原 Goal outbox；表示已存意图，不表示工具执行通过。
- child-answer 只读原所属委派批次/问题保存的 request 身份，不返回子问题或答复文字。
- run-control 不伪造已有 ledger；必须当前 work-item controls 权限，读取原执行 control 状态并明确 unknown，不能据此清空原等待。

已有记录查询绑定原 resource/run 与实际内部 key；角色或资源权限撤回后，仍有效配对只能读自己原输入的最小确认信息，不能读后续资源内容/问题/文件。配对撤销则所有查询失败。没有新的执行入口、数据库、调度器、消息或权限副本；所有写入继续原授予、项目成员 fence、Goal/原修订和预算。

原成功响应只增加请求/资源/run 身份用于原生核对，旧页面可忽略新增字段；原生只接受对应原回执。WorkItem 无实质字段变化可能保留相同 revision，有实质变化为下一版，两者都仍由原 operation 证明，不自行重新套用字段。

## 当前边界与验证状态

这批没有手机端 host-only 工作项创建/启动、任意团队成员/模型定义更改、六态 Ticket/评论/自定义列、原生模板/页面/MCP/模型设置，也没有企业身份或跨主机迁移。原 Task/账号/模型/文件/预算与历史不搬运或重建。上述其余 G01–G13 scope 仍保留。

仅留后置源码：`test/shared-work-receipts.test.ts` 的真实原共享编辑/原 pairing 命名空间/撤权后最小回执与无执行副作用，以及两端 DeferredTests/SharedWorkContract 的 scope/ack/control unknown 验证；全部未执行。Android/iOS/TS 编译、Gradle/Xcode/XcodeGen、测试、语法/类型/扫描/审查/来源完整性、工程生成/依赖解析、App/模拟器/设备/权限/账号/模型/服务/真实消息或文件/签名/安装/重启/部署均未执行，不能声称可用或 G11 完成。
