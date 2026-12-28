# genshin-agent

原神小助手是 Agent 开发课程基础篇的示例项目。使用 Bun 和 Hono 提供 HTTP 服务，支持命令行多轮聊天、流式回复、工具调用和历史消息摘要。

## 快速开始

安装 [Bun](https://bun.sh)，在项目根目录执行以下命令。已有 `.env` 时跳过复制。

```sh
bun install
cp -n .env.example .env
```

编辑 `.env`，选择支持 OpenAI Chat Completions 协议、流式输出和工具调用的模型。

| 变量 | 配置说明 |
|---|---|
| `DATABASE_URL` | 必填，指向已创建的 PostgreSQL 数据库，例如 `postgresql://localhost:5432/genshin_agent` |
| `LLM_API_KEY` | 必填，模型服务的 API 密钥 |
| `LLM_MODEL` | 必填，模型服务提供的模型 ID |
| `BETTER_AUTH_SECRET` | 必填，可用 `openssl rand -hex 32` 生成，重启时保持不变 |
| `LLM_BASE_URL` | 使用其他兼容服务时填写其 API 根地址，默认使用 OpenAI |
| `LLM_THINKING` | 仅在服务支持时设置为 `enabled` 或 `disabled`，留空时不发送该参数 |
| `LLM_INCLUDE_USAGE` | 可选，默认开启；设为 `false` 时不传 `stream_options.include_usage`（改用本地估算触发压缩） |
| `COMPRESS_TRIGGER_TOKENS` | 可选，触发上下文压缩的 token 高水位，默认 `12000` |
| `KEEP_RECENT_TOKENS` | 可选，压缩后保留近期原文的 token 预算，默认 `3000` |
| `BETTER_AUTH_URL` | 默认 `http://127.0.0.1:3000`。修改此项不会改变服务监听端口或客户端地址 |

启动前请确认目标 PostgreSQL 数据库已建好表。服务不会自动建表或同步 `src/db/schema.ts` 的变化。

日常启动只需在第一个终端运行以下命令，服务会自动补充示例数据。

```sh
bun start
```

在第二个终端进入项目根目录，启动客户端。

```sh
bun run client
```

首次使用输入 `register`，按提示填写昵称、邮箱和至少 8 位的密码。已有账号输入 `login`，使用邮箱和密码登录。

## 试一轮对话

登录后直接输入问题即可新建聊天。可以用 [示例数据](src/db/seed.ts) 中的角色测试连续追问。

```text
米提亚是几星角色？是什么元素，用哪类武器？
她有哪些推荐武器？
```

本地为米提亚预置了「神乐之真意」和「天空之卷」。可以在 `log.txt` 中查看模型实际调用了哪些工具。

| 命令 | 作用 |
|---|---|
| `/chats` | 列出当前账号的聊天 |
| `/use <聊天ID>` | 切换到指定聊天，继续追问 |
| `/new` | 离开当前聊天，下一条消息会创建新聊天 |
| `exit` | 退出客户端 |

客户端只在内存中保留登录令牌。重新打开客户端后需要登录，可通过 `/chats` 和 `/use` 继续之前的聊天。

## 工具与上下文

[系统提示词](src/prompts/system.ts) 和工具描述引导模型优先回答已知内容，遇到不确定的信息再查询本地数据。

| 工具 | 查询内容 |
|---|---|
| `get_character` | 按角色中文名查星级、元素和武器类型 |
| `get_weapon` | 按角色中文名查推荐武器列表 |
| `get_artifact` | 按角色中文名查推荐圣遗物套装列表 |
| `get_yatta` | `get_character` 未找到角色，或查询具体武器/圣遗物资料时，联网查询 `gi.yatta.moe` 的中文目录 |

`get_yatta` 按中文全名依次匹配角色、武器和圣遗物，命中后将基础资料写入本地库。它不会自动建立角色与装备的推荐关系：`get_weapon`、`get_artifact` 返回空列表时直接回复暂无，不再拿角色名调用 `get_yatta`；而通过 `get_yatta` 补齐角色基础信息后，仍可继续调用本地推荐工具。

[工具 Agent](src/agents/tool-agent.ts) 每轮最多调用模型 6 次（达到上限步数时传 `tool_choice: "none"` 强制收口回复；生成历史摘要的调用另计）。上下文采用**高水位 Token 触发 + 持久化增量摘要**：

- 每次模型调用后记录真实 `usage.prompt_tokens` 到 `chats.last_prompt_tokens`（未返回 `usage` 时自动回退本地字符估算）。
- 当上下文达到 `COMPRESS_TRIGGER_TOKENS`（默认 `12000`）时，将已有摘要与新增旧消息合并为新的结构化摘要，持久化写入 `chats.summary` 和截断点 `chats.summary_until_message_id`，同时保留约 `KEEP_RECENT_TOKENS`（默认 `3000`）的近期原文并避免拆开工具调用和结果。
- 后续轮次仅加载 `chat_messages.id > summary_until_message_id` 的增量消息，未达高水位前保持前缀稳定，避免每轮重复压缩；所有原始消息仍完整保留在 `chat_messages` 表中。

PostgreSQL 保存账号、登录会话、聊天记录、历史摘要和游戏资料。`log.txt` 记录用户输入、工具调用、上下文压缩和回复。旧版 `agent.sqlite` 和日志都可能包含私人信息，已加入 `.gitignore`。

## HTTP 接口

注册和登录由 Better Auth 的 `/api/auth/*` 路由处理。命令行客户端通过 `Authorization: Bearer <token>` 访问以下接口。

| 请求 | 用途 |
|---|---|
| `GET /chats` | 获取当前用户的聊天列表 |
| `POST /messages` | 新建聊天并发送首条消息 |
| `POST /chats/:id/messages` | 在指定聊天中继续发送消息 |

两个 POST 接口都接收 JSON，例如 `{"text":"米提亚有哪些推荐武器？"}`。成功后通过 SSE 返回事件。

- `chat` 携带本轮的 `chatId`。
- `summarize` 表示开始压缩历史，仅在需要摘要时出现。
- `token` 携带增量文本，`done` 携带完整回复。客户端已显示增量时无需重复追加全文。
- `error` 携带本轮失败的原因。

同一聊天上一轮尚未结束时，再次发送消息会收到 HTTP 409。

## 目录结构

```
src/
├── index.ts                # 启动 HTTP 服务
├── client.ts               # 测试客户端：注册、登录、发消息
├── db/                     # PostgreSQL、Drizzle 表结构和示例数据
├── http/                   # 路由、JSON、SSE
├── auth/                   # Better Auth：用户和登录 token
├── chats/                  # 聊天、消息、摘要状态，以及一轮对话
├── agents/                 # 回答方式
│   ├── chat.ts             #   普通对话：调一次模型就结束
│   └── tool-agent.ts       #   当前入口，负责 Token 高水位摘要和工具调用循环
├── models/
│   └── llm.ts              # 模型客户端：兼容 OpenAI 协议的通用 LLM 调用
├── prompts/
│   └── system.ts           # 系统提示词
├── tools/
│   ├── index.ts            # 工具注册：汇总所有工具，按名字执行
│   ├── get-character.ts    # 角色资料
│   ├── get-weapon.ts       # 武器推荐
│   ├── get-artifact.ts     # 圣遗物推荐
│   ├── get-yatta.ts        # 匹配并保存在线资料
│   └── yatta.ts            # 请求 Yatta 中文目录
└── utils/
    └── logger.ts           # 写 log.txt
```

在 `src/tools/` 新增工具文件，导出 `definition` 和 `run`，再加入 [src/tools/index.ts](src/tools/index.ts) 的 `allTools` 数组。修改后运行 `bun run typecheck` 检查类型。
