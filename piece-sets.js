export const DEFAULT_PIECE_SET = "classic-realistic";

export const pieceSets = Object.freeze([
  Object.freeze({ id: "classic-realistic", name: "Classic Realistic", description: "Traditional Staunton forms with refined proportions", sprite: "/assets/chesspieces/classic-realistic.svg" }),
  Object.freeze({ id: "minimal", name: "Minimal", description: "Quiet geometric forms for focused play", sprite: "/assets/chesspieces/minimal.svg" }),
  Object.freeze({ id: "tournament", name: "Tournament", description: "Bold competitive silhouettes for instant recognition", sprite: "/assets/chesspieces/tournament.svg" }),
  Object.freeze({ id: "luxury", name: "Luxury", description: "Elegant detailing and polished crown shapes", sprite: "/assets/chesspieces/luxury.svg" }),
  Object.freeze({ id: "futuristic", name: "Futuristic", description: "Angular high-contrast pieces with a modern edge", sprite: "/assets/chesspieces/futuristic.svg" })
]);

export const PIECE_SET_IDS = Object.freeze(pieceSets.map(set => set.id));
const supportedPieceSets = new Set(PIECE_SET_IDS);
const legacyPieceSets = Object.freeze({
  classic: "classic-realistic",
  modern: "minimal",
  staunton: "classic-realistic",
  neo: "futuristic"
});

export function normalizePieceSet(input, fallback = DEFAULT_PIECE_SET) {
  const value = String(input || "").trim().toLowerCase();
  if (legacyPieceSets[value]) return legacyPieceSets[value];
  return supportedPieceSets.has(value) ? value : fallback;
}

export function pieceSetFor(input) {
  const id = normalizePieceSet(input);
  return pieceSets.find(set => set.id === id) || pieceSets[0];
}
