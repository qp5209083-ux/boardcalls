import { AccountError } from "./account-service.mjs";

function spectatorError(status, message, code) {
  return new AccountError(status, message, code);
}

export class SpectatorService {
  constructor(matches) {
    this.matches = matches;
  }

  spectatorSnapshot(matchId, userId) {
    const match = this.matches.matches.get(matchId);
    if (!match) throw spectatorError(404, "Match not found.", "GAME_NOT_FOUND");
    if (!this.isAuthorized(match, userId)) {
      throw spectatorError(403, "You do not have permission to spectate this match.", "SPECTATE_ACCESS_DENIED");
    }
    return this.matches.spectatorSnapshot(match, userId);
  }

  isAuthorized(match, userId) {
    const playerIds = [match.players.w.id, match.players.b.id];
    if (playerIds.includes(userId)) return true;
    if (match.rated !== false) return true;
    return false;
  }
}
