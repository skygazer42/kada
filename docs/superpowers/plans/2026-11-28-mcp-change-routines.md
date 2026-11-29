# MCP change routines implementation plan

> 使用 superpowers:executing-plans，在当前隔离 worktree 完成。

**Goal:** 聊天选择应用只读查询，数据变化后交付原工作。

**Architecture:** MCP 负责原工具目录、只读许可和采样；新 tool precheck 沿原变化基线/受理回查，聊天/执行只保存必要查询身份。现有 JSON 指纹抽到共用模块，保留 HTTP 行为及 stableJson 原导出。

**Tech Stack:** TypeScript、原 MCP SDK、Pi 1.4.0，无新依赖。

**Spec:** [通用应用观察](../specs/2026-11-28-mcp-change-routines-design.md)

## 范围

修改 MCP 目录/采样、routines 定义/变化恢复、runtime 新快照和原查询上下文、chat-routines 参数与工具、team-workflows 提示；提取原 JSON 指纹供 HTTP/MCP 共用。保留旧 precheck.mcp 语义，不增加连接或外部写入。

### Task 1: 通用只读应用变化实际执行

- [x] 先用实际 Pi/stdio MCP 测试目录、baseline/track、原助手文件/报告及流程人工/恢复，观察旧 schema 缺失失败。
- [x] 接新目录、tool precheck 与共用 JSON 指纹，加入原来源受理检查和任务/团队查询身份。
- [x] 验证写入/审批/项目撤权、旧 schema、保留/清除及原 MCP/HTTP/文件必要回归，运行构建/扫描/Note 校验。
- [x] 集中只读复核后提交并同步 Fork，更新能力表与证据。

## 实际结果

新增原目录/查询 schema 在旧实现下已实际失败。新原生 Pi/stdio MCP 两项完整链路及原 MCP 预检、HTTP 指纹/观察、文件变化和工作流共 35 项通过，无跳过；后续补入通知、纯文本 JSON、项目撤权和旧目录边界后最终三项核心重新通过。原 precheck.mcp 首次执行语义由原回归保留，共用 JSON 指纹保持原 HTTP 检查通过。

覆盖静默基线/字段噪声、原助手实际应用读取与文件/报告、原工作流人工与受理回执丢失/暂停/重启、来源改为审批或项目撤权后拒绝、失败不吞掉变化、条件保留/清除与旧 schema。构建和提交扫描通过。结构化 autoreview 缺少 TruffleHog，未进入模型评审；没有全量、真实 SaaS/模型质量或新专用强杀证明。[实际记录](../../experiments/2026-11-28-mcp-change-routines.json)

独立只读源码复核在本次核心链路范围未发现阻断，未运行测试或实际执行；不代替上述真实宿主与合成应用数据验证。
