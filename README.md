# genshin-agent

原神小助手是 Agent 开发课程基础篇的示例项目。使用 Bun 和 Hono 提供 HTTP 服务，支持命令行多轮聊天、流式回复、工具调用和历史消息摘要。

课程视频：[Bilibili](https://www.bilibili.com/video/BV1MGnB63Eib/)

## 快速开始

安装 [Bun](https://bun.sh)，在项目根目录执行以下命令。已有 `.env` 时跳过复制。

```sh
bun install
cp -n .env.example .env
```

编辑 `.env`，选择支持 OpenAI Chat Completions 协议、流式输出和工具调用的模型。

| 变量 | 配置说明 |
|---|---|
| `LLM_API_KEY` | 必填，模型服务的 API 密钥 |
| `LLM_MODEL` | 必填，模型服务提供的模型 ID |
| `BETTER_AUTH_SECRET` | 必填，可用 `openssl rand -hex 32` 生成，重启时保持不变 |
| `LLM_BASE_URL` | 使用其他兼容服务时填写其 API 根地址，默认使用 OpenAI |
| `LLM_THINKING` | 仅在服务支持时设置为 `enabled` 或 `disabled`，留空时不发送该参数 |
| `BETTER_AUTH_URL` | 默认 `http://127.0.0.1:3000`。修改此项不会改变服务监听端口或客户端地址 |

在第一个终端启动服务。启动时 Drizzle 会自动同步 SQLite 表结构并写入示例数据。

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
| `get_yatta` | 本地缺少资料时，联网查询 `gi.yatta.moe` 的中文目录 |

`get_yatta` 按中文全名依次匹配角色、武器和圣遗物，命中后将基础资料写入本地库。它不会自动建立角色与装备的推荐关系。调用后 Agent 停止使用工具，在剩余步数允许时生成最终回复。

[工具 Agent](src/agents/tool-agent.ts) 每轮最多调用模型 5 次，生成历史摘要的调用另计。历史超过 6 条消息时，Agent 会尝试总结较早的消息，至少保留最近 6 条原文，并避免拆开工具调用和结果。摘要只用于本轮请求，数据库仍保留原始消息。

项目根目录的 `agent.sqlite` 保存账号、登录会话、聊天记录和游戏资料。`log.txt` 记录用户输入、工具调用和回复。两者都可能包含私人信息，已加入 `.gitignore`。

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

## 手稿

课程手稿位于 [drawings/](drawings/)。第 1 至 6 节的原稿来自 Obsidian 库 `orbitproxy/Excalidraw`。

| 文件 | 来源 | 内容 |
|---|---|---|
| `drawings/lesson-1.excalidraw` | `agent-dev-lesson-1.excalidraw` | 第 1 节 |
| `drawings/lesson-2.excalidraw` | `agent-dev-lesson-2.excalidraw` | 第 2 节 |
| `drawings/lesson-3.excalidraw` | `agent-dev-lesson-3.excalidraw` | 第 3 节。这一节只画了开场的「01 课程目标」 |
| `drawings/lesson-4.excalidraw` | `agent-dev-lesson-4 5.excalidraw` | 第 4 节 |
| `drawings/lesson-5.excalidraw` | `agent-dev-lesson-5 3.excalidraw` | 第 5 节 |
| `drawings/lesson-6.excalidraw` | `genshin-agent-gap 12.excalidraw` | 离生产闭环还差什么 |
| `drawings/lesson-7.excalidraw` | `drafts/genshin-gap/server-client.excalidraw` | 服务端和客户端。两种架构、SSE、一次对话怎么走、每个文件做什么 |
| `drawings/persistence.excalidraw` | `persistence 2.excalidraw` | 持久化。内存和硬盘、SQLite、Drizzle |
| `drawings/sampling.excalidraw` | `sampling 4.excalidraw` | 采样和思考。温度、草稿、档位 |

用 VS Code 的 Excalidraw 插件打开，步骤和截图见 [drawings/README.md](drawings/README.md)。

## 目录结构

```
src/
├── index.ts                # 启动 HTTP 服务
├── client.ts               # 测试客户端：注册、登录、发消息
├── db/                     # SQLite、Drizzle 表结构和示例数据
├── http/                   # 路由、JSON、SSE
├── auth/                   # Better Auth：用户和登录 token
├── chats/                  # 聊天、消息，以及一轮对话
├── agents/                 # 回答方式
│   ├── chat.ts             #   普通对话：调一次模型就结束
│   └── tool-agent.ts       #   当前入口，负责历史摘要和工具调用循环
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
