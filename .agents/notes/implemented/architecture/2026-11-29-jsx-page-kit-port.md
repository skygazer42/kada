# Agent Note: 交互页面套件直接移植 Rakazo 源码

Status: implemented

## Problem

现有HTML隔离预览没有可复用的JSX组件、编译和源码诊断。用户已将G01–G13全部列入移植范围，要求优先直接搬成熟源码，移植收齐后统一测试；单独重写图表/表单/布局会重复参考项目已有工作。

## Decision

G09第一批原样保留Rakazo `e64d73292179c16b29e4282b4ce6255e6e05d8be` 的page-kit/src及ui-tokens源文件，共51份，原Git blob和SHA-256保存在third_party/Rakazo/SOURCES.json。Apache-2.0许可证及上游NOTICE保留。编译器、指南、组件名、shadow检查和Sucrase解析类型复制到src/ports，只改模块路径及出处注释；源码大小常量和UTF-8计数函数从原contracts提取，不导入上游数据库schema。

src/rakazo-page-kit.ts只适配原runtime-build构建入口和token模块别名。原UI运行时、验证/编译及`rakazo/page`导入合同保持。React、ReactDOM、Sucrase和esbuild按原套件版本加入直接依赖。新本机任务jsxPageDelivery提供按需指南工具，避免每次请求加载整份组件手册；原角色工具选择仍有效。

原artifactTarget先验证交付及固定哈希，再为最多256KiB的JSX编译隔离预览，HTML原1MiB范围保持。预览仍无网络、宿主存储和应用动作桥；JSX boot数据转义小于号，代码只在原sandbox iframe内运行。原源码检查是质量诊断，安全边界仍是iframe/CSP。组件脚本为进程内编译缓存，不新建页面执行器或服务。

本篇只说明已写入的移植架构。后续[保存页版本与链接](2026-11-29-saved-pages.md)接入已核验源码的本机版本存储、显式分享与撤回；可写交互数据及协作仍属于同一已批准范围，并未因可编译而宣称完成。用户要求统一测试，因此当前只运行类型和组件打包检查；新增JSX验收用例已写入test/jsx-page-preview.test.ts但尚未执行，也没有浏览器通过结论。

与[原个人助手服务](2026-11-23-personal-assistant-services.md)部分重叠：原HTML/文件哈希与令牌边界继续有效，本篇扩展为用户新批准的JSX套件。没有替代原任务、预算、Pi或凭据机制。[完整移植计划](../../../../docs/superpowers/plans/2026-11-29-g01-g13-source-port.md)

## Alternatives considered

重新实现组件可以少引入几个依赖，但重复成熟的表格/图表/日历/表单和本地化，违背当前直接移植要求。复制整个Rakazo后端有页面数据库和协作，却会替换Pi任务及授权；只保留独立套件，并在原文件预览挂接。为导入contracts引入其所有schema更省一次提取，却新增无关模块和依赖；当前验证器实际只消费大小常量/计数字节函数。

## Consequences

移植文件与固定上游Git blob逐项字节一致。主程序TypeScript及原组件运行时打包通过，产物435706字节；这只是编译证据，不是交互、隔离、哈希回归或G09功能验收。实际Kada入口的首次编译需读取仓库内third_party资源，打包发布必须保留该目录。统一测试还须覆盖旧HTML、有效/无效JSX、原交付改动、旧令牌/重启、嵌入脚本文本、实际组件交互和数据范围。未运行模型、真实账号、云资源或设备授权。G01–G13整体保持未完成。
