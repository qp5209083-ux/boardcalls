import pg from "pg";

const ownerEmail = String(process.env.OWNER_EMAIL || "").trim().toLowerCase();
const emailFlag = process.argv.indexOf("--email");
const confirmedEmail = emailFlag >= 0 ? String(process.argv[emailFlag + 1] || "").trim().toLowerCase() : ownerEmail;
const connectionString = String(process.env.DATABASE_URL || "").trim();

if (!connectionString) throw new Error("DATABASE_URL is required.");
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) throw new Error("OWNER_EMAIL must be configured as a valid email address.");
if (confirmedEmail !== ownerEmail) throw new Error("The optional --email confirmation must exactly match OWNER_EMAIL.");

const pool = new pg.Pool({ connectionString, max: 1, connectionTimeoutMillis: 10_000 });
try {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const owner = await client.query("SELECT id, email, role FROM boardcall_users WHERE role = 'owner' FOR UPDATE");
    if (owner.rows[0] && owner.rows[0].email !== ownerEmail) {
      throw new Error("A different owner account already exists. No changes were made.");
    }
    const target = await client.query("SELECT id, email, role FROM boardcall_users WHERE email = $1 FOR UPDATE", [ownerEmail]);
    if (!target.rows[0]) throw new Error("The intended owner account does not exist yet. Create it first, then rerun this command.");
    await client.query("UPDATE boardcall_users SET role = 'owner', updated_at = now() WHERE id = $1", [target.rows[0].id]);
    await client.query("COMMIT");
    console.log("BoardCalls owner role assigned.", { userId: target.rows[0].id });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
