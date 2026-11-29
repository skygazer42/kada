# 工作台的助手队列

用户打开原助手工作线程，可直接查看当前和后续工作、完整要求、预算与阻塞原因，取消未开始的一项或重试受阻准备。沿用原工作台卡片、按钮、短期 workspace 会话及原队列，不新增 Agent、调度或状态库。

固定参考：OpenMausBot `3aec210054cd` [RoomQueueList 原队列状态](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/src/components/RoomQueueList.tsx#L7)、[QueuedComposerMessages 用 queueId 逐项取消](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/src/components/ComposerQueuedMessages.tsx#L161)。实施独立适配 Kada 已有 ThreadReports.workQueue、queueOperations 与原准备/确认流程。

队列仍由目标任务拥有。新增 owner 队列读取/决定薄 API，原工作台将项目 scope 传入运行时复核；workspace 令牌不能变成 daemon owner，也不能操作其他项目/远程/room 的队列。模型入口继续要求原 source placed owner input，UI 入口使用已认证的本机点击；两者共用同一修改函数。来源已转成自己的 Goal 也不妨碍用户直接管理独立目标。手机分享不新增队列修改权。

每项展示已开始/queued/blocked 事实。started 表示已接入当前目标，可能仍在准备或待确认，不称已经执行。只取消 queued/blocked，重试只接 blocked 且目标 active/未归档。每项带绑定目标、原要求、状态/尝试和父控制的 stateVersion；决定带原 requestId/stateVersion，当前事务校验，稳定回执先于后来的状态校验返回。丢响应重试不能重复取消、再次激活或补预算；同 requestId 改决定拒绝。

每页 20 项，总数/页/记录在同次响应提交。分页读取保留旧页面并标记读取，失败保留旧页；不同任务、查询页及旧请求不能覆盖新选择。单项操作只锁定该项，失败就近显示并读回最新状态，原请求 ID 保留供重试。当前/待办都没有时显示真实空态。父任务完成但仍有待办时沿原轮询刷新，不启动模型。旧同版本后台通过 workbench-queue capability 拒绝新 CLI 链接。

核心验收：从真实普通聊天排入原 Pi 工作，页面/API 显示原预算并取消一项，保留另一项与原确认。来源转为 Goal 后 UI 仍可操作目标；原目标完成后人为注入准备启动失败，显示真实 blocked，页面重试沿原输入恢复、需新确认、只写一次。invalid session、越项目、daemon API 越权、旧状态、变参及重复请求核对；重启保留决定。实际浏览器点击和窄屏操作验证；真实模型/实体设备与独立审查不据此推断。

实际已验：2 项 HTTP 核心包含在 15 项相关组合中通过，构建/页面脚本解析通过。agent-browser 实际点击取消 A、确认初始项、在 390px 页面重试 B、再确认 B；原文件与 B 各写一次，A cancelled/B completed，队列空态正确且无横向溢出。浏览器和合成服务正常关闭。当前仅本机原目标工作台；未增加手机队列修改、待办编辑或重排。[证据与范围](../../experiments/2026-11-29-workbench-work-queue.json)
