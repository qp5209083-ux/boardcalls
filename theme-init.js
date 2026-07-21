(() => {
  let mode = "system";
  try {
    const stored = localStorage.getItem("boardcall:theme");
    if (["system", "light", "dark", "midnight"].includes(stored)) mode = stored;
  } catch {}
  const resolved = mode === "midnight" ? "midnight" : mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  document.documentElement.dataset.themeMode = mode;
  document.documentElement.dataset.theme = resolved === "light" ? "light" : "dark";
  document.documentElement.dataset.themeVariant = resolved;
  document.documentElement.style.colorScheme = resolved === "light" ? "light" : "dark";
})();
