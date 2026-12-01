# Agent Note: JSON 草稿合并由原基准与当前预览约束

Status: implemented

## Problem

原页面数据只会拒绝旧修订，用户看到后来保存却没有可用的三方合并与离线恢复；重新读取会擦掉草稿。单看当前 revision 也无法区分一次断线保存是否真正受理。

## Decision

继续原 SavedPages/data/actor/source/generation，原 writer 读取时获得绑定原 revision/value 的基准 HMAC。新增模式在同一 writeData 队列内预览并明确提交；previewToken 同时绑定当前实际数据和原草稿/选择，后来的变化必须重新预览。成功写入仍保存原 data.receipts，没有另一份数据历史或执行账本。

三方算法是 native JSON 适配，诚实说明固定 Rakazo 只提供原版本/CAS/授权/明确选择和 follow-stream/board-live read-refetch 原则，没有通用 page-data merge 实现。对象 disjoint 可组合、数组原子化、删除与 null 分开、冲突路径需逐项选择；没有 last-write-wins。

页面保留原 dataBase/草稿/完整待续 body/request 到本浏览器，原 scope 独立、损坏不覆盖、发送前持久化、另标签页改动不清除。原请求 receipt 解决未知，不从最新 value/revision 猜成功。评论/版本 snapshot 跟随只更新展示，冻结的输入和设置 revision 不自动采用新上下文。

## Alternatives considered

- 直接按最新 revision 写本地 JSON：覆盖他人字段，保留三方基准和 CAS。
- 复制 donor fanout/DB/任务服务：本机已有 actor/文件/队列，复用 scoped reads。
- 页面声明 merge 但只返回“发生冲突”：没有实际用户可完成流程，补预览、选择、原真实写入与回执。
- 自动按数组位置合并：无法确定元素身份，按完整值显式冲突。
- 草稿只在内存或刷新自动重填：离线/关闭丢数据，使用明确本浏览器 scope 和原 pending 记录，不建立云同步系统。

## Consequences

规格 `docs/specs/2026-11-30-page-collaboration-merge.md`，出处 `third_party/Rakazo/PAGE-MERGE-SOURCES.json`，父共享路由/载荷接线 `.harness/page-collaboration-integration.md`。原数据界面/bridge/owner 路由已接，远程/server/preview 共享部分由父整合。

仅保存一份后置场景源码，全部未测试、编译、检查、来源校验、浏览器/真实模型/账户/服务/安装/重启或部署。原 G09 其他深协作和全部 G01–G13 仍保留。
