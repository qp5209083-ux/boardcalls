(() => {
  let mode = "midnight";
  let boardTheme = "boardcall-red";
  try {
    const stored = localStorage.getItem("boardcall:theme");
    mode = stored === "light" ? "light" : "midnight";
    if (stored !== mode) localStorage.setItem("boardcall:theme", mode);
    const storedBoard = localStorage.getItem("boardcall:board-theme");
    if (storedBoard === "boardcall-green") boardTheme = "boardcall-red";
    else if (["boardcall-red", "classic-green", "wood", "blue", "midnight", "high-contrast"].includes(storedBoard)) boardTheme = storedBoard;
  } catch {}
  document.documentElement.dataset.themeMode = mode;
  document.documentElement.dataset.theme = mode;
  document.documentElement.dataset.boardTheme = boardTheme;
  document.documentElement.style.colorScheme = mode === "light" ? "light" : "dark";
  document.querySelector("#app-favicon")?.setAttribute("href", `/assets/boardcalls-logo-${mode === "light" ? "light" : "dark"}-64.webp`);
})();
