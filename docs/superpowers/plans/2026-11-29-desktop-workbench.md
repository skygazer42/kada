# Kada 桌面工作台实施计划

用户选定 B 浮动快览。工作台从本机浏览器复用原 Pi 会话，完成普通问答、任务确认、待答、进度、交付和恢复。
[选定的设计稿](../../prototypes/kada-workbench/apple-style/b-floating-quicklook.png)

| 设计里的部分 | 仓库现有实现 | 实施 |
| --- | --- | --- |
| 银灰侧栏、通栏工具栏、会话与输入框 | 当前 Web 入口使用原生 HTML 和页面内样式 | 新建工作台页面，采用 B 的淡蓝与银灰、紧凑控件、现有 Kada 像素标志 |
| 最近会话、待答、验收卡 | 本机任务目录、任务投影、Pi 对话记录、收件箱 | 复用原任务 ID 与状态 |
| 快览与打开交付 | 已验收文件识别、本机打开、隔离的 HTML 页面预览 | 原生弹层复用已验证产物，服务端核对快照身份 |
| 看板、模型、助手、团队和项目 MCP | 已有按工作区签发的页面 | 复用各入口的授权和界面 |

## 本机入口与任务

- [x] 新增 `test/workbench.test.ts`。同源短效票据只能交换一次，项目会话只能读写同目录的本机任务。用 Pi 脚本化模型测试普通回复、原请求重试、任务方案摘要、确认、产物修改和刷新接回。
- [x] 在 `src/workbench-access.ts` 实现项目会话。用 `Workspace` 解析目录与文件引用，用 `createLocalBrowserSessions` 签发访问票据。工作台令牌无权调用管理 API。
- [x] 在 `src/server.ts` 挂载 `/workbench` 与所有者签发入口 `POST /v1/workbench/link`。接入原工作看板、模型、助手、团队和项目工具链接。
- [x] 在 `src/cli.ts` 加 `npm run harness -- workbench --workspace PATH`，复用现有 daemon 启动与能力检查。

## 闭环和界面

- [x] 从工作台发出消息后读取服务端原任务快照，刷新恢复同一会话。确认提交显示的 revision 和 digest，跟进始终复用原请求 ID。
- [x] 按 B 稿在 `src/workbench-page.ts` 实现宽幅对话和按需快览。状态在对话内展示，文件候选通过原验收后才显示。已有文件引用委托给工作区检查。
- [x] 在 Windows 实际打开工作台，验证新对话、方案确认、快览和关闭、切换会话、刷新及窄窗口显示。执行相关 HTTP 回归和 TypeScript 检查。
