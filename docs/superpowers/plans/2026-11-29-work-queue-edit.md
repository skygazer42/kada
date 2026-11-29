# Work queue edit implementation plan

> 内联执行，沿原队列和原工作台交互，不增加调度/状态库。

**Goal:** 同一待办保留身份，未开始时可改要求/预算及调整相邻顺序，实际按新定义交付。
**Spec:** [编辑与排序](../specs/2026-11-29-work-queue-edit-design.md)
**Files:** src/task-threads.ts（动作/投影/顺序版本）、src/runtime.ts（原事务和回执）、src/server.ts/workbench-access.ts/page.ts（薄路由与原样式弹窗）、原测试和 Note/矩阵/记录。

- [x] 新 HTTP/native 流程先 RED：改 blocked 项、不回退身份、顺序/重启/新预算交付、started/旧版本拒绝；原 source 工具编辑/移动。
- [x] 原变更函数扩展 edit/up/down，保留旧 cancel/retry 指纹与语义，双版本并发保护。
- [x] 原工作台编辑弹窗与相邻操作，保存失败保留输入、局部忙碌、真实分页邻接。
- [x] 核心/受影响回归、构建与真实页面验证。
- [x] 文档及提交前检查。交付使用 Fork 功能分支并正常推送，不提 PR；完整能力目标继续。

实际 17 项相关组合通过；补充跨页移动断言后的 4 项核心再次通过。Chromium 复现并修复成功请求 ID 在顺序回原状后被误复用的问题；上移→下移→再上移、取消草稿、保存新预算、原任务/C/B 修订版依次确认和真实文件交付通过，390px 无溢出。详见[验收记录](../../experiments/2026-11-29-work-queue-edit.json)。真实模型仍受此前 provider 402 余额不足限制，不据合成模型宣称在线质量通过。
