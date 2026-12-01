# G02 原生恢复沿用原账号证据与同一业务记录

旧 lifecycle/files/terminal grant 没有授权账号重绑或原创建认领，因此增加明确 recovery 能力，旧授权不自动扩展。普通管理状态仍拒绝过时绑定，恢复页可独立打开当前新授权下的原绑定最小状态；主人重新授权当前凭据代次后才可重绑。

复用原 recoveryPlan/applyRecovery/performRecovery 与 recoveries 同一原子记录，只有必要原 actor/scope/body 摘要放入可选 metadata。单独 native apply 重放只读；继续恢复必须明确 resume 同一命令，停止也只写该原记录，不新建 runtime/database 或执行原 create/start/stop/delete。外部证据和 ID-before-rename 沿原 OpenMaus 实现。

恢复主流程可能跨同一配对的旧管理 grant，所以允许原 actor 在准确 workspace/provider 选择自己的原生命周期请求；其他设备、重配对或宿主未决请求拒绝，跨身份迁移不在本批。原人工持有、Pi 活跃租约和其他 actor 未完成工作也阻止手机恢复，不能借恢复界面抢占。

恢复成功后原 unknown 事实仍保留，用 resolvedByRecovery/recoveryId/recoveryDisposition 表示明确结算，避免旧管理等待永远阻塞，也不虚构原动作成功。released-unknown 只说明本地解除，云电脑可能仍存在并计费。手机先保存原完整预览/命令，未知不换目标或新请求；撤权后只给原身份最小 receipt/stop。

没有新增凭据编辑器、自动采用新账号、跨电脑请求迁移或第二套控制内核。本轮由当前会话实现，未派发并行或审查。固定原代码与差异见 NATIVE-CLOUD-RECOVERY-SOURCES.json。用户禁止测试、编译、检查、审查、来源验证和实际平台操作，本批后置断言仅源码，真实恢复效果尚未验收。
