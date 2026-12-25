import { SQL } from "bun";
import { drizzle } from "drizzle-orm/bun-sql";
import { schema } from "./schema";

const url = process.env.DATABASE_URL;

if (!url) {
  throw new Error("缺少 DATABASE_URL");
}

export const client = new SQL(url);

export const db = drizzle(client, { schema });
