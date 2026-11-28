# Pi 原生推理级别的用户选择

Status: implemented。基线 `b5faceb`，功能提交 `8b1ab0b`，审查修复提交 `cf5c478`。用户可以为命名助手保存推理级别，或在新任务明确覆盖。Pi 继续负责生成、费用、会话和恢复。

## 源码证据

Rakazo 固定快照 `e64d73292179` 的 [Bot 设置读取](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/bots/own-bot-settings.ts#L59) 返回实际可用级别；[选择校验](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/models/model-selection.ts#L885) 按具体模型拒绝不支持的取值；[运行与例行快照](https://github.com/elie222/rakazo/blob/e64d73292179/packages/adapters/src/models/model-selection.ts#L1080) 将模型和推理级别一起固定。

已安装 Pi 1.4.0：AgentChange.thinkingLevel 是原生配置，generation checkpoint 保存该值。getSupportedThinkingLevels(model) 给出当前目录支持；不使用 clampThinkingLevel 静默更改用户的显式选择。原生 SQLite 实验中，缺省请求 reasoning 为空，configure high 后为 high，重启仍为 high。没有明确设置该字段时保留 Pi 的 off 行为，不将其描述为自适应最优推理。

## 用户行为

- 助手增加可选 thinkingLevel，取值来自原生支持目录。省略保持原配置；更新 null 清除为 Pi 缺省；off 表示显式关闭。CLI/API、普通聊天配置和项目设置页面共用同一字段。
- 配置修改仅影响未来选择。保存思考级别或改变有该设置的模型时，校验原助手模型，或保存时实际项目默认模型；不发模型请求，不测试连通性。普通改名、归档及历史回执读取不要求原供应商仍存在。
- 新任务可用 thinkingLevel 覆盖（CLI --thinking）。优先级：显式任务选择、关联工作的原有效选择、助手设置、Pi 原生缺省。显式不支持取值在受理前失败；不降级、不换模型。TaskMeta 保存实际选择供解释及新会话配置，Pi 保存当前 generation 的原值。
- 新任务摘要只包含实际提交的参数，旧 taskId 重放先于当前配置校验。准备、确认、执行、暂停和重启保持原选择、原预算。远程不能通过新参数取得本机能力；旧会话缺少字段保持原行为。
- 关联工作明确换模型时继续核对继承级别；不支持就报错。Owner API 及 start_thread 工具可提供明确级别（如 off）再开启该工作，不能偷偷清除。
- 持久同事和群组成员各自使用所选助手修订的设置；缺省成员显式配置 Pi off，不能继承协调者的 high。原返工保持原成员快照。共享/配对来源不提供配置编辑权限。
- 普通同步/后台 workers 默认继承父会话实际级别；若使用已有 subagentModel 覆盖，创建 child 前按那个模型核对，失败不调用不兼容供应商。没有选择新级别的旧任务仍保持已有原生继承。
- 独立验收 reviewer 沿原任务模型和级别，不额外提高预算。配置界面与 list_models/assistant_catalog 返回每个真实模型的 thinkingLevels；不发认证资料或推断供应商能力。

## 实现范围

复用 config 的输入校验和 models 的实际模型查找，在 models.ts 增加目录校验小函数，不添加请求拦截或推理运行时。Assistants 在原保存/回执边界校验；runtime、peer/room configure 和 worker 创建沿 Pi 公开 API 设置。项目页面的单个字段沿既有统一保存，切换模型刷新候选但保留不兼容的原选择，让后端明确拒绝并保留草稿。

本项不引入全局/项目通用推理默认，助手默认和每次新任务已有完整用户入口；以后若补该能力，应定义与已有供应商设置及建议回执的关系，不另建隐式默认。模型名称或 reasoning=true 不保证所有级别可用，使用 Pi 原目录支持的精确集合。

## 验收

实际 provider stream options 必须证明选择已送达，不只检查字段。测试覆盖 off/high、受限目录、模型切换拒绝、清除、历史回执；准备确认、重启、角色修改不换原值；成员不同级别和缺省 off；同步/后台 worker 与不支持的覆盖模型；例行任务和独立意见保留原设置。CLI 和普通聊天/网页配置保存后重新读取；未知级别和旧后台参数不得静默忽略。

用原生 Pi 与相同模型/工具对照 native off/high 传参和持久恢复。脚本化模型只证明参数和身份，不能证明质量、速度或费用。真实收益仍需按具体任务对照。原生设备、真实租户、成员电脑和云执行等完整参考能力差距继续保留。

原生对照、实际 provider 参数测试、SIGKILL 与 Chromium 设置页面的证据见[记录](../../experiments/2026-11-28-thinking-levels.json)。当前硅基流动本机目录的模型仍声明 reasoning=false，不通过名称推测开放其他级别；真实收益仍未测量。

八个相关文件的 51 项回归通过，类型检查和构建通过。配置页面已实际验证保存/重载、清除、换模冲突及失效原设置保留；额外全量与独立审查结论单列。

最终 `npm run check` 在 `cf5c478` 源码上通过：800 项测试全部通过，无失败、取消或跳过，类型、构建和 648 个候选文件的提交检查通过。检查期间增加的两批内容仅为成员浏览器 Spec、计划与实验记录，`src/test/scripts/package/tsconfig` 与冻结源码一致。

独立源码审查发现两处问题：ownerless 验收会话未继承原推理级别，更新回执摘要未区分 null 清除与字段省略。两者均有修改前失败、修改后通过的回归；19 项 thinking/runtime 组合和 25 项助手配置入口组合通过。原审查者核对了第一处修复，第二处经主实现者最终源码复核及上述回归验证，没有第二份独立报告。结构化 Autoreview 的凭据扫描通过，模型调用的认证不可用，不能记为模型审查通过。完整参考能力对齐仍未完成。
