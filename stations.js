
(() => {
  const storageKey = "turnoutDemoStations";

  const form = document.getElementById("stationForm");
  const name = document.getElementById("stationName");
  const brigadeSelect = document.getElementById("stationBrigade");
  const address = document.getElementById("stationAddress");
  const pager = document.getElementById("stationPager");
  const status = document.getElementById("stationStatus");
  const list = document.getElementById("stationList");
  const saveButton = form.querySelector('button[type="submit"]');

  function readList(key) {
    try {
      const data = JSON.parse(localStorage.getItem(key));
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  let stations = readList(storageKey);
  let brigades = [];
  let editingId = null;

  function saveStations(updated) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated));
      stations = updated;

      window.dispatchEvent(new Event("stationsUpdated"));

      return true;
    } catch {
      status.textContent = "Unable to save to this device.";
      return false;
    }
  }

  function updateBrigades() {
    brigades = readList("turnoutDemoBrigades");

    const selected = brigadeSelect.value;

    brigadeSelect.replaceChildren(
      new Option("Select brigade", "")
    );

    const sorted = [...brigades].sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    sorted.forEach(brigade => {
      brigadeSelect.add(
        new Option(brigade.name, brigade.id || brigade.code)
      );
    });

    brigadeSelect.value = selected;

    if (brigadeSelect.selectedIndex < 0) {
      brigadeSelect.value = "";
    }

    saveButton.disabled = brigades.length === 0;

    renderStations();
  }

  function resetForm() {
    form.reset();
    editingId = null;
    saveButton.textContent = "Save station";
  }

  function renderStations() {
    list.replaceChildren();

    if (!stations.length) {
      list.textContent = "No stations registered.";
      return;
    }

    const sorted = [...stations].sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    sorted.forEach(station => {

      const brigade = brigades.find(
        b => (b.id || b.code) === station.brigadeId
      );

      const row = document.createElement("div");

      const title = document.createElement("strong");
      title.textContent = station.name;

      const details = document.createElement("p");
      details.textContent = brigade?.name || "Brigade not found";

      const location = document.createElement("p");
      location.textContent = station.address;

      row.append(title, details, location);

      if (station.pager) {
        const abbreviation = document.createElement("p");
        abbreviation.textContent = "Pager: " + station.pager;
        row.appendChild(abbreviation);
      }

      const edit = document.createElement("button");
      edit.type = "button";
      edit.textContent = "Edit";

      edit.onclick = () => {
        editingId = station.id;
        name.value = station.name;
        brigadeSelect.value = station.brigadeId;
        address.value = station.address;
        pager.value = station.pager;

        saveButton.textContent = "Update station";
        status.textContent = "Editing " + station.name;

        name.focus();
      };

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";

      remove.onclick = () => {
        const appliances = readList("turnoutDemoAppliances");

        if (appliances.some(a => a.stationId === station.id)) {
          status.textContent =
            "Remove or transfer the station's appliances first.";
          return;
        }

        if (!confirm("Remove " + station.name + "?")) return;

        const updated = stations.filter(
          s => s.id !== station.id
        );

        if (saveStations(updated)) {
          resetForm();
          renderStations();
          status.textContent = "Station removed.";
        }
      };

      row.append(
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

    const station = {
      id: editingId || crypto.randomUUID(),
      name: name.value.trim(),
      brigadeId: brigadeSelect.value,
      address: address.value.trim(),
      pager: pager.value.trim().toUpperCase()
    };

    if (
      !station.name ||
      !station.address ||
      !brigades.some(b =>
        (b.id || b.code) === station.brigadeId
      )
    ) {
      status.textContent = "Complete the station details.";
      return;
    }

    const duplicate = stations.some(s =>
      s.id !== station.id &&
      s.brigadeId === station.brigadeId &&
      s.name.toLowerCase() === station.name.toLowerCase()
    );

    if (duplicate) {
      status.textContent = "This station already exists.";
      return;
    }

    const updated = stations.filter(
      s => s.id !== station.id
    );

    updated.push(station);

    if (saveStations(updated)) {
      resetForm();
      renderStations();
      status.textContent = "Station saved.";
    }
  });

  window.addEventListener(
    "brigadesUpdated",
    updateBrigades
  );

  updateBrigades();
})();
