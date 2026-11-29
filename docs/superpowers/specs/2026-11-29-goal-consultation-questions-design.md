# Goal 同事咨询的原问题回交

新本机 Goal 的已选协作者在 consult=true 的文件或显式应用咨询中，若原角色和来源工具交集允许 assistant_ask，可用原工具澄清缺失信息。原来源可通过 assistant_answer 提供已有信息，owner 也可沿原工作问题 HTTP/终端入口回答；信息不能批准动作、改变工具或增加预算。当前 Goal 内咨询拒绝 assistant_ask，虽然普通协作已有完整问题保存/回交/恢复，这次只接通原流程。

固定参考 OpenMausBot `3aec210054cd` [coordinate_bots answers](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L174)、[实际 needs_input 结果](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime-coordinator.ts#L665)、[原停放回答恢复](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime/runtime.ts#L636)、[来源问题和信息权限](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime/envelope.ts#L187)。已核对 Pi 1.4.0 的 tools、native task ownership、submit requestId 去重与恢复，直接复用原 AssistantPeers、QuestionNotice 和 assistantInputTask。

新 TaskMeta.assistantConsultationQuestions 才开放咨询的原 assistant_ask 交集。原角色没有该工具或父来源没有权限时不提供；claim 在后台再次核对 capability，不能只靠隐藏 schema。旧 Goal、旧普通工作和文件/应用咨询的原 pin、hash 与已受理回执保持，原新请求的 effective tools 已足以区分历史，不增加另一种会话或问题存储。返工沿原原工具列表，不能补入后来工具。

问题保存到原 AssistantWork.questions，保留原 work/native submission/notice ID；未回答时不捕获终态。回答和指导由原输入任务排到确切工作，保存回答或丢回执后恢复不重复派发。原来源的自动问题通知保持信息属性，不能扩大接收者范围。每份咨询仍是一份原 work；多次澄清最终回到 assistant_result，由父任务继续实际文件交付。

read、assistant_ask 和原显式只读应用工具之外的能力仍禁止：write/bash/其他来源私有文件/assistant_assign/assistant_answer/assistant_guide/凭据/浏览器不可借回答获得。原 Goal epoch、总预算、停止、撤权、原项目目录和 Pi 会话归属继续在执行边界复查；回答及重启不更新总预算或截止。应用许可变化后再查询拒绝，原已保存结果仍是资料。

验收：实际 HTTP 建 Goal/确认，跨项目同事两次提问，来源沿 assistant_answer 回答第一项，终端展示并回答第二项；读真实文件、强行动作拒绝，父任务真实文件交付。显式应用咨询实际查询后待答，close/reopen 与角色编辑保留原问题和模式，owner 回答重放无额外查询，撤权后原查询拒绝。历史任务拒绝提问、claim 能力/父角色交集硬边界。只跑核心及受影响回归，真实模型/账号收益另验。
