# Consultation context implementation

内联执行已授权的核心能力对齐，基线 709c39b。Spec：[咨询项目和只读应用](../specs/2026-11-29-consultation-context-design.md)。不修改 E:/kada，继续 Fork。

- [x] 核心先 RED：跨目录真实文件/MCP、禁止写/来源文件；固定 pin/历史/重启/撤权；新来源/原线程/目录边界及大型工具按需发现。
- [x] 原咨询 schema/元数据和 create 受理接 workspace、显式 applications，保存原只读 MemberAppPin，不改变默认及历史工具范围。
- [x] 咨询专用关系和原回传/后续问答接通；原 MemberApplications 和 Pi tool_search 接到原 consultationExtension 的硬工具集合和预算检查。
- [x] 三项最终核心、40 项受影响回归、构建及真实 owner HTTP/ChatSession 入口问答；原 Note/矩阵与证据同步。
- [x] 提交前检查。交付沿 Fork 功能分支正常推送，并按用户已有授权同步界面会话，不提 PR。

自查的父范围收窄反例先验证实际原始邮箱调用意外成功，再将原角色先分类、父范围后取交集改到原 pin 落点；最终实际调用拒绝且无 RPC。当前免费账户接口 410/20092 已退役，余额未知，未发模型生成请求。详见[事实与限制](../../experiments/2026-11-29-consultation-context.json)。

自检重点：应用选择只能初始显式启用；后续不能换项目/工具，撤权在实际派发前核对；原 source 工作权限不因跨项目咨询扩大；大型 MCP 只发现咨询已注册的只读工具，不把模型目录隐藏当成禁用写入。
