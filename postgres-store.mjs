import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { createEmptyDatabase, storedRating } from "./account-service.mjs";
import { normalizeCountryCode } from "./country-codes.mjs";

const { Pool } = pg;
const migrationsRoot = fileURLToPath(new URL("./migrations/", import.meta.url));
const MIGRATIONS = [
  { version: 1, name: "neon-relational-schema", file: "001_neon_relational_schema.sql" },
  { version: 2, name: "direct-chat-and-moderation", file: "002_direct_chat_and_moderation.sql" },
  { version: 3, name: "chat-moderation-repair", file: "003_chat_moderation_repair.sql" },
  { version: 4, name: "shared-rate-limits", file: "004_shared_rate_limits.sql" },
  { version: 5, name: "player-country-and-starting-rating", file: "005_player_country_and_starting_rating.sql" },
  { version: 6, name: "gender-and-player-preferences", file: "006_gender_and_player_preferences.sql" },
  { version: 7, name: "board-theme-preference", file: "007_board_theme_preference.sql" },
  { version: 8, name: "lowercase-username-enforcement", file: "008_lowercase_username_enforcement.sql" },
  { version: 9, name: "oauth-identity-providers", file: "009_oauth_identity_providers.sql" },
  { version: 10, name: "red-appearance-and-piece-sets", file: "010_red_appearance_and_piece_sets.sql" },
  { version: 11, name: "professional-piece-assets", file: "011_professional_piece_assets.sql" },
  { version: 12, name: "remove-piece-set-preference", file: "012_remove_piece_set_preference.sql" },
  { version: 13, name: "light-midnight-appearance", file: "013_light_midnight_appearance.sql" }
];
const DATA_LOCK_ID = 2_024_070_190;

function timestamp(value) {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  const milliseconds = date.getTime();
  return Number.isFinite(milliseconds) ? milliseconds : null;
}

function date(value) {
  const milliseconds = Number(value);
  return Number.isFinite(milliseconds) ? new Date(milliseconds) : null;
}

function json(value, fallback) {
  if (value === null || value === undefined) return structuredClone(fallback);
  if (typeof value === "string") {
    try { return JSON.parse(value); } catch { return structuredClone(fallback); }
  }
  return structuredClone(value);
}

function normalizedPair(value) {
  return (Array.isArray(value) ? value : []).map(String).sort().slice(0, 2);
}

function column(name, value, cast = "") {
  return { name, value, cast };
}

