# 本机团队图形入口

## 目标和执行代码参考

继续按参考项目补齐可使用的核心链路：在本机页面创建/修改原团队，选择明确的成员或已保存流程和预算派活，查看原消息、结果、文件及待答，完成后继续使用同一团队。

优先参考固定高 Star 项目 [OpenMausBot NewRoomPanel](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/src/components/SidebarNewRoomPanel.tsx#L8) 的成员选择到真实 createGroup，[GroupView](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/src/components/GroupView.tsx#L245) 的原问题/动作卡片与消息，[Rakazo CreateGroupForm](https://github.com/elie222/rakazo/blob/e64d73292179/apps/web/src/pages/space/GroupPanel.tsx#L146) 和 [GroupSettings](https://github.com/elie222/rakazo/blob/e64d73292179/apps/web/src/pages/space/GroupPanel.tsx#L227) 的受控表单/完整成员与错误保留。Kada 复用已安装 Pi durable 1.4.0、既有群组原执行、流程定义/审批/文件 API；不引入 UI 框架、状态库、后端平台或新执行器。

## 页面与入口

`rooms browser --workspace 路径` 经本机认证创建 `/assistant-teams?open#ticket`，使用原 createLocalBrowserSessions 的一次性票据和有限期项目会话。沿现有项目设置页的字体、颜色、间距和原生表单。列表/详情默认展示，创建或编辑时才出现完整成员表单；提交错误保留草稿及原对象，修订冲突明确要求重新读取，不自动覆盖。

成员目录涵盖已登记项目的全部可选助手，不拿一页当全集；仅显示公开 ID/修订/项目/名称/说明，不取私有指令和记忆。编辑时保留当前原 pin，即使目录版本变更或归档，也不自动更换；用户明确选最新修订才更换。成员 2–8，原无 workspace 成员字段保留，不能因显示目录而扩权。

派活选择原成员或已保存流程，显示各自成员/项目和原修订。用户填写工作说明、每次费用/时长及可选 token 上限；跨项目必须在页面确认完整范围，以原 scope 在实际受理校验。支持 context 流程的对象输入和明确原相对附件路径。保存和刷新不执行，执行成功回执只表示已受理，页面读原回合状态。显示原群组消息、流程结果、源条目及受限附件下载，有限历史可继续加载。无额外生成模型或反复让模型查询状态。

待答展示原 workflow approval 的提示、原输入/前步结果和摘要，approve/reject/备注经原决定 API；动作批准展示原成员/原参数/摘要，仍需该次动作决定。原 browser request 使用既有接管/回交/拒绝控制；不把普通文本代答登录。页面可见、原回合仍活跃时每两秒只读原状态，不调用模型；提交、编辑或页面隐藏时暂停。不改变待答身份时保留原备注控件；只提交最新读取结果，刷新不重置在编辑/派活中的草稿，不自动决策或增加长期权限。暂不提供流程画布/定义编辑和日程编辑，这些已存在的聊天入口保留。

## 访问、提交与恢复

浏览器会话固定原 canonical workspace，Host/Origin、票据交换、会话 scope 和具体原群组每次验证；页面令牌不等同全 daemon token。不能跨项目根读写其他群组，不开放配对授权管理或任意路径读取。附件使用原消息/编号/固定字节，下载走会话 Authorization，不在 URL 暴露 token。

创建、修改、派活均携带页面原 requestId。创建重用原 deterministic Task ID/creationHash，修改沿原 roomEditReceipts 和 atomicJson，保留 chat 原来源校验；页面授权作为独立内部 scope，不伪造聊天输入。派活在原 RoomState 保存本次页面提案摘要；原请求已受理时先核对摘要并重放原 turn，定义或团队之后变更不重建。相同 requestId 不同内容冲突。重试保留原请求内容/身份，配置刷新不重复派活。已存流程首次受理固定完整定义与对象输入，原总预算和逐次动作审批不变。

## 验收和限制

少量真实 Pi/API 场景：票据/项目/Origin 拒绝、原创建/编辑回执、跨项目范围、实际文件/附件、保存流程/人工决定及后来定义变更的派活重试。用已安装 agent-browser 驱动合成本地页面完成创建→编辑→派活→真实结果/附件，验证冲突保留草稿、人工决定和窄屏可操作。只跑核心和受影响回归，产物与事实记录不含私人数据/长期 token。

图形流程设计、跨主机团队和多用户组织继续保留差距。浏览器合成验收不证明真实账号、实体设备或模型质量；不把此页面当作全能力对齐完成。
