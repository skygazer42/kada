# 团队页配置变化观察

团队页面在原日程表单中配置文件、Gmail、临近日历、通用 MCP 查询和公开 HTTPS 变化观察，保存后沿原团队/流程执行，查看真实检查与原结果。复用已经实现的五类 precheck，不新增调度、执行或应用连接平台。

## 固定源码参考

Rakazo `e64d73292179` 的 [onSave](https://github.com/elie222/rakazo/blob/e64d73292179/apps/web/src/pages/shell/use-routine-editor.ts#L210) 从可见草稿规范化 watch 并调用实际 routines.create/update，[原更新](https://github.com/elie222/rakazo/blob/e64d73292179/apps/web/src/pages/shell/use-routine-editor.ts#L272) 保留未改事件/原来源与并发草稿；[实际观察创建](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/tools/schedule-tools.ts#L829)、[变化基线](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/routines/routine-watch.ts#L275) 和 [运行历史](https://github.com/elie222/rakazo/blob/e64d73292179/apps/web/src/pages/routines/RoutineRunHistory.tsx#L21) 对应本机保存、实际执行与发生项。

## 原接口与范围

原 `/assistant-teams` 会话继续绑定 workspace、Host/Origin。增加 GET `/routine-sources`，只返回该项目 Gmail/日历的公开配置、当前观察许可及安全来源 fingerprint；增加 GET `/routine-watch-tools?offset=N`，只返回本项目符合原只读/审批限制的 MCP 工具。目录分页附同一版本摘要，前端读取全部页；期间变更明确失败并保留已有选择，不能把第一页当全部候选。

原团队日程保存增加 precheck 与可选 sourceFingerprint。仅五类观察可从该页面写入，拒绝原始 command/mcp 参数及混合字段；旧高级检查省略保留，不另做编辑表单。显式 null 移除观察，原事件/活动门槛/拒绝降频/策略仍保留；循环限制和实际许可沿原 LocalRoutines 验证。

邮件/日历显式选择必须携带页面读取的来源 fingerprint。LocalRoutines 在实际验证得到的绑定上比较，写入时固定这份绑定，后续来源改变沿原采样/受理检查拒绝。已有观察只修改说明/日程时也保留原绑定；来源已换绑必须明确重新选择条件。详情读取原规则的安全来源引用用于编辑，不公开凭据或新增来源授权。原重复请求回执优先，已有调用省略期望来源参数时语义保持。

## 页面行为

- 表单新增执行条件：无观察条件、保留原条件、文件、Gmail、日历、MCP 查询、公开 HTTPS。新建默认无观察，编辑默认保留；不自动改写旧条件。
- 只显示所选类型的必要输入。文件每行一个相对路径；Gmail 查询；日历提前分钟；MCP 原工具与严格 JSON 参数/可选 track；HTTPS URL 与可选 track。来源明确是团队项目，成员仍沿原工具与目录权限。
- MCP 目录完整加载、局部加载/错误/重试，原工具失效保留可识别的旧选择并要求重新选择；不自动替换版本。取消或切换后迟到响应不能修改新草稿。
- 编辑/刷新/冲突保留当前草稿。空来源或无助手日历读取许可明确展示，不显示成已连通。规则保存不是已执行，基线/未变须在原发生项中明确说明本次未启动工作。
- 原暂停/恢复、立即执行、审批/浏览器回交和文件交付不变。取消未来规则不撤销已受理原工作。

## 验收

通过实际 scoped HTTP 保存五类观察、配置源/目录权限与来源换绑冲突。文件观察实际到原人工节点及文件，原检查历史有 baseline/unchanged/changed；后端关键回归及真实 Chromium 验证创建/编辑/移除、原工具选择、冲突草稿与窄屏。只做核心和必要回归，不宣称真实账号或全量验收。
