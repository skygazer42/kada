# Agent Note: 飞书分片保持原 source 和已开始的边界

Status: implemented

## Problem

原国内渠道 2200 字符切分会切坏飞书 fenced code 和 table。替换算法后直接重用旧 source:index 也会把旧出站/未知效果的编号指向不同正文。

## Decision

沿固定 Rakazo markdown-split.ts 的 block-first、oversized code 重写和 breakBefore/Intl.Segmenter，接现有 nanobot raw fence/table 渲染，避免引入 chat AST/runtime。超长代码重闭合/重开围栏，表格整行拆分重复表头；超大单表格行发送前拒绝，不改投或丢失单元格。

原 transport 可选 splitter，仅飞书采用。首片原 Outbox 记录算法版本，旧无版本的已有出站仍用旧边界；源/编号/最后 Action 不变，不增加新日志、DB 或任务。未知和部分已发送不切换算法、不创建替代编号。将来版本不匹配明确拒绝。

## Alternatives considered

- 全部多发一个完整代码/表格大块：绕开原平台长度边界，保留原限额且按源语义分片。
- 安装 donor chat parser 并复制完整 AST tree：依赖和消息 infra 过多，本次只移植明确需要的 code/table 字面块能力。
- 旧 outbox 直接换算法：可能重复或错配原消息，保留首片的分片代次。
- 长单行表格改普通文本：破坏表格语义并可能在部分已发送后降级，发送前显式保留原回复并报告。

## Consequences

见[飞书语义分片规格](../../../../docs/specs/2026-11-30-feishu-semantic-chunking.md)，真实原文件/许可和限制保留。完整嵌套 Markdown、超长单行转文件和实际统一验收仍继续。

全部未测试、编译、检查、审查、来源核验、真实平台/账号/模型/浏览器/服务运行、安装、启动/重启或部署。
