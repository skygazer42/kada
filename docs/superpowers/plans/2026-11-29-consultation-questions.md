# 咨询澄清实施

基线 9616d23，内联执行既有核心能力授权；合同及固定源码见[咨询澄清](../specs/2026-11-29-consultation-questions-design.md)。不改 E:/kada，不提 PR。

- [x] RED：新增真实本地咨询澄清核心，覆盖两次问题/原请求报告、跨项目恢复与回执重放、历史及期限边界。
- [x] 原 chat-consultations 扩展接原 questionExtension；新来源 capability 和目标 reportQuestions/structuredQuestions 沿原受理，保留旧摘要。
- [x] runtime 复用原问题投递、owner 归属、Questions outbox；原 submissionId 链回溯请求身份，最终收最后回合，待答/待投递不报终态，原预算不续。
- [x] 必要回归、构建、自检与原 Note/矩阵/事实记录、提交检查；交付沿功能分支正常推送 Fork 和已授权界面会话同步。

共同接口：ThreadOrigin.reportQuestions 决定问题工具与回传；Questions 保存原 native input 和回答去重，ThreadReports 用原咨询 requestId 出最终结果。三处必须一致，不能让信息回答成为新咨询或执行授权。

实际验证：4 项新核心含在 47 项相关组合中全部通过，无跳过；构建通过。20 篇 Note 的目录/格式和归档校验、878 个提交候选检查及 git diff --check 通过。未运行全量或真实模型/外部账号比较。[事实和限制](../../experiments/2026-11-29-consultation-questions.json)
