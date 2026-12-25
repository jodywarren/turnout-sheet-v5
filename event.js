(() => {
  const storageKey = "turnoutDemoIncident";
  const form = document.getElementById("eventForm");
  const status = document.getElementById("eventStatus");
  const manual = document.getElementById("manualEvent");
  const screenshot = document.getElementById("addPagerScreenshot");
  const clear = document.getElementById("clearEvent");
  const time = document.getElementById("eventTime");
  const role = document.getElementById("eventRole");
  let draftId = null;
  let pagerData = null;
  let reading = false;

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.hidden = true;
  screenshot.after(fileInput);

  const pagerInfo = document.createElement("div");
  status.after(pagerInfo);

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
      return saved && typeof saved === "object" &&
        !Array.isArray(saved) ? saved : {};
    } catch {
      return {};
    }
  }

  const agencyStatusValues = ["Unknown", "Notified", "Notified and attended"];
  const controllerAgencyValues = ["Unknown", "CFA", "FRV", "Police", "Ambulance Victoria", "SES", "Other"];
  let lastControllerAgency = "";

  function fieldValue(name) {
    return form.elements.namedItem(name).value.trim();
  }

  function setField(name, value) {
    form.elements.namedItem(name).value = typeof value === "string" ? value : "";
  }

  function agencyStatus(name) {
    const value = fieldValue(name);
    return agencyStatusValues.includes(value) ? value : "";
  }

  function collectAgencies() {
    const police = { status: agencyStatus("policeStatus") };
    // Do not retain police attendance details if attendance is corrected.
    if (police.status === "Notified and attended") {
      police.name = fieldValue("policeName");
      police.number = fieldValue("policeNumber");
      police.station = fieldValue("policeStation");
    }
    const otherName = fieldValue("otherAgencyName");
    return {
      police,
      ambulance: { status: agencyStatus("ambulanceStatus") },
      frv: { status: agencyStatus("frvStatus") },
      ses: { status: agencyStatus("sesStatus") },
      other: { name: otherName, status: otherName ? agencyStatus("otherAgencyStatus") : "" }
    };
  }

  function collectController() {
    const agency = fieldValue("controllerAgency");
    const controller = { agency: controllerAgencyValues.includes(agency) ? agency : "" };
    if (controller.agency && controller.agency !== "Unknown") {
      controller.name = fieldValue("controllerName");
      if (controller.agency === "Other") controller.agencyName = fieldValue("controllerAgencyName");
      if (controller.agency === "Police") {
        controller.number = fieldValue("controllerNumber");
        controller.station = fieldValue("controllerStation");
      }
    }
    return controller;
  }

  function updateAgencyVisibility() {
    const policeAttended = agencyStatus("policeStatus") === "Notified and attended";
    document.getElementById("policeAttendanceDetails").hidden = !policeAttended;
    document.getElementById("otherAgencyDetails").hidden = !fieldValue("otherAgencyName");
    const controller = fieldValue("controllerAgency");
    document.getElementById("controllerDetails").hidden =
      !controllerAgencyValues.includes(controller) || controller === "Unknown";
    document.getElementById("controllerOtherDetails").hidden = controller !== "Other";
    document.getElementById("controllerPoliceDetails").hidden = controller !== "Police";
  }

  function restoreAgencies(saved) {
    const agencies = saved.agencies || {};
    const controller = saved.controller || {};
    setField("policeStatus", agencies.police?.status);
    setField("policeName", agencies.police?.name);
    setField("policeNumber", agencies.police?.number);
    setField("policeStation", agencies.police?.station);
    setField("ambulanceStatus", agencies.ambulance?.status);
    setField("frvStatus", agencies.frv?.status);
    setField("sesStatus", agencies.ses?.status);
    setField("otherAgencyName", agencies.other?.name);
    setField("otherAgencyStatus", agencies.other?.status);
    setField("controllerAgency", controller.agency);
    setField("controllerAgencyName", controller.agencyName);
    setField("controllerName", controller.name);
    setField("controllerNumber", controller.number);
    setField("controllerStation", controller.station);
    lastControllerAgency = fieldValue("controllerAgency");
    updateAgencyVisibility();
    document.getElementById("agencyDetails").open =
      Object.values(collectAgencies()).some(a => a.status || a.name) || Boolean(collectController().agency);
  }

  function collectEvent() {
    return {
      id: draftId,
      number: form.elements.number.value.trim(),
      date: form.elements.date.value,
      time: form.elements.time.value,
      address: form.elements.address.value.trim(),
      callType: form.elements.callType.value.trim(),
      role: form.elements.role.value,
      notes: form.elements.notes.value.trim(),
      pager: pagerData,
      agencies: collectAgencies(),
      controller: collectController()
    };
  }

  function saveEvent() {
    try {
      if (!draftId) draftId = crypto.randomUUID();
      localStorage.setItem(storageKey, JSON.stringify(collectEvent()));
      status.textContent = "Draft saved on this device.";
      window.dispatchEvent(new Event("turnoutEventUpdated"));
      return true;
    } catch {
      status.textContent = "Unable to save the draft.";
      return false;
    }
  }

  function matchBrigades(raw, parsed) {
    const brigades = readList("turnoutDemoBrigades");
    const stations = readList("turnoutDemoStations");
    const text = String(raw || "").toUpperCase();
    const tokens = new Set(text.match(/[A-Z0-9]+/g) || []);
    const alert = text.match(/\bALERT\s+([A-Z0-9]+)\b/)?.[1] || "";
    const oldMatches = new Set((parsed.paged || []).map(
      value => String(value).toUpperCase()
    ));
    const brigadeIds = new Set();
    const stationIds = new Set();

    function matches(value) {
      const alias = String(value || "").trim().toUpperCase();
      if (!alias) return false;
      const alertMatches = alert === alias ||
        (alert.startsWith(alias) && /^\d{1,2}$/.test(alert.slice(alias.length)));
      return alertMatches || tokens.has("C" + alias) || oldMatches.has(alias);
    }

    brigades.forEach(brigade => {
      if (matches(brigade.code)) brigadeIds.add(brigade.id || brigade.code);
    });

    stations.forEach(station => {
      if (matches(station.pager)) {
        stationIds.add(station.id);
        brigadeIds.add(station.brigadeId);
      }
    });

    return { brigadeIds: [...brigadeIds], stationIds: [...stationIds], alert };
  }

  function renderPagerInfo() {
    pagerInfo.replaceChildren();
    if (!pagerData) return;
    const names = readList("turnoutDemoBrigades")
      .filter(b => (pagerData.brigadeIds || []).includes(b.id || b.code))
      .map(b => b.name);
    const heading = document.createElement("strong");
    heading.textContent = "Paged brigades";
    const matched = document.createElement("p");
    matched.textContent = names.length ? names.join(", ") : "No registered brigades identified.";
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
    draftId = typeof saved.id === "string" ? saved.id : null;
    pagerData = saved.pager || null;
    Object.keys(saved).forEach(key => {
      const field = form.elements.namedItem(key);
      if (field && typeof saved[key] === "string") field.value = saved[key];
    });
    restoreAgencies(saved);
    if (!["Primary", "Support"].includes(role.value)) role.value = "";
    if (Object.values(saved).some(value => value)) {
      form.hidden = false;
      if (!draftId && !saveEvent()) return;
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
    const hasDraft = Boolean(current.id || current.number || current.address ||
      current.date || current.time || current.callType || current.role || current.notes ||
      current.pager || current.controller.agency ||
      Object.values(current.agencies).some(a => a.status || a.name));
    if (hasDraft &&
        !confirm("Start a new incident and replace the current draft?")) return;
    fileInput.value = "";
    fileInput.click();
  });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file || reading) return;
    reading = true;
    screenshot.disabled = true;
    manual.disabled = true;
    Array.from(form.elements).forEach(field => field.disabled = true);
    status.textContent = "Preparing screenshot...";

    try {
      const { readScreenshot, parsePager } = await import("./pager.js");
      const result = await readScreenshot(file, message => {
        status.textContent = message;
      });
      if (!result.text) throw new Error("No readable pager text found.");
      const parsed = parsePager(result.text, "");
      if (!parsed.event && !parsed.address) {
        throw new Error("Could not identify an event number or address.");
      }
      const matched = matchBrigades(result.text, parsed);
      const newId = crypto.randomUUID();
      form.reset();
      restoreAgencies({});
      draftId = newId;
      form.elements.number.value = parsed.event || "";
      form.elements.date.value = parsed.date || "";
      const parsedTime = String(parsed.time || "").slice(0, 5);
      form.elements.time.value =
        /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(parsedTime) ? parsedTime : "";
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
      status.textContent = "Unable to read screenshot. Try again or enter manually.";
    } finally {
      reading = false;
      screenshot.disabled = false;
      manual.disabled = false;
      Array.from(form.elements).forEach(field => field.disabled = false);
      fileInput.value = "";
    }
  });

  function onEventEdit() {
    // Prevent details from the previous controller being attributed to a new agency.
    const controllerAgency = fieldValue("controllerAgency");
    if (controllerAgency !== lastControllerAgency) {
      ["controllerName", "controllerAgencyName", "controllerNumber", "controllerStation"]
        .forEach(name => setField(name, ""));
      lastControllerAgency = controllerAgency;
    }
    if (agencyStatus("policeStatus") !== "Notified and attended") {
      ["policeName", "policeNumber", "policeStation"].forEach(name => setField(name, ""));
    }
    if (!fieldValue("otherAgencyName")) setField("otherAgencyStatus", "");
    updateAgencyVisibility();
    saveEvent();
  }
  form.addEventListener("input", onEventEdit);
  form.addEventListener("change", onEventEdit);

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (reading) return;
    const details = collectEvent();
    if (!details.number && !details.address) {
      status.textContent = "Enter an event number or location first.";
      return;
    }
    if (!["Primary", "Support"].includes(details.role)) {
      status.textContent = "Select Primary or Support.";
      return;
    }
    if (details.time && !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(details.time)) {
      status.textContent = "Enter a valid 24-hour time.";
      return;
    }
    if (saveEvent()) document.querySelector('nav button[data-page="responders"]').click();
  });

  clear.addEventListener("click", () => {
    if (reading || !confirm("Clear the current incident draft? This also clears its responders.")) return;
    try {
      localStorage.removeItem(storageKey);
      form.reset();
      restoreAgencies({});
      role.value = "";
      draftId = null;
      pagerData = null;
      renderPagerInfo();
      form.hidden = true;
      window.dispatchEvent(new Event("turnoutEventUpdated"));
      status.textContent = "Draft cleared.";
    } catch {
      status.textContent = "Unable to clear the draft.";
    }
  });

  loadEvent();
})();
