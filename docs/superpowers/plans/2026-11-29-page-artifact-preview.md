# Page artifact preview implementation plan

> 使用 superpowers:executing-plans，在已有隔离 worktree 内联实施。

**Goal:** 本机任务用原 Pi 工具生成和更新交互 HTML，原验收后从原终端打开固定字节的隔离预览。

**Architecture:** 新预览服务复用 artifactTarget/Workspace.readSnapshot，有限内存快照；外层和 iframe 文档分别 CSP/sandbox。原任务只增加执行提示，无新保存工具/数据库；原终端和 files CLI 共用 Owner API。

**Spec:** [页面交付与隔离预览](../specs/2026-11-29-page-artifact-preview-design.md)

## Global Constraints

Pi 1.4.0、无新依赖、最多 1 MiB 自包含 HTML、10 分钟/16 份内存快照；原文件哈希与角色/预算/审批不变；Fork 功能分支，无 PR；仅关键和必要回归。

## Review Focus

文件更新不能篡改旧链接快照；未验收字节不能签发；生成脚本不能继承 owner origin/操作桥；外部导航和网络均受限；原终端预览不改变任务或原文件打开语义。

### Task 1: 页面交付与原终端预览

**Files:** 新 `src/page-preview.ts`、`test/page-preview.test.ts`；修改 `src/runtime.ts`、`src/server.ts`、`src/chat.ts`、`src/cli.ts`；新/原 Note、能力表、实验记录。

**Interfaces:** pageArtifactExtension 为新本机执行追加说明；createPagePreviews.issue/handle 沿图表预览服务边界；POST artifacts/index/page 返回 url/expiresAt；ChatSession /preview 和 files page 使用原索引/API。

- [x] 原 Pi write/edit/submit 与真实 HTTP 用例先观察缺失 page 路由失败。
- [x] 实现哈希固定、有限期预览及隔离文档，接本机执行说明、原终端/CLI。
- [x] 实际浏览器交互、更新/旧快照、错误及隔离边界；关键和必要回归/构建。
- [x] 源码参考/Note/证据、作者源码复核与扫描完成，沿原功能分支提交同步 Fork；独立复核任务未送达，保留该限制。

## 已观察结果

页面交付/更新与图表/原产物/终端共 21 项通过，无跳过；最后追加 DNS 预取响应头后核心两项及构建再次通过。实际 Chromium 验证页面交互、父页面/存储/网络/弹窗/导航/RTC 隔离和 390px 外层显示，CLI files page 返回原 Owner API 生成的预览链接。[执行证据](../../experiments/2026-11-29-page-artifact-preview.json)

独立复核任务两次没有送达，代理未检查文件或给出结论；作者源码复核与实际行为验收独立记录，不宣称 clean 审查。结构化 autoreview 缺少 TruffleHog，未进入引擎。JSX 套件/分享/远程可执行预览及真实模型仍有差距。

原 Note 树、格式及归档封印校验通过；774 个提交候选扫描未发现凭据、私有/生成路径或冲突标记。新 Note 与原图表 Note 仅部分重叠，保留互链；原图表受控绘制与 PNG 导出不改变。实际提交和推送结果以 Git 为准，整体参考能力对齐目标继续未完成。
