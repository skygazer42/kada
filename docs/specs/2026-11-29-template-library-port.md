# 便携模板库源码移植

G13 首批接入本机 owner 模板库：读取他人提供的 OpenMausBot 便携文件夹，预览、保存、检查版本摘要、导出和撤回。当前只有编译证据，功能用例留待整批统一验收。保存目录条目不等于在 Kada 实例化助手/团队或启用 Skills；在线跨用户权限也尚未实现。

## 真实代码出处

固定 [OpenMausBot 3aec210054cdbafec0701100796335f0de1a5b8e](https://github.com/milind-soni/OpenMausBot/tree/3aec210054cdbafec0701100796335f0de1a5b8e)，Apache-2.0，未包含 `enterprise/`。

| 实际上游文件 | 使用位置 |
| --- | --- |
| `shared/package-format.ts` | 原 v1/v2/v3 包校验、引用/大小/秘密检查及 `trust: file` 发布者处理 |
| `shared/share-folder.ts` | 原 bot.md/team.md、Skill 辅助文件、图片、前置 YAML 与便携文件夹读写 |
| `shared/skill-files.ts`、`skill-md.ts`、`redact.ts`、`bot-profile.ts` | 保留原 Skill 文件名、内容、秘密与文本上限校验 |
| `packages/phone-protocol/src/{routine-schedule,tool-groups,share-card}.ts` | 原格式依赖，不接上游 Agent 或手机运行时 |
| `packages/phone-protocol/src/wire.ts` | 仅提取原 `MAUS_COLOR_NAMES` 常量，不复制所有通信协议 |
| `server/share.ts` | 提取实际文件夹 reader/writer，不引入原 host 服务 |
| `server/atomic.ts` | 提取原原子写入及 Windows rename 重试，不引入性能统计 |
| `server/team-templates.ts` | 原目录、上一份保留、目录条目与列表实现；已存在而损坏的索引改为明确失败 |

13 份完整原始文件经原 Git blob 校验，保存在 `third_party/OpenMausBot/share-source`；逐文件摘要及必要改动见 `SHARE-SOURCES.json`。实际编译模块在 `src/ports/openmaus-share`，Kada owner 接口在 `src/template-library.ts`。新增直接依赖仅为已使用版本 `yaml` 2.9.0 和 `zod` 4.6.7。

## 入口与摘要

CLI：`templates list`、`templates preview FOLDER`、`templates inspect SLUG`、`templates add SLUG CHANGE.json`、`templates export SLUG CHANGE.json`、`templates remove SLUG DIGEST`。后台 capability 为 `template-library`。

保存配置包含绝对 `folder` 和预览返回的 `digest`；替换已有条目还需其当前 `expectedDigest`。导出配置包含当前 `digest`、工作区内的目标 `path`，工作区用 `--workspace` 或配置中的绝对 `workspace`。目标存在不同内容时拒绝覆盖。摘要绑定经原 package gate 读取、便携 writer 规范化后的完整文件路径、长度和字节摘要，不按本机语言排序。

对应 owner API：GET `/v1/templates`，POST `/v1/templates/preview`，GET/PUT/DELETE `/v1/templates/:slug`，POST `/v1/templates/:slug/export`。这些路由位于原 daemon owner 认证之后；配对 token 或来源包的 `publisher` 字段不能取得目录管理权限。模板库存储于本机 dataDir 的 `template-library` 子目录，不写原任务/历史、角色、应用账号或已启用 Skill 配置。

## 保留与未完成

替换和撤回沿原实现保留一份 `<slug>.previous` 文件夹，较早的 previous 会被替换；这不是无限版本历史，也尚无回滚操作。每次读取都重新过原包门禁；本地文件后来变化不会因“已在目录”而被信任。原包中供应商日程和审批字段只是模板数据，不启动工作或继承授权。

`test/template-library.test.ts` 已准备便携 Skill 辅助文件/角色往返、旧摘要拒绝、上一份保留、路径拒绝和损坏索引保护，未运行。后续继续接原 Assistants、Pi SkillStore 和团队创建；明确工具选择及当前项目授权后才实例化。在线跨用户目录、G05 组织权限、包更新/撤回对已安装实例的语义及回滚仍待实现和统一验收。
