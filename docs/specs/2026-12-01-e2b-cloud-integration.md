# G02 E2B 接原云电脑主流程

用户已明确“先接E2B”。本批继续暂停测试、编译、检查、审查、来源完整性与真实App／云账号／沙箱／服务／依赖安装，只写源码。固定来源沿 `docs/specs/2026-12-01-e2b-cloud-provider.md` 和 `third_party/E2BDesktop/SOURCES.json`，E2B包级MIT、根Apache-2.0以及Connect Apache-2.0原许可保留。

## 共用模型和执行

新增薄 `src/ports/cloud-provider.ts`，导出 `cloudProviderSchema`、`CloudProviderConfig`、`cloudMachineId`、`cloudMachineSchema`、`CloudMachine`、`CloudProvider` 与 `createCloudProvider(config,fetch?)`、`cloudMachineReady(state)`、`cloudMachineStopped(state)`。配置为原Boat与实际E2B schema union；ID原样为Boat bx_ 或E2B原DNS label，不加假前缀或映射成另一机器。实际client.get/list/create会按provider再次校验准确原ID和metadata。

CloudComputers、命令／文件／viewer现有port改依赖该最小共用表面，原Pi/ComputerBridge/store/roles/control/预算/approve与未知回执保持。原cloud-computers.json可保存两种实际machine；原类型和旧记录仍可读，不迁移历史ID／操作／凭据。模型、native和浏览器沿原目录／preview/apply／receipt／capture／file，而不是另建E2B执行内核或数据库。

## E2B必须保留的差异

- create必须把原操作已保存的expectedName作为metadata.kada_name传入真实create；先保存原sandbox ID，再做原`prepareDesktop`。没有rename API，不能伪造成功改名，已有metadata不匹配时拒绝认领改名。
- `account()`返回null，公开API不证明稳定账号ID／login，不能编造。原配置和credentialHash继续绑定，跨凭据账号恢复不能用null当证据；未知delete只有同一原凭据和原knownID可证明不存在，换凭据需主人额外实际证据，不猜。
- create没有可靠幂等重放证明时，必须持久记录sent-before-create，并且原boxId未知的sent请求不再次create；通过原inventory+metadata/name+原ID显式找回。不把“发过Idempotency-Key头”当E2B服务有幂等保证。
- stop为原pause，状态paused；resume为原connect，显式用户动作才允许；不能在截图／文件／读取进程时自动启动。
- viewer走实际私有x11vnc/noVNC socket和原password，provider/envd token留宿主，网页不取E2B任意HTML。原viewerConnection已固定target/holder时才mint原连接，VNC连接启动意图ID固定同原resource/driver/holder。
- `prepareDesktop`和viewer首次启动调用原once命令，未知不换新actionId重做；实际原ID／原命令回执保留，不能凭desktopSDK调用返回就认定成功。

## 正常入口

`harness.config.json.cloudComputers`可选新增明确 `{id,name,provider:'e2b',tokenEnv,api,domain,template}`，默认不配置，不安装SDK或启动driver。原owner云电脑page/API/CLI与独立手机grant选择该provider，当前原ID/revision字段两端接受新增原DNS label但仍拒绝任意URL和空白／路径字符。库存／恢复准确原provider，不能因ID格式相似把Boat原请求改投E2B。

配置示例（仅文档，不写入用户现有配置、不调用平台）：

```json
{
  "cloudComputers": [{
    "id": "e2b-desktop",
    "name": "E2B 桌面",
    "provider": "e2b",
    "tokenEnv": "E2B_API_KEY",
    "api": "https://api.e2b.dev",
    "domain": "e2b.dev",
    "template": "desktop"
  }]
}
```

父共享入口和Android/iOS原生命令已接受原E2B ID，owner恢复表单接受两种准确ID格式；实际provider/get和原body/target绑定仍作第二道准确校验，不从ID语法自动推断provider。

所有真实E2B套餐／域名／envd版本／模板／长命令／VNC／stream文件、未知create及恢复、费用／到期和账号效果未验收。缺配置或scope token时明确拒绝，不悄悄改用公开无认证sandbox或另建替代机器。
