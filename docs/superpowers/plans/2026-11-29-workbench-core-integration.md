# Workbench core integration plan

> 按 superpowers:executing-plans 内联实施；沿用当前设计、原 Pi 和审批，不新增执行基础设施。

**Goal:** 最新核心与工作台合在一个可构建、可运行的工作区，补齐界面内的逐次应用审批。
**Spec:** [整合与范围](../specs/2026-11-29-workbench-core-integration-design.md)
**Files:** 原工作台/样式快照、src/workbench-access.ts、src/workbench-page.ts、工作台审批核心验收及本机实际浏览器记录。

- [x] 稳定文件快照与三方合并，源 E:/kada 保持不动；最新核心构建与原工作台用例通过。
- [x] 原作用域 API/页面接入审批，根任务和同工作区独立来源动作、错误范围及重复请求验收。
- [x] 已安装 agent-browser 实际点击/文件核对，必要回归和构建；收齐记录后提交到 Fork，不提 PR。

保留用户另一会话的进行中改动。主目录仍在被编辑时，不在其下切换 HEAD、stash 或改索引；本工作区保留来源快照与新增整合修改，以实际版本区分，不宣称另一会话已完成。

组合 10 项及最终工作台四项通过，构建通过；真实本地浏览器完成单次应用效果和交付，无移动端横向溢出。用户已授权发送合并信息，已向原界面会话同步一次；当前基线不覆盖其后续视觉稿工作。独立评审/TruffleHog 不可用不再重复尝试，范围见[记录](../../experiments/2026-11-29-workbench-core-integration.json)。
