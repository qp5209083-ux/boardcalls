export const DEFAULT_PIECE_SET = "staunton";

export const pieceSets = Object.freeze([
  Object.freeze({ id: "classic", name: "Classic", description: "Balanced traditional silhouettes" }),
  Object.freeze({ id: "modern", name: "Modern", description: "Clean contemporary geometry" }),
  Object.freeze({ id: "staunton", name: "Staunton", description: "Familiar competitive proportions" }),
  Object.freeze({ id: "minimal", name: "Minimal", description: "Quiet, reduced forms" }),
  Object.freeze({ id: "tournament", name: "Tournament", description: "Bold over-the-board readability" }),
  Object.freeze({ id: "neo", name: "Neo", description: "Angular modern character" })
]);

export const PIECE_SET_IDS = Object.freeze(pieceSets.map(set => set.id));
const supportedPieceSets = new Set(PIECE_SET_IDS);

export function normalizePieceSet(input, fallback = DEFAULT_PIECE_SET) {
  const value = String(input || "").trim().toLowerCase();
  return supportedPieceSets.has(value) ? value : fallback;
}
