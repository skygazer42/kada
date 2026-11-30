# G06 应用事件订阅管理入口

状态：源码已写入；全部未测试、未编译、未检查，运行服务未更新。

固定源码为 [OpenMausBot 3aec210054cdbafec0701100796335f0de1a5b8e](https://github.com/milind-soni/OpenMausBot/tree/3aec210054cdbafec0701100796335f0de1a5b8e)：

| 原执行代码 | 当前适配 |
| --- | --- |
| `server/app-event-catalog.ts` 的 `eventType` | `src/ports/app-event-catalog.ts` 提取原配置字段、必填/默认值、交付类型和字段参考；本地导出和返回类型推导适配 |
| `src/components/automations/AppEventEditor.tsx` | `src/subscription-page.ts` 的应用/事件/账号/设置选择、过滤字段与本机任务选择；复用现有 DOM、主题与票据 |
| `src/components/automations/app-actions.ts` | 启停/撤销接原 AppEventSubscriptions 的当前修订与稳定请求 ID，不复制 React store 或另一自动化运行器 |
| 既有 `server/app-trigger-broker.ts`、`app-triggers.ts`、`app-trigger-host.ts` 移植 | 继续负责现有服务的登记、维护、远端清单、事件游标和原 LocalRoutines 投递；本批不替换 |

原文件、Apache-2.0 许可及适配说明保留在 `third_party/OpenMausBot/SUBSCRIPTION-SOURCES.json`。本批新增来源未执行完整性检查。

## 用户流程

工作台「应用事件订阅」或 `subscriptions browser --workspace 原项目` 打开 `/app-subscriptions`。通过原本机一次性票据进入，无 daemon token 暴露给页面。页面管理本机订阅，任务选择限制为当前项目的原生 webhook 事件任务。

没有事件任务时，可选择当前项目助手、填写要求和每次成本/时长预算，创建原生事件任务；通知任务不使用助手和执行预算。使用稳定 `app-event-请求UUID` 原生 ID，任务创建重试复用原 Pi 记录。此时不运行任务，没有订阅/事件不会启动工作。

G08 触发接线追加时，事件任务创建页补入原 Native Routine 必需的非空精确匹配字段；每项名称须在订阅交付字段中映射，不使用空 equals 绕过原事件合同。团队页创建的 workflow/webhook event 规则也可沿同一订阅选择入口接收，不新增 provider 运行器。追加源码同样全未验证。

新增订阅时明确选择原任务及其当前修订，填写应用名、已连接账号 ID，读取已配置服务的事件目录。原目录转换函数生成必填/默认设置及交付类型说明。选择交给任务的有界标量字段和精确过滤条件，勾选启用后保存。账号连接、服务 token 和 provider 凭据仍由原服务管理，设置不能存储凭据。

现有订阅可改名称、选定当前任务修订、修改交付字段/过滤条件或启停。服务端 `setEnabled` 允许停止已经失配的旧原生规则绑定；恢复仍必须核对原固定规则修订和已安排状态，不因停止而自动改绑。更换应用/账号/服务设置需新建替代并明确撤销旧绑定。

创建结果未知时，原后端继续保留 `creating`，不重新创建。页面读取原服务 inventory，列出对应应用、事件、账号、配置、完整 bindingHash，明确确认后调用原 adopt。已撤销但未知远端身份的绑定也可先接回用于远端清理，不恢复接收；共享远端身份仍按原后端其他有效本地绑定决定是否删除。

浏览器未知写入结果保留原请求和字段，在同一结果确认前不提交替代写入。原生任务读其稳定 ID，订阅读原 operations 回执。同步仍由原维护和游标/发生项回执处理，明确操作会维护本机全部当前服务订阅；没有新增调度器、队列或 Agent。

## 接口

- owner POST `/v1/app-event-subscriptions/browser-link`，正文 `workspace`。
- owner POST `/v1/app-event-subscriptions/:id/enabled`，正文 `revision`、`requestId`、`enabled`。
- owner GET `/v1/app-event-subscriptions/operations/:requestId`。
- `subscriptions enable/disable ID REVISION REQUEST_ID` 和 `subscriptions operation REQUEST_ID`。
- `/app-subscriptions` 的 state/catalog/inventory/rules/subscriptions/operations/sync 适配复用相同服务，项目身份取票据会话，不接受正文覆盖。

## 范围

本批不部署或请求真实 broker，不连接账号，不运行模型/浏览器、重启服务或安装依赖。供应商特定的 Gmail/Calendar 直连续期与回调仍待接，已有 broker 的内部供应商维护不冒充 Kada 新增的直连能力。远程普通成员不能打开这一本机管理入口；完整 G06 及 G01–G13 统一验收继续挂起。
