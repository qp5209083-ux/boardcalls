export const DEFAULT_BOARD_THEME = "boardcall-green";

export const boardThemes = Object.freeze([
  Object.freeze({ id: "boardcall-green", name: "BoardCalls Green", light: "#e8f2ee", dark: "#49ab7e", border: "#17362d", whitePiece: "♙", blackPiece: "♟" }),
  Object.freeze({ id: "classic-green", name: "Classic Green", light: "#eeeed2", dark: "#769656", border: "#4a603b", whitePiece: "♙", blackPiece: "♟" }),
  Object.freeze({ id: "wood", name: "Wood", light: "#e7c79a", dark: "#a76e45", border: "#6b432b", whitePiece: "♙", blackPiece: "♟" }),
  Object.freeze({ id: "blue", name: "Blue", light: "#dbe8f2", dark: "#6e96b8", border: "#294a64", whitePiece: "♙", blackPiece: "♟" }),
  Object.freeze({ id: "midnight", name: "Midnight", light: "#263832", dark: "#0c5a42", border: "#020b08", whitePiece: "♙", blackPiece: "♟" }),
  Object.freeze({ id: "high-contrast", name: "High Contrast", light: "#ffffff", dark: "#171b1a", border: "#000000", whitePiece: "♙", blackPiece: "♟" })
]);

export const BOARD_THEME_IDS = Object.freeze(boardThemes.map(theme => theme.id));
const supportedBoardThemes = new Set(BOARD_THEME_IDS);

export function normalizeBoardTheme(input, fallback = DEFAULT_BOARD_THEME) {
  const value = String(input || "").trim().toLowerCase();
  return supportedBoardThemes.has(value) ? value : fallback;
}
