# App内原流程执行、人工答复与结果交付

Status: implemented-source-only

## Problem

两端App已有共用SVG编辑与Pi保存，但不能在App从原保存流程完成预算派工、人工节点／信息答复到原结果和文件交付。原主人流程及Suparagent固定服务已有执行代码，继续使用同一Pi回合，无需另一执行引擎。

## Decision

沿已保留Suparagent `f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc` 的 `workflow_service.py/start_run/get_run`、workflow节点合同和前端交互，复用Kada原 `browserRoomWork`、`stopRoomWork`、`answerRoomQuestion`、`decideRoomWorkflow`。Apache-2.0归属和逐文件适配见 `third_party/Suparagent/NATIVE-WORKFLOW-RUNNER-SOURCES.json`。

执行使用单独 `sharedWorkflowRunners`，不由画布编辑、聊天、团队或项目配置权限推导。主人通过 `remote share-workflow-runner <account-id> <device-id> <json-file>` 分享准确roomId／workspace／revision，原grantId用于变更／撤回；`workflow-runner-grants`读取，`unshare-workflow-runner`撤回。组织绑定团队仍需原participant权限，团队修订变化后不能自动扩大原授权。

App入口为“团队与工作项 → 流程画布 → 执行流程”。Android使用Compose、iOS使用SwiftUI表单：选择准确保存流程，输入文本或已启用的JSON对象，填写本次费用／时长及可选token上限，明确确认列出的成员／项目／修订，再提交原Pi回合。保存编辑不会自动执行。

原准入解析和内容指纹提为共用函数，派工与回执读取采用同一规范化输入；原workspace／request派生回合ID继续复用。新只读回执函数仅从原RoomState读取：run核对原browserRequest指纹，stop核对原request/version，answer核对原question/request/text，decision核对原approval/digest/decision/notes。不建第二张运行或操作账本，不在读取回执时启动或恢复执行。

两端完整原命令先存原加密DeviceStore／Keychain，固定computer/account/device/pairing/room/grant/operation/body/request，结果未知不另建流程。原run导航指针也留在同一手机安全存储，可重开读取原回合；Pi仍持有实际运行和历史。界面区分“操作已登记”和实际流程状态；停止请求登记不等于外部效果已撤回。

人工节点按原提示／媒体报价逐次决定，信息问题支持原选项及文字答复，均回原阶段。流程人工决定不授权成员的第三方应用写入；成员应用审批继续原独立入口。网页登录／验证继续原电脑保护入口，App不接收密码或自动完成验证。

结果读取限于本配对、原执行grant与原run请求派生的回合，保留原步骤、问题、状态和总结。文件描述来自该回合原消息与快照，必须另有原团队files权限才出现下载；原普通团队附件描述也补入原快照SHA256，匹配已有PortalClient下载核对。缺原快照元数据时标记不可用并保留历史，不提供假摘要或下载链接。手机沿原下载和系统分享路径，摘要不匹配仍拒绝。

## Alternatives considered

- 将执行并入编辑授权：会让原画布分享得到模型费用及动作权限，使用独立、默认关闭的runner grant。
- 再建运行ID／回执库：原Pi已有准入指纹、回合与控制记录，直接读取原记录。
- 未知结果重新开始流程：可能重复工具或收费，原请求和原预算固定，明确续办才提交同一操作。
- 执行附带文件权限：会扩大原查看范围，下载继续独立files授权及原快照摘要。

## Consequences

本批补入两端选择流程→预算／范围确认→原回合→人工决定／信息答复→原结果／文件源码链。签名发行、真实设备／模型／账号／工具撤权与恢复、当前整合版本编译和统一验证均未执行，不据源码入口或提交宣称G01–G13全部可用。

当前用户仍要求只补源码；本批未新增或运行测试、编译、检查、App、模型、账号、驱动或部署。继续收敛额外供应商和没有实际来源的扩展。
