# 原生团队设置使用同一个 Pi 团队

问题：手机只有共享聊天/派工，团队定义仍需回原电脑；共享对话或助手设置权限不能被解释为修改团队成员的授权。

选择：独立 sharedTeamProjects 项目授权，原 team metadata/roomEditReceipts/creationHash 为唯一团队及回执来源。新增创建时将精确原请求/字段指纹和初始 summary 与原 metadata 同一次 atomicJson 保存；重放仅读原创建回执，不用当前同名/相同成员判断，也不启动/重开执行。更新复用原 updateRoom，多一个 idle-only 模式拒绝运行/排队工作和跨项目成员，原调用方保持原行为。

没有采用：新的团队仓库、数据库或手机执行器；自动资源登记、消息/文件分享；用原助手设置权限隐含授权团队；在手机设置页面中断旧团队工作。跨项目团队在此入口只读，跨项目执行仍保留原主人明确范围和预算机制。

实现沿固定 Rakazo GroupPanel/真实 groups CRUD 的明确成员选择和编辑，原执行器继续 Pi，来源保留在 NATIVE-TEAM-SETTINGS-SOURCES.json。原生草稿/命令用现有 Keychain/Keystore，未知时保留原 body/actor/requestId。

用户禁止测试、编译、检查、审查和来源完整性验证。本次仅保存最小后置源码，未执行；实际原生/授权/并发/恢复和完整 G01–G13 仍未验收。
