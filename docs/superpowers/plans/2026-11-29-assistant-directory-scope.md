# 助手目录范围实施

基线 e563355，内联执行原核心对齐授权。[Spec 与固定源码](../specs/2026-11-29-assistant-directory-scope-design.md)。不改 E:/kada，不提 PR。

- [x] RED：真实 ChatSession 项目目录17位跨页/无Goal问候/冻结与重放/实际交付；CLI registered 跨项目与原文件回交、重启/自排除；边界及旧 daemon 不降级。
- [x] 统一 project/registered 解析；新直接本机创建按原目录转为原 collaborators，重放先于重新枚举；手工16位限制不改，目录不截断。
- [x] API、CLI、ChatSession/runChat 贯通且检查 capability；原准备 scope 加目录范围/数量以纳入原确认摘要，工具和执行算法复用。
- [x] 必要回归/构建、作者检查、原 Note/矩阵/事实与提交检查；交付沿功能分支正常推送 Fork和已授权界面会话同步。

共同接口：创建请求范围进入 hash，原固定 collaborators 是唯一执行名单；scope文案必须来自同一快照。旧 metadata 和摘要不扩权，目录枚举不启动成员。

实际：4项核心与81项相关组合通过，无跳过，构建通过。20篇 Note 目录/格式与归档校验、890项提交候选及 diff/JSON 检查通过。跨项目附件首次被原父工具上限拒绝；补齐夹具的原 assistant_attach 授权后通过，生产上限不变。[验收及未验项](../../experiments/2026-11-29-assistant-directory-scope.json)
