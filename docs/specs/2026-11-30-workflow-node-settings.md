# G08 节点模型、推理强度与系统指令

状态：源码已写入；全部未测试、未编译、未检查，运行服务未更新。

## 代码出处

[Suparagent f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc](https://github.com/Anil-matcha/suparagent/tree/f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc)：

| 原代码 | 本次适配 |
| --- | --- |
| `backend/app/schemas/workflow.py` 的 AgentStep.model、LLMStep.model/effort/system_prompt | `WorkflowMemberStep.model/effort/systemPrompt`；Agent/LLM 选择模型，LLM 另选推理强度与补充系统指令 |
| `backend/app/services/workflow_service.py` 的模型/effort 传入 `create_thread`，以及 system_prompt 拼接任务 | 复用现有 Pi 成员席位，以原成员版本/项目和节点配置派生席位；通过 Pi `configure` 固定模型、推理与指令，不复制 Python 运行器 |
| `frontend/components/workflows/WorkflowCanvas.tsx` 的 availableModels 和节点模型编辑 | 现有团队页读取 Pi 本机模型目录，编辑节点配置并保留不可用旧选项供用户明确修正 |

原始源码、Apache-2.0 许可和适配说明沿 `third_party/Suparagent/WORKFLOW-SOURCES.json` 保留。本批未执行来源完整性检查。已阅读本机 Pi 公开 `configure` 文档及类型：模型、推理、指令和工具随原会话保存，准备请求时固定；不另建模型调用器。

## 原生合同

Agent/LLM 节点可填写 `model: { provider, modelId }`。LLM 可另填 `effort`，使用原 Pi 支持的 off/minimal/low/medium/high/xhigh；`systemPrompt` 最多 16000 字符，不覆盖成员原人设、Skills 和宿主规则。新模型未指定 effort 时采用 off；未指定模型/effort 时沿成员原配置。模型与推理组合在保存和实际受理时由本机原目录确认，不探测账号或调用服务。

示例节点：

```json
{
  "type": "llm",
  "memberId": "原团队成员 UUID",
  "title": "审阅结果",
  "instructions": "根据前一步公开结果给出结论。",
  "model": { "provider": "已安装 provider", "modelId": "已安装模型 ID" },
  "effort": "off",
  "systemPrompt": "列出事实和仍缺失的证据。"
}
```

存在设置的节点使用现有 `RoomState.seats` 和原 Anchor/Pi conversation；原成员版本、项目及配置摘要决定身份。配置不同的节点不会改动同一成员的长期配置或另一配置的会话；配置相同可以沿原机制复用历史。普通成员步骤、动作、条件、人工与结束不接受这些额外字段。旧步骤和旧原生席位不迁移、不删除。

首节点及成员→成员、人工→成员、控制→成员的交接均选取已固定配置的原生席位；已声明配置的席位缺失时明确拒绝，不退回其他模型。原工作流定义在受理后保持固定；后续编辑不改变当前已受理工作。

所有席位仍计入原 Pi 用量与同一回合总预算/时长/访问上限。LLM 节点配置空工具，Agent 仅沿原成员工具/浏览器/应用范围，每次写入仍需原动作审批；节点字段不提供 approval_mode、凭据、权限、项目、工具或预算覆盖。供应商费用仍依原 Pi 目录估算。

## 入口与能力快照

- 原本机团队页的 Agent/LLM「节点模型设置」。GET `/assistant-teams/workflow-models` 只读本机目录，不调用 provider。
- 新本机聊天固定 `chatWorkflowNodeConfig: true`，其 `team_workflow_save` 接受新字段；`team_workflow_models` 提供带 provider/search/offset 的有界目录。旧聊天没有该能力，工具 schema 和保存/读取/运行/例行受理均不扩权。
- 原 owner 保存、正常聊天派工和例行工作流使用同一已固定定义与原生回执，不新增调度器或数据库。

本批没有真实模型、账号、浏览器、依赖安装、服务重启或部署。准备的验收源码尚未执行，不能据此声明可用。触发节点及实际原生绑定的后续源码见同日 workflow-triggers spec，同样全未验证；其余文字/自由绘图/媒体端口和 G08/G01–G13 统一验收仍待推进。
