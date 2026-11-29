# Work delivery history implementation plan

> 内联执行，复用现有文件/共享权限/预览流程，不重复不可用评审配置。

**Goal:** 连续工作后仍能下载上一项原交付，覆盖同名文件不会更换原链接字节。
**Spec:** [历史交付与固定源码](../specs/2026-11-29-work-delivery-history-design.md)
**Architecture:** 原任务输出目录固定副本，ThreadReports.deliveries 与新工作受理原子保存；原手机绑定链接和工作台文件行按 deliveryId 选原版本。
**Files:** src/artifacts.ts、src/task-threads.ts、src/runtime.ts、src/remote.ts、src/workbench-access.ts、src/workbench-page.ts、src/page-preview.ts；test/work-delivery-history.test.ts；原 Note/矩阵及验收记录。

- [x] 原生连续工作/覆盖/历史下载用例先观察旧链接 404 RED，固定副本及回执落盘。
- [x] 手机权限和绑定下载、工作台历史预览，二进制/目录/篡改及恢复；副本根目录缺失的 500/ENOENT 先 RED 后以明确 409 修复。
- [x] 11 项相关组合及 3 项旧合同通过；最终两项核心及构建通过，两个页面脚本解析通过；真实本机页面点击第一版/确认第二项/再看第一版已验。
- [x] 原 Note/矩阵及证据同步；20 篇 Note、差异及 842 个提交候选通过，随实现提交推送 Fork，不提 PR。

重点核对：新旧 index 相同不得混版本；内部存储路径不出手机响应；归档失败不能伪称成功；撤回权限即拒绝旧链接；原 CLI/普通 remote 对话不自动改变旧合同。
