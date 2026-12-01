# G09 页面 JSON 草稿三方合并与协作跟随

状态：AY 源码已写入，全部未测试、未编译、未检查。父实现仍需按交接片段补共享远程路由和载荷上限；实际浏览器/多用户/权限/恢复行为尚未验证。此增量不是整个 G09 或 G01–G13 完成声明。

## 实际参考与适配边界

固定 Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be`（Apache-2.0）：

| 能力 | 对应真实代码 | 本地接线 |
| --- | --- | --- |
| 原页面/评论版本与当前授权 | `packages/contracts/src/artifacts/page-collaboration.ts`、`apps/api/src/content/page-collaboration.ts`、`shared-pages.ts` | 现有 SavedPages actor、firstVersion、评论版本与数据 source/generation 继续原合同 |
| 真实并发写入边界 | `packages/db/src/artifacts/board.ts` 的原事务/修订比较概念 | 原 SavedPages SerialQueue/data.revision/atomicJson/data.receipts，不新增 DB 或消息系统 |
| 变更后重新读取 | `packages/db/src/artifacts/board-live.ts`、`apps/web/src/components/pages/PageReviewHost.tsx` | 原 scoped read 的 collaboration snapshot，以 stamp 判断需更新的评论/版本/修订元数据 |
| 停止/拒绝/跟随生命周期 | `apps/web/src/lib/query/follow-stream.ts` | 同一小型 read/refetch helper，前台有界读取、拒绝即停、离开取消，不添加 fanout 服务 |

上游没有通用 writable page-data 三方 JSON 合并算法。本批 `src/page-data-merge.ts` 是按真实原版本/CAS/明确选择边界作的 native JSON 适配，不能声称算法原文移植。完整原文件与许可已经保留在 `third_party/Rakazo/saved-page-source/`，本批独立来源说明为 `PAGE-MERGE-SOURCES.json`，未运行新 blob/hash/来源完整性检查。

## 原基准与三方合并

继续既有每个 value 最大 256 KiB 的 JSON 小应用数据，绑定原 page/source version/data policy generation 和 account。现有 readData 对当前 writer 额外返回 baseToken；它是原宿主 key 的 HMAC，覆盖原数据 revision/value 和 actor/page/version/generation。公开只读链接及无当前写权限的人拿不到基准凭证。没有另存历史完整数据、第二份数据表或会话。

三方输入为原 base、用户 local draft、当前 remote saved value。规则：

- 本地没有改某字段，保留 remote 的改变；remote 没改该字段，保留本地改变；双方同改成相同值可直接采用。
- 对象键按确定顺序递归，允许不同路径的新增/删除和双方同时新建对象中的互不冲突字段。
- 删除与 null 不混淆，冲突结果分别带 exists/value。属性名按 JSON Pointer `~0/~1` 编码，根冲突路径为空字符串。
- 同路径不同值、删除对另一侧内部修改、对象改成标量等，必须明确选择 local 或 remote。
- 数组作为整体值，避免按位置猜测用户要合并的元素。没有隐式列表去重、自动移动、字符串文本拼接或 last-write-wins。
- 原 JSON 深度、字段访问和 1024 个冲突路径有界；过大的合并结果拒绝，不能把一个 256 KiB 草稿扩展成无界存储。

没有冲突可得到真实合并值，仍须用户明确预览后确认保存；有冲突先显示具体路径、原基准、本地和当前已保存值。变更某条选择后必须再次预览。预览不保存、不分配执行预算、不启动 Agent。

## 同一数据写入 API

既有 writeData 继续支持原 `{requestId,revision,value}`；新增 mode 只在同一原 actor/write/source/generation 边界内处理，不给新权限。

预览输入（version/generation 仍由同一外层 route 固定）：

```json
{
  "mode":"merge-preview",
  "base":{"revision":2,"value":{"a":1,"b":1},"token":"original-read-baseToken"},
  "value":{"a":2,"b":1},
  "choices":[]
}
```

响应包含当前 revision/version/generation、conflicts、unresolved、已全部解决时的 value，以及 previewToken。该 token 绑定原输入/选择和当前实际 revision/value，不能只复用旧预览去覆盖后来保存。

明确提交输入：

```json
{
  "mode":"merge",
  "requestId":"original-stable-merge-request",
  "revision":3,
  "previewToken":"original-reviewed-preview-token",
  "base":{"revision":2,"value":{"a":1,"b":1},"token":"original-read-baseToken"},
  "value":{"a":2,"b":1},
  "choices":[]
}
```

服务器重新核对原 write 权限、基准凭证和原 source/generation，再比较 preview revision/token 与同一队列内当前值。当前数据改变后返回冲突，保留原草稿要求重新预览；不会在后台自动重算并提交一个用户未看的结果。

成功写入只增同一本 data.revision，data.receipts 保存同一 who/requestId/fingerprint/原结果修订。合并回放先查原回执，再求新合并；后来继续编辑不使已成功原请求变成另一次写入。同一编号改 body/选择/原版本返回 409。既有 `/receipts` 的 page-data 查询接受完整原 merge body，只返回原 revision，不返回本地或他人的 JSON 值。

基准凭证不是模型/工具授权。任意传入的 JSON/评论始终是数据，不能调用外部动作；原 link 无写权限，当前 writer 被撤销后合并预览/提交均拒绝。原基准跨 actor、source version、policy generation 或宿主 key 变化也拒绝，不静默迁移。

## 浏览器草稿与恢复

原 owner/paired 页面管理共用现有 UI，增加“预览三方合并”、逐路径选择、确认保存，以及“读取原记录/续办原请求/仅结束本机等待”。JSON 编辑内容、原 dataBase 与完整待续写命令保存到此浏览器 localStorage。页面明确提示这是本浏览器草稿；没有把它上传至第二个服务，也不把浏览器草稿称为系统加密凭据库。

草稿 scope 固定 owner 原 workspace，或 paired bearer 的不可逆摘要，加原 pageId。配对更换不读取旧配对的草稿；原 source/generation 留在草稿里，恢复后必须匹配同一原范围。损坏/不可读草稿保留记录并停新写入；不能将它当空状态重建。

发送前先保存完整原 body/raw requestId 和原草稿 text，再进行网络写入。未知结果保留命令，读同一原 receipt 或明确继续完全相同 body；没有新建编号重发。确定拒绝先查原记录，无记录才恢复编辑。只结束本机等待保留 last 原命令，未确认相同字段仍复用原编号；已确认完成后的新意图才取得新编号。

响应只清同一原 pending，保存草稿前比较 localStorage 原字节，另一标签页更新后停本页写入，保留两边输入。后来源码/政策代次改变时不把“原请求已成功”解释为可在新范围继续编辑；原结果照常确认，草稿范围必须用户明确处理。草稿文本在拒绝状态可读/复制，不凭权限丢失自动擦除。

“读取当前数据”不再重置一个存在的草稿，仅显示观察到的新修订；“放弃草稿，采用当前数据”是独立明确动作，原未知写入未处理时不能丢弃。正常跟随只有在没有未发改动和未知写入时采用新数据；dirty 时只显示新修订提示并保留原基准。

## 评论与版本更新跟随

新增 collaboration snapshot 一次读同一个 SavedPages 文档，输出当前 page view、按 firstVersion 筛选的 comments、仅 owner 的原 revision request 元数据，以及内容 stamp。既有权限/源版本 floor 不变，不包含原数据 JSON、源代码或 workspace 路径。

页面在前台通过同一 scoped API 有界读取并按 stamp 更新评论处理状态、版本选择目录、标题和 owner 修订状态；不创建 SSE 服务、CRDT daemon 或额外状态文件。离页/撤权即停，瞬时错误沿原 follow-stream 退避思想，不触发新写入。

更新不会重填 comment-body、JSON 草稿、权限表单或预算输入。评论首次输入时冻结原源码版本，权限表单打开时冻结原 revision/policy；后来 read update 不能悄悄把已输入内容采用成新版本/新权限。源码 version 变化会隐藏旧预览、保留旧版本选择（若仍可见），并停止旧数据写入直到明确处理。

## 页面小应用数据桥

现有沙箱 `kadaPageData` 增加 `previewMerge(baseReadSnapshot,localValue,choices?)` 与 `merge(baseReadSnapshot,localValue,preview,choices,stableRequestId)`，仍只有原 page-data 读写 postMessage 桥，parent source/window/nonce 和 current PageAccess 持续校验。merge 必须调用方先留存原 requestId，不自动制造一个重试编号。原 read/write/subscribe 保持。

合并要携带原 base 与 local draft 两份 JSON，整体有界请求上限为 820000，单值仍 256 KiB。共享远程 `/data`/`/receipts`、owner data POST、owner 浏览器 reader 与 preview data POST 上限已接入；共享/owner collaboration 路由和 merge-preview 不包装写回执的分支也已写入。完整原合同见 `.harness/page-collaboration-integration.md`，尚未运行验证。

## 未验证与剩余范围

`test/page-collaboration-merge.test.ts` 仅保存确定性合并/数组/删除/路径、真实原 SavedPages queue/证明/预览/原 receipt/权限代次以及 read-follow refusal 的后置源码，没有运行。原假文件/服务器、模型或浏览器均未启动。

当前源码不包含任意源代码协同编辑、字符级 CRDT、数组元素身份合并、跨机器离线同步、数据类型迁移或聊天模型自动授权合并。它提供明确 JSON 草稿三方合并和评论/版本只读跟随，原数据写权限与逐次用户意图仍是唯一边界。

所有测试、编译、类型/语法/扫描/审查/来源完整性/验证脚本、Git status/diff、真实模型/账号/平台/设备/浏览器/服务、依赖安装、启动/重启或部署均未执行；不能声称功能可用或整个 G09 已完成。
