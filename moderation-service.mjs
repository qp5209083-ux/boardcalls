import { randomUUID } from "node:crypto";
import { AccountError, storedRating } from "./account-service.mjs";
import { normalizeCountryCode } from "./country-codes.mjs";

const DAY_MS = 24 * 60 * 60 * 1_000;
const STAFF_ROLES = new Set(["admin", "owner"]);
const ROLE_RANK = { user: 0, moderator: 1, admin: 2, owner: 3 };

function readCollections(store, collections, callback) {
  return typeof store.readCollections === "function"
    ? store.readCollections(collections, callback)
    : store.read(callback);
}

function mutateCollections(store, collections, callback) {
  return typeof store.mutateCollections === "function"
    ? store.mutateCollections(collections, callback)
    : store.mutate(callback);
}

function normalizedRole(user) {
  return Object.hasOwn(ROLE_RANK, user?.role) ? user.role : "user";
}

function banView(ban) {
  if (!ban) return null;
  return {
    id: ban.id,
    reason: ban.reason,
    startsAt: ban.startsAt,
    expiresAt: ban.expiresAt || null,
    permanent: Boolean(ban.permanent),
    duration: ban.permanent ? "Permanent" : ban.expiresAt - ban.startsAt <= DAY_MS + 1_000 ? "24 hours" : "7 days"
  };
}

function publicStaff(user) {
  return { id: user.id, username: user.username, avatar: user.avatar || null, countryCode: normalizeCountryCode(user.countryCode), role: normalizedRole(user) };
}

function expireBans(database, now, userId = null) {
  for (const ban of database.bans) {
    if (ban.status !== "active" || ban.permanent || !ban.expiresAt || ban.expiresAt > now || (userId && ban.userId !== userId)) continue;
    ban.status = "expired";
    ban.endedAt = now;
    const user = database.users.find(candidate => candidate.id === ban.userId);
    if (user) {
      user.accountStatus = "active";
      user.updatedAt = now;
    }
  }
}

function assertStaffRecord(database, userId) {
  const user = database.users.find(candidate => candidate.id === userId);
  if (!user || !STAFF_ROLES.has(normalizedRole(user))) {
    throw new AccountError(403, "Access denied.", "ADMIN_ACCESS_DENIED");
  }
  if (user.accountStatus !== "active") throw new AccountError(403, "Access denied.", "ADMIN_ACCESS_DENIED");
  return user;
}

function assertTargetAllowed(actor, target) {
  if (!target) throw new AccountError(404, "User not found.", "USER_NOT_FOUND");
  if (actor.id === target.id) throw new AccountError(409, "You cannot moderate your own account.", "CANNOT_MODERATE_SELF");
  if ((ROLE_RANK[normalizedRole(target)] || 0) >= (ROLE_RANK[normalizedRole(actor)] || 0)) {
    throw new AccountError(403, "You cannot moderate this account.", "MODERATION_HIERARCHY_BLOCKED");
  }
}

function actionRecord({ adminId, targetUserId, action, reason = null, durationMs = null, expiresAt = null, relatedReportId = null, metadata = {}, now }) {
  return {
    id: randomUUID(), adminId, targetUserId, action, reason, durationMs,
    expiresAt, relatedReportId, metadata: structuredClone(metadata), createdAt: now
  };
}

export class ModerationService {
  constructor({ store, now = () => Date.now(), publish = async () => {}, logError = () => {} }) {
    this.store = store;
    this.now = now;
    this.publish = publish;
    this.logError = logError;
    this.lastDegradedLogAt = Number.NEGATIVE_INFINITY;
  }

  setPublisher(publish) {
    this.publish = publish || (async () => {});
  }

  async sessionState(user) {
    if (!user?.id) return user;
    const now = this.now();
    let state;
    if (typeof this.store.moderationState === "function") {
      let stored;
      try {
        stored = await this.store.moderationState(user.id);
      } catch (error) {
        if (now - this.lastDegradedLogAt >= 30_000) {
          this.lastDegradedLogAt = now;
          this.logError({ event: "moderation.session-degraded", code: String(error?.code || "MODERATION_QUERY_FAILED") });
        }
        return {
          ...user,
          role: normalizedRole(user),
          accountStatus: user.accountStatus || "active",
          suspension: null,
          moderationAvailable: false
        };
      }
      state = stored ? {
        role: normalizedRole(stored),
        accountStatus: stored.accountStatus,
        suspension: banView(stored.ban),
        expired: Boolean(stored.ban && !stored.ban.permanent && stored.ban.expiresAt && stored.ban.expiresAt <= now)
      } : null;
    } else {
      state = await readCollections(this.store, ["users", "bans"], database => {
        const record = database.users.find(candidate => candidate.id === user.id);
        if (!record) return null;
        const ban = database.bans.find(candidate => candidate.userId === record.id && candidate.status === "active") || null;
        return {
          role: normalizedRole(record),
          accountStatus: record.accountStatus || "active",
          suspension: banView(ban),
          expired: Boolean(ban && !ban.permanent && ban.expiresAt && ban.expiresAt <= now)
        };
      });
    }
    if (!state) return null;
    if (state.expired) {
      state = await mutateCollections(this.store, ["users", "bans"], database => {
        expireBans(database, now, user.id);
        const record = database.users.find(candidate => candidate.id === user.id);
        if (!record) return null;
        const ban = database.bans.find(candidate => candidate.userId === record.id && candidate.status === "active") || null;
        return {
          role: normalizedRole(record),
          accountStatus: record.accountStatus || "active",
          suspension: banView(ban),
          expired: false
        };
      });
    }
    return state ? { ...user, role: state.role, accountStatus: state.accountStatus, suspension: state.suspension, moderationAvailable: true } : null;
  }

