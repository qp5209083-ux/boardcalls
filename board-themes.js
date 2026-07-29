export const DEFAULT_BOARD_THEME = "boardcall-red";

export const boardThemes = Object.freeze([
  Object.freeze({ id: "boardcall-red", name: "BoardCalls Red", light: "#f4ede9", dark: "#a54848", border: "#5f2528", whitePiece: "♙", blackPiece: "♟" }),
  Object.freeze({ id: "classic-green", name: "Classic Green", light: "#eeeed2", dark: "#769656", border: "#4a603b", whitePiece: "♙", blackPiece: "♟" }),
  Object.freeze({ id: "wood", name: "Wood", light: "#e7c79a", dark: "#a76e45", border: "#6b432b", whitePiece: "♙", blackPiece: "♟" }),
  Object.freeze({ id: "blue", name: "Blue", light: "#dbe8f2", dark: "#6e96b8", border: "#294a64", whitePiece: "♙", blackPiece: "♟" }),
  Object.freeze({ id: "midnight", name: "Midnight", light: "#263832", dark: "#0c5a42", border: "#020b08", whitePiece: "♙", blackPiece: "♟" }),
  Object.freeze({ id: "high-contrast", name: "High Contrast", light: "#ffffff", dark: "#171b1a", border: "#000000", whitePiece: "♙", blackPiece: "♟" })
]);

export const BOARD_THEME_IDS = Object.freeze(boardThemes.map(theme => theme.id));
const supportedBoardThemes = new Set(BOARD_THEME_IDS);
const legacyBoardThemes = Object.freeze({ "boardcall-green": DEFAULT_BOARD_THEME });

export function normalizeBoardTheme(input, fallback = DEFAULT_BOARD_THEME) {
  const value = String(input || "").trim().toLowerCase();
  if (legacyBoardThemes[value]) return legacyBoardThemes[value];
  return supportedBoardThemes.has(value) ? value : fallback;
}
