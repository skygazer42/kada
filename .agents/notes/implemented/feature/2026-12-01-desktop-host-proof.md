# G02 桌面原宿主签名不冒充硬件证明

复用原NativeMobile Ed25519key/computerID和原生RelayCrypto，不另建密钥或数据库。原scope/driver/physicalSession/nonce/30秒时间窗由同一原host签名，native按既有配对公钥验证且保存原graphicalsession pin。任意远端HTTP MCP没有本地ownership时不由当前宿主代签。

这能防止原生客户端悄悄改投其他宿主/driver/session或使用旧nonce证明，不是TPM/不可克隆硬件attestation。规格如实保留独立远端MCP/硬件级证明限制，签名不替代逐次grant/holder/ControlStatus/frame受理。close/receipt清理不要求后来grant，避免撤权后无法回交。

原密钥、bearer、OS用户名/hostname不进页面或模型。用户暂停全部测试/编译/检查/审查与真实服务，本批只源码与最小延后签名/错误nonce场景，实际换机/时钟/恢复未验收。
