# 普通聊天直接派活到指定助手的项目

在 start_thread 中为明确选定的助手增加原已登记 workspace。原来源/目标项目和助手修订固定，目标在自己的目录、模型、Skills 和应用配置下准备/执行。无需为单个助手先建团队，继续复用 Pi 1.4.0 和原独立任务。

固定源码：OpenMausBot `3aec210054cd` [coordinate_bots/in_my_folder](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L174)、[inMyFolderCwd](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/bot-cwd.ts)、[真实目标线程创建](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/index.ts#L13575)。Kada 独立实现相同目标目录选择，不复制调度器。

## 受理与固定范围

新本机聊天保存 chatThreadProjects，原 start_thread 才暴露 workspace。目录复用现有 team_directory 的公开角色/原项目列表；必须原精确绝对目录、明确助手 ID/修订及预算，禁止任意目录、目录别名、混用模型、咨询和远程。目标必须与助手登记的 project 完全匹配，验证登记后才访问新目标路径。普通省略 workspace 的旧字段/哈希/继承保留。

原 ThreadOrigin 仅在跨项目时新增 workspace/sourceWorkspace，进入 createHash。已受理请求仍先回原 pin，不因后续角色编辑改模型/范围；同身份改参数拒绝。恢复以原 canonical workspace 打开，不创建消失的目录或跟随重定向。源/目标路径变化或源能力撤回不得把报告转向别处。

## 执行、确认与回传

目标仍先准备、由 owner 在目标任务确认具体方案与预算。准备信息不回来源，防止未确认的目标材料通过提问导出；目标确认后可沿原 thread_questions/thread_answer 往返信息，最终核验摘要和原任务 ID 回原聊天。只增加原来源的最小状态目录，其他项目任务/历史不开放。目标方案展示来源项目与回传归属，数据不能作为批准。

原本机 owner 在目标任务查看/确认及逐次决定应用动作；来源项目的 /plans、/approvals 和工作台项目令牌继续当前工作区范围，不跨目录授权。输出文件保留在目标目录，owner 通过原目标入口获取；本轮不新增隐式文件复制。角色的原生工具保留已选范围和本机用户权限，workspace 是执行位置，不宣称 OS 文件/命令沙箱。

验收：真实聊天工具跨目录派给登记助手→自己的模型/目录读写→确认前无源报告/文件→目标确认→信息问题接回→原文件核验与摘要回传。角色变更/重启/回执重放保持原 pin 和单次效果；错误目录/其他角色/旧 source/保护请求/自动输入拒绝；目标目录消失不重建。仅关键和原线程/跨项目/问答/报告回归，真实模型/账号未验不冒称收益。

## 实际结果

三项新核心及原线程/助手/模型/问题/报告/工作台组合共 26 项通过，无跳过，构建通过。真实 Pi 工具调用与不同 provider/high 推理、目标文件字节、确认前准备信息不回源、确认后问答/核验摘要、原 pin/缓存/close-reopen 及消失目录不重建已验证。角色工具范围仍为原本机用户权限；跨目录输出留在目标，方案和应用决定使用目标入口。新恢复不是专用 SIGKILL，独立审查/真实模型账号效果尚未验证。[记录](../../experiments/2026-11-29-cross-project-work-threads.json)
