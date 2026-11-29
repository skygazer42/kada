# Tool result pages implementation plan

> 使用 superpowers:executing-plans 在当前 worktree 内联实施，最后集中只读复核。

**Goal:** 原应用长结果可分页读回而不重做调用，并完成原分析交付。

**Architecture:** 有界运行时内存缓存与原 afterTool 钩子保存文本快照/小 memo，原 reader 工具核对 task/conversation/来源工具；原 root 与 member app 扩展复用同一实现。

**Tech Stack:** TypeScript、Pi 1.4.0、原 node:test/tsx，无新依赖。

**Spec:** [长结果合同和源码](../specs/2026-11-29-tool-result-pages-design.md)

## Global Constraints

Pi 原执行、权限和预算，短结果/程序嵌套结构不变，旧任务不扩权；完整正文只在内存，1 小时/128 份/16 MiB/每会话 16 份和 2 MiB/128 Ki 字符，分页 16000，预览 6000。Fork codex/assistant-plan，skygazer42，无 PR；核心和必要回归。

## Review Focus

缓存引用不能跨原会话或工具 scope；截断/过期不能冒充完整；读取不能重复原动作；原错误/control 和嵌套程序结果不能改变；成员/停止/旧能力不能获得新原工具。

### Task 1: 原长结果读回与分析交付

**Files:** 新 src/tool-results.ts、test/tool-results.test.ts；src/runtime.ts、src/assistant-policy.ts、src/assistant-peers.ts、src/assistant-peer-state.ts、src/assistant-rooms.ts，原 Note/矩阵/证据。

**Interfaces:** ToolResults 保存/读回/clear；toolResultsExtension 基于原 afterTool 生成预览与原 reader；原 TaskMeta.toolResultPaging 新快照；成员 app 扩展追加派生 reader 并沿原 authorize，peer 工具交集受限放行 reader。

- [x] 原长 MCP 执行及尾部交付缺失 RED；分页/Unicode/过期/范围和缓存上限最小验证。
- [x] 内存缓存与钩子/reader、原 root/member/peer 权限和旧快照贯通。
- [x] 核心/必要回归、构建、原 Note/固定源码/实验记录和作者集中复核/扫描。独立 reviewer 未收到正文；结构化评审缺少 TruffleHog，未取得独立结论。

提交按已授权方式 ff-only 同步 Fork 的 codex/assistant-plan 并核对远端，无 PR；提交和同步结果保存在本次执行 ledger。
