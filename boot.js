window.setTimeout(() => {
  const title = document.getElementById("boot-title");
  const message = document.getElementById("boot-message");
  const retry = document.getElementById("boot-retry");
  if (!title || !message || !retry) return;
  title.textContent = "BoardCalls is taking longer than expected to load.";
  message.textContent = "The service may be waking up. You can retry safely.";
  retry.hidden = false;
  retry.addEventListener("click", () => window.location.reload(), { once: true });
}, 12_000);
