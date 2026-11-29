# Assistant current-work stop implementation

沿已授权核心能力对齐内联执行。上一轮 ef3ade4 已完成编辑/排序并推送；当前工作区干净，源 E:/kada 不动。

**Spec:** [停止当前独立工作](../specs/2026-11-29-assistant-work-stop-design.md)。复用 Pi 1.4.0、原 Goal/ThreadReports/队列和应用清理。

- [x] 先写核心 RED：当前停止/后续文件、版本和原回执；保存后恢复/暂停；新 owner 聊天工具与原审批失效。
- [x] 原队列动作增加 stop/current 投影；原事务保存 interrupted 与停止事实，恢复先清理，再按原预算准备下一项；回传无核验成功声明。
- [x] scoped owner/API、原聊天和原工作台贯通，清理状态与显示采用原数据。
- [x] 核心与受影响回归、构建、真实页面；原 Note/矩阵/实际证据和提交前检查完成。交付使用 Fork 功能分支并正常推送，沿用户已有授权同步界面会话，不提 PR。

实际原 28 项相关组合通过；最终 5 项停止核心及当前状态展示共 8 项再次通过。真实页面与文件证据见[验收记录](../../experiments/2026-11-29-assistant-work-stop.json)。完整能力对齐继续，真实在线模型仍因既有 402 余额不足未验。

重点核对初始工作没有 workQueue 项、清理前重启、paused 不派发、旧 stop 回执不会中断下一项、旧确认/在途应用效果不会被当作成功。
