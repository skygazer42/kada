# 已确认 Goal 的原同事只读应用咨询

原 assistant_assign 的 consult=true 可在新 Goal 上明确 applications=true，读取已选同事原有的 MCP/邮箱/日历只读资料后给建议。沿原 AssistantWork/seat、Pi 子会话、总预算、停止和报告，不另建咨询线程或预算。默认 consult 仍只有原文件读取；普通工作和历史任务不变。仅原 Goal 已选协作者及其原项目范围可用，不追加任意角色/目录权限。

固定参考 OpenMausBot `3aec210054cd` [coordinate_bots consult/thread/rework](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L174)、[原受理/standing 归属](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime-coordinator.ts#L263)、[咨询 envelope 快速核对与数据边界](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime/envelope.ts#L125)。应用复用原 MemberApplications 和 Suparagent `f2ae9d0f5cc4` [当前许可/账户与实际派发](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/composio_bridge.py#L358) 的边界原则，不开放其写模式。Pi 1.4.0 原 configure.tools、native tasks/ownership、registry、submit、usage 和恢复直接沿用。

新 TaskMeta assistantConsultationApplications 才让模型 schema 和后台 claim 接受 applications；只能和 consult=true 同用。只读视图从原完整接收者 MemberAppPin 去掉 approvalMcp/gmailWrites/calendarWrites，再按父角色 ceiling 取交集，不因删掉专用邮箱标记而扩大原始 MCP 权限。原模型/角色/项目/Skills/输入文件保持 pin，应用只读仍依据原服务合同和当前许可，不承诺任意第三方实现无副作用。

原应用注册表为新 Goal 的已选角色提供只读视图，不传动作审批回调；恢复时从原角色快照确定同一视图，不读后来角色配置。模型硬工具集合只含 read、原应用读取及原 Pi 发现/结果分页助手。写入、需要逐次审批的工具、浏览器、命令、再次派工、提问或请求凭据都不开放。应用在原工作活跃、当前原 ToolTask、原 Goal epoch/预算和现有项目/连接许可复核后才派发。

原 intent/work/seat 保存 applications 标记，只有实际 true 才扩 fingerprint 和 standing key；旧普通工作、文件咨询哈希不变。不同咨询/工作/应用模式即使工具相同也不混用历史，显式 conversation 只能复用兼容模式。rework 继承原模式/工具，不允许把文件咨询升级为应用咨询；报告、引导、停止和恢复不能扩权或补子预算。原 claim 用可信只读工具表再验证调用范围，不能只靠模型不可见隐藏动作。

父任务沿 assistant_result 收原建议和模式，可据此继续自己的实际交付；建议不等于 Goal 验证或动作批准。大型读取沿 Pi 原 tool_search 和原结果缓存分页，不新增第二份全文或查询引擎。停/撤权后不再查询，普通工作和其他同事继续原合同。

关键验收：已确认原 Goal 先文件咨询再显式应用咨询，二者历史不同；对方在其原登记项目读取文件和本地 MCP，真实 write/bash/原来源路径/再次派工/需审批工具调用拒绝，父任务取得原建议并写实际文件。文件咨询不能 rework 加应用。保存原查询后 close/reopen 和目录编辑保留 pin，不重复已完成查询；原应用变需审批后 rework 不再派发、无自动批准。旧能力和后台伪造动作 claim 拒绝，兼容 key/回执和原声明保持。仅必要核心和受影响回归，真实账号/模型质量另验。
