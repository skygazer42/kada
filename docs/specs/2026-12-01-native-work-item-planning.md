# 手机创建、分派与规划工作项

Status: implemented-source-only

## Problem

原Android／iOS只能查看、编辑已分享的工作项，无法从项目创建和明确分派助手。固定Rakazo源码已有Board创建／分派表单，继续接到原WorkItems，补必要产品流程。

## Decision

移植 `elie222/rakazo@e64d73292179c16b29e4282b4ce6255e6e05d8be` 的 `Board.tsx` 创建表单、`saving.run/rpc.tickets.create` 与助手选择，使用原WorkItems.create/update的项目校验、助手准确修订、规划字段验证、原子写入及operations回执。原Apache-2.0许可与原文件保留，逐文件映射为 `third_party/Rakazo/NATIVE-WORK-PLANNING-SOURCES.json`；没有移植Prisma或另一服务运行时。

主人用原daemon认证的 `remote share-work-planning <project-workspace> <account-id> <device-id>` 明确分享项目规划，`unshare-work-planning` 撤回。原devices文件增加可选sharedWorkProjects，旧配对默认没有此权限。配对GET `/remote/api/work-projects` 列项目与助手公开ID／名字／版本，POST `/remote/api/work-projects/:projectId/items` 在准确原项目创建；body不能提交其他workspace。

该范围可以查看、编辑本项目普通工作项及创建、分派／取消分派、截止／优先级、归档／取消归档。组织绑定工作项从项目规划集合排除，继续原组织精确view／edits策略；仅分享单条编辑时保留原字段限制。项目规划不授予启动执行、回复问题、控制、审批、文件或其他项目权限。

原SharedWorkCommand增加item-create，其resourceId为准确项目摘要，旧命令仍用原UUID。完整原命令先入原加密DeviceStore／Keychain，再提交。创建requestId按原配对＋项目摘要命名空间映射到WorkItems.operations；creationReceipt只读原operations返回ID／修订／登记标记，不返回正文或项目路径。未知结果读同一回执，显式续办仍用相同请求，不另起创建。重放沿原WorkItems内容指纹。

两端在“团队与工作项 → 工作项”选择项目，填写名称／工作要求，选准确版本助手或未分派及规划／截止字段，保存后回同一看板。项目规划下可编辑分派或归档，旧助手版本不自动更新。创建和规划完成状态均不冒充实际任务完成。

## Alternatives considered

- 从查看／聊天权限推导创建：不能表达项目写入授权，使用单独主人分享入口。
- 新建手机看板库与创建日志：会形成多个权威来源，复用原items／operations和手机原加密待续命令。
- 项目规划覆盖组织资源：会绕过原策略，组织绑定后继续原精确权限。
- 保存后自动派工：仍需独立执行与预算范围，当前只规划和分派。

## Consequences

两端创建／分派／规划修改已增加源码实现；未提交表单留在页面状态，已提交未知命令进原加密待续记录，没有另一草稿同步系统。原生流程／画布编辑保存执行与结果交付继续，G01–G13未据本批认定完成。

本批未新增或运行测试、编译、检查、App、模型、账号、平台或部署；实际构建、撤权和断线体验尚未验证。
