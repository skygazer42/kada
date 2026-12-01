# Agent Note: 原生页面合并只提交已明确预览的原命令

Status: implemented

## Problem

AY 服务已有真实 JSON 三方 merge，但原生数据编辑只存 revision/version/generation，缺原值/基准凭证，也没有显示冲突/预览/明确选择流程。直接把最新值作为 base 或断线重编号都会覆盖他人改动或重复受理。

## Decision

原 NativeSharedLibrary 编辑器保存当前实际 base value/baseToken 到现有安全草稿，旧无凭证草稿保留而不自动 rebase。预览只读同一原服务，原生展示每个 JSON Pointer 和 base/local/remote，选择保存但使旧预览不可提交；完整复核后用现有 SharedLibraryCommand(page-data) 固定原 preview revision/token/基准/本地值/选择/requestId。

继续相同原电脑/账户/设备/pairing/session/路径、同一 native pending draft 和 receipt。结果未知只读原操作或明确续办原 body，成功仅清完全匹配原基准/草稿/选择，后台不制造新意图。原普通保存路径和三方数组原子语义不改。

## Alternatives considered

- 在客户端独立复写 merge：两份业务算法会漂移，客户端只验证服务原合同和显示选择。
- 用最新数据自动填旧草稿 base：不再是原三方合并，旧基准保持。
- 把 preview 当一条可执行 command：预览不代表写入，单独只读请求，明确提交才持久化命令。
- 遇到新冲突自动保留本地：隐藏覆盖，逐路径明确选择并重新预览。

## Consequences

规格 `docs/specs/2026-11-30-native-page-merge.md`，出处 `third_party/Rakazo/NATIVE-PAGE-MERGE-SOURCES.json`，交接 `.harness/native-page-merge-integration.md`。使用原固定 Rakazo CAS/refetch 来源和 AY native JSON 算法，不宣称上游提供不存在的通用 merge。

只动原生共享库/专属 helper/后置源码，没有公共客户端/根导航/服务改动。全部未测试、编译、检查、来源校验、设备/账号/模型/provider/浏览器/服务运行、安装/重启/部署；不声称可用。
