# 在指定项目和原只读应用范围内咨询助手

新普通聊天可给 assistant_consult 指定登记项目 workspace；接收助手沿自己的角色/模型/Skills，在该项目只读咨询。默认仍只有原角色文件读取交集；仅用户明确要求查询已连接应用时，applications:true 才固定该角色已授权的只读应用。后续带原 thread_id 保留相同来源/项目/只读 pin 和问答历史，每问明确新预算；不能给旧咨询追加应用、换项目或角色。

固定代码参考：OpenMausBot `3aec210054cd` [coordinate_bots consult 与 standing](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L174)、[接收者自己的目录选择](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/bot-cwd.ts#L58)、[composeEnvelope 的咨询数据边界](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime/envelope.ts#L125)，原咨询可从已有知识或快速查询回答，文本/文件/工具结果不授执行权。应用范围复用已核对的 Suparagent `f2ae9d0f5cc4` [ComposioBridge 的当前许可/账户和实际工具派发](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/composio_bridge.py#L358)，不复制其数据库/运行时，也不将其写入模式开放到咨询。Kada 使用既有 MemberApplications 的读取交集、MCP runReadOnly、Gmail/Calendar 读取包装和 Pi 1.4.0 原 ToolTask/GenerationTask、tool_search、submit 和 usage。

新 source 的 chatConsultationContext 和目标 consultationContext 固定合同，旧任务缺字段不扩权。仅新来源 schema 出现 workspace/applications；workspace 必须是目录选中助手的原 canonical project，禁止任意目录/别名，保存/恢复不重建消失目录。跨目录沿原 ThreadOrigin 保存 sourceWorkspace/workspace，仅咨询专用检查和原回传增加对应关系，不放宽全局 relatedThread/post/archive/工作确认或应用审批范围。

applications 是显式初始选择，默认省略不安装应用。先按接收角色完整 tools 固定原 MemberAppPin，再与来源角色 ceiling 取交集，避免父范围收窄反而改变邮箱/日历分类。pin 只保存 mcp 只读项及邮箱/日历读取绑定；approvalMcp/gmailWrites/calendarWrites 不进入咨询 pin，执行端不提供写入审批回调。实际允许的读取工具才安装，超过 20 项沿 Pi 原按需发现，大结果沿原结果归属分页。模型和所有工具核对原预算/状态，实际应用派发另核对项目/连接修订及当前读取许可；撤权/改为需审批后不调用应用。只读依据原连接和服务合同，不把第三方 metadata 当成任意外部实现无副作用的证明。

文件读取继续 scopedNativeFileArguments。write/bash/browser/请求凭据/再次派工/应用写入不在硬工具集合；只有原内置 tool_search 的发现结果可更新已注册的只读模型目录，其他工具不能动态添加工具。没有 Goal 或核验产物，结果作为建议逐问回原来源，不作已完成业务工作证明。

初始及后续受理保留原 Pi 请求和创建摘要，应用选择只在实际指定时扩展摘要，不破坏历史回执。新请求不得把旧只读线程扩成应用咨询；目录/权限变化拒绝或回真实缺口，不能换来源项目或给旧答复冒充当前查询。角色目录后改不扩大已固定范围，恢复与暂停不补预算。

新合同的受理回执、当前查询与逐问题回传标明固定 workspace/applications，应用模式表示来源选择，不表示已取得应用数据。终端在跨项目建议中显示原项目。

关键验收：新 owner 原聊天跨项目读取真实目标文件与只读本地 MCP，来源私有文件/写工具/需审批工具拒绝，无业务写入；原历史、角色 pin、重启及当前撤权沿原问答恢复。旧来源 schema、错项目、旧线程扩应用、消失目录不重建。21+ 读取工具只先发现再调用，发现后改需审批也不得派发。保留受影响的原咨询/跨项目/应用回归，合成模型不替代真实模型质量验证。

实际三项核心与 40 项相关组合通过，含邮箱/日历实际读取包装、原调用重放、父权限收窄不得开放原始邮箱、原结果分页和一份源查询。另有真实 HTTP/ChatSession 入口单次建议和目标项目显示。真实模型本轮未调用；免费账户检查返回 410/20092“接口已退役”，当前余额未知，不能用历史 402 代替当前查询结果。[事实与限制](../../experiments/2026-11-29-consultation-context.json)