  async assertActive(user) {
    const enriched = await this.sessionState(user);
    if (!enriched) throw new AccountError(401, "Please log in to continue.", "AUTH_REQUIRED");
    if (enriched.accountStatus !== "active") {
      throw new AccountError(403, "Your BoardCalls account has been suspended.", "ACCOUNT_SUSPENDED", { suspension: enriched.suspension });
    }
    return enriched;
  }

  async assertStaff(user) {
    const active = await this.assertActive(user);
    if (active.moderationAvailable === false) throw new AccountError(503, "Moderation is temporarily unavailable.", "MODERATION_UNAVAILABLE");
    if (!STAFF_ROLES.has(active.role)) throw new AccountError(403, "Access denied.", "ADMIN_ACCESS_DENIED");
    return active;
  }

  async dashboard(adminId, search = "") {
    const now = this.now();
    const query = String(search || "").trim().toLowerCase().slice(0, 100);
    return mutateCollections(this.store, ["users", "bans", "reports", "moderationActions"], database => {
      expireBans(database, now);
      assertStaffRecord(database, adminId);
      const users = database.users.filter(user => !query || user.username?.toLowerCase().includes(query) || user.email.includes(query))
        .slice(0, 100)
        .map(user => {
          const activeBan = database.bans.find(ban => ban.userId === user.id && ban.status === "active") || null;
          return {
            id: user.id, username: user.username || "Unnamed player", email: user.email,
            avatar: user.avatar || null, countryCode: normalizeCountryCode(user.countryCode), rating: storedRating(user.rating),
            role: normalizedRole(user), accountStatus: user.accountStatus || "active",
            createdAt: user.createdAt, currentBan: banView(activeBan),
            reportsCount: database.reports.filter(report => report.targetUserId === user.id).length,
            warningsCount: database.moderationActions.filter(action => action.targetUserId === user.id && action.action === "WARNING").length,
            banCount: database.bans.filter(ban => ban.userId === user.id).length
          };
        });
      const reports = database.reports.slice().sort((left, right) => right.createdAt - left.createdAt).slice(0, 100).map(report => ({
        ...structuredClone(report),
        reporter: publicStaff(database.users.find(user => user.id === report.reporterId) || {}),
        target: (() => {
          const target = database.users.find(user => user.id === report.targetUserId) || {};
          const activeBan = database.bans.find(ban => ban.userId === target.id && ban.status === "active") || null;
          return { ...publicStaff(target), accountStatus: target.accountStatus || "active", currentBan: banView(activeBan) };
        })()
      }));
      const history = database.moderationActions.slice().sort((left, right) => right.createdAt - left.createdAt).slice(0, 100).map(action => ({
        ...structuredClone(action),
        admin: publicStaff(database.users.find(user => user.id === action.adminId) || {}),
        target: (() => {
          const target = database.users.find(user => user.id === action.targetUserId) || {};
          const activeBan = database.bans.find(ban => ban.userId === target.id && ban.status === "active") || null;
          return { ...publicStaff(target), accountStatus: target.accountStatus || "active", currentBan: banView(activeBan) };
        })()
      }));
      return { users, reports, history };
    });
  }

  async warn(adminId, targetUserId, reason = "") {
    const now = this.now();
    const normalizedReason = String(reason || "").trim().slice(0, 1_000) || "Please review the BoardCalls community standards.";
    const result = await mutateCollections(this.store, ["users", "bans", "moderationActions", "notifications"], database => {
      expireBans(database, now);
      const actor = assertStaffRecord(database, adminId);
      const target = database.users.find(user => user.id === targetUserId);
      assertTargetAllowed(actor, target);
      database.moderationActions.push(actionRecord({ adminId, targetUserId, action: "WARNING", reason: normalizedReason, now }));
      database.notifications.unshift({
        id: randomUUID(), userId: targetUserId, type: "moderation-warning", message: "BoardCalls moderation sent you a warning.",
        actorId: adminId, actor: publicStaff(actor), entityId: null, data: { reason: normalizedReason }, read: false, createdAt: now
      });
      return { targetId: targetUserId };
    });
    await this.publish([targetUserId, adminId], { type: "account-warning", targetId: targetUserId });
    return result;
  }

