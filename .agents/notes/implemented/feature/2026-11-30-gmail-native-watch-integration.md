# Gmail watch 复用原事件规则和维护 tick

选择固定 MIT Gogcli 的真实 Gmail watch/profile/history/PubSub 认证和游标处理，接 Kada 当前 LocalRoutines.receiveEvent。显式 profile 与单邮箱占用确认、原请求和冻结批次是必要业务状态；不复制 Go 程序、HTTP 监听器、OAuth keyring 或轮询服务。

原因：原 broker/Composio 已有，但本机 Gmail 原生订阅缺登记/续期/回调/撤销的完整入口。参考 Rakazo 的 Recall calendar connection 属另一供应商日历协议，不能冒充 Gmail/Google Calendar watch。Pipedream 根许可限制商业使用，未使用其代码。

同一原维护 tick 只在已启用维护阶段调用 GmailWatches，关闭先等原订阅再关闭 LocalRoutines。原 owner 项目页/CLI 与公网 Google 验签回调使用各自正确边界，不把回调载荷当用户批准或工具授权。

未采用：新 scheduler/DB/消息队列、自动云资源和账户创建、静默重发未知 watch、丢失历史后猜新基准。Gmail 只有账户级 watch，登记/续期/停止必须明确告知并确认影响原邮箱。

全部测试/编译/检查/审查/来源完整性和真实服务／账号／设备操作按用户要求暂停；仅保存后置场景源码，不能声明功能可用。原生日历和全 G01–G13 保留。
