# Agent Note: Fal 媒体沿原 job 单次推进

Status: implemented

## Problem

原 OpenAI-compatible provider 没有视频，真实固定参考另有 Fal submit/status/result/download。照搬图片内部循环或 donor Prisma/JobPublisher 会新增运行设施，丢响应后再提交还会产生第二笔效果。

## Decision

直接适配固定 Rakazo FalMediaGenerationProvider 的真实协议，拆为单次 submit 与单次 poll。返回原 request ID/原状态和结果地址、明确 kind/model 与 config/key 摘要，由既有 Pi checkpoint 保存后安排下一次只读查询。没有复制 scheduler、DB、轮询进程或创建本机媒体账本。

沿用原图片/视频默认输入、状态模型和 bounded response，输出公网地址约束复用原本机 HTTPS DNS/TLS pin。key 只用于同源 queue API，不带到媒体 URL。返回值与实际 PNG/MP4 头匹配，超过原附件大小拒绝。未知提交不自动重发，配置变化不能改变原 job 的账户或模型。

## Alternatives considered

- 继续只有 image 字段却宣称视频节点完成：没有真实效果，移植实际 Fal 视频路径。
- 复制 donor 图片 120 次循环/后台 jobs：Pi 已有任务恢复，本适配器只提供一次协议操作。
- 只保存 requestId 再猜 URL：供应商模型路由可能缩短，保留实际返回的原 URL 并核对同一请求。
- 丢答即再 POST 或换 key：重复效果/跨账户，保留 unknown 和原 Pi job。

## Consequences

出处与规格见 `third_party/Rakazo/FAL-MEDIA-SOURCES.json` 和 `docs/specs/2026-11-30-fal-media-provider.md`；父接线说明在 `.harness/fal-media-integration.md`。原图片 adapter 不修改，父实现继续负责 Pi/审批/成本/原 job 存储/下一次轮询与文件交付。

全部未测试、编译、检查、来源核验、自动审查、浏览器/真实账号/模型/provider/服务运行、安装/重启/部署。只留后置场景源码，不宣称整条工作流视频已完成或可用。
