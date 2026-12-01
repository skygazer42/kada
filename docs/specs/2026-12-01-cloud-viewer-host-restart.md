# G02 原云桌面查看记录与主机重启

状态：只完成源码适配和延后测试源；未运行测试、编译、类型、语法、lint、扫描、审查、完整性或运行验收。

`cloud-computers.json` 的版本 1 业务记录新增可选 `viewers` 数组，旧文件缺省为空。最多保留 256 条；满额时拒绝新请求并保留历史。每条保存原始查看 ID（同时是 Pi `ComputerBridge` 的人控 owner）、路由、项目、provider、原始请求与指纹、原机器/资源 revision/driver/账户绑定，以及配对 actor 摘要、scope、grant generation 和原手机请求 ID。关闭与失败记录留存，不持久化 provider VNC URL、密码、WebSocket、页面 ticket、浏览器 session 或 RFB 输入/输出。

首次查看先原子保存原始意图，再沿现有 Pi/runtime `computerControl` 接管与 `humanHold` 保存链路执行。原始请求再次到达时，已有记录只允许恢复同一 ID 的连接。主机重启后必须同时满足原始项目、机器、资源 revision、driver、账户绑定、当前桌面权限、原配对权限和精确原 `humanHold.owner`；恢复路径不调用 takeover，不创建、启动或替换机器。意图已保存但接管未落盘时，保留原失败回执，不自动补执行接管。

配对回执和关闭按原 actor、scope、请求或 viewer ID 找回自己的记录。原配对身份仍有效时，撤销桌面 grant 后允许查询和关闭该原始查看；恢复画面仍要求当前原 grant。关闭先保存终态，再尝试归还精确原人控锁。归还失败保留明确的未确认错误；缺少原记录不生成成功关闭回执；别人的 holder 不被归还。关闭后重复原 open 只返回原终态，不生成新效果。

重连只重发当前原查看的短期 provider 连接和页面 ticket。旧 host 页面 session、WebSocket、relay ID/cursor、序号和输入都不恢复；客户端须显式重新连接同一原查看，旧输入不重放。记录采用既有单进程 `SerialQueue` 和 `atomicJson`，不增加数据库、后台调度、Agent/runtime 或跨进程协调。

延后测试源：`test/cloud-viewer-host-restart.test.ts`。保存的用例覆盖接管前写意图、关闭不可重放、原配对回执与撤权清理、同 ID 连接恢复和其他 holder 拒绝。后续授权验证还需补主机在各写入边界崩溃、资源/账户/driver 变更、损坏/缺失记录、满额/过期历史，以及真实 Pi、provider、noVNC、浏览器和原生客户端流程。

兼容边界：现有 open、receipt、close 和 relay 的对外结果形状保持；本地同步 viewer 列表仍显示本进程已载入的查看，原请求重开或配对回执读取时按需载入持久记录。此适配不声称透明恢复旧页面或旧 RFB 流。

来源：OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e` 的原 target/lease/liveness/RFB proxy 与连接规则继续通过已有 Kada viewer、Boat 和 Pi 接管链路复用；本批业务记录与精确原请求恢复是 Kada 适配代码。详见 `third_party/OpenMausBot/CLOUD-VIEWER-RESTART-SOURCES.json`。原 Apache-2.0 LICENSE/NOTICE 与 noVNC 1.7.0 MPL-2.0 文件保留。
