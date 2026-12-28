import {
  pgTable,
  text,
  integer,
  boolean,
  timestamp,
  serial,
  unique,
} from "drizzle-orm/pg-core";

// 人。邮箱密码登录时，密码不在这张表上。
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  // 邮箱是否验证过。当前注册流程不发验证信，默认 false。
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 }).notNull(),
});

// 一次登录发出的 token(登录凭证，不是 ai)。不是聊天。  user表和 session 表都是交给 better auth
// 登录凭证叫做 token != ai token
export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true, precision: 3 }).notNull(),
  // 放进 Authorization: Bearer 的那串。
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
});

// 一种登录方式，挂在 user 上。邮箱密码是一行，以后换 Google 是另一行。
export const account = pgTable("account", {
  id: text("id").primaryKey(),
  // 这种登录方式那边的账号标识。邮箱密码时等于 user.id。
  accountId: text("account_id").notNull(),
  // credential 是邮箱密码。第三方登录时是 google 这类名字。
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  // 下面几列是第三方登录拿回来的令牌。邮箱密码用不到。
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true, precision: 3 }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true, precision: 3 }),
  scope: text("scope"),
  // 密码哈希。只有 providerId 为 credential 的那一行有值。
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 }).notNull(),
});

// 验证码和重置密码的短时记录。当前邮箱密码流程不写这张表。
export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  // 验证的是谁，一般是邮箱。
  identifier: text("identifier").notNull(),
  // 发给对方的验证值。
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, precision: 3 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 }).notNull(),
});

// 一次聊天。登录不会创建，第一条消息才会。
export const chats = pgTable("chats", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
  // 已固化的历史摘要文本
  summary: text("summary"),
  // 摘要已经覆盖到的最后一条 chat_messages.id
  summaryUntilMessageId: integer("summary_until_message_id"),
  // 上一次模型调用返回的真实 prompt_tokens
  lastPromptTokens: integer("last_prompt_tokens").notNull().default(0),
});

// 这个聊天里的每一条消息。顺序用自增 id。
export const chatMessages = pgTable("chat_messages", {
  id: serial("id").primaryKey(),
  chatId: text("chat_id").notNull().references(() => chats.id),
  // 整段消息的 JSON，包含 tool_calls 和 role 为 tool 的结果。
  body: text("body").notNull(),
});

// 角色目录。没有这行时，get_character 再去 yatta 查，查到就写回。
export const characters = pgTable("characters", {
  name: text("name").primaryKey(),
  rank: integer("rank").notNull(),
  element: text("element").notNull(),
  weaponType: text("weapon_type").notNull(),
});

// 武器目录。推荐表只存名字，星级和类型在这里。
export const weapons = pgTable("weapons", {
  name: text("name").primaryKey(),
  rank: integer("rank").notNull(),
  type: text("type").notNull(),
});

// 圣遗物套装。推荐表只存套装名，效果原文在这里。
export const artifacts = pgTable("artifacts", {
  name: text("name").primaryKey(),
  // JSON 数组，每条是一句套装效果。
  effects: text("effects").notNull(),
});

// 某角色推荐的武器名。不含星级。
export const weaponRecommendations = pgTable("weapon_recommendations", {
  id: serial("id").primaryKey(),
  characterName: text("character_name").notNull(),
  weaponName: text("weapon_name").notNull(),
}, (table) => [unique().on(table.characterName, table.weaponName)]);

// 某角色推荐的圣遗物套装名。不含效果。
export const artifactRecommendations = pgTable("artifact_recommendations", {
  id: serial("id").primaryKey(),
  characterName: text("character_name").notNull(),
  setName: text("set_name").notNull(),
}, (table) => [unique().on(table.characterName, table.setName)]);

export const schema = {
  user, session, account, verification, chats, chatMessages,
  characters, weapons, artifacts, weaponRecommendations, artifactRecommendations,
};
