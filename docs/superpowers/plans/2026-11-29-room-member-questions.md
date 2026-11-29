# Room member questions implementation plan

> 使用 superpowers:executing-plans，在已有隔离 worktree 完成。

**Goal:** 团队成员在原工作中提问，owner 答复后接回同一阶段交付。

**Architecture:** 原 RoomState 保存最少问题/答复记录，Deliver 沿稳定提交接回，questions.ts 只复用参数规则。新房间快照固定工具能力；owner API/CLI/团队页暴露原问题身份，不扩权共享接口。

**Tech Stack:** TypeScript、原 HTML、Pi 1.4.0，无新增依赖。

**Spec:** [成员问答](../specs/2026-11-29-room-member-questions-design.md)

### Task 1: 原成员问题与恢复交付

- [x] 编写 `test/room-member-questions.test.ts`，先观察工具/入口缺失失败。
- [x] 原 Turn/Deliver 增加信息问题和确定性答复提交，保留原阶段、浏览器接回与预算。
- [x] 接 Owner API、CLI、原团队页和待答状态/通知，核对原共享/历史能力不扩张。
- [x] 验证核心恢复/实际文件、错误/停止边界和真实网页；运行必要回归、构建/扫描/Note 校验和集中只读复核，提交推送 Fork。

## 实际证据

三项新原 Pi 场景与受影响群组、交棒、浏览器、共享、人工节点和应用审批共 44 项通过，无跳过，包含原共享路径强杀。原缺失 API 和页面答复路由均先观察失败；后续真实文件、连续问答/重启、队列、原回执/错误/停止/旧/paired、信息与应用审批隔离通过。新恢复是 close/reopen，不称新专用强杀。

真实 Chromium 从原项目团队页选择记录、自由文本格式，刷新和合成发送失败保留草稿，精确按钮重试使用同一 requestId，实际文件和附件回原群组。终端经 Owner API 实际读取和答复原问题；390px 无横向溢出，截图已查看。第一次自由文本验收选错按钮产生 CSV，已完整重验并记录。构建/扫描通过，结构化 autoreview 缺少 TruffleHog 未进入模型评审。[记录](../../experiments/2026-11-29-room-member-questions.json)

集中独立源码复核未发现原问答、权限/预算/回执和共享链路阻断，未执行工具或浏览器；它未判断完整浏览器重载草稿。作者随后补充按原问题键保存本页 sessionStorage，并实际在合成发送失败后执行浏览器 reload，确认文本/原 requestId 保留、第二个问题不继承旧草稿、实际文件使用重载后答复，发送成功后原草稿为零。该补充由作者实测，不称独立重审。所有命名浏览器和本次三套合成 daemon 已关闭。
