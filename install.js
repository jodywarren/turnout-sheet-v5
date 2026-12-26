// Home screen installation. No data is uploaded by this script.
(() => {
  "use strict";
  const help = document.getElementById("installHelp");
  const button = document.getElementById("installApp");
  const message = document.getElementById("installStatus");
  const offline = document.getElementById("offlineNotice");
  const mode = window.matchMedia("(display-mode: standalone)");
  let prompt = null;

  function refresh() {
    const installed = mode.matches || navigator.standalone === true;
    help.hidden = installed;
    button.hidden = installed || !prompt;
    offline.hidden = navigator.onLine !== false;
  }

  window.addEventListener("beforeinstallprompt", event => {
    // Only offer a real install button when the browser supports it.
    event.preventDefault();
    prompt = event;
    refresh();
  });

  button.addEventListener("click", async () => {
    if (!prompt) return;
    const readyPrompt = prompt;
    prompt = null;
    button.disabled = true;
    try {
      await readyPrompt.prompt();
      const choice = await readyPrompt.userChoice;
      message.textContent = choice?.outcome === "accepted"
        ? "Follow your phone's installation instructions."
        : "You can install later from your browser menu.";
    } catch {
      message.textContent = "Use the installation instructions below.";
    } finally {
      button.disabled = false;
      refresh();
    }
  });

  window.addEventListener("appinstalled", () => {
    prompt = null;
    message.textContent = "Turnout Sheet is installed. Open it from your home screen.";
    refresh();
  });
  window.addEventListener("online", refresh);
  window.addEventListener("offline", refresh);
  if (mode.addEventListener) mode.addEventListener("change", refresh);
  refresh();

  if ("serviceWorker" in navigator && window.isSecureContext) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./service-worker.js", {updateViaCache: "none"})
        .catch(() => {
          message.textContent = "Offline setup could not start. Open the app online and try again.";
        });
    }, {once: true});
  }
})();
