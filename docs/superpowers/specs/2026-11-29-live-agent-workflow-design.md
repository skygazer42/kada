# 真实模型的助手派工与队列验收

用已接入的 SiliconFlow DeepSeek V3.2 在独立合成项目验证中文普通聊天→指定已保存助手→首项准备→排第二项→逐项确认→原文件与核验回传。允许通过 SILICONFLOW_MODEL 明确选择另一已登记生产模型，各模型结果独立保留，不互相冒充。核对 OpenMausBot `3aec210054cd` [原 work/standing 派工](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/drivers/agents-catalog.ts#L174) 和[同线程排队](https://github.com/milind-soni/OpenMausBot/blob/3aec210054cd/server/runtime/runtime.ts#L369) 所要求的完整用户流程，不把脚本化 provider 的成功当真实模型能力。

沿生产 Pi 1.4.0/openAICompletionsApi 和 cloudModels 模型描述；只增加有限验收驱动与指标，不强制 toolChoice、不伪造模型或工具结果。固定资料助手 read/write，无子 Agent、MCP、电脑或联网工具；关闭本机发现，只提供两份小 CSV 及两个 JSON 交付要求，独立 Node 计算器验证总和。用户提供的凭据只从进程环境/隐藏 stdin 读入，立即移出环境，只保留进程内存，不写文件、输出或提交。

最多 32 次模型生成调用，每次输出 1536 token，8 分钟，总已报告 token 达 250000 后拒绝后续生成；实际费用未知，不能把生产模型的 0 估价当免费或费用上限证明。所有宿主确认只接受既定文件、read/write 范围和用户事先给出的每项预算以内的真实 brief。源聊天不得自己建立 Goal、代做或咨询替代有交付的指定助手工作。

原生会话/用量/具体执行材料保存在忽略的独立验收目录，公开记录只含步骤结果、模型、已知用量、交付校验及明确人工介入。失败先保留实情，沿真实调用路径定位；不盲目换 prompt 或重复消耗 key。一次核心验证不证明复杂任务收益、全参考能力齐全或相对 Pi 更智能/便宜。

运行：`npx tsx scripts/live-agent-workflow.ts`，读取环境变量中的 key，或在交互终端隐藏输入。当前真实结果：DeepSeek V3.2 和 Qwen2.5 7B 各一次生成均在派工前返回 402/code30001 余额不足，目录认证与型号查找通过，实际工作流尚未验证；保留两次记录，等待可用额度，不将其解释为代码通过或代码失败。[实际记录](../../experiments/2026-11-29-live-agent-workflow.json)
