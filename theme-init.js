(() => {
  let mode = "system";
  let boardTheme = "boardcall-red";
  let pieceSet = "staunton";
  try {
    const stored = localStorage.getItem("boardcall:theme");
    if (["system", "light", "dark", "midnight"].includes(stored)) mode = stored;
    const storedBoard = localStorage.getItem("boardcall:board-theme");
    if (storedBoard === "boardcall-green") boardTheme = "boardcall-red";
    else if (["boardcall-red", "classic-green", "wood", "blue", "midnight", "high-contrast"].includes(storedBoard)) boardTheme = storedBoard;
    const storedPieces = localStorage.getItem("boardcall:piece-set");
    if (["classic", "modern", "staunton", "minimal", "tournament", "neo"].includes(storedPieces)) pieceSet = storedPieces;
  } catch {}
  const resolved = mode === "midnight" ? "midnight" : mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  document.documentElement.dataset.themeMode = mode;
  document.documentElement.dataset.theme = resolved === "light" ? "light" : "dark";
  document.documentElement.dataset.themeVariant = resolved;
  document.documentElement.dataset.boardTheme = boardTheme;
  document.documentElement.dataset.pieceSet = pieceSet;
  document.documentElement.style.colorScheme = resolved === "light" ? "light" : "dark";
})();
