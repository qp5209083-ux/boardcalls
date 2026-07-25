(function bootWatchdog() {
  var title = document.getElementById("boot-title");
  var message = document.getElementById("boot-message");
  var retry = document.getElementById("boot-retry");
  if (!title || !message || !retry) return;
  var cleared = false;
  function clear() { cleared = true; }
  window.addEventListener("boardcall:startup", function onStartup(event) {
    if (event.detail && (event.detail.stage === "local-ready" || event.detail.stage === "offline-ready")) {
      clear();
      window.removeEventListener("boardcall:startup", onStartup);
    }
  });
  window.setTimeout(function () {
    if (cleared) return;
    title.textContent = "BoardCalls is taking longer than expected to load.";
    message.textContent = "The service may be waking up. You can retry safely or play offline.";
    retry.hidden = false;
    retry.addEventListener("click", function () {
      window.location.reload();
    }, { once: true });
  }, 5_000);
})();
