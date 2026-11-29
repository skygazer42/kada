# Goal 咨询提问实施

基线 82da48e，沿用户既有核心开发授权内联实施。[合同与固定源码](../specs/2026-11-29-goal-consultation-questions-design.md)。不改 E:/kada，不提 PR。

- [x] RED：HTTP/原终端与来源两次回答、真实跨项目文件交付；显式应用原查询/待答后恢复/撤权/回答重放；旧任务与 claim 交集拒绝。
- [x] 原 TaskMeta/assistantPeersExtension/AssistantAdmission 传新能力，仅在原 pin.tools 和父范围内开放 assistant_ask；claim 对新受理复核，旧回执不变。
- [x] 原问题、输入、停止及报告继续沿既有实现；提示说明信息权限，必要回归/构建、自检及原 Note/矩阵/验收同步。
- [x] Note/候选/diff 检查通过；交付沿功能分支正常推送 Fork和既有界面会话同步。

共享接口：新 capability 只控制咨询的 assistant_ask；实际 seat.tools 决定调用、历史隔离和返工，旧 pin 和 key 不加新字段。问答归属与预算不新建账本。

实际核心 3 项和必要组合 81 项通过，构建通过。20 篇 Note 目录/格式、归档校验、882 个提交候选和 git diff --check 通过。HTTP 入口不接受 budget body，夹具沿现有主机 token 配置而不修改生产创建接口；预算/截止不变断言保持。[事实记录及未验项](../../experiments/2026-11-29-goal-consultation-questions.json)
