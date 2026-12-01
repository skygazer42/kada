# G02 原实时 RFB 经现有加密中继

不新增中继服务或加密算法。原 noVNC 支持 raw channel，因此在原 PortalRelay 的 authenticated RPC 内按序传原 RFB 字节，WebSocket 与 relay 共用现有 connect、RFB filter、持有者和释放路径。手机只加载原页和固定 noVNC 资源，随机页面 secret 只允许同一 scope/view 的少量动作，不给 bearer、provider URL、宿主命令或任意网络桥。

输出游标确认保留丢响应的原段，输入序号和摘要只重读最近 ack，未知输入断开不重发。10 秒 read 等待放在 paired 锁外，撤权／回交不被轮询占住；授权读取前后及真实上行／下行均检查原 gate。慢消费者只保留8MiB/2048段，触顶关闭而不无限缓存。

原 humanHold 是控制状态，原资源 grant 不应被自己的 takeover revision 失效；只推全局业务修订，资源／账号／工具改变仍换 resource revision。确认回交才结算原 native open 缓存，否则旧请求仍可恢复，新的用户意图也能明确重新开屏。

没有复制云端 HTML、建设新执行内核或把RPC中继说成已经证明低延迟。实际吞吐／弱网／触摸与键释放待用户开启统一验收。源码出处和必要差异见 NATIVE-DESKTOP-RELAY-SOURCES.json。用户禁止测试／编译／检查／审查和真实平台，本批只有源码与最小延后断言。
