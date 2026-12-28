import OpenAI from "openai";

declare module "openai/resources/chat/completions/completions" {
  interface ChatCompletionCreateParamsBase {
    thinking?: { type: "enabled" | "disabled" };
  }
}

export type Message = OpenAI.Chat.ChatCompletionMessageParam;
export type ToolDefinition = OpenAI.Chat.ChatCompletionFunctionTool;

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`缺少 ${name}`);
  return value;
}

function readThinkingOption(): { type: "enabled" | "disabled" } | undefined {
  const value = process.env.LLM_THINKING?.trim();
  if (!value) return undefined;
  if (value === "enabled" || value === "disabled") return { type: value };
  throw new Error('LLM_THINKING 只能是 "enabled" 或 "disabled"');
}

const apiKey = requireEnv("LLM_API_KEY");
const model = requireEnv("LLM_MODEL");
const baseURL = process.env.LLM_BASE_URL?.trim() || undefined;
const thinking = readThinkingOption();

// 通过 OpenAI Chat Completions 兼容协议接入任意厂商模型。
const client = new OpenAI({
  apiKey,
  baseURL,
});

const includeUsage = process.env.LLM_INCLUDE_USAGE?.trim() !== "false";


export async function callModel(
  messages: Message[],
  tools?: ToolDefinition[],
  onDelta?: (text: string) => void | Promise<void>,
  toolChoice?:"auto"|"none",
) {
  const request: OpenAI.Chat.ChatCompletionCreateParamsStreaming = {
    model,
    messages,
    stream: true,
    ...(includeUsage ? { stream_options: { include_usage: true } } : {}),
    ...(tools?.length ? { tools } : {}),
    ...(tools?.length && toolChoice ? { tool_choice: toolChoice } : {}),
    ...(thinking ? { thinking } : {}),
    
  };

  const stream = await client.chat.completions.create(request);

  // 一块一块的 content 交给调用方，拼进历史的必须是完整的一句话
  let currentFullContent = "";
  const currentFullToolsCall: { id: string; name: string; args: string }[] = [];
  let finishReason: string | null = null;
  let promptTokens: number | undefined;

  for await (const streamContent of stream) {

     // 必须在 if (!choice) continue 之前读取，因为带 usage 的末包 choices 常为空
    if (streamContent.usage?.prompt_tokens != null) {
      promptTokens = streamContent.usage.prompt_tokens;
    }

    const choice = streamContent.choices[0];
    if (!choice) continue;
    if (choice.finish_reason) finishReason = choice.finish_reason;
    const delta = choice.delta;
    if (!delta) continue;

    if (delta.content) {
      currentFullContent += delta.content;
      // 等这条 token 写进 SSE 再读下一块，避免工具轮次多的时候正文被 done 冲掉
      await onDelta?.(delta.content);
    }

    for (const toolcall of delta.tool_calls ?? []) {
      const current = currentFullToolsCall[toolcall.index];
      if (current) {
        if (toolcall.id) current.id += toolcall.id;
        if (toolcall.function?.name) current.name += toolcall.function.name;
        if (toolcall.function?.arguments) current.args += toolcall.function.arguments;
      } else {
        currentFullToolsCall[toolcall.index] = {
          id: toolcall.id ?? "",
          name: toolcall.function?.name ?? "",
          args: toolcall.function?.arguments ?? "",
        };
      }
    }
  }

  const message = {
    role: "assistant" as const,
    content: currentFullContent || null,
    tool_calls: currentFullToolsCall.length
      ? currentFullToolsCall.map((cft) => ({
          id: cft.id,
          type: "function" as const,
          function: { name: cft.name, arguments: cft.args },
        }))
      : undefined,
  };
  return { message, finishReason ,promptTokens};
}
