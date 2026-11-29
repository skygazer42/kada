# Team watch editor implementation plan

> 使用 superpowers:executing-plans，沿当前隔离 worktree 完成。

**Goal:** 用户在团队页配置原五类变化观察并接回真实工作。

**Architecture:** 原 scoped 页面 API 增加来源/目录和五类参数，仍调 LocalRoutines。来源预期在原绑定/回执事务核对，前端沿现有 HTML/JS 模块组合与表单草稿，不引入第二套状态库。

**Tech Stack:** TypeScript、原 HTML、Pi 1.4.0、原 agent-browser，无新增依赖。

**Spec:** [页面观察契约](../specs/2026-11-28-team-watch-editor-design.md)

### Task 1: 原观察配置及真实交付

- [x] 写 `test/team-watch-editor.test.ts`，先观察原来源/保存入口缺失失败。
- [x] 增加安全来源/完整 MCP 目录、原绑定期望比较与五类保存参数。
- [x] 在原表单接所选条件、完整候选/草稿及检查历史；真实浏览器验证保存、冲突、移除和窄屏。
- [x] 跑聚焦/必要回归、构建/扫描/Note 校验和一次集中只读复核，提交并同步 Fork。

## 实际验证

新 scoped HTTP/原执行场景与受影响页面、MCP、邮件、日历和命名例行共 18 项通过，无跳过；最初八项原页面/账号兼容验证通过。新源端点首先观察 404；来源删除后的原创建重试先观察失败，再将原来源回执提到实时验证之前。原查询/来源与单次动作权限沿原服务。

真实 Chromium 保存五种条件，文件/MCP 的基线、变化、原人工和文件/附件交付通过。完整 25 个工具候选、来源换绑拒绝/明确重选、刷新保留草稿、取消后的迟到目录、分页摘要变更重试及窄屏 390px 无溢出有实际观察。集中只读复核提出两项问题，均先验证失败后修正：隐藏无效字段阻止其他类型保存；保留条件的旧请求继承后来修改导致回执冲突。修正后实际浏览器同场景 valid=true 且保存，原 scoped 页面两项及构建再次通过。详见[实际记录](../../experiments/2026-11-28-team-watch-editor.json)。

结构化 autoreview 缺少 TruffleHog 未进入模型评审。没有全量或真实账号/外部 HTTPS 执行验收，未对新功能添加专用强杀用例。

两项修正的限定独立源码复核确认 inactive 控件与原 body 回执先于继承/来源验证，未发现范围内剩余阻断；未运行测试或浏览器。所有合成 daemon 端口与命名浏览器已关闭；实际账号服务未触碰。
