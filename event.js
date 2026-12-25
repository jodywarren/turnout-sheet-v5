
(() => {
  const storageKey = "turnoutDemoIncident";

  const form = document.getElementById("eventForm");
  const status = document.getElementById("eventStatus");

  const manual = document.getElementById("manualEvent");
  const screenshot = document.getElementById("addPagerScreenshot");
  const clear = document.getElementById("clearEvent");

  function readEvent() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));

      if (saved && typeof saved === "object" &&
          !Array.isArray(saved)) {
        return saved;
      }

      return {};
    } catch {
      return {};
    }
  }

  function collectEvent() {
    return {
      number: form.elements.number.value.trim(),
      date: form.elements.date.value,
      time: form.elements.time.value,
      address: form.elements.address.value.trim(),
      callType: form.elements.callType.value.trim(),
      role: form.elements.role.value,
      notes: form.elements.notes.value.trim()
    };
  }

  function saveEvent() {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify(collectEvent())
      );

      status.textContent = "Draft saved on this device.";

      return true;
    } catch {
      status.textContent = "Unable to save the draft.";
      return false;
    }
  }

  function loadEvent() {
    const saved = readEvent();

    Object.keys(saved).forEach(key => {
      const field = form.elements.namedItem(key);

      if (field && typeof saved[key] === "string") {
        field.value = saved[key];
      }
    });

    if (Object.values(saved).some(value => value)) {
      form.hidden = false;
      status.textContent = "Previous draft restored.";
    }
  }

  manual.addEventListener("click", () => {
    form.hidden = false;
    form.elements.number.focus();
    status.textContent = "Enter the incident details.";
  });

  screenshot.addEventListener("click", () => {
    status.textContent =
      "Screenshot reading will be connected in the next update.";
  });

  form.addEventListener("input", saveEvent);

  form.addEventListener("change", saveEvent);

  form.addEventListener("submit", event => {
    event.preventDefault();

    const details = collectEvent();

    if (!details.number && !details.address) {
      status.textContent =
        "Enter an event number or location first.";
      return;
    }

    if (saveEvent()) {
      document.querySelector(
        'nav button[data-page="responders"]'
      ).click();
    }
  });

  clear.addEventListener("click", () => {
    if (!confirm("Clear the current incident draft?")) return;

    try {
      localStorage.removeItem(storageKey);
      form.reset();
      form.hidden = true;

      status.textContent = "Draft cleared.";
    } catch {
      status.textContent = "Unable to clear the draft.";
    }
  });

  loadEvent();
})();
