# G02 保留桌面进程锁的主人确认恢复

父接线已写入现有owner鉴权：`POST /v1/computer/ownership/preview {session}`、`POST /v1/computer/ownership/apply {review,acknowledgement}`；CLI为 `computer ownership-preview SESSION` 和 `computer ownership-apply REVIEW.json`。活动callback覆盖本进程原default／named bridge的held/unconfirmed process ownership及connected session。没有开放paired手机或Pi工具解锁。若默认驱动的保留锁阻止后台启动，主人先用未启用该驱动的本机配置启动原后台；此操作不会自动修改配置或启动真实驱动。

状态：仅写入源码、来源记录和后置断言。本批未运行恢复、测试、编译、类型／语法／lint、扫描、审查、来源校验或 Git 验证，未调用司机、系统权限、模型、账号或真实服务。

本接口补充[本地桌面进程归属](2026-12-01-windows-desktop-process-ownership.md)。意外断线仍保留原锁；不会因 PID 消失、心跳变旧、进程没有输出或司机没有响应就判定桌面已释放。恢复以原主人明确确认原实例已停止、原司机输入已释放为前提，这是人工 attestation，不是 Kada 技术探测或远端硬件认证。

## 正常调用契约

实现为 `src/desktop-ownership-recovery.ts` 的 `DesktopOwnershipRecovery`：

```ts
const recovery = new DesktopOwnershipRecovery({
  isConnected: session => /* 查询本进程原桌面连接归属，活动／连接中的同一 session 返回 true */,
});

const review = await recovery.preview(originalLocalSession);
const receipt = await recovery.apply({
  review,
  acknowledgement: {
    session: review.session,
    instance: review.instance,
    driver: review.driver,
    originalInstanceStopped: true,
    originalDriverInputReleased: true,
  },
});
```

- `DesktopOwnershipRecoveryOptions` 要求 `isConnected(session): boolean | Promise<boolean>`，没有缺失 callback 时的默认许可。`directory` 仅用于内部合成 fixture 注入；主人请求不能指定目录、文件名或待删除路径。
- `preview(session)` 仅读原本机目录。它返回准确 session、原 owner instance、原 driver digest（握手前缺失时为 `null`）、原 owner 文件字节摘要、owner／lock 的文件身份和时间快照，以及随机 nonce 与 `reviewRevision`。它不保存新 review、不调用司机、不启动新连接。
- `apply({review, acknowledgement})` 要求完整原 review 和两个字面量 `true`，并准确重复同一 session／instance／driver。未确认、字段变化、预览后字节或锁快照变化、原连接仍持有同一会话，均拒绝修改原锁。driver 为 `null` 仍须主人独立确认原选中司机输入释放，不意味着未曾调用司机或自动安全。
- `DesktopOwnershipRecoveryError` 对明确冲突提供 `status=409`。原文件、JSON、schema 和持久化错误继续抛出，不能显示为空成功。
- `DesktopOwnershipRecoveryReceipt` 保留原 review、原 acknowledgement、开始／完成时间、`basis="owner-attestation"`、`result="retained-lock-quarantined"`、`driverInputRelease="owner-attested"`、`driverInvoked=false`、`reconnectRequired=true`。它不表示真实输入效果、未知点击或系统权限已得到技术确认。

调用方必须先经过原本机主人 CLI／API 的授权，不能把接口暴露为 Pi 模型工具、已配对普通手机权限或屏幕正文中的解锁指令。主人 CLI／API 接线由父任务完成，本模块不增加新认证系统。callback 应覆盖本进程仍活动或正在连接的原 ComputerBridge，而不只看某个 profile 别名。

## 固定原资源和保留回执

路径沿原 `desktopOwnershipPaths`，仅接受 `win-<sha256>` 或 `cua-<sha256>` session，并在 OS 当前用户 home 的 `.kada/desktop-ownership/` 派生原资源名。原 owner schema 和获取锁逻辑不变；新增 helper 只导出原 schema 与纯路径计算。

恢复先固定原 `.owner.json` 的 instance／driver／原字节摘要和原 `.lock` 的 dev／ino／birthtime／ctime／mtime／mode／size，再保存不可变的恢复意图。内容文件先写随机临时文件、同步文件，再原子发布；每个 review 的原意图、原 owner 文件、原 lock 目录和最终回执留在 `recovered/<reviewRevision>/`，当前待恢复意图保存于原资源名的 `.recovery.json`。这些均是必要恢复记录，不另建数据库、运行时或调度器。

意图持久化后，在准确的原 `.lock` 内原子创建含该 review revision 的恢复标记目录。这个非空标记使原正常 `rmdir` 释放路径不能在归档 owner 的中途开放桌面。再逐次核对同一文件身份、摘要、标记和本进程连接状态，先移动原 owner 文件到回执目录，最后移动原 lock 目录。只执行准确资源的 `rename`，没有递归删除、路径枚举清理、PID 推断、原锁的超时接管或改写后来的 owner。

`proper-lockfile` 4.1.2 的现成原子锁只串行化本次恢复元数据写入。该短锁的 heartbeat／失效机制不作为桌面输入释放证明，也不调用或释放原桌面进程锁。原桌面锁只有在完整主人 acknowledgement、固定资源一致且意图持久化之后，才被移到保留归档。

半途状态保留原 review。`preview` 遇到尚无完成回执的当前意图时返回该原 review，`apply` 用同一 acknowledgement 继续。若 owner 已归档但 lock 尚未移动，继续处理仍带原标记的同一锁；若两者已归档而回执未写，只补该归档的回执。后来的原位置 owner／lock 不参与这种收尾；同一已完成请求重放直接返回原回执。损坏或冲突的记录、变动中的锁、不同恢复意图及无法确认的文件类型保持可见错误，不能自动删掉后重来。

## 来源和剩余边界

实际复用已安装 `proper-lockfile` 4.1.2（MIT）的 `index.js` promise API 与 `lib/lockfile.js` 原子锁／释放／onCompromised 代码；准确版本、许可和适配见[独立来源清单](../../third_party/WindowsMCP/OWNERSHIP-RECOVERY-SOURCES.json)。原 Windows 输入释放语义仍来自固定 MIT Windows-MCP，不在恢复模块复制或调用。原生 Cua、远端硬件身份、Pi 会话／角色／预算和 ComputerBridge 的正常执行不改写。

只保存 `test/desktop-ownership-recovery.test.ts` 的合成目录断言，覆盖同资源明确确认、活动连接拒绝、预览后记录变化、保留归档、回执重放和半途意图收尾；全部未执行。当前实现没有技术证明另一个进程已停止或真实输入已释放，也不抵抗同一 OS 用户恶意伪造 attestation／并发修改本机归属文件。未实现损坏归属文件的猜测修复、自动重连、跨用户权限恢复、原 dataDir 人工 hold 迁移、驱动调用及远端硬件认证；恢复完成后仍由主人显式重连。
