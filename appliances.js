
(() => {
  const storageKey = "turnoutDemoAppliances";

  const form = document.getElementById("applianceForm");
  const name = document.getElementById("applianceName");
  const stationSelect = document.getElementById("applianceStation");
  const status = document.getElementById("applianceStatus");
  const list = document.getElementById("applianceList");
  const saveButton = form.querySelector('button[type="submit"]');

  function readList(key) {
    try {
      const data = JSON.parse(localStorage.getItem(key));
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  let appliances = readList(storageKey);
  let stations = [];
  let editingId = null;

  function saveAppliances(updated) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated));
      appliances = updated;

      window.dispatchEvent(new Event("appliancesUpdated"));

      return true;
    } catch {
      status.textContent = "Unable to save to this device.";
      return false;
    }
  }

  function updateStations() {
    stations = readList("turnoutDemoStations");

    const selected = stationSelect.value;

    stationSelect.replaceChildren(
      new Option("Select station", "")
    );

    const sorted = [...stations].sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    const brigades = readList("turnoutDemoBrigades");

    sorted.forEach(station => {
      const brigade = brigades.find(
        b => (b.id || b.code) === station.brigadeId
      );

      const label = brigade
        ? `${station.name} (${brigade.name})`
        : `${station.name} (Brigade not found)`;

      stationSelect.add(
        new Option(label, station.id)
      );
    });

    stationSelect.value = selected;

    if (stationSelect.selectedIndex < 0) {
      stationSelect.value = "";
    }

    saveButton.disabled = stations.length === 0;

    renderAppliances();
  }

  function resetForm() {
    form.reset();
    editingId = null;
    saveButton.textContent = "Save appliance";
  }

  function renderAppliances() {
    list.replaceChildren();

    if (!appliances.length) {
      list.textContent = "No appliances registered.";
      return;
    }

    const sorted = [...appliances].sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    sorted.forEach(appliance => {

      const station = stations.find(
        s => s.id === appliance.stationId
      );

      const row = document.createElement("div");

      const title = document.createElement("strong");
      title.textContent = appliance.name;

      const details = document.createElement("p");

      details.textContent = station
        ? "Home station: " + station.name
        : "Home station not found";

      const edit = document.createElement("button");
      edit.type = "button";
      edit.textContent = "Edit";

      edit.onclick = () => {
        editingId = appliance.id;
        name.value = appliance.name;
        stationSelect.value = appliance.stationId;

        saveButton.textContent = "Update appliance";
        status.textContent = "Editing " + appliance.name;

        name.focus();
      };

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";

      remove.onclick = () => {
        if (!confirm("Remove " + appliance.name + "?")) return;

        const updated = appliances.filter(
          a => a.id !== appliance.id
        );

        if (saveAppliances(updated)) {
          resetForm();
          renderAppliances();
          status.textContent = "Appliance removed.";
        }
      };

      row.append(
        title,
        details,
        edit,
        " ",
        remove,
        document.createElement("hr")
      );

      list.appendChild(row);
    });
  }

  form.addEventListener("submit", event => {
    event.preventDefault();

    const appliance = {
      id: editingId || crypto.randomUUID(),
      name: name.value.trim(),
      stationId: stationSelect.value
    };

    if (!appliance.name ||
        !stations.some(s => s.id === appliance.stationId)) {
      status.textContent = "Complete the appliance details.";
      return;
    }

    const duplicate = appliances.some(a =>
      a.id !== appliance.id &&
      a.stationId === appliance.stationId &&
      a.name.toLowerCase() === appliance.name.toLowerCase()
    );

    if (duplicate) {
      status.textContent = "This appliance already exists.";
      return;
    }

    const updated = appliances.filter(
      a => a.id !== editingId
    );

    updated.push(appliance);

    if (saveAppliances(updated)) {
      resetForm();
      renderAppliances();
      status.textContent = "Appliance saved.";
    }
  });

  window.addEventListener(
    "stationsUpdated",
    updateStations
  );

  window.addEventListener(
    "brigadesUpdated",
    updateStations
  );

  updateStations();
})();
