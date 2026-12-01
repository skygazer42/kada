# 日历原生推送复用原 Pi 入站

选择固定官方 GoogleApis 的 events.watch/list、calendarList.get、channels.stop 和 OAuth2.userinfo.get 真实请求，直接接原 CalendarWatches 必要业务文件和 LocalRoutines.receiveEvent。首次基准／续期原游标、原通道 id/resourceId、未知操作和冻结 delta 是最少必须状态，不复制 SDK runtime 或增加依赖。

拒绝：拿 Recall calendar connection 或 Gmail Pub/Sub 当 Google Calendar 通知协议；Google Calendar 使用设置的 Channel.token 回传，不冒充 Google JWT 签名。通知只触发原 Google metadata 读取，不能带来新日历动作／预算权限。

未知登记不重发，带原 HMAC 通道 token 的回调可提供资源证据但不改写旧操作成功；明确 stop 只清原准确通道。新旧通道并存时先确认新通道，再清旧通道。已停止的通道保留到同一原操作历史，当前有限通道列表只保存未解决项。

410 保留缺口，不用最近事件或新的全量基准冒充补齐。原 OAuth／账号／配置／密钥／项目／规则变化时停止自动推进，继续原维护 tick 和关闭，不另建事件队列、调度器或 Agent。

用户禁止测试、编译、检查、审查、来源校验和真实平台操作；最小后置源码只保存，未执行。Graph／其他日历、账号基础设施设置、过期历史回补、跨主机归属及原生手机订阅页单列未完成。
