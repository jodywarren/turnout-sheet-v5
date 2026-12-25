
(() => {
  const storageKey = "turnoutDemoIncident";

  const form = document.getElementById("eventForm");
  const status = document.getElementById("eventStatus");

  const manual = document.getElementById("manualEvent");
  const screenshot = document.getElementById("addPagerScreenshot");
  const clear = document.getElementById("clearEvent");

  const time = document.getElementById("eventTime");
  const role = document.getElementById("eventRole");

  let pagerData = null;
  let reading = false;

  // Screenshot picker.

  const fileInput = document.createElement("input");

  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.hidden = true;

  screenshot.after(fileInput);

  // Optional pager information.

  const pagerInfo = document.createElement("div");
  status.after(pagerInfo);

  // Always use a 24-hour clock.

  time.type = "text";
  time.inputMode = "numeric";
  time.placeholder = "HH:MM";
  time.maxLength = 5;
  time.pattern = "([01][0-9]|2[0-3]):[0-5][0-9]";
  time.title = "Enter a 24-hour time, for example 19:36";

  time.addEventListener("input", () => {
    const digits = time.value.replace(/\D/g, "").slice(0, 4);

    time.value = digits.length > 2
      ? digits.slice(0, 2) + ":" + digits.slice(2)
      : digits;
  });

  // Primary or Support must be selected.

  const placeholder = new Option("Select response", "");
  placeholder.disabled = true;
  placeholder.selected = true;

  role.replaceChildren(
    placeholder,
    new Option("Primary", "Primary"),
    new Option("Support", "Support")
  );

  role.required = true;

  function readList(key) {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  }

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
      notes: form.elements.notes.value.trim(),
      pager: pagerData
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

  // Match pager abbreviations against registered records.

  function matchBrigades(raw, parsed) {
    const brigades = readList("turnoutDemoBrigades");
    const stations = readList("turnoutDemoStations");

    const text = String(raw || "").toUpperCase();

    const tokens = new Set(
      text.match(/[A-Z0-9]+/g) || []
    );

    const alert = text.match(
      /\bALERT\s+([A-Z0-9]+)\b/
    )?.[1] || "";

    const oldMatches = new Set(
      (parsed.paged || []).map(
        value => String(value).toUpperCase()
      )
    );

    const brigadeIds = new Set();
    const stationIds = new Set();

    function matches(value) {
      const alias = String(value || "").trim().toUpperCase();

      if (!alias) return false;

      const alertMatches =
        alert === alias ||
        (
          alert.startsWith(alias) &&
          /^\d{1,2}$/.test(alert.slice(alias.length))
        );

      return alertMatches ||
        tokens.has("C" + alias) ||
        oldMatches.has(alias);
    }

    brigades.forEach(brigade => {
      if (matches(brigade.code)) {
        brigadeIds.add(brigade.id || brigade.code);
      }
    });

    stations.forEach(station => {
      if (matches(station.pager)) {
        stationIds.add(station.id);
        brigadeIds.add(station.brigadeId);
      }
    });

    return {
      brigadeIds: [...brigadeIds],
      stationIds: [...stationIds],
      alert: alert
    };
  }

  function renderPagerInfo() {
    pagerInfo.replaceChildren();

    if (!pagerData) return;

    const brigades = readList("turnoutDemoBrigades");

    const names = brigades
      .filter(b =>
        (pagerData.brigadeIds || []).includes(b.id || b.code)
      )
      .map(b => b.name);

    const heading = document.createElement("strong");
    heading.textContent = "Paged brigades";

    const matched = document.createElement("p");

    matched.textContent = names.length
      ? names.join(", ")
      : "No registered brigades identified.";

    const details = document.createElement("details");
    const summary = document.createElement("summary");

    summary.textContent = "View extracted pager text";

    const raw = document.createElement("pre");
    raw.textContent = pagerData.raw || "";
    raw.style.whiteSpace = "pre-wrap";
    raw.style.overflowWrap = "anywhere";

    details.append(summary, raw);
    pagerInfo.append(heading, matched, details);
  }

  function loadEvent() {
    const saved = readEvent();

    pagerData = saved.pager || null;

    Object.keys(saved).forEach(key => {
      const field = form.elements.namedItem(key);

      if (field && typeof saved[key] === "string") {
        field.value = saved[key];
      }
    });

    if (!["Primary", "Support"].includes(role.value)) {
      role.value = "";
    }

    if (Object.values(saved).some(value => value)) {
      form.hidden = false;
      status.textContent = "Previous draft restored.";
    }

    renderPagerInfo();
  }

  manual.addEventListener("click", () => {
    form.hidden = false;
    form.elements.number.focus();
    status.textContent = "Enter the incident details.";
  });

  screenshot.addEventListener("click", () => {
    if (reading) return;

    const current = collectEvent();

    const hasDraft = Object.values(current).some(
      value => Boolean(value)
    );

    if (hasDraft && !confirm(
      "Start a new incident and replace the current draft?"
    )) {
      return;
    }

    fileInput.value = "";
    fileInput.click();
  });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];

    if (!file || reading) return;

    reading = true;

    screenshot.disabled = true;
    manual.disabled = true;

    Array.from(form.elements).forEach(
      field => field.disabled = true
    );

    status.textContent = "Preparing screenshot...";

    try {
      const { readScreenshot, parsePager } =
        await import("./pager.js");

      const result = await readScreenshot(
        file,
        message => {
          status.textContent = message;
        }
      );

      if (!result.text) {
        throw new Error("No readable pager text found.");
      }

      const parsed = parsePager(result.text, "");

      if (!parsed.event && !parsed.address) {
        throw new Error(
          "Could not identify an event number or address."
        );
      }

      const matched = matchBrigades(
        result.text,
        parsed
      );

      form.reset();

      form.elements.number.value = parsed.event || "";

      form.elements.date.value = parsed.date || "";

      const parsedTime = String(parsed.time || "").slice(0, 5);

      form.elements.time.value =
        /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(parsedTime)
          ? parsedTime
          : "";

      form.elements.address.value = parsed.address || "";

      form.elements.callType.value = parsed.dispatch || "";

      form.elements.role.value = "";

      form.elements.notes.value = "";

      pagerData = {
        raw: result.text,
        brigadeIds: matched.brigadeIds,
        stationIds: matched.stationIds,
        alert: matched.alert,
        dispatchCode: parsed.dispatchCode || "",
        warning: parsed.warning || ""
      };

      form.hidden = false;

      renderPagerInfo();

      if (saveEvent()) {
        status.textContent = parsed.warning
          ? "Check imported details. " + parsed.warning
          : "Screenshot read. Check details and select Primary or Support.";
      }

    } catch (error) {

      console.error("Screenshot reader:", error);

      form.hidden = false;

      status.textContent =
        "Unable to read screenshot. Try again or enter manually.";

    } finally {

      reading = false;

      screenshot.disabled = false;
      manual.disabled = false;

      Array.from(form.elements).forEach(
        field => field.disabled = false
      );

      fileInput.value = "";
    }
  });

  form.addEventListener("input", saveEvent);
  form.addEventListener("change", saveEvent);

  form.addEventListener("submit", event => {
    event.preventDefault();

    if (reading) return;

    const details = collectEvent();

    if (!details.number && !details.address) {
      status.textContent =
        "Enter an event number or location first.";
      return;
    }

    if (!["Primary", "Support"].includes(details.role)) {
      status.textContent = "Select Primary or Support.";
      return;
    }

    if (details.time &&
        !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(details.time)) {
      status.textContent = "Enter a valid 24-hour time.";
      return;
    }

    if (saveEvent()) {
      document.querySelector(
        'nav button[data-page="responders"]'
      ).click();
    }
  });

  clear.addEventListener("click", () => {
    if (reading) return;

    if (!confirm("Clear the current incident draft?")) return;

    try {
      localStorage.removeItem(storageKey);

      form.reset();
      role.value = "";
      pagerData = null;

      renderPagerInfo();

      form.hidden = true;

      status.textContent = "Draft cleared.";

    } catch {
      status.textContent = "Unable to clear the draft.";
    }
  });

  loadEvent();
})();
