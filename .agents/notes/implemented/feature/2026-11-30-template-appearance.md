# Agent Note: 模板外观使用原助手修订与部件所有权

Status: implemented

## Problem

模板解析保留了原色彩、头像和裁剪，安装却丢弃了这些值，版本操作也不能明确采用或回滚。直接在导入时默认应用、用头像 URL 作所有权或自动更新旧模板，会覆盖主人手工配置和历史批准计划。

## Decision

复用固定 OpenMaus 的原 appearance/avatar schema、package-import mapping、package-parts.releaseLook，以及 releases.takesRelease。原助手定义增加可选 appearance/null，原 create/update/replay/CAS 保存；模板 owner 明确 `appearance:source` 才复制原有界 raster 头像和展示值到助手及原 baseline。

TemplateVersions 管理 appearance 一个部件，指纹使用原 releaseLook 的实际图像字节摘要和裁剪。新 release 仅在原 selected/未被本地修改时采用；旧 baseline/stamp 缺失不推断所有权，明确 force 后才接管。回滚仍比较该次 written 值，后来手工修改默认保留。当前任务/团队引用按原显式刷新规则，不把外观当新执行授权。

## Alternatives considered

- 自动把所有包外观写入助手：少一个 checkbox，却改变旧计划含义并覆盖用户；沿原显式 owner 计划。
- 另建头像服务/文件目录/外观账本：当前每张图仅 64 KiB，既有助手 JSON 和原回执足够；复用同一持久化与作用域。
- 用来源 base64 或外部头像 URL 作 ownership：编码和地址不等于原图；复用源 releaseLook 的字节摘要。
- 移植整套 donor mascot runtime：扩大依赖/运行范围；目前保留原形象说明文本，真实 raster 图片与裁剪实际展示。

## Consequences

[模板外观规格](../../../../docs/specs/2026-11-30-template-appearance.md) 与 APPEARANCE-SOURCES 清单记录固定来源、差异和入口。source updater 原 AGENT_UPDATED 并不自动改 look，本批是其真实 ownership 算法在当前 native operation 内的必要扩展，不谎称 donor 有现成自动 avatar updater。

未测试、编译、检查、来源核验或运行 App/服务/设备/模型/平台；没有提交和部署，主智能体统一整合。专用原生外观、团队整体外观/动态渲染及原完整 G01–G13 scope 保留。
