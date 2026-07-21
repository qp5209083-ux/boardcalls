import { resolve } from "node:path";
import { createPostgresStore } from "../postgres-store.mjs";

const fileFlag = process.argv.indexOf("--file");
const filePath = fileFlag >= 0 ? String(process.argv[fileFlag + 1] || "").trim() : "";
if (!filePath) {
  console.error("Usage: npm run db:import-legacy -- --file <private-boardcall-accounts.json>");
  process.exit(1);
}
if (!String(process.env.DATABASE_URL || "").trim()) {
  console.error("Legacy import requires DATABASE_URL. No file fallback was used.");
  process.exit(1);
}

let store;
try {
  store = await createPostgresStore(process.env, {
    logDatabaseEvent: event => console.info("BoardCalls legacy import.", event)
  });
  const result = await store.importLegacyFile(resolve(filePath));
  console.info(JSON.stringify({
    completed: true,
    alreadyImported: result.alreadyImported,
    report: result.report
  }, null, 2));
} catch (error) {
  console.error("BoardCalls legacy import failed.", { code: String(error?.code || "LEGACY_IMPORT_FAILED") });
  process.exitCode = 1;
} finally {
  await store?.close?.();
}
