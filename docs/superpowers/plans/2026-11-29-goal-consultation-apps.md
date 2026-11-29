# Goal consultation app implementation

内联执行原授权核心能力对齐，基线 8e32cfb，源 E:/kada 不改。合同和固定源码见[Goal 应用咨询](../specs/2026-11-29-goal-consultation-apps-design.md)。

- [x] 核心先 RED：原 Goal 文件/应用两模式、角色项目和实际交付；重启/rework/撤权；旧能力及 claim 硬边界。
- [x] 原 MemberAppPin 提取共用只读视图，原运行时为已选角色注册；新 Goal capability 接原 assistant_assign，不改变旧任务。
- [x] 原 intent/seat/work/回执增加显式应用模式，claim 读取可信只读工具表；模式 key、rework、停止和恢复沿原原生机制。
- [x] 聚焦与必要回归/构建，原 Note/矩阵/事实记录与提交检查；交付沿 Fork 正常推送和既有界面会话同步，不提 PR。

重点：完整接收者先分类、父范围后过滤；只读视图无写入口；新标记仅在实际应用模式进入哈希；旧成功回执不能触发新查询；原 Goal 总预算不被拆开或恢复补给子任务。

实际验证：聚焦 26 项及必要组合 76 项通过，构建通过；20 篇 Note 的目录/格式和归档校验通过。合成多轮调用的 100,000 token 整 Goal 限额曾正常触发 budget_limited，夹具改用 500,000 token 后完成，原预算和单 Runtime 任务断言保留。生产预算检查未改。详细事实及未验项见[验收记录](../../experiments/2026-11-29-goal-consultation-apps.json)。
