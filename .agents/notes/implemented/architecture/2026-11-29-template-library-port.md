# Agent Note: 便携模板包沿上游门禁进入本地目录

Status: implemented

## Problem

G13 需要可以跨用户交付的助手、团队和 Skill 模板。只保存名称或链接不能保留真实源码、辅助文件和格式校验；直接把外部包变成执行中的角色又会混合模板内容与授权。

## Decision

移植 OpenMausBot 固定 Apache-2.0 的实际包/文件夹门禁、`createTeamTemplates` 和 `memberFromAgent` persona 映射。14 份原始文件按 Git blob 核对并保留，必要 import-path、常量提取、文件 IO 和格式依赖改动列在 `third_party/OpenMausBot/SHARE-SOURCES.json`；没有复制其 Agent host 或 enterprise 服务。[来源及接口](../../../../docs/specs/2026-11-29-template-library-port.md)

本机 owner API/CLI 把经原 `trust: file` 门禁的包保存到目录，独立于原历史与角色配置。预览的摘要绑定规范化便携文件夹的路径、大小和 SHA-256；替换和导出再次读原文件并校验当前摘要。出站只写明确的新目标，原 Workspace 检查目标路径，原 writer 保留 Skill 辅助文件及图片格式。

目录替换/撤回沿原实现保留一份 previous。已存在而解析失败的索引明确报错，不能复制原库的“看作空目录后覆盖”分支。模板中声明的发布者按上游 file trust 处理，不能当作当前用户的身份或审批。

显式安装请求另行选择原角色 key、名称、工具、Skills 与新群组成员，沿原 Assistants 创建回执、Pi SkillStore 和 browserRoom 创建。原项目和完整请求摘要绑定安装回执；源文件固定到目标工作区，原 Skill 源版本在复制前再次检查。当前业务进度只记录原服务产生的 ID/版本，不增加执行器、消息总线或模型调用。完成表示选定组件，未安装的来源功能逐项返回。

与[Skill 编写和发布](../feature/2026-11-26-skill-authoring.md)部分重叠：原记录维护 Pi SkillStore 的本地安装/执行边界，本篇维护外部模板目录及显式选定组件安装。具名范围、团队、例行与工作流记录保留独立职责，没有被吸收或过时的提案。

## Alternatives considered

另写 Kada 专属 JSON 格式能减少要移植的解析代码，却失去成熟包的秘密、引用、图片及辅助文件检查，也不能读取原项目模板。直接引入上游完整 host 能使用其安装器，但替代了原 Pi/任务/角色配置。保留纯解析和原目录实现，薄接 owner 入口，可以先提供可交换、可审阅的真实包，同时把实例化继续留给原 Kada 服务。

照搬原安装器的出错回滚可以保持“全有或全无”，但 Kada 已有独立角色和 Skill 事务，回滚删除可能误伤提交后被用户编辑的配置。保留原服务受理回执和最小业务安装进度，按原请求继续；后来项目或角色改变则明确拒绝，不猜测新版本或删除用户配置。仅靠预先读文件摘要会留下审阅后改 Skill 字节的窗口，因此在原 copy/版本门禁增加可选源版本参数，原调用不传时语义保持不变。

## Consequences

目录可通过[组织资源策略](2026-11-29-organization-resource-access.md)向当前受众提供预览和有独立 files 许可的完整便携包；配对侧保持只读，原安装仍由 owner 明确选择工具和目标项目。

真实便携模板目录能保留并导出来源格式；目录写入不改变原任务、角色和授权。另一个 owner 显式请求可以安装选定角色、Skills 和新群组，原活跃会话仍需明确刷新名单。来源连接、日程、种子记忆、外观等尚未映射，远程安装和跨主机目录仍未提供。原 previous 只有一份，尚无回滚 API；Skills 沿原 owner 管理目录与禁用规则，不能覆盖 authored Skills 或静默启用被禁用版本。

TypeScript 编译通过，功能用例按用户时序未执行；目录往返、版本变化、撤回、受保护文件及原功能回归都留待整批验收，不能据此声称完整 G13 完成。
