# 保存的团队流程按日程和事件执行

继续核心能力对齐：用户可在普通聊天里将已保存的团队步骤链安排为一次、每日或每周执行；Owner API 可沿既有 cron、间隔、事件和变化预检规则启动同一流程。保存不立即执行。每次输入使用规则 objective，结果与文件留在原群组，历史保留真实 room/turn 和流程版本。

## 源码依据与边界

- [Suparagent 正式 webhook 入口](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/routers/workflows.py#L148) 调用 [同一个 start_run](https://github.com/Anil-matcha/suparagent/blob/f2ae9d0f5cc4/backend/app/services/workflow_service.py#L173)，启动既有步骤执行。这里吸收正式启动链路；未核实其日程字段已接上流程调度，不能以字段存在宣称等价。
- [Rakazo schedule_create](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/runs/tools/run-tools-tasks.ts#L210) 固定原线程；[wakeRoutine](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/runs/assembly/run-routines.ts#L204) 在实际受理时选择原目标，定时结果保留原归属。
- Kada 复用已安装 Pi durable 1.4.0 的持久任务、睡眠和恢复，以及现有 LocalRoutines、sendRoomMessage 和成员 Deliver。无新增依赖、数据库、调度器、模型调用或工作流内核。

## 契约

`RoutineInput.workflow` 是可选 `{id, revision, scope?}` 引用，仅允许 `action: room`。scope 沿现有团队格式保存全部原成员的 id/revision/workspace。群组修订必须等于定义 roomRevision，目标 memberId 必须是首步成员。保存、更新和恢复暂停规则时验证当前流程引用；新发生项受理时再次验证。流程修订改变后必须显式更新规则，不自动追踪最新版。

新的聊天保存 `chatRoutines: workflows`，扩展 routine_create/update 的 workflow 参数；旧 true schema 不增加参数。发现定义复用 team_workflows，跨项目范围复用 team_list。workflow=null 可在编辑时清除流程，回到原成员消息；省略保留原设置。仅原 owner 输入能管理，报告或外部内容不能授权；来源聊天必须已有完整团队流程能力。

规则只保存引用，不复制定义仓库。第一次受理在宿主原 changes 队列读取并固定原流程，交给既有 RoomWorkAdmission.workflow。原 turn 已存在时优先接回，不因后来定义编辑、群组更名或规则暂停而重建执行。流程步骤、条件、限次返回、角色工具、逐次审批和一次运行总预算沿原机制。

跨群组读取流程的验证在规则事务外执行，防止与群组事务内的最终规则受理检查形成锁反转。规则事务仍检查原目标、版本和回执；运行时最终规则检查仍在原群组受理事务内。保存/更新/控制的稳定回执优先于新定义检查，重复请求不被后来编辑改写。

## 验收与限制

重点验收聊天安排后定时运行完整条件步骤、重启后 Run now、事件重复去重与前步结果/真实文件；编辑中运行保留旧定义而新触发拒绝旧引用；跨项目 scope、旧会话及无效目标拒绝；原效果已保存但规则未回执时实际 SIGKILL 后接回原流程一次。只跑聚焦和受影响回归。

事件聊天配置、独立人工流程节点、任意 JSON 路径、画布和真实账号写入不在本增量范围。合成模型及本机效果只证明宿主链路，不证明模型判断质量或真实应用收益。能力对齐总目标仍未完成。
