(() => {
  const eventKey = "turnoutDemoIncident";
  const responseKey = "turnoutDemoResponse";
  const content = document.getElementById("responderContent");
  const status = document.getElementById("responderStatus");

  let incident = null;
  let state = null;

  function read(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  }
  function list(key) {
    const items = read(key, []);
    return Array.isArray(items) ? items : [];
  }
  function brigadeId(brigade) { return brigade.id || brigade.code; }
  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function button(label, action) {
    const node = element("button", label);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  }
  function go(page) {
    document.querySelector('nav button[data-page="' + page + '"]').click();
  }
  function save(message = "Draft saved on this device.") {
    try {
      localStorage.setItem(responseKey, JSON.stringify(state));
      status.textContent = message;
      return true;
    } catch {
      status.textContent = "Unable to save responders on this device.";
      return false;
    }
  }
  function sync() {
    const next = read(eventKey, null);
    if (!next?.id) {
      incident = null;
      state = null;
      try { localStorage.removeItem(responseKey); } catch {
        status.textContent = "Unable to clear the old responder draft.";
      }
      render();
      return;
    }
    incident = next;
    const saved = read(responseKey, null);
    let notice = "";
    if (state?.draftId !== next.id) {
      state = saved?.draftId === next.id && Array.isArray(saved.trucks)
        ? saved
        : { draftId: next.id, brigadeId: "", address: next.address || "", trucks: [] };
      if (saved && saved.draftId !== next.id) save("");
    }
    // The one-way distance may no longer be correct if the address changes.
    if (state.address !== (next.address || "")) {
      const hadDistance = state.trucks.some(truck => truck.km !== "");
      state.address = next.address || "";
      state.trucks.forEach(truck => { truck.km = ""; });
      notice = hadDistance ? "Address changed. Re-enter the one-way distances." : "";
      save(notice);
    }
    render(notice);
  }

  function render(message = "") {
    content.replaceChildren();
    status.textContent = message;
    if (!incident || !state || !(incident.number || incident.address)) {
      content.append(
        element("p", "Start an event first."),
        button("Back to Event", () => go("event"))
      );
      return;
    }

    const brigades = list("turnoutDemoBrigades");
    const stations = list("turnoutDemoStations");
    const appliances = list("turnoutDemoAppliances");
    const stationMap = new Map(stations.map(station => [station.id, station]));
    const brigadeMap = new Map(brigades.map(brigade => [brigadeId(brigade), brigade]));
    const paged = new Set(incident.pager?.brigadeIds || []);
    const pagedStations = new Set(incident.pager?.stationIds || []);

    content.append(element("p", incident.number || incident.address));

    const brigadeLabel = element("label", "Your brigade");
    brigadeLabel.htmlFor = "respondingBrigade";
    const brigadeSelect = element("select");
    brigadeSelect.id = "respondingBrigade";
    brigadeSelect.add(new Option("Select your brigade", ""));
    [...brigades].sort((a,b) => a.name.localeCompare(b.name))
      .forEach(b => brigadeSelect.add(new Option(b.name, brigadeId(b))));
    brigadeSelect.value = state.brigadeId || "";
    if (brigadeSelect.selectedIndex < 0) brigadeSelect.value = "";
    brigadeSelect.addEventListener("change", () => {
      state.brigadeId = brigadeSelect.value;
      const ok = save();
      render(ok ? "Draft saved on this device." : "Unable to save responders on this device.");
    });
    content.append(brigadeLabel, brigadeSelect);

    const addLabel = element("label", "Add appliance");
    addLabel.htmlFor = "addAppliance";
    addLabel.style.marginTop = "16px";
    const addSelect = element("select");
    addSelect.id = "addAppliance";
    addSelect.add(new Option("Select a truck that responded", ""));

    const available = appliances.filter(appliance =>
      !state.trucks.some(truck => truck.applianceId === appliance.id) &&
      stationMap.has(appliance.stationId) &&
      brigadeMap.has(stationMap.get(appliance.stationId).brigadeId)
    ).sort((a,b) => a.name.localeCompare(b.name));

    function isSuggested(appliance) {
      const station = stationMap.get(appliance.stationId);
      return pagedStations.has(station.id) ||
        paged.has(station.brigadeId) || station.brigadeId === state.brigadeId;
    }
    function addGroup(groupLabel, items) {
      if (!items.length) return;
      const group = element("optgroup");
      group.label = groupLabel;
      items.forEach(appliance => {
        const station = stationMap.get(appliance.stationId);
        const brigade = brigadeMap.get(station.brigadeId);
        group.append(new Option(appliance.name + " (" + brigade.name + ")", appliance.id));
      });
      addSelect.append(group);
    }
    addGroup("Suggested appliances", available.filter(isSuggested));
    addGroup("Other registered appliances", available.filter(a => !isSuggested(a)));
    addSelect.disabled = available.length === 0;
    addSelect.addEventListener("change", () => {
      const selected = available.find(a => a.id === addSelect.value);
      if (!selected) return;
      const station = stationMap.get(selected.stationId);
      state.trucks.push({
        id: crypto.randomUUID(),
        applianceId: selected.id,
        name: selected.name,
        stationId: selected.stationId,
        brigadeId: station.brigadeId,
        code: "",
        km: "",
        crew: []
      });
      const ok = save();
      render(ok ? "Appliance added." : "Unable to save responders on this device.");
    });
    content.append(addLabel, addSelect);
    if (!appliances.length) content.append(element("p", "No appliances registered in Setup."));

    if (!state.trucks.length) content.append(element("p", "No appliances added."));

    state.trucks.forEach(truck => {
      const card = element("article", undefined, "truck-card");
      const header = element("div", undefined, "truck-title");
      const remove = button("Remove", () => {
        if (!confirm("Remove " + truck.name + " from this incident?")) return;
        state.trucks = state.trucks.filter(t => t.id !== truck.id);
        const ok = save();
        render(ok ? "Appliance removed." : "Unable to save responders on this device.");
      });
      remove.setAttribute("aria-label", "Remove " + truck.name);
      header.append(element("strong", truck.name), remove);
      const fields = element("div", undefined, "truck-fields");
      fields.append(element("label", "Response code"));
      const codeRow = element("div", undefined, "code-row");
      codeRow.setAttribute("role", "group");
      codeRow.setAttribute("aria-label", truck.name + " response code");
      const buttons = ["Code 1", "Code 3"].map(code => {
        const b = button(code, () => {
          truck.code = code;
          save();
          buttons.forEach(candidate => candidate.setAttribute(
            "aria-pressed", String(candidate.textContent === truck.code)
          ));
        });
        b.setAttribute("aria-pressed", String(truck.code === code));
        return b;
      });
      codeRow.append(...buttons);
      const distanceLabel = element("label", "One-way distance (km)");
      distanceLabel.style.marginTop = "12px";
      distanceLabel.htmlFor = "km-" + truck.id;
      const km = element("input");
      km.id = distanceLabel.htmlFor;
      km.type = "number";
      km.min = "0";
      km.step = "any";
      km.inputMode = "decimal";
      km.placeholder = "Unknown";
      km.value = truck.km ?? "";
      function saveKm() {
        const n = km.valueAsNumber;
        if (km.value === "" || !Number.isFinite(n) || n < 0) {
          truck.km = "";
          if (km.value !== "") {
            km.value = "";
            save("Enter a non-negative distance.");
            return;
          }
        } else {
          truck.km = String(Math.round(n));
          km.value = truck.km;
        }
        save();
      }
      km.addEventListener("change", saveKm);
      // Keep input state saved as the user types without changing their cursor.
      km.addEventListener("input", () => {
        const n = km.valueAsNumber;
        truck.km = Number.isFinite(n) && n >= 0 ? String(Math.round(n)) : "";
        save();
      });
      km.addEventListener("blur", saveKm);
      fields.append(codeRow, distanceLabel, km);
      card.append(header, fields);
      content.append(card);
    });

    const actions = element("div", undefined, "action-row");
    const next = button("Next: Send", () => {
      if (!state.brigadeId) {
        status.textContent = "Select your brigade first.";
        brigadeSelect.focus();
        return;
      }
      if (!brigadeMap.has(state.brigadeId)) {
        status.textContent = "Select a registered brigade.";
        brigadeSelect.focus();
        return;
      }
      if (state.trucks.some(t => !["Code 1", "Code 3"].includes(t.code))) {
        status.textContent = "Choose Code 1 or Code 3 for each appliance.";
        return;
      }
      if (save()) go("send");
    });
    next.id = "nextSend";
    actions.append(next);
    content.append(actions);
  }

  window.addEventListener("turnoutEventUpdated", sync);
  ["brigadesUpdated", "stationsUpdated", "appliancesUpdated"].forEach(event =>
    window.addEventListener(event, () => render())
  );
  // Refresh suggestions when the Responders tab is opened.
  document.querySelector('nav button[data-page="responders"]')
    .addEventListener("click", sync);
  sync();
})();
