import { DrizzleQueryError } from "drizzle-orm";
import { reply } from "../agents/tool-agent";
import { logLine } from "../utils/logger";
import { append, load, nextSeq, savePromptTokens, saveSummary, type Chat } from "./store";

export async function runTurn(
  chat: Chat,
  text: string,
  send: (event: string, data: unknown) => void | Promise<void>,
) {
  const { userId, id: chatId } = chat;
  try {
    logLine(`role: user --- ${text}`);
    await append(userId, chatId, { role: "user", content: text });
    const activeMessages = await load(userId, chatId);
    if (!activeMessages || activeMessages === "forbidden") throw new Error("无法读取聊天");
    // question 已经 append 进这个 chat，reply 只负责接着跑
    const answer = await reply(
      {
        summary: chat.summary,
        lastPromptTokens: chat.lastPromptTokens,
        activeMessages,
      },
      {
        onDelta: async (delta) => {
          await send("token", { seq: nextSeq(chat), text: delta });
        },
        onMessage: async (message) => {
          await append(userId, chatId, message);
        },
        onSummarize: async (summary, untilMessageId) => {
          await saveSummary(chatId, summary, untilMessageId);
          chat.summary = summary;
          chat.summaryUntilMessageId = untilMessageId;
          chat.lastPromptTokens = 0;
          await send("summarize", { text: "context summarized" });
        },
        onUsage: async (promptTokens) => {
          await savePromptTokens(chatId, promptTokens);
          chat.lastPromptTokens = promptTokens;
        },
      },
    );
    logLine(`本轮响应回复 --- ${answer}`);
    await send("done", { seq: nextSeq(chat), text: answer });
    console.log(`用户 ${userId} 聊天 ${chatId} 本轮结束`);
  } catch (error) {
    const message = error instanceof DrizzleQueryError ? "数据库操作失败"
      : error instanceof Error ? error.message : "本轮失败";
    await send("error", { seq: nextSeq(chat), message });
    console.log(`用户 ${userId} 聊天 ${chatId} 本轮失败：${message}`);
  }
}
