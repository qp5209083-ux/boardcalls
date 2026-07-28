import { randomUUID } from "node:crypto";
import { AccountError, STARTING_RATING, storedRating } from "./account-service.mjs";
import { normalizeCountryCode } from "./country-codes.mjs";

const MAX_MESSAGE_LENGTH = 2_000;
const MAX_MESSAGES_PER_CONVERSATION = 5_000;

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

function pair(left, right) {
  return [String(left), String(right)].sort();
}

function hasPair(record, left, right) {
  const expected = pair(left, right);
  const actual = Array.isArray(record.userIds) ? [...record.userIds].map(String).sort() : [];
  return actual[0] === expected[0] && actual[1] === expected[1];
}

function isBlocked(database, left, right) {
  return database.blocks.some(block =>
    (block.blockerId === left && block.blockedId === right)
    || (block.blockerId === right && block.blockedId === left)
  );
}

function publicPlayer(user, isOnline = () => false) {
  return {
    id: user.id,
    username: user.username,
    avatar: user.avatar || null,
    countryCode: normalizeCountryCode(user.countryCode),
    rating: storedRating(user.rating),
    role: ["moderator", "admin", "owner"].includes(user.role) ? user.role : "user",
    online: Boolean(isOnline(user.id))
  };
}

function expireBan(database, user, now) {
  const ban = database.bans.find(candidate => candidate.userId === user.id && candidate.status === "active");
  if (!ban || ban.permanent || !ban.expiresAt || ban.expiresAt > now) return;
  ban.status = "expired";
  ban.endedAt = now;
  user.accountStatus = "active";
  user.updatedAt = now;
}

function messagingAllowed(database, left, right, now) {
  const sender = database.users.find(user => user.id === left);
  const receiver = database.users.find(user => user.id === right);
  if (!sender || !receiver) throw new AccountError(404, "Conversation participant not found.", "CHAT_PARTICIPANT_NOT_FOUND");
  expireBan(database, sender, now);
  expireBan(database, receiver, now);
  if (sender.accountStatus !== "active" || receiver.accountStatus !== "active") {
    throw new AccountError(403, "Chat is unavailable for this account.", "CHAT_ACCOUNT_RESTRICTED");
  }
  if (isBlocked(database, left, right)) {
    throw new AccountError(403, "You cannot interact with this user.", "INTERACTION_BLOCKED");
  }
  if (!database.friendships.some(friendship => hasPair(friendship, left, right))) {
    throw new AccountError(403, "You can only message a friend.", "CHAT_FRIEND_REQUIRED");
  }
  return { sender, receiver };
}

function messageView(message, viewerId, database) {
  const sender = database.users.find(user => user.id === message.senderId);
  return {
    id: message.id,
    conversationId: message.conversationId,
    mine: message.senderId === viewerId,
    sender: sender ? publicPlayer(sender) : { id: message.senderId, username: "Former player", avatar: null, countryCode: null, rating: STARTING_RATING, role: "user", online: false },
    text: message.text,
    createdAt: message.createdAt
  };
}

function conversationView(conversation, viewerId, database, isOnline) {
  const otherId = conversation.userIds.find(id => id !== viewerId);
  const other = database.users.find(user => user.id === otherId);
  if (!other) return null;
  const messages = database.directMessages.filter(message => message.conversationId === conversation.id)
    .sort((left, right) => left.createdAt - right.createdAt);
  const latest = messages.at(-1) || null;
  const read = database.messageReads.find(entry => entry.conversationId === conversation.id && entry.userId === viewerId);
  const unreadCount = messages.filter(message => message.receiverId === viewerId && message.createdAt > (read?.lastReadAt || 0)).length;
  const blocked = isBlocked(database, viewerId, otherId);
  const friends = database.friendships.some(friendship => hasPair(friendship, viewerId, otherId));
  return {
    id: conversation.id,
    friend: publicPlayer(other, isOnline),
    latestMessage: latest ? { text: latest.text, createdAt: latest.createdAt, mine: latest.senderId === viewerId } : null,
    unreadCount,
    canMessage: friends && !blocked && other.accountStatus !== "suspended" && other.accountStatus !== "permanently_banned",
    unavailableReason: blocked ? "You cannot interact with this user." : friends ? "Chat is unavailable for this account." : "Become friends again to send new messages.",
    updatedAt: conversation.lastMessageAt || conversation.updatedAt || conversation.createdAt
  };
}

export class MessagingService {
  constructor({ store, isOnline = () => false, now = () => Date.now(), publish = async () => {} }) {
    this.store = store;
    this.isOnline = isOnline;
    this.now = now;
    this.publish = publish;
  }

  setPublisher(publish) {
    this.publish = publish || (async () => {});
  }

  async overview(userId) {
    return readCollections(this.store, ["users", "conversations", "directMessages", "messageReads", "friendships", "blocks"], database => {
      if (!database.users.some(user => user.id === userId)) throw new AccountError(404, "Account not found.", "ACCOUNT_NOT_FOUND");
      const conversations = database.conversations.filter(conversation => conversation.userIds.includes(userId))
        .map(conversation => conversationView(conversation, userId, database, this.isOnline))
        .filter(Boolean)
        .sort((left, right) => right.updatedAt - left.updatedAt);
      return { conversations, unreadCount: conversations.reduce((sum, conversation) => sum + conversation.unreadCount, 0) };
    });
  }

