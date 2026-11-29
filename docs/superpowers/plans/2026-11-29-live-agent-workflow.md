# Live agent workflow verification plan

**Goal:** 真实模型用中文走通已实现的指定助手、排队、确认、交付与回传，暴露并修复核心协议缺口。
**Spec:** [真实验收范围](../specs/2026-11-29-live-agent-workflow-design.md)

- [x] 有限 native 驱动和隐藏输入、独立合成数据/证据，未使用强制 toolChoice 或伪造 provider。
- [ ] 真实工作流待额度：两模型目录认证通过，首个生成各返回 402 余额不足，未执行派工、确认和交付，不能勾选成功。
- [x] 从原 native submission.detail 定位到 HTTP 402/code30001，保留两个模型的失败；驱动摘要加入真实 detail 并追加历史。没有据此改动生产逻辑或声称功能失败。
- [x] 驱动/失败证据 checkpoint 同步矩阵和 Note，构建、驱动专项类型及 854 个提交候选通过，随实现推送 Fork，不提 PR；真实工作流验收仍 pending，整体对齐目标 active。
