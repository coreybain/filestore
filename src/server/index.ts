import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { createDatabase, PgRepository } from "./repository.ts";
import { FileStoreService } from "./service.ts";
import { S3Storage } from "./storage.ts";

const config = loadConfig();
const { db, pool } = createDatabase(config.DATABASE_URL);
const repo = new PgRepository(db, pool);
const storage = new S3Storage(config);
const service = new FileStoreService(repo, storage, config);
const app = createApp({ config, repo, service });

const server = app.listen(config.PORT, () => {
  console.log(`FileStore listening on port ${config.PORT}`);
});

const cleanupTimer = setInterval(() => {
  void service.cleanup().catch((error) => console.error("Cleanup failed", error));
}, 15 * 60_000);
cleanupTimer.unref();

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    clearInterval(cleanupTimer);
    server.close(() => {
      void pool.end().finally(() => process.exit(0));
    });
  });
}
