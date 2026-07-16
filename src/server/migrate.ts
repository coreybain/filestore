import { migrate } from "drizzle-orm/node-postgres/migrator";
import { loadConfig } from "./config.ts";
import { createDatabase } from "./repository.ts";

const config = loadConfig();
const { db, pool } = createDatabase(config.DATABASE_URL);

try {
  await migrate(db, { migrationsFolder: "drizzle" });
  console.log("Database migrations complete");
} finally {
  await pool.end();
}
