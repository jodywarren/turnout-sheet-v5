
(() => {
  const storageKey = "turnoutDemoMembers";

  const form = document.getElementById("memberForm");
  const firstName = document.getElementById("memberFirstName");
  const lastName = document.getElementById("memberLastName");
  const brigadeSelect = document.getElementById("memberBrigade");
  const phone = document.getElementById("memberPhone");
  const status = document.getElementById("memberStatus");
  const list = document.getElementById("memberList");
  const saveButton = form.querySelector('button[type="submit"]');

  function readList(key) {
    try {
      const data = JSON.parse(localStorage.getItem(key));
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  let members = readList(storageKey);
  let brigades = [];
  let editingId = null;

  function nominatedBrigade(memberId) {
    return readList("turnoutDemoBrigades").find(
      b => b.recipientId === memberId
    );
  }

  function saveMembers(updated) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated));
      members = updated;

      window.dispatchEvent(new Event("membersUpdated"));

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

    sorted.forEach(b => {
      brigadeSelect.add(new Option(b.name, b.id || b.code));
    });

    brigadeSelect.value = selected;

    if (brigadeSelect.selectedIndex < 0) {
      brigadeSelect.value = "";
    }

    saveButton.disabled = brigades.length === 0;

    renderMembers();
  }

  function resetForm() {
    form.reset();
    editingId = null;
    saveButton.textContent = "Save member";
  }

  function renderMembers() {
    list.replaceChildren();

    if (!members.length) {
      list.textContent = "No members registered.";
      return;
    }

    const sorted = [...members].sort((a, b) =>
      a.lastName.localeCompare(b.lastName) ||
      a.firstName.localeCompare(b.firstName)
    );

    sorted.forEach(member => {
      const brigade = brigades.find(
        b => (b.id || b.code) === member.brigadeId
      );

      const nomination = nominatedBrigade(member.id);

      const row = document.createElement("div");

      const title = document.createElement("strong");
      title.textContent =
        `${member.firstName} ${member.lastName}`;

      const details = document.createElement("p");
      details.textContent =
        `${brigade?.name || "Brigade not found"} | ` +
        `${member.phone || "No mobile number"}`;

      row.append(title, details);

      if (nomination) {
        const badge = document.createElement("p");
        badge.textContent = "Nominated report recipient";
        badge.style.color = "seagreen";
        row.appendChild(badge);
      }

      const edit = document.createElement("button");
      edit.type = "button";
      edit.textContent = "Edit";

      edit.onclick = () => {
        editingId = member.id;
        firstName.value = member.firstName;
        lastName.value = member.lastName;
        brigadeSelect.value = member.brigadeId;
        phone.value = member.phone;
        saveButton.textContent = "Update member";
        status.textContent = "Editing " + member.firstName;
        firstName.focus();
      };

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";

      remove.onclick = () => {
        const nomination = nominatedBrigade(member.id);

        if (nomination) {
          status.textContent =
            "Nominate a replacement recipient for " +
            nomination.name + " first.";
          return;
        }

        if (!confirm("Remove this member?")) return;

        const updated = members.filter(
          m => m.id !== member.id
        );

        if (saveMembers(updated)) {
          resetForm();
          renderMembers();
          status.textContent = "Member removed.";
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

    const member = {
      id: editingId || crypto.randomUUID(),
      firstName: firstName.value.trim(),
      lastName: lastName.value.trim(),
      brigadeId: brigadeSelect.value,
      phone: phone.value.trim()
    };

    if (!member.firstName || !member.lastName ||
        !brigades.some(b =>
          (b.id || b.code) === member.brigadeId
        )) {
      status.textContent = "Complete the name and brigade.";
      return;
    }

    const nomination = nominatedBrigade(member.id);

    if (nomination) {
      if (member.brigadeId !==
          (nomination.id || nomination.code)) {
        status.textContent =
          "Nominate a replacement before transferring this member.";
        return;
      }

      if (!member.phone) {
        status.textContent =
          "The report recipient must have a mobile number.";
        return;
      }
    }

    const updated = members.filter(
      m => m.id !== member.id
    );

    updated.push(member);

    if (saveMembers(updated)) {
      resetForm();
      renderMembers();
      status.textContent = "Member saved.";
    }
  });

  window.addEventListener(
    "brigadesUpdated",
    updateBrigades
  );

  updateBrigades();
})();
