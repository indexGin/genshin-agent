import { db } from "../db";
import { artifacts, characters, weapons } from "../db/schema";
import type { ToolDefinition } from "../models/llm";
import { logLine } from "../utils/logger";
import { fetchYattaItems } from "./yatta";

export const definition: ToolDefinition = {
  type: "function",
  function: {
    name: "get_yatta",
    description: "查询远程目录中的角色基础信息（星级、元素、武器类型）、具体武器属性或具体圣遗物套装效果。仅在 get_character 未找到角色，或需要查某把具体武器/某套具体圣遗物资料时调用；它不提供角色的配装推荐。参数 name 是中文名。",
    parameters: {
      type: "object",
      properties: { name: { type: "string", description: "要查询的中文名" } },
      required: ["name"],
    },
  },
};

export async function run(args: { name: string }) {
  logLine(`查询 yatta --- ${args.name}`);
  const avatars = await fetchYattaItems("avatar");
  const avatar = avatars.find((item) => item.name === args.name);
  if (avatar && avatar.rank != null && avatar.element && avatar.weaponType) {
    await db.insert(characters).values({
      name: avatar.name,
      rank: avatar.rank,
      element: avatar.element,
      weaponType: avatar.weaponType,
    }).onConflictDoNothing();
    return { kind: "character", name: avatar.name, rank: avatar.rank, element: avatar.element, weaponType: avatar.weaponType };
  }

  const weaponItems = await fetchYattaItems("weapon");
  const weapon = weaponItems.find((item) => item.name === args.name);
  if (weapon && weapon.rank != null && weapon.type) {
    await db.insert(weapons).values({ name: weapon.name, rank: weapon.rank, type: weapon.type }).onConflictDoNothing();
    return { kind: "weapon", name: weapon.name, rank: weapon.rank, type: weapon.type };
  }

  const sets = await fetchYattaItems("reliquary");
  const set = sets.find((item) => item.name === args.name);
  if (set?.affixList) {
    const effects = Object.values(set.affixList);
    await db.insert(artifacts).values({ name: set.name, effects: JSON.stringify(effects) }).onConflictDoNothing();
    return { kind: "artifact", name: set.name, effects };
  }

  return { error: `yatta 没有找到：${args.name}` };
}