  async ban(adminId, targetUserId, input = {}) {
    const durations = { "24h": DAY_MS, "7d": 7 * DAY_MS, permanent: null };
    const duration = Object.hasOwn(durations, input.duration) ? input.duration : null;
    if (!duration) throw new AccountError(400, "Choose a valid ban duration.", "INVALID_BAN_DURATION");
    const reason = String(input.reason || "").trim().slice(0, 1_000) || "Your account has been suspended for violating BoardCalls community standards.";
    const relatedReportId = input.relatedReportId ? String(input.relatedReportId) : null;
    const now = this.now();
    const durationMs = durations[duration];
    const expiresAt = durationMs == null ? null : now + durationMs;
    const result = await mutateCollections(this.store, ["users", "bans", "reports", "moderationActions", "notifications"], database => {
      expireBans(database, now);
      const actor = assertStaffRecord(database, adminId);
      const target = database.users.find(user => user.id === targetUserId);
      assertTargetAllowed(actor, target);
      if (database.bans.some(ban => ban.userId === targetUserId && ban.status === "active")) {
        throw new AccountError(409, "This user is already suspended.", "USER_ALREADY_SUSPENDED");
      }
      if (relatedReportId && !database.reports.some(report => report.id === relatedReportId)) {
        throw new AccountError(404, "Report not found.", "REPORT_NOT_FOUND");
      }
      const permanent = duration === "permanent";
      const ban = {
        id: randomUUID(), userId: targetUserId, adminId, reason, status: "active", startsAt: now,
        expiresAt, permanent, relatedReportId, endedAt: null, endedBy: null, createdAt: now
      };
      database.bans.push(ban);
      target.accountStatus = permanent ? "permanently_banned" : "suspended";
      target.updatedAt = now;
      const action = permanent ? "BAN_PERMANENT" : duration === "24h" ? "BAN_24H" : "BAN_7D";
      database.moderationActions.push(actionRecord({ adminId, targetUserId, action, reason, durationMs, expiresAt, relatedReportId, now }));
      database.notifications.unshift({
        id: randomUUID(), userId: targetUserId, type: "moderation-ban", message: "Your BoardCalls account has been suspended.",
        actorId: adminId, actor: publicStaff(actor), entityId: ban.id,
        data: { reason, duration: permanent ? "Permanent" : duration === "24h" ? "24 hours" : "7 days", expiresAt }, read: false, createdAt: now
      });
      return { targetId: targetUserId, ban: banView(ban) };
    });
    await this.publish([targetUserId, adminId], { type: "account-suspended", targetId: targetUserId });
    return result;
  }

  async unban(adminId, targetUserId, reason = "") {
    const now = this.now();
    const normalizedReason = String(reason || "").trim().slice(0, 1_000) || "Suspension lifted by BoardCalls moderation.";
    const result = await mutateCollections(this.store, ["users", "bans", "moderationActions", "notifications"], database => {
      expireBans(database, now);
      const actor = assertStaffRecord(database, adminId);
      const target = database.users.find(user => user.id === targetUserId);
      assertTargetAllowed(actor, target);
      const ban = database.bans.find(candidate => candidate.userId === targetUserId && candidate.status === "active");
      if (!ban) throw new AccountError(409, "This user is not currently suspended.", "USER_NOT_SUSPENDED");
      ban.status = "revoked";
      ban.endedAt = now;
      ban.endedBy = adminId;
      target.accountStatus = "active";
      target.updatedAt = now;
      database.moderationActions.push(actionRecord({ adminId, targetUserId, action: "UNBAN", reason: normalizedReason, metadata: { banId: ban.id }, now }));
      database.notifications.unshift({
        id: randomUUID(), userId: targetUserId, type: "moderation-unban", message: "Your BoardCalls suspension has been lifted.",
        actorId: adminId, actor: publicStaff(actor), entityId: ban.id, data: { reason: normalizedReason }, read: false, createdAt: now
      });
      return { targetId: targetUserId };
    });
    await this.publish([targetUserId, adminId], { type: "account-restored", targetId: targetUserId });
    return result;
  }

  async resolveReport(adminId, reportId, resolution) {
    const action = resolution === "dismiss" ? "dismissed" : "resolved";
    const now = this.now();
    return mutateCollections(this.store, ["users", "reports", "moderationActions"], database => {
      assertStaffRecord(database, adminId);
      const report = database.reports.find(candidate => candidate.id === reportId);
      if (!report) throw new AccountError(404, "Report not found.", "REPORT_NOT_FOUND");
      report.status = action;
      report.updatedAt = now;
      report.resolvedAt = now;
      database.moderationActions.push(actionRecord({
        adminId, targetUserId: report.targetUserId, action: action === "resolved" ? "REPORT_RESOLVED" : "REPORT_DISMISSED",
        relatedReportId: report.id, now
      }));
      return { id: report.id, status: report.status };
    });
  }
}
