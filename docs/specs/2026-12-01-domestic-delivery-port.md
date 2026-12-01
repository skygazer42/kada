# G12 钉钉 HTML 附件交付移植

本批仅完成代码移植，未运行测试、编译、类型或语法检查、扫描、审查、来源完整性检查和真实服务调用；未修改测试、提交、推送、安装、重启或部署。下述行为为实现目标，尚未验证或验收。

## 固定来源与修改

- 上游：`HKUDS/nanobot`，固定提交 `7379c99f71413bdf13bc6644d5a478fda6be990b`，MIT，Copyright (c) 2025-present Xubin Ren and the nanobot contributors。
- 原文件：`nanobot/channels/dingtalk/runtime.py`，已保留于 `third_party/nanobot/channels/dingtalk/runtime.py`；许可证为 `third_party/nanobot/LICENSE`。
- 对应函数：`DingTalkChannel._zip_bytes`、`_normalize_upload_payload`、`_send_media_ref`；常量 `_ZIP_BEFORE_UPLOAD_EXTS` 为 `.htm`、`.html`。
- `src/ports/nanobot-dingtalk-upload.ts` 将原 Python `zipfile.ZIP_DEFLATED` 改为 Node 标准库 `zlib` 与单文件 ZIP 头；保留原文件名与原内容作为压缩包内条目，输出 `<原stem>.zip` 和 `application/zip`。
- `src/domestic-channels.ts` 的钉钉 `file` 分支在现有上传前调用该逻辑，并用变换后的文件名、MIME、后缀构造原 `sampleFile` 请求。

## 入口与失败边界

现有产物交付仍经 `withPairedChannel` → 原 route adapter → 钉钉 `file` 上传；不改变配置、企业目录、主动发送权限、配对、exact route、outbox 或 `sendId`。压缩或上传失败继续向原调用方抛出，不产生成功回执，不新增重试。原文件不写回、不改名，也不修改历史任务状态。

现有适配器已对应原 `_send_media_ref` 的 `sampleImageMsg` 与 `sampleFile` 消息体：图片走前者，音频、视频与普通文件走后者。该源码没有独立语音或视频机器人发送模板，本批不猜测 SDK；源码的图片失败后换文件发送和失败后文本通知不移植，以保留现有未知发送结果不重发的边界。

当前 `DomesticAdapter.file` 只接收路径和字节，因此接通的 HTML 判定来自 `.htm/.html` 后缀；移植辅助函数保留原 `text/html` 条件，但当前入口不提供该 MIME 参数。ZIP 只支持现有附件大小上限内的一个文件，不新增 ZIP64 或压缩依赖。

## 无真实对应源码的能力

本次所用钉钉源文件没有卡片按钮审批、MFA 交互、企业设置或企业目录管理流程，均未实现。现有私聊、群聊与允许成员的授权范围维持原契约。

## 本批状态

代码已落到上述文件；来源映射写入 `third_party/nanobot/DELIVERY-COMPLETION-SOURCES.json`。所有运行、静态与真实账号验收均未执行，不能据此声称钉钉已交付成功。后续须在用户明确开始测试后再验证 ZIP 可读取、原文件内容、钉钉上传及原会话实际收件。
