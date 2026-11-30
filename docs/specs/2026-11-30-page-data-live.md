# G09 共享小应用的数据自动同步

状态：AN 源码已写入，全部未测试、未编译、未检查，运行服务未更新。

## 实际来源与适配

固定 Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be`（Apache-2.0）的 `apps/web/src/lib/query/follow-stream.ts` 实现开启、重连、失败退避、明确拒绝退出和取消；`packages/db/src/artifacts/board-live.ts` 定义变更信号只触发重新读取；`PageReviewHost.tsx` 订阅 pages 变更后重读原查询。完整原文、许可与差异见 `third_party/Rakazo/SAVED-PAGE-SOURCES.json`，新增文件没有执行摘要或完整性校验。

`src/ports/page-data-follow.ts` 适配同一跟随、重新读取、退避、拒绝和取消生命周期。Kada 没有引入 donor fanout/数据库/通用消息服务；这里每 1.5 秒沿既有页面专用读接口读取，revision 不变不通知。网络/408/429/5xx 在 1–15 秒间有界退避，明确的其他 4xx 停止跟随。停止后不再处理晚到结果，不发起新一轮读取；读取不是写入重试。

## 小应用接口

只有 owner 已明确开启数据的已保存 HTML/JSX 页面具有 `globalThis.kadaPageData`；普通 artifact 预览不增加接口。原 read/write 不变，新增：

```js
const stop = globalThis.kadaPageData.subscribe(
  snapshot => { /* { revision, value, updatedAt }；更新展示状态 */ },
  error => { /* 访问、版本或策略失效，提示重新打开 */ },
);
// 页面组件卸载时：
stop();
```

同一 iframe 的所有订阅者复用一个读取循环，最后一个解除时停止；pagehide 停止原订阅。每个订阅者的程序异常独立报告，不打断其他组件。host 回复补充 HTTP status 给拒绝分类，不传新的能力。window source、随机 bridge、页面 token、源码版本、策略 generation 和原配对/组织门禁继续对每次读取起效；iframe 的 CSP 仍无网络/文件/模型/系统接口。公开链接只在原 publicRead 有效时读取，subscribe 从不赋予写权限。

模型的 page kit 按需指南增加 React useEffect 订阅/清理用法。实时展示状态和未保存 draft 必须分开；用户明确保存时仍传原读取 revision 与稳定 requestId，由现有比较并保存合同决定成功或冲突。没有自动重放写入、重新选择更高 revision、自动合并或覆盖。

## 工作台与配对成员

现有 owner `/saved-pages` 和原 paired 页面管理器在明确读取小应用数据后开始跟随。没有本地改动时展示最新保存值与修订；有本地草稿、结果未确认的保存请求或正在进行的操作时，仅保留新快照并提示其修订，草稿及原写入基线不变。忙碌结束后仍只在无本地改动时采用新快照。明确“以最新数据重置草稿”才替换编辑内容；数据保存冲突继续由原服务返回。

切换页面或页面退出时停止原循环；撤销访问、变更版本/策略的拒绝停止同步，保留原草稿并停用保存按钮。只读成员同样自动更新已保存数据。已有 source/评论/草稿发布仍通过原入口，未自动切换正在阅读的源码版本或发布任何修订。

## 当前边界

这是共享数据的自动刷新和并发草稿保留，不是按键级共同编辑或离线 CRDT。完整评论实时推送、游标存在感、多人源码编辑、离线合并与原生页面界面仍是剩余范围。数据索引、权限和写入回执没有迁移；不引入调度器、数据库或独立通信服务。

仅保留 `test/page-data-follow.test.ts` 的后置验收源码，涉及已观察初始修订、拒绝停止、取消后晚到结果不交付。所有测试、编译、语法/类型/扫描/审查/来源完整性检查、浏览器/多端/网络/模型/服务运行及重启/部署均未执行，不能据此声称可用或完成 G09。
