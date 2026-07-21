import { createPostgresStore } from "../postgres-store.mjs";

if (!String(process.env.DATABASE_URL || "").trim()) {
  console.error("BoardCalls database migration requires DATABASE_URL. No file fallback was used.");
  process.exit(1);
}

let store;
try {
  store = await createPostgresStore(process.env, {
    logDatabaseEvent: event => console.info("BoardCalls database migration.", event)
  });
  console.info("BoardCalls PostgreSQL migrations are up to date.");
} catch (error) {
  console.error("BoardCalls database migration failed.", { code: String(error?.code || "DATABASE_MIGRATION_FAILED") });
  process.exitCode = 1;
} finally {
  await store?.close?.();
}