const TABLES = [
  {
    collection: "users", table: "boardcall_users", keyColumn: "id", key: record => record.id,
    columns: record => [
      column("id", record.id), column("email", String(record.email || "").trim().toLowerCase()),
      column("password_hash", record.passwordHash ?? null),       column("username", String(record.username || "").trim().toLowerCase() || null),
      column("avatar", record.avatar || null), column("country_code", normalizeCountryCode(record.countryCode)),
      column("gender", ["male", "female"].includes(record.gender) ? record.gender : null),
      column("rating", storedRating(record.rating)),
      column("wins", Math.max(0, Number(record.wins) || 0)), column("losses", Math.max(0, Number(record.losses) || 0)),
      column("role", ["moderator", "admin", "owner"].includes(record.role) ? record.role : "user"),
      column("account_status", ["suspended", "permanently_banned"].includes(record.accountStatus) ? record.accountStatus : "active"),
      column("preferences", JSON.stringify(record.preferences || {}), "::jsonb"),
      column("created_at", date(record.createdAt)), column("updated_at", date(record.updatedAt || record.createdAt))
    ],
    decode: row => ({
      id: row.id, email: row.email, passwordHash: row.password_hash, username: row.username,
      avatar: row.avatar, countryCode: normalizeCountryCode(row.country_code), gender: ["male", "female"].includes(row.gender) ? row.gender : null, rating: storedRating(row.rating), wins: Number(row.wins), losses: Number(row.losses),
      role: row.role || "user", accountStatus: row.account_status || "active",
      preferences: json(row.preferences, {}), createdAt: timestamp(row.created_at), updatedAt: timestamp(row.updated_at)
    })
  },
  {
    collection: "identityProviders", table: "boardcall_identity_providers", keyColumn: "id", key: record => record.id,
    columns: record => [
      column("id", record.id), column("user_id", record.userId),
      column("provider", record.provider), column("provider_user_id", record.providerUserId),
      column("email", record.email || null),
      column("created_at", date(record.createdAt)), column("updated_at", date(record.updatedAt || record.createdAt))
    ],
    decode: row => ({
      id: row.id, userId: row.user_id, provider: row.provider, providerUserId: row.provider_user_id,
      email: row.email, createdAt: timestamp(row.created_at), updatedAt: timestamp(row.updated_at)
    })
  },
  {
    collection: "pending", table: "boardcall_pending_accounts", keyColumn: "email", key: record => String(record.email || "").toLowerCase(),
    columns: record => [
      column("email", String(record.email || "").trim().toLowerCase()), column("payload", JSON.stringify(record), "::jsonb"),
      column("created_at", date(record.createdAt))
    ],
    decode: row => ({ ...json(row.payload, {}), email: row.email, ...(row.created_at ? { createdAt: timestamp(row.created_at) } : {}) })
  },
  {
    collection: "sessions", table: "boardcall_sessions", keyColumn: "id", key: record => record.id,
    columns: record => [
      column("id", record.id), column("user_id", record.userId), column("token_hash", record.tokenHash),
      column("remember", Boolean(record.remember)), column("created_at", date(record.createdAt)),
      column("last_seen_at", date(record.lastSeenAt)), column("expires_at", date(record.expiresAt))
    ],
    decode: row => ({
      id: row.id, userId: row.user_id, tokenHash: row.token_hash, remember: Boolean(row.remember),
      createdAt: timestamp(row.created_at), lastSeenAt: timestamp(row.last_seen_at), expiresAt: timestamp(row.expires_at)
    })
  },
  {
    collection: "resets", table: "boardcall_password_resets", keyColumn: "id", key: record => record.id,
    columns: record => [
      column("id", record.id), column("email", String(record.email || "").toLowerCase()),
      column("code_salt", record.codeSalt || null), column("code_hash", record.codeHash || null),
      column("attempts", Math.max(0, Number(record.attempts) || 0)), column("created_at", date(record.createdAt)),
      column("last_sent_at", date(record.lastSentAt)), column("expires_at", date(record.expiresAt)),
      column("used_code_salt", record.usedCodeSalt || null), column("used_code_hash", record.usedCodeHash || null),
      column("verified_at", date(record.verifiedAt)), column("proof_hash", record.proofHash || null),
      column("proof_expires_at", date(record.proofExpiresAt))
    ],
    decode: row => ({
      id: row.id, email: row.email, codeSalt: row.code_salt, codeHash: row.code_hash, attempts: Number(row.attempts),
      createdAt: timestamp(row.created_at), lastSentAt: timestamp(row.last_sent_at), expiresAt: timestamp(row.expires_at),
      ...(row.used_code_salt ? { usedCodeSalt: row.used_code_salt } : {}),
      ...(row.used_code_hash ? { usedCodeHash: row.used_code_hash } : {}),
      ...(row.verified_at ? { verifiedAt: timestamp(row.verified_at) } : {}),
      ...(row.proof_hash ? { proofHash: row.proof_hash } : {}),
      ...(row.proof_expires_at ? { proofExpiresAt: timestamp(row.proof_expires_at) } : {})
    })
  },
  {
    collection: "passwordChanges", table: "boardcall_password_changes", keyColumn: "user_id", key: record => record.userId,
    columns: record => [
      column("user_id", record.userId), column("id", record.id), column("email", String(record.email || "").toLowerCase()),
      column("code_salt", record.codeSalt || null), column("code_hash", record.codeHash || null),
      column("attempts", Math.max(0, Number(record.attempts) || 0)), column("created_at", date(record.createdAt)),
      column("last_sent_at", date(record.lastSentAt)), column("expires_at", date(record.expiresAt)),
      column("used_code_salt", record.usedCodeSalt || null), column("used_code_hash", record.usedCodeHash || null),
      column("verified_at", date(record.verifiedAt)), column("proof_hash", record.proofHash || null),
      column("proof_expires_at", date(record.proofExpiresAt))
    ],
    decode: row => ({
      userId: row.user_id, id: row.id, email: row.email, codeSalt: row.code_salt, codeHash: row.code_hash,
      attempts: Number(row.attempts), createdAt: timestamp(row.created_at), lastSentAt: timestamp(row.last_sent_at),
      expiresAt: timestamp(row.expires_at), ...(row.used_code_salt ? { usedCodeSalt: row.used_code_salt } : {}),
      ...(row.used_code_hash ? { usedCodeHash: row.used_code_hash } : {}),
      ...(row.verified_at ? { verifiedAt: timestamp(row.verified_at) } : {}),
      ...(row.proof_hash ? { proofHash: row.proof_hash } : {}),
      ...(row.proof_expires_at ? { proofExpiresAt: timestamp(row.proof_expires_at) } : {})
    })
  },
  {
    collection: "friendships", table: "boardcall_friendships", keyColumn: "id", key: record => record.id,
    columns: record => {
      const [userA, userB] = normalizedPair(record.userIds);
      return [column("id", record.id), column("user_a", userA), column("user_b", userB), column("created_at", date(record.createdAt))];
    },
    decode: row => ({ id: row.id, userIds: [row.user_a, row.user_b], createdAt: timestamp(row.created_at) })
  },
  {
    collection: "friendRequests", table: "boardcall_friend_requests", keyColumn: "id", key: record => record.id,
    columns: record => [
      column("id", record.id), column("from_user_id", record.fromUserId), column("to_user_id", record.toUserId),
      column("status", record.status), column("created_at", date(record.createdAt)), column("updated_at", date(record.updatedAt))
    ],
    decode: row => ({
      id: row.id, fromUserId: row.from_user_id, toUserId: row.to_user_id, status: row.status,
      createdAt: timestamp(row.created_at), updatedAt: timestamp(row.updated_at)
    })
  },
  {
    collection: "blocks", table: "boardcall_blocks", keyColumn: "id", key: record => record.id,
    columns: record => [
      column("id", record.id), column("blocker_id", record.blockerId), column("blocked_id", record.blockedId),
      column("created_at", date(record.createdAt))
    ],
    decode: row => ({ id: row.id, blockerId: row.blocker_id, blockedId: row.blocked_id, createdAt: timestamp(row.created_at) })
  },
  {
    collection: "notifications", table: "boardcall_notifications", keyColumn: "id", key: record => record.id,
    columns: record => [
      column("id", record.id), column("user_id", record.userId), column("type", record.type),
      column("message", record.message), column("actor_id", record.actorId || null),
      column("actor", record.actor ? JSON.stringify(record.actor) : null, "::jsonb"),
      column("entity_id", record.entityId || null), column("data", JSON.stringify(record.data || {}), "::jsonb"),
      column("is_read", Boolean(record.read)), column("created_at", date(record.createdAt))
    ],
    decode: row => ({
      id: row.id, userId: row.user_id, type: row.type, message: row.message, actorId: row.actor_id,
      actor: row.actor ? json(row.actor, null) : null, entityId: row.entity_id, data: json(row.data, {}),
      read: Boolean(row.is_read), createdAt: timestamp(row.created_at)
    })
  },
  {
    collection: "challenges", table: "boardcall_challenges", keyColumn: "id", key: record => record.id,
    columns: record => [
      column("id", record.id), column("from_user_id", record.fromUserId), column("to_user_id", record.toUserId),
      column("settings", JSON.stringify(record.settings || {}), "::jsonb"), column("status", record.status),
      column("created_at", date(record.createdAt)), column("updated_at", date(record.updatedAt)),
      column("expires_at", date(record.expiresAt)), column("match_id", record.matchId || null)
    ],
    decode: row => ({
      id: row.id, fromUserId: row.from_user_id, toUserId: row.to_user_id, settings: json(row.settings, {}),
      status: row.status, createdAt: timestamp(row.created_at), updatedAt: timestamp(row.updated_at),
      expiresAt: timestamp(row.expires_at), matchId: row.match_id
    })
  },
  {
    collection: "conversations", table: "boardcall_conversations", keyColumn: "id", key: record => record.id,
    columns: record => {
      const [userA, userB] = normalizedPair(record.userIds);
      return [
        column("id", record.id), column("user_a", userA), column("user_b", userB),
        column("created_at", date(record.createdAt)), column("updated_at", date(record.updatedAt || record.createdAt)),
        column("last_message_at", date(record.lastMessageAt))
      ];
    },
    decode: row => ({
      id: row.id, userIds: [row.user_a, row.user_b], createdAt: timestamp(row.created_at),
      updatedAt: timestamp(row.updated_at), lastMessageAt: timestamp(row.last_message_at)
    })
  },
  {
    collection: "directMessages", table: "boardcall_direct_messages", keyColumn: "id", key: record => record.id,
    columns: record => [
      column("id", record.id), column("conversation_id", record.conversationId),
      column("sender_id", record.senderId), column("receiver_id", record.receiverId),
      column("body", record.text), column("created_at", date(record.createdAt))
    ],
    decode: row => ({
      id: row.id, conversationId: row.conversation_id, senderId: row.sender_id,
      receiverId: row.receiver_id, text: row.body, createdAt: timestamp(row.created_at)
    })
  },
  {
    collection: "messageReads", table: "boardcall_message_reads", keyColumn: "id", key: record => record.id,
    columns: record => [
      column("id", record.id), column("conversation_id", record.conversationId),
      column("user_id", record.userId), column("last_read_at", date(record.lastReadAt))
    ],
    decode: row => ({
      id: row.id, conversationId: row.conversation_id, userId: row.user_id,
      lastReadAt: timestamp(row.last_read_at)
    })
  },
  {
    collection: "games", table: "boardcall_games", keyColumn: "id", key: record => record.id,
    columns: record => [
      column("id", record.id), column("white_user_id", record.players?.w?.id || null),
      column("black_user_id", record.players?.b?.id || null), column("players", JSON.stringify(record.players || {}), "::jsonb"),
      column("minutes", Number(record.minutes) || 5), column("mode", record.mode === "call" ? "call" : "chat"),
      column("rated", record.rated !== false), column("source", record.source || "matchmaking"),
      column("status", record.status), column("winner", record.winner || null),
      column("moves", JSON.stringify(record.moves || []), "::jsonb"), column("clocks", JSON.stringify(record.clocks || {}), "::jsonb"),
      column("rating_changes", JSON.stringify(record.ratingChanges || { w: 0, b: 0 }), "::jsonb"),
      column("analysis", record.analysis ? JSON.stringify(record.analysis) : null, "::jsonb"),
      column("created_at", date(record.createdAt)), column("completed_at", date(record.completedAt))
    ],
    decode: row => ({
      id: row.id, players: json(row.players, {}), minutes: Number(row.minutes), mode: row.mode, rated: Boolean(row.rated),
      source: row.source, status: row.status, winner: row.winner, moves: json(row.moves, []), clocks: json(row.clocks, {}),
      ratingChanges: json(row.rating_changes, { w: 0, b: 0 }), ...(row.analysis ? { analysis: json(row.analysis, null) } : {}),
      createdAt: timestamp(row.created_at), completedAt: timestamp(row.completed_at)
    })
  },
  {
    collection: "practiceGames", table: "boardcall_practice_games", keyColumn: "id", key: record => record.id,
    columns: record => [
      column("id", record.id), column("user_id", record.userId), column("player_color", record.playerColor),
      column("bot", JSON.stringify(record.bot || {}), "::jsonb"), column("minutes", record.minutes == null ? null : Number(record.minutes)),
      column("no_timer", Boolean(record.noTimer)), column("assistance", JSON.stringify(record.assistance || {}), "::jsonb"),
      column("status", record.status), column("winner", record.winner || null),
      column("moves", JSON.stringify(record.moves || []), "::jsonb"), column("clocks", JSON.stringify(record.clocks || {}), "::jsonb"),
      column("analysis", record.analysis ? JSON.stringify(record.analysis) : null, "::jsonb"),
      column("created_at", date(record.createdAt)), column("completed_at", date(record.completedAt))
    ],
    decode: row => ({
      id: row.id, userId: row.user_id, playerColor: row.player_color, bot: json(row.bot, {}),
      minutes: row.minutes == null ? null : Number(row.minutes), noTimer: Boolean(row.no_timer),
      assistance: json(row.assistance, {}), status: row.status, winner: row.winner, moves: json(row.moves, []),
      clocks: json(row.clocks, {}), ...(row.analysis ? { analysis: json(row.analysis, null) } : {}),
      createdAt: timestamp(row.created_at), completedAt: timestamp(row.completed_at)
    })
  },
  {
    collection: "reports", table: "boardcall_reports", keyColumn: "id", key: record => record.id,
    columns: record => [
      column("id", record.id), column("reporter_id", record.reporterId || null),
      column("target_user_id", record.targetUserId || null), column("game_id", record.gameId || null),
      column("category", record.category || "other"), column("details", record.details || null),
      column("status", record.status || "open"), column("metadata", JSON.stringify(record.metadata || {}), "::jsonb"),
      column("created_at", date(record.createdAt)), column("updated_at", date(record.updatedAt || record.createdAt)),
      column("resolved_at", date(record.resolvedAt))
    ],
    decode: row => ({
      id: row.id, reporterId: row.reporter_id, targetUserId: row.target_user_id, gameId: row.game_id,
      category: row.category, details: row.details, status: row.status, metadata: json(row.metadata, {}),
      createdAt: timestamp(row.created_at), updatedAt: timestamp(row.updated_at),
      ...(row.resolved_at ? { resolvedAt: timestamp(row.resolved_at) } : {})
    })
  },
  {
    collection: "bans", table: "boardcall_bans", keyColumn: "id", key: record => record.id,
    columns: record => [
      column("id", record.id), column("user_id", record.userId), column("admin_id", record.adminId),
      column("reason", record.reason), column("status", record.status), column("starts_at", date(record.startsAt)),
      column("expires_at", date(record.expiresAt)), column("permanent", Boolean(record.permanent)),
      column("related_report_id", record.relatedReportId || null), column("ended_at", date(record.endedAt)),
      column("ended_by", record.endedBy || null), column("created_at", date(record.createdAt))
    ],
    decode: row => ({
      id: row.id, userId: row.user_id, adminId: row.admin_id, reason: row.reason, status: row.status,
      startsAt: timestamp(row.starts_at), expiresAt: timestamp(row.expires_at), permanent: Boolean(row.permanent),
      relatedReportId: row.related_report_id, endedAt: timestamp(row.ended_at), endedBy: row.ended_by,
      createdAt: timestamp(row.created_at)
    })
  },
  {
    collection: "moderationActions", table: "boardcall_moderation_actions", keyColumn: "id", key: record => record.id,
    columns: record => [
      column("id", record.id), column("admin_id", record.adminId), column("target_user_id", record.targetUserId),
      column("action", record.action), column("reason", record.reason || null),
      column("duration_ms", record.durationMs == null ? null : Number(record.durationMs)),
      column("expires_at", date(record.expiresAt)), column("related_report_id", record.relatedReportId || null),
      column("metadata", JSON.stringify(record.metadata || {}), "::jsonb"), column("created_at", date(record.createdAt))
    ],
    decode: row => ({
      id: row.id, adminId: row.admin_id, targetUserId: row.target_user_id, action: row.action,
      reason: row.reason, durationMs: row.duration_ms == null ? null : Number(row.duration_ms),
      expiresAt: timestamp(row.expires_at), relatedReportId: row.related_report_id,
      metadata: json(row.metadata, {}), createdAt: timestamp(row.created_at)
    })
  }
];

