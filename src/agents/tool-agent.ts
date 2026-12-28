import { callModel, type Message } from "../models/llm";
import { SYSTEM_PROMPT } from "../prompts/system";
import { runTool, tools } from "../tools";
import { logLine } from "../utils/logger";
import type { StoredMessage } from "../chats/store";

const maxSteps = 6;
// 这节课留下的最近条数。LangChain SummarizationMiddleware 的默认是 20。
// 触发压缩的高水位 token（真实 prompt_tokens 或本地估算任一超过即触发）
const compressTriggerTokens = Number(process.env.COMPRESS_TRIGGER_TOKENS ?? 12000);
// 压缩后保留的近期原文预算（约 25%，形成锯齿形，避免刚压完下轮又触发）
const keepRecentTokens = Number(process.env.KEEP_RECENT_TOKENS ?? 3000);

function estimateTextTokens(text: string): number {
  let cjk = 0;
  let other = 0;
  for (const ch of text) {
    if (ch.charCodeAt(0) > 127) cjk += 1;
    else other += 1;
  }
  return Math.ceil(cjk + other / 4);
}

function estimateMessageTokens(msg: Message): number {
  return estimateTextTokens(JSON.stringify(msg)) + 4;
}


type ContextState = {
  summary: string | null;
  lastPromptTokens: number;
  activeMessages: StoredMessage[];
};

async function buildContext(
  state: ContextState,
  onSummarize?: (summary: string, untilMessageId: number) => void | Promise<void>,
): Promise<Message[]> {
  const { summary, lastPromptTokens, activeMessages } = state;

  // 计算当前本地估算 token（作为新消息增量与无 usage 时的兜底）
  const estimatedTotal =
    estimateTextTokens(SYSTEM_PROMPT) +
    (summary ? estimateTextTokens(summary) : 0) +
    activeMessages.reduce((sum, item) => sum + estimateMessageTokens(item.message), 0);

  // 上一轮真实值（含 tools schema 等隐性开销）+ 本轮新增估算，取较大值
  const latestMsgTokens = activeMessages.length
    ? estimateMessageTokens(activeMessages[activeMessages.length - 1].message)
    : 0;
  const currentTokens = Math.max(
    lastPromptTokens > 0 ? lastPromptTokens + latestMsgTokens : 0,
    estimatedTotal,
  );

  // 没到高水位：直接复用已固化的 summary + 未压缩原文，前缀不变，命中缓存
  if (currentTokens < compressTriggerTokens) {
    return [
      { role: "system", content: SYSTEM_PROMPT },
      ...(summary ? [{ role: "user" as const, content: `此前对话摘要：\n${summary}` }] : []),
      ...activeMessages.map((item) => item.message),
    ];
  }

  // 超过高水位：从末尾往前留出 keepRecentTokens 的原文（至少保留最后 1 条，即当前问题）
  let cut = activeMessages.length - 1;
  let keptTokens = estimateMessageTokens(activeMessages[cut].message);
  while (cut > 0) {
    const prevTokens = estimateMessageTokens(activeMessages[cut - 1].message);
    if (keptTokens + prevTokens > keepRecentTokens) break;
    keptTokens += prevTokens;
    cut -= 1;
  }
  // 保护 tool 配对：切分点不能落在 role === "tool" 上
  while (cut > 0 && activeMessages[cut].message.role === "tool") cut -= 1;

  if (cut === 0) {
    return [
      { role: "system", content: SYSTEM_PROMPT },
      ...(summary ? [{ role: "user" as const, content: `此前对话摘要：\n${summary}` }] : []),
      ...activeMessages.map((item) => item.message),
    ];
  }

  const older = activeMessages.slice(0, cut);
  const recent = activeMessages.slice(cut);
  const untilMessageId = older[older.length - 1].id;

  logLine(`上下文压缩 --- tokens≈${currentTokens}, 覆盖到消息 id=${untilMessageId}`);
  const compressInput = [
    summary ? `【此前摘要】\n${summary}` : "",
    `【新增旧对话】\n${JSON.stringify(older.map((item) => item.message))}`,
  ].filter(Boolean).join("\n\n");

  const { message } = await callModel([
    {
      role: "system",
      content:
        "把此前摘要与新增旧对话合并成一段简洁的结构化摘要。保留：1) 涉及的角色/武器/圣遗物名称；2) 已查到的事实与结论；3) 用户偏好或尚未解决的问题。不要编造。",
    },
    { role: "user", content: compressInput },
  ]);

  const newSummary = message.content?.trim() ?? "";
  await onSummarize?.(newSummary, untilMessageId);

  return [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: `此前对话摘要：\n${newSummary}` },
    ...recent.map((item) => item.message),
  ];
}

export async function reply(
  state: ContextState,
  callbacks?: {
    onDelta?: (text: string) => void | Promise<void>;
    onMessage?: (message: Message) => void | Promise<void>;
    onSummarize?: (summary: string, untilMessageId: number) => void | Promise<void>;
    onUsage?: (promptTokens: number) => void | Promise<void>;
  },
) {
  const messages = await buildContext(state, callbacks?.onSummarize);
  const called = new Set<string>();
  let steps = 0;

  while (true) {
    steps += 1;
    if (steps > maxSteps) return "查了几次还没写完，换个问法再试一次";

    const { message, finishReason, promptTokens } = await callModel(
      messages,
      tools,
      callbacks?.onDelta,
      steps === maxSteps ? "none" : "auto",
    );
    if (promptTokens != null) await callbacks?.onUsage?.(promptTokens);

    messages.push(message);
    await callbacks?.onMessage?.(message);

    if (finishReason === "length") return message.content ?? "";
    if (!message.tool_calls?.length) return message.content ?? "";

    // let yattaDone = false;
    for (const call of message.tool_calls) {
      if (call.type !== "function") continue;
      // get_yatta 是这一轮的最后一步，后面的工具不再执行。
      // if (yattaDone) break;
      logLine(`role: assistant 调用 tools --- ${call.function.name} ${call.function.arguments}`);
      let result: unknown;
      try {
        const args = JSON.parse(call.function.arguments) as { name: string };
        result = await runTool(call.function.name, args);
      } catch (error) {
        const reason = error instanceof Error ? error.message : "这次工具调用失败";
        logLine(`role: assistant 调用 tools --- ${call.function.name} 失败 ${reason}`);
        result = { error: "这次工具调用失败" };
      }
      const toolMessage: Message = {
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(result),
      };
      messages.push(toolMessage);
      await callbacks?.onMessage?.(toolMessage);
      
    }
  
  }
}
