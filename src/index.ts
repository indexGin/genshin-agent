import { seed } from "./db/seed";
import { listen } from "./http/server";

await seed();
listen(3000);