const tableByCollection = new Map(TABLES.map(definition => [definition.collection, definition]));
const deleteOrder = ["moderationActions", "bans", "reports", "messageReads", "directMessages", "conversations", "sessions", "resets", "passwordChanges", "notifications", "challenges", "friendRequests", "blocks", "friendships", "identityProviders", "practiceGames", "games", "pending", "users"];
const upsertOrder = ["users", "pending", "sessions", "resets", "passwordChanges", "identityProviders", "friendships", "friendRequests", "blocks", "notifications", "challenges", "conversations", "directMessages", "messageReads", "games", "practiceGames", "reports", "bans", "moderationActions"];

function recordMap(definition, records = []) {
  return new Map(records.map(record => [String(definition.key(record)), record]));
}

function sameRecord(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function scopedMutationView(database, collections) {
  const allowed = new Set(collections);
  const assertAllowed = property => {
    if (typeof property === "string" && tableByCollection.has(property) && !allowed.has(property)) {
      throw new TypeError(`PostgreSQL mutation accessed undeclared collection: ${property}`);
    }
  };
  return new Proxy(database, {
    get(target, property, receiver) {
      assertAllowed(property);
      return Reflect.get(target, property, receiver);
    },
    set(target, property, value, receiver) {
      assertAllowed(property);
      return Reflect.set(target, property, value, receiver);
    }
  });
}

async function upsert(client, definition, record) {
  const columns = definition.columns(record);
  const names = columns.map(entry => entry.name);
  const placeholders = columns.map((entry, index) => `$${index + 1}${entry.cast || ""}`);
  const updateNames = names.filter(name => name !== definition.keyColumn);
  const conflict = `(${definition.keyColumn})`;
  const update = updateNames.length
    ? `DO UPDATE SET ${updateNames.map(name => `${name} = EXCLUDED.${name}`).join(", ")}`
    : "DO NOTHING";
  await client.query(
    `INSERT INTO ${definition.table} (${names.join(", ")}) VALUES (${placeholders.join(", ")}) ON CONFLICT ${conflict} ${update}`,
    columns.map(entry => entry.value)
  );
}

async function loadDatabase(client, collections = null) {
  const database = createEmptyDatabase();
  const requested = collections ? new Set(collections) : null;
  for (const definition of TABLES) {
    if (requested && !requested.has(definition.collection)) continue;
    const result = await client.query(`SELECT * FROM ${definition.table}`);
    database[definition.collection] = result.rows.map(definition.decode);
  }
  return database;
}

async function executeMigration(client, sql) {
  const statements = String(sql).split(/;\s*(?:\r?\n|$)/).map(statement => statement.trim()).filter(Boolean);
  for (const statement of statements) await client.query(statement);
}

async function synchronizeDatabase(client, original, current, collections = null) {
  const requested = collections ? new Set(collections) : null;
  for (const collection of deleteOrder) {
    if (requested && !requested.has(collection)) continue;
    const definition = tableByCollection.get(collection);
    const before = recordMap(definition, original[collection]);
    const after = recordMap(definition, current[collection]);
    for (const [key] of before) {
      if (!after.has(key)) await client.query(`DELETE FROM ${definition.table} WHERE ${definition.keyColumn} = $1`, [key]);
    }
  }
  for (const collection of upsertOrder) {
    if (requested && !requested.has(collection)) continue;
    const definition = tableByCollection.get(collection);
    const before = recordMap(definition, original[collection]);
    for (const record of current[collection] || []) {
      const previous = before.get(String(definition.key(record)));
      if (!previous || !sameRecord(previous, record)) await upsert(client, definition, record);
    }
  }
}

function importReport() {
  return Object.fromEntries(TABLES.map(definition => [definition.collection, { inserted: 0, skipped: 0, conflicts: 0 }]));
}

function insertIfMissing(database, collection, record, key, report) {
  if ((database[collection] || []).some(candidate => key(candidate) === key(record))) {
    report[collection].skipped += 1;
    return false;
  }
  database[collection].push(structuredClone(record));
  report[collection].inserted += 1;
  return true;
}

export function mergeLegacyDatabase(database, legacyInput) {
  const legacy = { ...createEmptyDatabase(), ...(legacyInput && typeof legacyInput === "object" ? legacyInput : {}) };
  const report = importReport();
  const userIdMap = new Map();
  const usersById = new Map(database.users.map(user => [String(user.id), user]));
  const usersByEmail = new Map(database.users.map(user => [String(user.email).trim().toLowerCase(), user]));
  const usersByUsername = new Map(database.users.filter(user => user.username).map(user => [String(user.username).toLowerCase(), user]));

  for (const source of Array.isArray(legacy.users) ? legacy.users : []) {
    const id = String(source?.id || "");
    const email = String(source?.email || "").trim().toLowerCase();
    if (!id || !email || !source.passwordHash) { report.users.conflicts += 1; continue; }
    const idMatch = usersById.get(id);
    if (idMatch) {
      if (idMatch.email === email) { userIdMap.set(id, idMatch.id); report.users.skipped += 1; }
      else report.users.conflicts += 1;
      continue;
    }
    const emailMatch = usersByEmail.get(email);
    if (emailMatch) { userIdMap.set(id, emailMatch.id); report.users.skipped += 1; continue; }
    const username = source.username ? String(source.username) : null;
    if (username && usersByUsername.has(username.toLowerCase())) { report.users.conflicts += 1; continue; }
    const user = {
      ...structuredClone(source), id, email, username, avatar: source.avatar || null,
      countryCode: normalizeCountryCode(source.countryCode), gender: ["male", "female"].includes(source.gender) ? source.gender : null,
      rating: storedRating(source.rating), wins: Math.max(0, Number(source.wins) || 0),
      losses: Math.max(0, Number(source.losses) || 0), role: "user", accountStatus: "active",
      preferences: {
        ...Object.fromEntries(Object.entries(source.preferences || { premove: true, boardTheme: "boardcall-red", language: "en", pieceAnimation: "fast" }).filter(([key]) => key !== "pieceSet" && key !== "theme")),
        theme: source.preferences?.theme === "light" ? "light" : "midnight"
      }
    };
    database.users.push(user);
    usersById.set(id, user); usersByEmail.set(email, user);
    if (username) usersByUsername.set(username.toLowerCase(), user);
    userIdMap.set(id, id); report.users.inserted += 1;
  }

  const mapUser = value => userIdMap.get(String(value || "")) || (usersById.has(String(value || "")) ? String(value) : null);
  for (const record of Array.isArray(legacy.pending) ? legacy.pending : []) {
    insertIfMissing(database, "pending", record, item => String(item.email || "").toLowerCase(), report);
  }
  for (const record of Array.isArray(legacy.sessions) ? legacy.sessions : []) {
    const userId = mapUser(record.userId);
    if (!userId) { report.sessions.conflicts += 1; continue; }
    insertIfMissing(database, "sessions", { ...record, userId }, item => String(item.id), report);
  }
  for (const record of Array.isArray(legacy.resets) ? legacy.resets : []) {
    const email = String(record.email || "").toLowerCase();
    if (!usersByEmail.has(email)) { report.resets.conflicts += 1; continue; }
    insertIfMissing(database, "resets", { ...record, email }, item => String(item.email).toLowerCase(), report);
  }
  for (const record of Array.isArray(legacy.passwordChanges) ? legacy.passwordChanges : []) {
    const userId = mapUser(record.userId);
    const user = usersById.get(userId);
    if (!user) { report.passwordChanges.conflicts += 1; continue; }
    insertIfMissing(database, "passwordChanges", { ...record, userId, email: user.email }, item => String(item.userId), report);
  }

  const relationshipCollections = [
    ["friendRequests", ["fromUserId", "toUserId"]], ["blocks", ["blockerId", "blockedId"]],
    ["challenges", ["fromUserId", "toUserId"]]
  ];
  for (const record of Array.isArray(legacy.friendships) ? legacy.friendships : []) {
    const pair = normalizedPair(record.userIds).map(mapUser);
    if (pair.length !== 2 || pair.some(value => !value) || pair[0] === pair[1]) { report.friendships.conflicts += 1; continue; }
    const userIds = pair.sort();
    const pairKey = item => normalizedPair(item.userIds).join(":");
    insertIfMissing(database, "friendships", { ...record, userIds }, pairKey, report);
  }
  for (const [collection, fields] of relationshipCollections) {
    for (const source of Array.isArray(legacy[collection]) ? legacy[collection] : []) {
      const record = { ...source };
      for (const field of fields) record[field] = mapUser(record[field]);
      if (fields.some(field => !record[field]) || record[fields[0]] === record[fields[1]]) { report[collection].conflicts += 1; continue; }
      insertIfMissing(database, collection, record, item => String(item.id), report);
    }
  }
  for (const source of Array.isArray(legacy.notifications) ? legacy.notifications : []) {
    const userId = mapUser(source.userId);
    if (!userId) { report.notifications.conflicts += 1; continue; }
    const actorId = source.actorId ? mapUser(source.actorId) : null;
    insertIfMissing(database, "notifications", { ...source, userId, actorId }, item => String(item.id), report);
  }
  for (const source of Array.isArray(legacy.games) ? legacy.games : []) {
    const whiteId = mapUser(source.players?.w?.id);
    const blackId = mapUser(source.players?.b?.id);
    if (!whiteId || !blackId) { report.games.conflicts += 1; continue; }
    const record = structuredClone(source);
    record.players.w.id = whiteId; record.players.b.id = blackId;
    insertIfMissing(database, "games", record, item => String(item.id), report);
  }
  for (const source of Array.isArray(legacy.practiceGames) ? legacy.practiceGames : []) {
    const userId = mapUser(source.userId);
    if (!userId) { report.practiceGames.conflicts += 1; continue; }
    insertIfMissing(database, "practiceGames", { ...source, userId }, item => String(item.id), report);
  }
  for (const source of Array.isArray(legacy.reports) ? legacy.reports : []) {
    const reporterId = source.reporterId ? mapUser(source.reporterId) : null;
    const targetUserId = source.targetUserId ? mapUser(source.targetUserId) : null;
    if ((source.reporterId && !reporterId) || (source.targetUserId && !targetUserId)) { report.reports.conflicts += 1; continue; }
    insertIfMissing(database, "reports", { ...source, reporterId, targetUserId }, item => String(item.id), report);
  }
  return report;
}

export class PostgresStore {
  constructor({ connectionString = "", pool = null, logDatabaseEvent = () => {}, advisoryLocks = true } = {}) {
    this.connectionString = String(connectionString || "").trim();
    this.logDatabaseEvent = logDatabaseEvent;
    this.advisoryLocks = advisoryLocks;
    this.ownsPool = !pool;
    this.pool = pool || null;
    this.kind = "postgresql";
    this.rateLimitOperations = 0;
  }

  async initialize() {
    const initializationStartedAt = Date.now();
    if (!this.pool) {
      if (!this.connectionString) throw Object.assign(new Error("DATABASE_URL is required for PostgreSQL storage."), { code: "DATABASE_URL_MISSING" });
      this.pool = new Pool({
        connectionString: this.connectionString,
        max: 10,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
        statement_timeout: 10_000,
        query_timeout: 12_000,
        keepAlive: true,
        keepAliveInitialDelayMillis: 10_000,
        allowExitOnIdle: true
      });
      this.pool.on?.("error", error => this.logDatabaseEvent({ event: "database.pool-error", code: String(error?.code || "DATABASE_POOL_ERROR") }));
    }
    const connectionStartedAt = Date.now();
    const client = await this.pool.connect();
    this.logDatabaseEvent({ event: "database.connection", durationMs: Date.now() - connectionStartedAt });
    const migrationStartedAt = Date.now();
    let appliedCount = 0;
    try {
      await client.query("BEGIN");
      if (this.advisoryLocks) await client.query("SELECT pg_advisory_xact_lock($1)", [DATA_LOCK_ID]);
      await client.query(`CREATE TABLE IF NOT EXISTS boardcall_schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
      const applied = new Set((await client.query("SELECT version FROM boardcall_schema_migrations")).rows.map(row => Number(row.version)));
      for (const migration of MIGRATIONS) {
        if (applied.has(migration.version)) continue;
        const sql = await readFile(join(migrationsRoot, migration.file), "utf8");
        await executeMigration(client, sql);
        await client.query("INSERT INTO boardcall_schema_migrations (version, name) VALUES ($1, $2)", [migration.version, migration.name]);
        appliedCount += 1;
        this.logDatabaseEvent({ event: "database.migration", version: migration.version, applied: true });
      }
      const nullableCheck = await client.query(
        `SELECT is_nullable FROM information_schema.columns
         WHERE table_name = 'boardcall_users' AND column_name = 'password_hash'`
      );
      if (nullableCheck.rows[0]?.is_nullable === "NO") {
        await client.query("ALTER TABLE boardcall_users ALTER COLUMN password_hash DROP NOT NULL");
        this.logDatabaseEvent({ event: "database.schema-repair", table: "boardcall_users", column: "password_hash", action: "DROP NOT NULL" });
      }
      await client.query("SELECT 1");
      await client.query("COMMIT");
      this.logDatabaseEvent({ event: "database.migration-check", durationMs: Date.now() - migrationStartedAt, appliedCount });
      this.logDatabaseEvent({
        event: "database.ready",
        provider: "postgresql",
        migrations: MIGRATIONS.length,
        durationMs: Date.now() - initializationStartedAt
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
    return this;
  }

  async read(callback) {
    return this.readCollections(null, callback);
  }

  async readCollections(collections, callback) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const database = await loadDatabase(client, collections);
      const result = await callback(database);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async sessionUser(tokenHash, now) {
    const result = await this.pool.query(`WITH expired_session AS (
      DELETE FROM boardcall_sessions
      WHERE token_hash = $1 AND expires_at <= $2
      RETURNING id
    ), active_session AS (
      UPDATE boardcall_sessions
      SET last_seen_at = $2
      WHERE token_hash = $1 AND expires_at > $2
      RETURNING user_id
    )
    SELECT users.*
    FROM active_session
    JOIN boardcall_users AS users ON users.id = active_session.user_id`, [tokenHash, new Date(now)]);
    return result.rows[0] ? tableByCollection.get("users").decode(result.rows[0]) : null;
  }

  async moderationState(userId) {
    const result = await this.pool.query(`SELECT
      users.role,
      users.account_status,
      active_ban.id AS ban_id,
      active_ban.reason AS ban_reason,
      active_ban.starts_at AS ban_starts_at,
      active_ban.expires_at AS ban_expires_at,
      active_ban.permanent AS ban_permanent
    FROM boardcall_users AS users
    LEFT JOIN LATERAL (
      SELECT id, reason, starts_at, expires_at, permanent
      FROM boardcall_bans
      WHERE user_id = users.id AND status = 'active'
      ORDER BY starts_at DESC
      LIMIT 1
    ) AS active_ban ON TRUE
    WHERE users.id = $1`, [userId]);
    const row = result.rows[0];
    if (!row) return null;
    return {
      role: row.role || "user",
      accountStatus: row.account_status || "active",
      ban: row.ban_id ? {
        id: row.ban_id,
        reason: row.ban_reason,
        startsAt: timestamp(row.ban_starts_at),
        expiresAt: timestamp(row.ban_expires_at),
        permanent: Boolean(row.ban_permanent)
      } : null
    };
  }

  async healthCheck() {
    if (!this.pool) return false;
    const maximumConnections = Number(this.pool.options?.max) || 10;
    if (Number(this.pool.totalCount) >= maximumConnections && Number(this.pool.idleCount) === 0) return false;
    const result = await this.pool.query("SELECT 1 AS healthy");
    return result.rows[0]?.healthy === 1;
  }

  async consumeRateLimit({ scope, subjectHash, windowMs, now }) {
    const windowStartedAt = Math.floor(now / windowMs) * windowMs;
    const expiresAt = windowStartedAt + windowMs;
    const result = await this.pool.query(`INSERT INTO boardcall_rate_limits
      (scope, subject_hash, window_started_at, request_count, expires_at)
      VALUES ($1, $2, $3, 1, $4)
      ON CONFLICT (scope, subject_hash, window_started_at)
      DO UPDATE SET request_count = boardcall_rate_limits.request_count + 1,
                    expires_at = EXCLUDED.expires_at
      RETURNING request_count, expires_at`, [scope, subjectHash, new Date(windowStartedAt), new Date(expiresAt)]);
    this.rateLimitOperations += 1;
    if (this.rateLimitOperations % 256 === 0) {
      void this.pool.query("DELETE FROM boardcall_rate_limits WHERE expires_at <= now()").catch(error => {
        this.logDatabaseEvent({ event: "rate-limit.cleanup", code: String(error?.code || "RATE_LIMIT_CLEANUP_FAILED") });
      });
    }
    return { count: Number(result.rows[0].request_count), resetAt: timestamp(result.rows[0].expires_at) || expiresAt };
  }

  async expireChallenges(now) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const expired = await client.query(`UPDATE boardcall_challenges
        SET status = 'expired', updated_at = $1
        WHERE status = 'pending' AND expires_at <= $1
        RETURNING id, from_user_id, to_user_id`, [new Date(now)]);
      for (const challenge of expired.rows) {
        await client.query(`INSERT INTO boardcall_notifications
          (id, user_id, type, message, actor_id, actor, entity_id, data, is_read, created_at)
          VALUES ($1, $2, 'challenge-expired', 'Your challenge expired.', NULL, NULL, $3, '{}'::jsonb, FALSE, $4)`,
        [randomUUID(), challenge.from_user_id, challenge.id, new Date(now)]);
      }
      await client.query("COMMIT");
      return expired.rows.map(challenge => ({
        challengeId: challenge.id,
        fromUserId: challenge.from_user_id,
        toUserId: challenge.to_user_id
      }));
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async deleteSession(tokenHash) {
    await this.pool.query("DELETE FROM boardcall_sessions WHERE token_hash = $1", [tokenHash]);
  }

  async mutate(callback) {
    return this.mutateCollections(null, callback);
  }

  async mutateCollections(collections, callback) {
    const requested = collections == null
      ? TABLES.map(definition => definition.collection)
      : [...new Set(collections)];
    if (!requested.length || requested.some(collection => !tableByCollection.has(collection))) {
      throw new TypeError("PostgreSQL mutations require valid collections.");
    }
    const lockIds = requested.map(collection => DATA_LOCK_ID + TABLES.findIndex(definition => definition.collection === collection) + 1)
      .sort((left, right) => left - right);
    for (let attempt = 1; attempt <= 3; attempt++) {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
        if (this.advisoryLocks) await client.query(
          `WITH legacy_lock AS MATERIALIZED (
             SELECT pg_advisory_xact_lock_shared($1) AS locked
           )
           SELECT pg_advisory_xact_lock(lock_id)
           FROM legacy_lock, unnest($2::bigint[]) AS locks(lock_id)
           ORDER BY lock_id`,
          [DATA_LOCK_ID, lockIds]
        );
        const original = await loadDatabase(client, requested);
        const current = structuredClone(original);
        const result = await callback(scopedMutationView(current, requested));
        await synchronizeDatabase(client, original, current, requested);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        if (!["40001", "40P01"].includes(String(error?.code)) || attempt === 3) {
          const logError = { event: "database.transaction-failure", code: String(error?.code || "DATABASE_ERROR"), attempt };
          for (const key of ["table", "column", "constraint", "routine", "schema"]) {
            const value = String(error?.[key] ?? "");
            if (value) logError[key] = value;
          }
          logError.message = String(error?.message || "").slice(0, 200);
          this.logDatabaseEvent(logError);
          throw error;
        }
        await new Promise(resolve => setTimeout(resolve, attempt * 15));
      } finally {
        client.release();
      }
    }
    throw new Error("PostgreSQL transaction retry exhausted.");
  }

  async importLegacyFile(filePath) {
    const raw = await readFile(filePath, "utf8");
    const fingerprint = createHash("sha256").update(raw).digest("hex");
    const previous = await this.pool.query("SELECT report FROM boardcall_legacy_imports WHERE source_sha256 = $1", [fingerprint]);
    if (previous.rows[0]) return { alreadyImported: true, report: json(previous.rows[0].report, {}) };
    let legacy;
    try { legacy = JSON.parse(raw); } catch { throw Object.assign(new Error("Legacy account file is not valid JSON."), { code: "LEGACY_JSON_INVALID" }); }
    const report = await this.mutate(database => mergeLegacyDatabase(database, legacy));
    await this.pool.query(
      "INSERT INTO boardcall_legacy_imports (source_sha256, report) VALUES ($1, $2::jsonb) ON CONFLICT (source_sha256) DO NOTHING",
      [fingerprint, JSON.stringify(report)]
    );
    this.logDatabaseEvent({ event: "database.legacy-import", completed: true, collections: Object.keys(report).length });
    return { alreadyImported: false, report };
  }

  async close() {
    if (this.ownsPool) await this.pool?.end?.();
  }
}

export async function createPostgresStore(environment = process.env, options = {}) {
  const connectionString = String(environment.DATABASE_URL || "").trim();
  if (!connectionString && !options.pool) return null;
  return new PostgresStore({ connectionString, ...options }).initialize();
}
