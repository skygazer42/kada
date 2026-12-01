# G09/G11 原生页面三方合并

状态：AZ Android/iOS 源码已接入，全部未测试、编译或检查。AY 后端原三方合并/回执路径保持，当前运行 App、设备和服务未更新；不能据此声称整套原生端或 G09/G11 已可用。

## 真实来源与差异

继续固定 Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be`（Apache-2.0）的 page-collaboration/review/board CAS、PageReviewComments、board-live 和 follow-stream 真实实现，原文件与许可沿 `PAGE-MERGE-SOURCES.json`、`SAVED-PAGE-SOURCES.json` 保留。原生框架、加密存储、原电脑/配对传输继续已移植 Codync 的当前协议。

上游没有任意 page-data 三方 JSON 合并算法。AY 原生算法和本批 Compose/SwiftUI 预览、明确选择与命令保存，是满足同一原 version/CAS/权限协议的必要适配；不把 native helper 声称为 donor 原算法或 CRDT。独立来源说明 `third_party/Rakazo/NATIVE-PAGE-MERGE-SOURCES.json` 保留差异，不重复导入原 store、React runtime、DB、队列或调度器。

## 手机正常流程

既有“管理 → 模板与页面 → 页面 → 编辑原数据修订”，新增三方合并流程，不加第二个设置菜单或 WebView。

原数据快照不再只保存 revision/version/generation，另将真实 base value/baseToken 留入现有 Keystore/Keychain 编辑草稿。更新目录/打开编辑器不会采用后来数据替换原草稿。旧草稿缺失这些字段则明确显示不能自动合并，保留原 JSON；不会用当前值伪造一个原基准。

点击“预览三方合并”后，先核对原 session 账户/设备/pairing，再按同一 pageId 发送原 `mode:merge-preview`。服务返回实际当前修订、原 version/generation、冲突及完整合并值；客户端核对原来源、数字/令牌/路径/边界，预览不会进 SharedLibraryCommand 或当作写入完成。

每个冲突在原生界面显示 JSON Pointer 路径（根节点另标记）、原基准、本地草稿、当前已保存值；exists:false 与 JSON null 区分。用户对每项明确选 local/remote，选择保存于同一安全草稿。选项变化使原 previewToken 失效，保留各项展示便于继续选择，随后必须再次预览完整结果。选择路径不再属于当前冲突时，服务拒绝，用户可“清除冲突选择后重新预览”；原基准与 JSON 不改变。

对象不同字段的组合及数组完整值冲突沿 AY 原服务处理，手机不另写一份有不同语义的 merge 算法。确认按钮只有当前预览、当前 text/choices、所有冲突已解决且无待续写入时可用。

## 明确原合并命令

“确认保存这个合并”调用原 `SharedLibraryCommand(kind:page-data)`，原目标仍是同一 `POST /remote/api/shared-pages/:id/data`。完整 frozen body 包含：

```json
{
  "mode":"merge",
  "requestId":"original-native-request",
  "revision":3,
  "version":1,
  "generation":"original-policy-uuid",
  "previewToken":"reviewed-preview-token",
  "base":{"revision":2,"value":{"a":1},"token":"original-read-baseToken"},
  "value":{"a":2},
  "choices":[]
}
```

原电脑/账户/设备/pairing/page 与完整 body 在效果前写入当前安全 draft，依然使用原 sendId/requestID 缓存相同未知意图。没有 API bearer、私钥、额外角色/预算/自报 scope 或任意方法地址。普通保存命令没有 merge 字段，现有路径和边界保持。

合并 envelope 最多 820000 字节，每个 base/local value 最大 256 KiB，choices 最多 1024 项、每个路径最多 8192 字符，不能把合并入口当无界 payload 或权限扩展。模型/网页内容不能替用户选择路径和确认新写入。

未知结果仍保留原命令，可通过原 `/receipts` 查完整原 merge body/requestId 的记录，或明确继续完全同一 body；响应必须匹配原 pageId/kind/requestId，保存 revision 为所见原 preview revision+1。不能从“当前数据已是相同值”猜测旧命令成功，也不能自动换编号重新合并。

确认后的草稿清理额外比较原 snapshot version/generation/base/value、本地 JSON 和全部 choices；不清之后修改的草稿。损坏 pending 继续停新写入，旧修订/权限变化由服务拒绝，不会本机 rebase。待续状态与 in-flight 分开，返回编辑器不丢记录，当前页面退出/电脑/配对变化仍只关自己的 fork，不改变原通话目标。

## 具体源码接口

两端 core 新增 PageDataMerge helper，仅负责输入/预览/原提交合同验证和固定字段构建。它提供 previewInput、validatePreview、commitFields、validateCommit 和 matchesDraft。实际业务算法只存在 AY 服务同一 writeData 队列。

SharedLibraryCommand 只对 page-data + mode:merge 接受大 envelope/基准/choices/token；merge-preview 永远不是允许持久化的命令种类，不能绕过显式预览分支伪装写入。原 query/accepts/acceptsReceipt 继续同一 page-data namespace，不另加票据或移动操作文件。

NativeSharedLibrary 原生编辑器分别有 previewMerge、chooseMerge、resetMergeChoices、commitMerge。两个助手设置/组织/语音原生模块和根导航、公共 PortalClient/DeviceStore 没有被此增量修改。

## 后置场景与保留范围

仅新增 Android DeferredTests/PageDataMergeContract 与 iOS DeferredTests/PageDataMergeContractTests 源码，覆盖原预览/原基准、不能改 source/generation、原 merge ack/receipt、错 request 拒绝及 merge-preview 不能当写命令。没有挂接或运行，Gradle/Xcode/XcodeGen/工程生成/依赖解析均未执行。

当前不包含原生自动数据 schema 迁移、字符级源代码协作、数组元素身份 merge、跨设备草稿同步或完整 native media/player。旧无基准草稿不会自动升级，后台数据读跟随和实际平台 UI/安全存储/断线/撤权恢复仍待最终统一验收。

所有测试、编译、语法/类型/扫描/自动审查/来源完整性/验证命令、Git status/diff、真实模型/账号/key/provider/浏览器/设备/服务、安装/启动/重启/部署全部未执行。完整接口及最终文件见 `.harness/native-page-merge-integration.md`，父智能体统一记录整体进度和提交。
