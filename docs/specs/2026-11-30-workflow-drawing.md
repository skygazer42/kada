# G08 文字、形状与画笔移植

本增量为源码实现，尚未执行测试、编译、检查或浏览器操作。完整 G08 仍需媒体端口和统一验收。

## 实际源码参考

使用 Suparagent `f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc`（Apache-2.0）已经保留的原文件：

| 原文件及符号 | 本机实现 |
| --- | --- |
| `frontend/components/workflows/WorkflowCanvas.tsx` 的 `ShapeKind`、`SHAPE_DEFAULT_SIZES`、`STAR_POINTS`、`SHAPE_POLYGONS`、`ShapeSurfaceSvg` | 七种形状的默认尺寸、星形/多边形原公式，DOM/SVG 映射到原工作流编辑器 |
| 同文件的 `NODE_SIZE_CONFIG.shape/text`、`font_size` 控件和渲染、`CANVAS_COLOR_PALETTE` | 原尺寸上下限、四档字号、颜色选择及主题文字色 |
| 同文件的 `FreehandStroke`、画笔 pointerdown/move/up、橡皮擦采样点命中和 SVG path | 原指针/世界坐标、采样点及画线算法，适配原草稿和取消手势 |
| `backend/app/schemas/workflow.py` 的 `ShapeStep`、`TextStep` | 仅提取展示字段，严格映射原 Pi 画布元数据，未复制 Python 流程运行时 |

原始源码、许可及原有出处清单保持在 `third_party/Suparagent`；本批没有执行新的源码完整性检查。

## 保存与执行边界

继续复用原 Pi `TeamWorkflows` 的定义、修订和不可变保存回执。`canvas.annotations` 增加 `shape`、`text`、`draw`，原 note/section 数据仍可读。它们共同最多 32 项，不进入原执行步骤，不占用原八个执行节点，不改变模型、成员、工具、审批、预算或访问上限。旧聊天工具没有新增画布写入字段，省略画布的原保存沿原逻辑保留这些数据。

形状使用原七种取值：rectangle、circle、diamond、triangle、inverted、oval、star。文字沿原 small/medium/large/h1；展示文字最多 2000 字符，仍用 SVG text/tspan，不解释 HTML。颜色仅允许主题 ink 或六位十六进制值，不接受 SVG/CSS 引用或 URL。原 shape/text 尺寸限制在原生输入 schema 和编辑器一致生效。

画笔先按原项目保存世界坐标采样草稿，完成一笔后把点转换为该笔边框中的 0–1 坐标，以复用原移动、缩放及区域包含逻辑。每笔最多 512 点；达到上限时完成当前草稿笔画并给出提示，下次按下再画新笔，不静默丢弃已采样内容。笔画单击也可显示。画笔与其他元素一起持久化；源项目的临时 strokes 状态不另建本机存储。

橡皮擦沿源项目整笔删除和 22 世界坐标半径的采样点命中。该算法可能错过稀疏点之间的线段，代码保留 shortcut 说明；本批未另写曲线碰撞系统。Escape、pointercancel 和意外丢失捕获恢复该手势开始前的完整画布，取消编辑不写入原定义。

## 正常入口

团队工作台原“新建/编辑流程”中增加添加形状、添加文字、画笔/橡皮擦和删除最后一笔。形状/文字/笔画沿原侧栏编辑器改色、尺寸或内容；七种形状和字号使用原选择控件。原 pointer 拖动、方向键、Alt 调尺寸、区域包含移动、适应画布和原保存/未知响应身份继续复用。绘制模式先处理画笔手势，不误接到执行端口。

验收源码保留在原 `test/workflow-canvas.test.ts`，覆盖原绘制点到可移动/缩放边框、可见位置擦除、其他注释保留、单点笔画及严格元数据边界；本批没有执行。真实触控、浏览器交互、恢复和所有 G 项统一验收继续等待用户安排。
