# 原任务按已授权助手目录选同事

新本机 chat/run 可用 assistantDirectory=project 或 registered，分别固定当前项目或所有已登记项目中未归档同事的当前修订，再由原 assistant_directory/assistant_assign 按需选择。用户不再逐个抄助手 ID。指定协调者时排除自己；没有可用同事明确拒绝，不自动降级。省略仍沿原手工选择或无同事合同，不能同时给 collaborators 和目录范围。

固定参考 OpenMausBot `3aec210054cd` [list_bots 的实际目录请求与角色/模型/部门返回](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-call.ts#L353)、[真实队友及目录派工参数](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L169)、[接收者工作目录选择](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/bot-cwd.ts#L58)、[原 standing 工作归属](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime-coordinator.ts#L263)。本项目适配为用户明确授权后的一份固定目录；不把参考实时目录当作历史任务可以自动获得新角色的理由。Pi 1.4.0 原工具配置、子会话、ownership、submit 和恢复不改。

owner POST /v1/tasks 接 assistantDirectory；CLI 新 chat/run 用 --assistant-directory project|registered。原 ChatSession 和 runChat 传入同一选择并检查新 daemon capability，旧后台不能静默丢掉范围。仅新本机直接任务、显式已有工作区和 workers>0 可用；远程、例行、工作项、群组、咨询和已有独立线程不借此扩大范围。绑定已有会话时不能追加目录授权。

创建先校验范围与原参数，稳定 ID 重放在重新读取目录前完成。新受理再从 Assistants.directory 读取当前范围，排除归档和协调者，沿原 pinParticipant 固定每个角色的模型/推理、指令、工具、Skills、应用及已有浏览器。registered 包含原登记项目的 canonical workspace；不存在项目或无法固定的角色明确失败，不创建目标目录或偷偷跳过。手工选择仍最多16位；目录快照完整保留，按原分页查询，不被16位截断。

元数据只增加 assistantDirectory 枚举，原 collaborators 保存完整固定快照；原工作/seat/key、审批和停止不加第二套状态。新字段仅实际选择时进入 creationHash，旧请求摘要保持；相同原 ID/范围在目录后来编辑或新建角色后仍返回原任务，不重选。普通聊天可先直接回答，只有用户实际工作请求和原确认后才派活。准备说明把真实目录范围和数量加入原 scope，纳入原 briefDigest，所有原方案视图都能核对。

执行阶段仍由原 assistant_directory 按页返回固定角色，再用原 assistant_assign/consult/rework 和总 Goal 预算。目录有很多人不表示必须派发，多余角色只保存配置，不启动 Pi 会话或模型。原接收者和父来源工具交集、项目目录、文件投递、当前应用许可和逐次写审批不变；源模型不得通过目录扩大后来的角色/工具权限。恢复、配置编辑及新角色加入不改变本会话快照。

验收：原普通聊天带 project 范围，问候不建 Goal/不派工；17位目录跨页选择一个同事，后来目录编辑和新建不入原范围，确认后实际建议/文件交付且总预算不变。真实 CLI run registered 选不同项目同事，协调者不自派，重启后读其原目录、写产物、原附件回源核对交付。原 ID 重放不重选，空目录/未知值/混合方式/缺目录/禁止来源拒绝；旧默认无目录，CLI/聊天对旧 daemon 不发创建请求。仅关键及必要回归，不据合成模型声称完成率或成本更优。
