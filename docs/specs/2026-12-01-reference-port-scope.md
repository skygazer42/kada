# G01–G13 按实际参考源码收口

此页落实用户最新目标，覆盖此前“先把G02全部扩展完成”的执行顺序：按4路并行（主任务加3个实现子任务，有调度接口时），先移植G01–G13参考项目真实存在的代码，功能代码收齐后再由用户开启统一验证。没有对应源码的扩展不继续自行设计，不再把推测的完整产品能力无限加入缺口。

## 执行边界

- 参考固定实际执行代码，不以README宣称、类型占位、供应商文档或模拟实现冒充移植。需要满足当前协议时做最小适配，复用原Pi、权限、原请求、会话和持久化，不搬第二个Agent内核。
- 当前禁止测试、编译、类型／语法／lint、扫描、审查、来源完整性、验证脚本、git status/diff；也不新增测试工作。必要定位源码、编辑和已有授权的Fork提交推送继续。
- 不调用真实模型、平台账号、电脑、云沙箱或服务，不安装／启动驱动，不请求OS权限、不重启或部署。历史提供的key不重复使用或输出。
- 每项保留固定完整source commit／实际文件／许可／原行为和必要适配；源码已接、无对应参考实现、依赖平台设置、等待统一验证分别标记。
- 只因“我们还能加什么”产生的TPM、另一云厂商、手机文件夹／批量、公共市场、企业IdP、CallKit等，不自动成为本轮硬性新增。已有固定参考中确有实现才移植，没有则收口；之前已写入的代码和用户数据不为收口而删除。
- E2B是用户已选的来源；当前已保留真实固定SDK/desktop代码，只接这些源码实际支持的create/get/list/pause/connect/delete、命令／文件／VNC。没有account证明和rename接口的部分明确不提供，不编造行为或扩建云平台。

## 固定参考与主流程

| G | 采用的实际参考 | 本轮收齐的主流程 |
| --- | --- | --- |
| G01 | OpenMausBot selection与现有Pi角色归属 | 旧会话明确刷新助手目录、准确版本采用和原预算／恢复 |
| G02 | OpenMaus真实computer/control/Boat；Windows-MCP；已保留Cua；用户所选E2B | 原电脑/驱动选择、截图输入、接管回交、云生命周期／终端文件及原请求恢复，按真实接口接线 |
| G03 | Codync真实host identity/discovery/relay，OpenMaus共享电脑 | 原电脑发现／明确配对派工、直连／中继、原结果文件及身份恢复 |
| G04 | 已接渠道及nanobot固定runtime | 从不同获授权渠道回同一具名助手／历史／问题／交付 |
| G05 | Suparagent permission_service/team policy、Rakazo/OpenMaus组织资源 | 组织／部门／成员／精确资源访问、原邀请／撤销和项目交接 |
| G06 | OpenMaus broker/trigger，Gogcli watch，GoogleApis原Calendar方法 | 已有订阅登记／续期／停止／回调／原规则受理，缺供应商实现不猜 |
| G07 | OpenMaus bot-logins/login-fill/host fill turn | 原站点／浏览器登录资料保存、授权填充与人工输入回交 |
| G08 | Suparagent workflow与Rakazo实际image/Fal video | 现有自由画布节点和实际媒体流程，源代码没有音频／编辑则不补API |
| G09 | Rakazo page-kit／页面评论版本／已保留merge来源 | JSX套件、持久页面／数据／分享评论和现有源码支持的冲突选择 |
| G10 | Codync原OpenAI/Gemini voice/call link | 实时双向语音、打断／转写／原Pi派工和结果，不凭平台名新写系统通话集成 |
| G11 | Codync固定原Android／iOS客户端代码 | 已移植的原生电脑选择／配对、聊天文件／问题／通知和实际管理入口 |
| G12 | nanobot飞书／钉钉／企业微信runtime，实际Lark SDK | 原准确路由和真实发送／媒体／原问题答复／回执，补源里已有尚未接的格式 |
| G13 | OpenMaus package-format/package-import/org-library/team-templates | Skills／助手／团队包目录与实际发布版本采用，源没有公共市场就停止扩展 |

## 状态用语

“源码接入”只代表实现代码已写入，不代表通过测试或实际平台可用。“无对应参考实现”是按用户最新要求排除的扩展，不再列成永远补不完的开发欠账；原始G01–G13用户流程没有对应源码的具体边界仍需明示，不假称实现。平台配置、凭据、OS同意／签名发行和真实体验另列待设置或待验证。

并行工具不可用时继续必要源码工作，如实记录实际启动的Agent数，不声称未发生的并行。此限制不授权用其他会话、后台模型调用或真实key绕过。
