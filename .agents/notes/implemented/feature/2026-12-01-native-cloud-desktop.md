# G02 手机接管复用原 RFB 和人工持有

选择独立准确 resource/grant generation，原 paired device/current identity 在票据和每段画面／输入转发时受理；原 owner viewer 和新 paired HTTPS 前缀共用同一 noVNC/RFB 实现。WebView 只拿一次性 ticket，不拿 paired bearer 或厂商长期 token，也不运行云端提供的页面代码。

原因：已有 Boat viewer 限本机 owner origin，直接把原 URL 返回手机会指向错误 loopback，或把 owner 权限暴露给手机。单独 paired 前缀和精确 grant 的薄适配可保留原 Pi 电脑租约、humanHold、按键释放和控制归属。

回交仅读自己的原 viewer，撤权后保留 identity-only cleanup；重新分享产生新 grantId，旧画面不恢复。原 open 请求和短期 viewer 仍使用已有内存登记，native 原命令先入原安全存储，服务重启保留 humanHold 而不猜成功。未确认 close 可同 ID 续办。

画面已显示时复用原页面内重连，原生重开只面向当前未显示的同一 viewer，避免替换 URL 触发原 pagehide 回交。只读 receipt 固定 canView=false，历史持有回执不冒充当前画面授权。

未采用：扩大聊天／文件／项目设置权限；把 Portal RPC 说成透明 RFB 中继；手机自动建机／启停／删除／取文件；另建接管数据库或 Agent runtime。纯中继画面和跨重启自动持有恢复单列缺口。

固定 OpenMaus 实际 target/lease/RFB/noVNC 源码和原许可证沿 NATIVE-CLOUD-DESKTOP-SOURCES.json。用户禁止测试、编译、检查、审查、来源校验和真实平台操作；本批只保存后置源码，实际手机／云平台行为未验收。
