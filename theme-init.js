(() => {
  let mode = "light";
  try {
    const stored = localStorage.getItem("boardcall:theme");
    if (["light", "dark", "system"].includes(stored)) mode = stored;
  } catch {}
  const dark = mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.themeMode = mode;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
})();
