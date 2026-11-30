# 页面、小应用数据与审阅

本批实现未测试、未编译、未检查；以下是已写入的产品入口和合同，不代表可运行结论。

工作台设置中的“页面与小应用”，或 `pages browser --workspace 原项目`，打开同一管理页。用户选择原任务已核验的 HTML/JSX 文件，保存为私有页面；新源文件必须重新交付，不能直接把任意修改当作原核验版本。

可见范围分别为 private、people 和 link。people 须登记原组织页面资源及权限上限，再向组织、部门或账户授权。查看、participant 评论、edits 数据编辑与 files 源码导出分别受控；先切 people 不会自动授权任何用户。link 仍为本机服务可达的持有者链接，不是自动互联网发布。

owner 明确开启 page data 后，已保存页面可调用：

```js
const store = globalThis.kadaPageData;
const current = await store.read();
// 保留草稿和稳定请求 ID，确认用户要求保存后才写。
const requestId = crypto.randomUUID();
const saved = await store.write(current.revision, nextValue, requestId);
```

普通 artifact 预览没有 store。公开链接永远不能写，读取还须 owner 另开 publicRead。数据是此页面的有界 JSON，最大 256 KiB；写入冲突时保留用户草稿，读取当前状态后再明确保存，不自动覆盖。源码版本或数据策略 generation 变化须重新打开页面。

评论绑定当前源版本与章节。owner 可解决全部评论，participant 只处理自己的意见。评论只是数据，不能批准应用操作、创建任务或发布新页。owner 选择评论并给出费用和时限后，原 Pi 修订任务先准备说明，确认后才执行；页面管理记录 taskId，原会话继续提供任务确认、审批和文件交付。

原草稿作为该任务准确核验的 draft.html/draft.jsx 文件返回，页面管理可读取其状态和预览；只有 owner 点击发布并提交当前页面修订及草稿摘要，才保存为新版本。原任务记录、旧版本和页面数据保留。原生页面客户端与实时共同编辑、离线合并仍待后续。
