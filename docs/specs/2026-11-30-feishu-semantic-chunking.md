# G12 飞书代码与表格语义分片

状态：源码已写入，全部未测试、编译、检查、来源核验或连接真实平台。原 G01–G13 完整目标继续。

## 实际来源与适配

固定 Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be`（Apache-2.0）的 `packages/adapters/src/messaging/markdown-split.ts`，实际实现 block-first 拆分、超大代码块保留围栏、`breakBefore` 及 `Intl.Segmenter` 的字素边界；`providers/messaging/lark/text-parts.ts` 保留原字面代码与普通文字的区别。同一固定版本源码完整保存在 `third_party/Rakazo/feishu-split-source`，出处见 `FEISHU-SPLIT-SOURCES.json`，既有 LICENSE/NOTICE 保留。

固定 nanobot `7379c99f71413bdf13bc6644d5a478fda6be990b`（MIT）的 `feishu/runtime.py` `_CODE_BLOCK_RE`、`_TABLE_RE`、`_build_card_elements` 和 `_split_elements_by_table_limit` 继续沿已移植的 `nanobot-feishu-outbound.ts` 使用，原文件和许可不变。

本机没有原 Rakazo 的 `chat` Markdown AST 依赖；不为分片引入整套消息运行时。`feishu-semantic-parts.ts` 把原 block-first、代码围栏重写和字素切点算法适配到本机已有原始 Markdown/code/table 输出，普通字节片段直接保留。它不是完整 AST 列表/引用/脚注/行内强调重写器，不声称这些能力一并移植。

## 正常流程

原 ChannelTransport 增加可选 `splitter: {id,split(text,limit)}`。只有飞书设置 `feishu-blocks-v1`，其他平台继续原 `textParts`。原私密字段脱敏仍先于任何分片；全部分片先计算完成，再进入原 attempted-before-send outbox，不在看到不支持片段后改用其他发送格式或新编号补发。

保持原 2200 UTF-16 长度上限及原 `source:index` 的 outbox key：

- 普通段落优先在后半部换行或空白拆分，最后采用原 Intl.Segmenter 字素边界；原文字及顺序保留。
- 合限代码块整体保留；超长代码按原行优先切开，每片重新保留原语言开头与闭合围栏，长单行以原字素边界切开。代码正文原字符不丢失，新增独立片段所需的围栏/行分隔。
- 合限表格整体保留；超长表格按完整原行拆开，每片重复原标题行与分隔行，行数据和顺序不变。若一个表头加单行已经超过上限，发送前明确报错并保留原回复，不切坏单行或自动改投文件。
- 原确认/答复 Action 仍只挂最后一片；对应原消息/问题/outbox 回执不变。底层 nanobot 每卡最多一表格的渲染继续生效。

## 旧出站与未知结果

新语义回复首片的原 Outbox 保存可选 `splitter: feishu-blocks-v1`。重开/重读同一 source 后仍用该算法，原编号不变。已有首片未带 splitter 字段，表示原字符分片已经开始，不重新切换为语义分片；包括已发送及未知 attempt，继续原字符边界和原 outbox，避免复用原 key 指向不同正文或给后续部分制造新效果。

未来不同 splitter ID 不被静默当作旧算法，要求恢复原支持后续办。没有复制全文到新日志、清除原未知消息、重建会话或增加数据库/发送队列。未确定发送不会触发降级、替代编号或另一格式重发。

## 保留限制与后置验收

该增量保证顶层围栏代码和管道表格边界，不含完整 Markdown AST 语义、超长单表格行转文件、嵌套列表/引用围栏、脚注定义或平台卡片流式更新。空白专属片段无法在原长度限制内无损交付时，明确报错保留原回复。

仅留 `test/feishu-semantic-parts.test.ts` 的普通文字/字素、代码围栏行重建、表头重复与超大单行拒绝断言源码，未执行。未运行测试、编译、语法/类型/扫描/审查/完整性或其他检查，未操作真实账号/平台/模型/浏览器/服务，未安装、启动/重启或部署。不能声称代码已编译或功能已可用。
