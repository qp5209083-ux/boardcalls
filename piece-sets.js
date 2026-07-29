export const DEFAULT_PIECE_SET = "classic-realistic";

export const PIECE_ROLES = Object.freeze(["pawn", "knight", "bishop", "rook", "queen", "king"]);

function pieceAssets(id) {
  return Object.freeze(Object.fromEntries(
    PIECE_ROLES.map(role => [role, `/assets/chesspieces/${id}/${role}.svg`])
  ));
}

function pieceSet(id, name, description, finish) {
  return Object.freeze({ id, name, description, pieces: pieceAssets(id), finish: Object.freeze(finish) });
}

export const pieceSets = Object.freeze([
  pieceSet("classic-realistic", "BoardCalls Classic", "Timeless Staunton proportions with crisp BoardCalls details", {
    white: "#fffdf8", black: "#171113", whiteEdge: "#492a2cdc", blackEdge: "#fff4eda8"
  }),
  pieceSet("minimal", "Modern Minimal", "Clean contemporary forms with low visual noise", {
    white: "#ffffff", black: "#252326", whiteEdge: "#553b3dc2", blackEdge: "#fff8f1a0"
  }),
  pieceSet("tournament", "Tournament Bold", "Wide bases and powerful silhouettes built for blitz", {
    white: "#fff5eb", black: "#100b0d", whiteEdge: "#452326e6", blackEdge: "#fff6edb8"
  }),
  pieceSet("luxury", "Scandinavian Line", "Tall Nordic contours with an elegant open-line identity", {
    white: "#fffdf7", black: "#242225", whiteEdge: "#55383bd9", blackEdge: "#fff8eead"
  }),
  pieceSet("heritage", "Ancient Heritage", "Layered historical forms with restrained decorative cutouts", {
    white: "#fff0d8", black: "#2b1812", whiteEdge: "#6b3e2ee0", blackEdge: "#ffebd0ad"
  }),
  pieceSet("futuristic", "Geometric", "Sharp abstract construction with crisp faceted geometry", {
    white: "#edf7ff", black: "#101923", whiteEdge: "#30404ddd", blackEdge: "#e7f5ffc2"
  })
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
  const id = normalizePieceSet(input && typeof input === "object" ? input.id : input);
  return pieceSets.find(set => set.id === id) || pieceSets[0];
}

export function pieceAssetFor(inputSet, inputRole) {
  const role = String(inputRole || "").trim().toLowerCase();
  return pieceSetFor(inputSet).pieces[PIECE_ROLES.includes(role) ? role : "pawn"];
}
