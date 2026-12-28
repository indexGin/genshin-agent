import { eq } from "drizzle-orm";
import { db } from "../db";
import { weaponRecommendations } from "../db/schema";
import type { ToolDefinition } from "../models/llm";
import { logLine } from "../utils/logger";

export const definition: ToolDefinition = {
  type: "function",
  function: {
    name: "get_weapon",
    description: "只查本地武器推荐表，返回武器名列表。你说不出武器推荐时才调用。列表为空时说明本地暂无武器推荐，直接写暂无，不要再调用 get_yatta。参数 name 是角色中文名。",
    parameters: {
      type: "object",
      properties: { name: { type: "string", description: "角色的中文名，比如“米提亚”" } },
      required: ["name"],
    },
  },
};

export async function run(args: { name: string }) {
  const recs = await db.select().from(weaponRecommendations).where(eq(weaponRecommendations.characterName, args.name));
  const weapons = recs.map((item) => item.weaponName);
  logLine(`查询数据库 --- weapon_recommendations ${args.name} ${weapons.join("、") || "无"}`);
  return { name: args.name, weapons };
}
