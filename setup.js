
(() => {
  const storageKey = "turnoutDemoBrigades";

  const form = document.getElementById("setupForm");
  const name = document.getElementById("brigadeName");
  const code = document.getElementById("brigadeCode");
  const status = document.getElementById("setupStatus");
  const saveButton = form.querySelector('button[type="submit"]');

  const oldRecipient = document.getElementById("reportRecipient");
  const recipient = document.createElement("select");

  recipient.id = "reportRecipient";
  oldRecipient.replaceWith(recipient);

  function readList(key) {
    try {
      const data = JSON.parse(localStorage.getItem(key));
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  let brigades = readList(storageKey);
  let editingCode = null;

  const list = document.createElement("div");
  status.after(list);

  function getMembers() {
    return readList("turnoutDemoMembers");
  }

  function saveBrigades(updated) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated));
      brigades = updated;

      window.dispatchEvent(new Event("brigadesUpdated"));

      return true;
    } catch {
      status.textContent = "Unable to save to this device.";
      return false;
    }
  }

  function updateRecipientOptions() {
    const brigade = brigades.find(
      b => b.code === editingCode
    );

    recipient.replaceChildren();

    if (!brigade) {
      recipient.add(new Option("Save brigade first", ""));
      recipient.disabled = true;
      return;
    }

    const members = getMembers()
      .filter(m =>
        m.brigadeId === (brigade.id || brigade.code) &&
        m.phone && m.phone.trim()
      )
      .sort((a, b) =>
        a.lastName.localeCompare(b.lastName)
      );

    recipient.add(new Option(
      members.length
        ? "Select report recipient"
        : "Add members with mobile numbers first",
      ""
    ));

    members.forEach(member => {
      recipient.add(new Option(
        `${member.firstName} ${member.lastName}`,
        member.id
      ));
    });

    recipient.disabled = members.length === 0;
    recipient.value = brigade.recipientId || "";

    if (recipient.selectedIndex < 0) {
      recipient.value = "";
    }
  }

  function resetForm() {
    form.reset();
    editingCode = null;
    saveButton.textContent = "Save brigade";
    updateRecipientOptions();
  }

  function renderBrigades() {
    list.replaceChildren();

    const heading = document.createElement("h3");
    heading.textContent = "Registered brigades";
    list.appendChild(heading);

    if (!brigades.length) {
      list.append("No brigades registered.");
      return;
    }

    const sorted = [...brigades].sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    sorted.forEach(brigade => {
      const row = document.createElement("div");

      const title = document.createElement("strong");
      title.textContent = `${brigade.name} (${brigade.code})`;

      const member = getMembers().find(m =>
        m.id === brigade.recipientId &&
        m.brigadeId === (brigade.id || brigade.code) &&
        m.phone && m.phone.trim()
      );

      const details = document.createElement("p");

      details.textContent = member
        ? `Report recipient: ${member.firstName} ${member.lastName}`
        : "Report recipient: Not nominated";

      const edit = document.createElement("button");
      edit.type = "button";
      edit.textContent = "Edit";

      edit.onclick = () => {
        name.value = brigade.name;
        code.value = brigade.code;
        editingCode = brigade.code;

        updateRecipientOptions();

        saveButton.textContent = "Update brigade";
        status.textContent = "Editing " + brigade.name;

        name.focus();
      };

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";

      remove.onclick = () => {
        try {
          const linkedMembers = JSON.parse(
            localStorage.getItem("turnoutDemoMembers") || "[]"
          );

          const linkedStations = JSON.parse(
            localStorage.getItem("turnoutDemoStations") || "[]"
          );

          if (!Array.isArray(linkedMembers) ||
              !Array.isArray(linkedStations)) {
            throw new Error("Invalid database");
          }

          const brigadeId = brigade.id || brigade.code;

          if (linkedMembers.some(
            m => m.brigadeId === brigadeId
          )) {
            status.textContent =
              "Remove or transfer the brigade's members first.";
            return;
          }

          if (linkedStations.some(
            s => s.brigadeId === brigadeId
          )) {
            status.textContent =
              "Remove or transfer the brigade's stations first.";
            return;
          }

        } catch {
          status.textContent =
            "Unable to check associated records.";
          return;
        }

        if (!confirm("Remove " + brigade.name + "?")) return;

        const updated = brigades.filter(
          b => b.code !== brigade.code
        );

        if (saveBrigades(updated)) {
          resetForm();
          renderBrigades();
          status.textContent = "Brigade removed.";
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

    const existing = brigades.find(
      b => b.code === editingCode
    );

    const brigade = {
      ...existing,
      id: existing?.id || editingCode || crypto.randomUUID(),
      name: name.value.trim(),
      code: code.value.trim().toUpperCase(),
      recipientId: recipient.value
    };

    if (!brigade.name || !brigade.code) {
      status.textContent = "Please complete both fields.";
      return;
    }

    if (brigades.some(b =>
      b.code === brigade.code && b.code !== editingCode
    )) {
      status.textContent = "This abbreviation already exists.";
      return;
    }

    if (brigade.recipientId && !getMembers().some(m =>
      m.id === brigade.recipientId &&
      m.brigadeId === brigade.id &&
      m.phone && m.phone.trim()
    )) {
      status.textContent = "Please select a valid recipient.";
      return;
    }

    const updated = brigades.filter(
      b => b.code !== editingCode
    );

    updated.push(brigade);

    if (saveBrigades(updated)) {
      resetForm();
      renderBrigades();
      status.textContent = "Brigade saved.";
    }
  });

  window.addEventListener("membersUpdated", () => {
    updateRecipientOptions();
    renderBrigades();
  });

  updateRecipientOptions();
  renderBrigades();
})();