  async openConversation(userId, friendId) {
    const now = this.now();
    const result = await mutateCollections(this.store, ["users", "bans", "blocks", "friendships", "conversations"], database => {
      messagingAllowed(database, userId, friendId, now);
      let conversation = database.conversations.find(candidate => hasPair(candidate, userId, friendId));
      if (!conversation) {
        conversation = { id: randomUUID(), userIds: pair(userId, friendId), createdAt: now, updatedAt: now, lastMessageAt: null };
        database.conversations.push(conversation);
      }
      return { conversationId: conversation.id, otherId: friendId };
    });
    await this.publish([userId, result.otherId], { type: "conversation-opened", conversationId: result.conversationId });
    return this.getConversation(userId, result.conversationId);
  }

  async getConversation(userId, conversationId) {
    return readCollections(this.store, ["users", "conversations", "directMessages", "messageReads", "friendships", "blocks"], database => {
      const conversation = database.conversations.find(candidate => candidate.id === conversationId && candidate.userIds.includes(userId));
      if (!conversation) throw new AccountError(404, "Conversation not found.", "CONVERSATION_NOT_FOUND");
      const view = conversationView(conversation, userId, database, this.isOnline);
      const messages = database.directMessages.filter(message => message.conversationId === conversationId)
        .sort((left, right) => left.createdAt - right.createdAt)
        .slice(-200)
        .map(message => messageView(message, userId, database));
      return { conversation: view, messages };
    });
  }

  async sendMessage(userId, conversationId, inputText) {
    const text = String(inputText || "").trim();
    if (!text || text.length > MAX_MESSAGE_LENGTH) {
      throw new AccountError(400, `Messages must contain between 1 and ${MAX_MESSAGE_LENGTH} characters.`, "INVALID_CHAT_MESSAGE");
    }
    const now = this.now();
    const result = await mutateCollections(this.store, ["users", "bans", "blocks", "friendships", "conversations", "directMessages", "notifications"], database => {
      const conversation = database.conversations.find(candidate => candidate.id === conversationId && candidate.userIds.includes(userId));
      if (!conversation) throw new AccountError(404, "Conversation not found.", "CONVERSATION_NOT_FOUND");
      const receiverId = conversation.userIds.find(id => id !== userId);
      const { sender, receiver } = messagingAllowed(database, userId, receiverId, now);
      const message = { id: randomUUID(), conversationId, senderId: userId, receiverId, text, createdAt: now };
      database.directMessages.push(message);
      const conversationMessages = database.directMessages.filter(entry => entry.conversationId === conversationId)
        .sort((left, right) => right.createdAt - left.createdAt);
      const retained = new Set(conversationMessages.slice(0, MAX_MESSAGES_PER_CONVERSATION).map(entry => entry.id));
      database.directMessages = database.directMessages.filter(entry => entry.conversationId !== conversationId || retained.has(entry.id));
      conversation.updatedAt = now;
      conversation.lastMessageAt = now;
      const notification = {
        id: randomUUID(), userId: receiverId, type: "direct-message",
        message: `${sender.username} sent you a message.`, actorId: sender.id,
        actor: publicPlayer(sender), entityId: conversationId,
        data: { conversationId, senderId: sender.id }, read: false, createdAt: now
      };
      database.notifications.unshift(notification);
      database.notifications = database.notifications.slice(0, 2_000);
      return {
        receiverId,
        message: messageView(message, userId, database),
        receiver: publicPlayer(receiver, this.isOnline)
      };
    });
    await this.publish([userId, result.receiverId], { type: "direct-message", conversationId, senderId: userId, messageId: result.message.id });
    return { message: result.message, conversation: (await this.getConversation(userId, conversationId)).conversation };
  }

  async markRead(userId, conversationId) {
    const now = this.now();
    const result = await mutateCollections(this.store, ["conversations", "messageReads", "notifications"], database => {
      const conversation = database.conversations.find(candidate => candidate.id === conversationId && candidate.userIds.includes(userId));
      if (!conversation) throw new AccountError(404, "Conversation not found.", "CONVERSATION_NOT_FOUND");
      let read = database.messageReads.find(entry => entry.conversationId === conversationId && entry.userId === userId);
      if (!read) {
        read = { id: randomUUID(), conversationId, userId, lastReadAt: now };
        database.messageReads.push(read);
      } else read.lastReadAt = now;
      for (const entry of database.notifications) {
        if (entry.userId === userId && entry.type === "direct-message" && entry.entityId === conversationId) entry.read = true;
      }
      return { otherId: conversation.userIds.find(id => id !== userId) };
    });
    await this.publish([userId], { type: "conversation-read", conversationId });
    return this.overview(userId);
  }

  async reportMessage(userId, messageId, details = "") {
    const now = this.now();
    return mutateCollections(this.store, ["directMessages", "reports"], database => {
      const message = database.directMessages.find(candidate => candidate.id === messageId && candidate.receiverId === userId);
      if (!message) throw new AccountError(404, "Message could not be reported.", "MESSAGE_NOT_FOUND");
      if (database.reports.some(report => report.reporterId === userId && report.metadata?.messageId === messageId)) {
        throw new AccountError(409, "This message has already been reported.", "MESSAGE_ALREADY_REPORTED");
      }
      const report = {
        id: randomUUID(), reporterId: userId, targetUserId: message.senderId, gameId: null,
        category: "harassment", details: String(details || "").trim().slice(0, 1_000) || "Reported direct message",
        status: "open",
        metadata: {
          kind: "direct-message", messageId: message.id, conversationId: message.conversationId,
          senderId: message.senderId, receiverId: message.receiverId,
          contentSnapshot: message.text, messageCreatedAt: message.createdAt
        },
        createdAt: now, updatedAt: now
      };
      database.reports.push(report);
      return { id: report.id, status: report.status };
    });
  }
}
