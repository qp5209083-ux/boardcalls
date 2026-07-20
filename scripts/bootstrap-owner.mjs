import pg from "pg";

const OWNER_EMAIL = "mm4329824@gmail.com";
const confirmedEmail = String(process.argv[process.argv.indexOf("--email") + 1] || "").trim().toLowerCase();
const connectionString = String(process.env.DATABASE_URL || "").trim();

if (!connectionString) throw new Error("DATABASE_URL is required.");
if (confirmedEmail !== OWNER_EMAIL) {
  throw new Error(`Run with --email ${OWNER_EMAIL} after that account has been legitimately created.`);
}

const pool = new pg.Pool({ connectionString, max: 1, connectionTimeoutMillis: 10_000 });
try {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const owner = await client.query("SELECT id, email, role FROM boardcall_users WHERE role = 'owner' FOR UPDATE");
    if (owner.rows[0] && owner.rows[0].email !== OWNER_EMAIL) {
      throw new Error("A different owner account already exists. No changes were made.");
    }
    const target = await client.query("SELECT id, email, role FROM boardcall_users WHERE email = $1 FOR UPDATE", [OWNER_EMAIL]);
    if (!target.rows[0]) throw new Error("The intended owner account does not exist yet. Create it first, then rerun this command.");
    await client.query("UPDATE boardcall_users SET role = 'owner', updated_at = now() WHERE id = $1", [target.rows[0].id]);
    await client.query("COMMIT");
    console.log("BoardCall owner role assigned.", { email: OWNER_EMAIL, userId: target.rows[0].id });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
