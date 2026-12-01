# Android／iOS工作项视图与画布节点复用

Status: implemented-source-only

## Problem

原手机共享工作项仅有列表和详情表单，无法直接按状态比较工作；原自由画布可添加／移动／删除节点，但没有参考项目已有的复制节点入口。这些属于同一产品流程的已有参考优点，继续补齐，不增加云厂商或另一执行内核。

## Decision

移植 `elie222/rakazo@e64d73292179c16b29e4282b4ce6255e6e05d8be` 的 `apps/web/src/pages/space/board-views.tsx` 中 `BoardColumns`、`TicketTable`：Android Compose与iOS SwiftUI在原“团队与工作项”增加列表／看板／表格切换、状态分栏、负责人／优先级和原截止信息，卡片与表格均打开同一详情。原源码与Apache-2.0归属已保留于 `third_party/Rakazo/shared-work-source/`。

手机移动规划状态沿原 `SharedWorkCommand(kind:item-edit)` 和原 `PATCH /remote/api/work-items/:id`。目录增加同一条目的原编辑授权提示 `canEdit` 以及原分派助手的公开名字／版本；模型工具、执行预算、工作区路径或账号资料均不新增。命令保存原配对／工作项／修订／请求，在原安全存储记录后再提交；冲突或撤权由原API拒绝，未知请求读同一回执。归档项不通过新视图移动。移动规划状态不等于完成关联执行。

移植 `Anil-matcha/suparagent@f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc` 的 `WorkflowCanvas.tsx/handleDuplicateStep`：副本保留节点内容，偏移40，追加后选择。Kada使用序号路由，故追加前固定原最后节点原本隐含的结束，再断开副本的下一步／条件／人工分支；原线路和context索引不改变。继续使用原8节点上限、显式1–64访问上限和原保存修订／回执。复制和保存均不执行工作。

## Alternatives considered

- 手机再建看板存储：会与原WorkItems形成两个权威来源，因此只消费原获授权列表和精确修订写入。
- 直接搬React前端：两端已经使用Compose／SwiftUI，因此移植来源的分栏、表格、选择与移动逻辑，不引入第二套客户端运行时。
- 副本自动顺序接入：会改变原末尾隐含结束和执行范围，沿来源显式断开，再由用户接线。

## Consequences

本批是必要产品交互源码增量。手势采用两端原生菜单明确移动，尚未移植触屏拖放；原源码没有提供的日历视图未另造。后续 `2026-12-01-native-work-item-planning.md` 已接工作项创建／助手分派／规划修改／归档；原生画布／流程编辑仍继续，不因本批视图已存在就标记G08／G11全部完成。

本批未写入或运行测试，未编译／检查／运行App或平台账号，无法声称可构建或真机可用。来源映射见 `third_party/Rakazo/NATIVE-WORKBOARD-SOURCES.json` 与 `third_party/Suparagent/WORKFLOW-EDITING-SOURCES.json`。
