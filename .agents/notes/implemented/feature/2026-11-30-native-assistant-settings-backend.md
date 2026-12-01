# Agent Note: 原生助手编辑只查原 operations

Status: implemented

## Problem

原手机助手 create/update 有原 native operations 和 pairing 命名空间，但丢答后没有最小的只读确认；重发创建、读取当前助手或比较当前 revision 都无法证明原请求到底受理成哪一个 ID/版本。

## Decision

保存/读取共用原字段规范化和原 request fingerprint。只读 receipt 在当前 paired project 门禁中，根据同一 phone-/pairing/project/raw request key 查原 Assistants.operations，返回原 ID/修订/recorded。没有另一账本、输入或执行。

update 原无实质变化保持 same revision、真实变化才 +1，回执接口不强迫无意义变更。后续归档/主人更改可读原最小回执，当前正文/权限不会加入响应；配对或项目分享撤销仍拒绝。成功原响应附 raw project/kind/request，不把内部 hash 当手机意图身份。

## Alternatives considered

- 用当前 role/revision 推断完成：无法区分其他编辑，查原 operation。
- 丢 create 响应重新产生 UUID：重复助手或冲突，保留原请求查其确切 ID。
- 添加移动操作表/DB：原 operations 已持有结果，复用即可。
- 抄 donor UI store 作为回执系统：上游提供设置流程参考，native 指纹/回执是当前协议适配，明确出处边界。

## Consequences

来源见 `third_party/OpenMausBot/NATIVE-ASSISTANT-SOURCES.json`，规格 `docs/specs/2026-11-30-native-assistant-settings-backend.md`，两端接口交接 `.harness/native-assistant-backend-integration.md`。保留旧字段/operations/CSP/owner behavior，其他主运行时与手机文件未更改。

全部未测试、编译、检查、来源核验、浏览器/模型/账号/设备/服务运行、安装/重启/部署；只留后置源码，不能宣称可用。
