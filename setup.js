
(() => {
  const storageKey = "turnoutDemoBrigades";

  const form = document.getElementById("setupForm");
  const name = document.getElementById("brigadeName");
  const code = document.getElementById("brigadeCode");
  const status = document.getElementById("setupStatus");
  const saveButton = form.querySelector('button[type="submit"]');

  let brigades = [];
  let editingCode = null;

  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(saved)) brigades = saved;
  } catch {
    brigades = [];
  }

  const list = document.createElement("div");
  status.after(list);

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

  function resetForm() {
    form.reset();
    editingCode = null;
    saveButton.textContent = "Save brigade";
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
      const row = document.createElement("p");

      const title = document.createElement("strong");
      title.textContent = `${brigade.name} (${brigade.code})`;

      const edit = document.createElement("button");
      edit.type = "button";
      edit.textContent = "Edit";

      edit.onclick = () => {
        name.value = brigade.name;
        code.value = brigade.code;
        editingCode = brigade.code;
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

          if (!Array.isArray(linkedMembers)) {
            throw new Error("Invalid member list");
          }

          if (linkedMembers.some(
            m => m.brigadeId === (brigade.id || brigade.code)
          )) {
            status.textContent =
              "Remove or transfer the brigade's members first.";
            return;
          }
        } catch {
          status.textContent =
            "Unable to check registered members.";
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

      row.append(title, " ", edit, " ", remove);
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
      code: code.value.trim().toUpperCase()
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

  renderBrigades();
})();
