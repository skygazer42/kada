# Kada 私有加密中继

直接移植 Codync 固定提交 `9dae3e2bec9b91a4a42f85a943eb3983f95d0503` 的 `private-relay`，保留签名 ACL、电脑注册、设备准入、在线状态、加密帧转发、离线邮箱和请求限额。原线协议、签名标签仍保留，供已移植原生加密代码互通；服务不读取模型、任务或明文文件。

入口 `src/index.ts` 只将配置改为 `KADA_PRIVATE_RELAY_DATA`、`KADA_PRIVATE_RELAY_TOKEN`、`KADA_PRIVATE_RELAY_PUBLIC_URL` 与 `PORT`。监听继续使用 loopback，由既有 HTTPS 代理暴露。SQLite 只属于这个单独部署的原中继，不替代 Kada/Pi 的任务存储。

完整原源码和许可见 `../third_party/Codync/mobile-source/private-relay/` 以及该目录的 LICENSE/NOTICE；`store.ts` 只补 Node dirname 适配 Windows 路径。当前没有安装依赖、启动、部署、测试、编译或检查；服务与端到端加密互通仍未验证。当前 Kada 宿主不执行离线邮箱中的请求，实时加密通道以原请求身份收回结果。
