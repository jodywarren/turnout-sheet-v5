(() => {
  const eventKey = "turnoutDemoIncident";
  const responseKey = "turnoutDemoResponse";
  const content = document.getElementById("responderContent");
  const status = document.getElementById("responderStatus");

  let incident = null;
  let state = null;
  let distanceJobs = new Map();
  let distanceResults = new Map();
  let distanceNotes = new Map();

  function resetDistanceTools() {
    distanceJobs.clear();
    distanceResults.clear();
    distanceNotes.clear();
  }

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
      reconcileOic();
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
      resetDistanceTools();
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
      resetDistanceTools();
      state = saved?.draftId === next.id && Array.isArray(saved.trucks)
        ? saved
        : { draftId: next.id, brigadeId: "", address: next.address || "", trucks: [] };
      if (saved && saved.draftId !== next.id) save("");
    }
    // The one-way distance may no longer be correct if the address changes.
    if (state.address !== (next.address || "")) {
      const hadDistance = state.trucks.some(truck => truck.km !== "");
      state.address = next.address || "";
      state.trucks.forEach(truck => { truck.km = ""; delete truck.distanceSource; });
      resetDistanceTools();
      notice = hadDistance ? "Address changed. Re-enter the one-way distances." : "";
      save(notice);
    }
    ensureAttendance();
    render(notice);
  }

  function normaliseName(value) {
    return String(value || "").normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  }

  function crewOf(truck) {
    if (!Array.isArray(truck.crew)) truck.crew = [];
    return truck.crew;
  }

  function memberName(member) {
    return (String(member.firstName || "") + " " +
      String(member.lastName || "")).trim();
  }

  // Positive observations only: an unmarked flag means not recorded,
  // rather than a confirmed negative.
  function renderMemberFlags(person) {
    const flags = element("div", undefined, "code-row member-flags");
    flags.setAttribute("role", "group");
    flags.setAttribute("aria-label", person.name + " BA use and injury");
    [
      ["BA used", "baUsed", "ba-flag"],
      ["Injury reported", "injuryReported", "injury-flag"]
    ].forEach(([label, key, className]) => {
      const control = button(label, () => {
        const previous = person[key];
        const active = previous !== true;
        person[key] = active;
        if (save(person.name + ": " + label + (active ? " recorded." : " cleared."))) {
          control.setAttribute("aria-pressed", String(active));
        } else {
          if (previous === undefined) delete person[key];
          else person[key] = previous;
        }
      });
      control.className = className;
      control.setAttribute("aria-label", label + " for " + person.name);
      control.setAttribute("aria-pressed", String(person[key] === true));
      flags.append(control);
    });
    return flags;
  }

  function renderCrew(truck, members, brigadeMap, paged) {
    const area = element("div", undefined, "crew-section");
    const crew = crewOf(truck);
    area.append(element("h3", "Crew"));

    if (!crew.length) area.append(element("p", "No crew added."));

    crew.forEach(person => {
      const row = element("div", undefined, "crew-row");
      const top = element("div", undefined, "crew-name");
      const name = element("strong", person.name);
      const remove = button("Remove", () => {
        if (!confirm("Remove " + person.name + " from " + truck.name + "?")) return;
        truck.crew = crewOf(truck).filter(p => p.memberId !== person.memberId);
        const ok = save();
        render(ok ? "Crew member removed." : "Unable to save responders on this device.");
      });
      remove.setAttribute("aria-label", "Remove " + person.name + " from " + truck.name);
      top.append(name, remove);
      const roles = element("div", undefined, "code-row crew-roles");
      roles.setAttribute("role", "group");
      roles.setAttribute("aria-label", person.name + " roles");

      [["Driver", "driver"], ["Crew leader", "crewLeader"]].forEach(([label, key]) => {
        const roleButton = button(label, () => {
          const activate = !person[key];
          if (activate) crewOf(truck).forEach(p => { p[key] = false; });
          person[key] = activate;
          const ok = save();
          render(ok
            ? (activate ? person.name + " selected as " + label.toLowerCase() + "."
              : label + " cleared.")
            : "Unable to save responders on this device.");
        });
        roleButton.setAttribute("aria-pressed", String(Boolean(person[key])));
        roles.append(roleButton);
      });
      row.append(top, roles, renderMemberFlags(person));
      area.append(row);
    });

    addMemberPicker(area, { kind: "truck", truck }, members, brigadeMap, paged);
    return area;
  }

  // Additional attendance belongs to the same incident as appliance crews.
  function ensureAttendance() {
    if (!state) return;
    if (!state.otherResponders || typeof state.otherResponders !== "object") {
      state.otherResponders = {};
    }
    for (const key of ["direct", "station"]) {
      if (!Array.isArray(state.otherResponders[key])) state.otherResponders[key] = [];
    }
    if (typeof state.oicMemberId !== "string") state.oicMemberId = "";
  }

  function attendanceGroups() {
    ensureAttendance();
    return [
      ...state.trucks.map(truck => ({ kind: "truck", truck })),
      { kind: "direct" },
      { kind: "station" }
    ];
  }

  function groupId(group) {
    return group.kind === "truck" ? "truck:" + group.truck.id : group.kind;
  }

  function groupName(group) {
    if (group.kind === "truck") return group.truck.name;
    return group.kind === "direct" ? "Own vehicle" : "Station";
  }

  function peopleIn(group) {
    ensureAttendance();
    return group.kind === "truck" ? crewOf(group.truck) : state.otherResponders[group.kind];
  }

  function detachMember(group, memberId) {
    const remaining = peopleIn(group).filter(p => p.memberId !== memberId);
    if (group.kind === "truck") group.truck.crew = remaining;
    else state.otherResponders[group.kind] = remaining;
  }

  function allResponders() {
    const unique = new Map();
    attendanceGroups().forEach(group => {
      peopleIn(group).forEach(person => {
        if (person.memberId && !unique.has(person.memberId)) {
          unique.set(person.memberId, { person, group });
        }
      });
    });
    return [...unique.values()];
  }

  function reconcileOic() {
    if (!state) return;
    ensureAttendance();
    if (state.oicMemberId && !allResponders().some(({person}) =>
      person.memberId === state.oicMemberId)) state.oicMemberId = "";
  }

  function addMemberPicker(area, group, members, brigadeMap, paged) {
    const truck = group.truck;
    const searchLabel = element("label", truck ? "Add crew member" : "Add member");
    const search = element("input");
    search.id = truck ? "crew-search-" + truck.id : "attendance-search-" + group.kind;
    searchLabel.htmlFor = search.id;
    search.type = "search";
    search.autocomplete = "off";
    search.placeholder = "Start typing a name";
    const results = element("div", undefined, "crew-results");
    results.hidden = true;
    area.append(searchLabel, search, results);

    function suggested(member) {
      return member.brigadeId === truck?.brigadeId ||
        member.brigadeId === state.brigadeId ||
        paged.has(member.brigadeId);
    }

    function otherGroup(memberId) {
      return attendanceGroups().find(g => groupId(g) !== groupId(group) &&
        peopleIn(g).some(person => person.memberId === memberId));
    }

    function showMatches() {
      const query = normaliseName(search.value).split(/\s+/).filter(Boolean);
      const currentIds = new Set(peopleIn(group).map(p => p.memberId));
      results.replaceChildren();
      const matched = members.filter(member => {
        if (!member.id || !memberName(member) || currentIds.has(member.id)) return false;
        const haystack = normaliseName(memberName(member));
        return query.length ? query.every(part => haystack.includes(part)) : suggested(member);
      }).sort((a,b) =>
        Number(suggested(b)) - Number(suggested(a)) ||
        memberName(a).localeCompare(memberName(b))
      );
      if (!matched.length) {
        results.append(element("p", members.length
          ? (query.length ? "No matching members." : "Type a name to search all brigades.")
          : "No members registered in Setup."));
      }
      matched.slice(0, 12).forEach(member => {
        const owner = otherGroup(member.id);
        const choice = button("", () => {
          if (peopleIn(group).some(person => person.memberId === member.id)) return;
          const prior = otherGroup(member.id);
          let previousPerson = null;
          if (prior) {
            if (!confirm(memberName(member) + " is already listed under " + groupName(prior) +
                ". Move them to " + groupName(group) + "?")) return;
            previousPerson = peopleIn(prior).find(p => p.memberId === member.id);
            detachMember(prior, member.id);
          }
          const person = {
            memberId: member.id,
            name: memberName(member),
            brigadeId: member.brigadeId,
            baUsed: previousPerson?.baUsed === true,
            injuryReported: previousPerson?.injuryReported === true
          };
          if (truck) Object.assign(person, {driver: false, crewLeader: false});
          if (group.kind === "direct") person.arrival = "";
          peopleIn(group).push(person);
          const ok = save();
          render(ok ? memberName(member) + " added." : "Unable to save responders on this device.");
          document.getElementById(search.id)?.focus();
        });
        choice.className = "crew-suggestion";
        const detail = brigadeMap.get(member.brigadeId)?.name || "Brigade not found";
        choice.append(
          element("strong", memberName(member)),
          element("small", detail + (owner ? " • " + groupName(owner) : ""))
        );
        results.append(choice);
      });
      if (matched.length > 12) results.append(element("p", "Keep typing to narrow the results."));
      results.hidden = false;
    }

    search.addEventListener("focus", showMatches);
    search.addEventListener("input", showMatches);
    search.addEventListener("keydown", event => {
      if (event.key === "Escape") results.hidden = true;
    });
    area.addEventListener("focusout", event => {
      if (event.relatedTarget && !area.contains(event.relatedTarget)) results.hidden = true;
    });
  }

  function renderAdditional(kind, members, brigadeMap, paged) {
    const group = {kind};
    const people = peopleIn(group);
    const area = element("div", undefined, "attendance-panel");
    area.append(element("h3", groupName(group) + " (" + people.length + ")"));
    people.forEach(person => {
      const row = element("div", undefined, "crew-row");
      const top = element("div", undefined, "crew-name");
      const remove = button("Remove", () => {
        if (!confirm("Remove " + person.name + " from " + groupName(group) + "?")) return;
        detachMember(group, person.memberId);
        const ok = save();
        render(ok ? person.name + " removed." : "Unable to save responders on this device.");
      });
      remove.setAttribute("aria-label", "Remove " + person.name);
      top.append(element("strong", person.name), remove);
      row.append(top);
      if (kind === "direct") {
        const arrival = element("select");
        arrival.id = "arrival-" + person.memberId;
        const label = element("label", "Arrived on scene");
        label.htmlFor = arrival.id;
        [
          ["", "Unknown"],
          ["Before 1st appliance", "Before 1st appliance"],
          ["Before control / stop called", "Before control / stop called"],
          ["After control / stop called", "After control / stop called"],
          ["Did not arrive", "Did not arrive"]
        ].forEach(([value, text]) => arrival.add(new Option(text, value)));
        arrival.value = person.arrival || "";
        arrival.addEventListener("change", () => {
          person.arrival = arrival.value;
          save();
        });
        row.append(label, arrival);
      }
      row.append(renderMemberFlags(person));
      area.append(row);
    });
    addMemberPicker(area, group, members, brigadeMap, paged);
    return area;
  }

  function renderOic() {
    reconcileOic();
    const panel = element("div", undefined, "attendance-panel oic-panel");
    const label = element("label", "Officer in charge (OIC)");
    label.htmlFor = "officerInCharge";
    const select = element("select");
    select.id = "officerInCharge";
    select.add(new Option("Select officer in charge", ""));
    const responders = allResponders().sort((a,b) =>
      Number(b.person.brigadeId === state.brigadeId) -
      Number(a.person.brigadeId === state.brigadeId) ||
      a.person.name.localeCompare(b.person.name)
    );
    responders.forEach(({person, group}) => {
      select.add(new Option(person.name + " (" + groupName(group) + ")", person.memberId));
    });
    select.value = state.oicMemberId;
    select.disabled = !responders.length;
    select.addEventListener("change", () => {
      state.oicMemberId = select.value;
      save();
    });
    panel.append(label, select);
    if (!responders.length) panel.append(element("p", "Add responding members first."));
    return panel;
  }

  function distanceAttribution() {
    const line = element("p", undefined, "distance-attribution");
    const provider = element("a", "Geoapify");
    provider.href = "https://www.geoapify.com/";
    provider.target = "_blank";
    provider.rel = "noopener";
    const osm = element("a", "© OpenStreetMap contributors");
    osm.href = "https://www.openstreetmap.org/copyright";
    osm.target = "_blank";
    osm.rel = "noopener";
    line.append(element("span", "Powered by "), provider, element("span", " · "), osm);
    return line;
  }

  function stationAddress(truck) {
    return String(list("turnoutDemoStations").find(s => s.id === truck.stationId)?.address || "").trim();
  }

  function distanceStillCurrent(job) {
    return Boolean(state && incident && state.draftId === job.draftId &&
      state.trucks.includes(job.truck) && incident.address === job.address &&
      stationAddress(job.truck) === job.station && job.truck.km === job.km);
  }

  function renderDistanceTools(truck) {
    const panel = element("div", undefined, "distance-tools");
    const pending = distanceJobs.get(truck.id);
    const previous = distanceResults.get(truck.id);
    const calc = button(pending ? "Calculating..." : "Calculate km (test)", async () => {
      if (distanceJobs.has(truck.id)) return;
      const address = String(incident?.address || "").trim();
      const station = stationAddress(truck);
      if (!address || !station) {
        distanceNotes.set(truck.id, "Add the event address and station address first.");
        render();
        return;
      }
      if (!window.TurnoutDistance?.isConfigured()) {
        distanceNotes.set(truck.id, "Configure the restricted map test key in Setup, or enter km manually.");
        render();
        return;
      }
      if (!confirm("Test addresses only. This sends the station and event addresses and coordinates to Geoapify. Only continue with public or fictional locations, not confidential incident details.")) return;
      const job = { draftId:state.draftId, truck, address, station, km:truck.km };
      distanceJobs.set(truck.id, job);
      distanceResults.delete(truck.id);
      distanceNotes.delete(truck.id);
      render();
      try {
        const result = await window.TurnoutDistance.roadKm(station, address);
        if (distanceJobs.get(truck.id) === job && distanceStillCurrent(job)) {
          distanceResults.set(truck.id, {job, result});
        }
      } catch (error) {
        if (distanceJobs.get(truck.id) === job && distanceStillCurrent(job)) {
          const message = String(error?.message || "");
          const safe = /^(Map service|Check the restricted|Map request limit|Address not matched|Station address|Event address|Only a street|House number|No usable road|Set up the map|Enter the station)/.test(message);
          distanceNotes.set(truck.id, safe ? message : "Could not calculate distance. Enter km manually.");
        }
      } finally {
        if (distanceJobs.get(truck.id) === job) {
          distanceJobs.delete(truck.id);
          // Do not replace fields belonging to an unrelated incident.
          if (state?.draftId === job.draftId) render();
        }
      }
    });
    calc.disabled = Boolean(pending);
    panel.append(calc);
    if (pending) panel.append(element("p", "Checking addresses and driving route..."));
    const note = distanceNotes.get(truck.id);
    if (note) panel.append(element("p", note));
    if (previous && distanceStillCurrent(previous.job)) {
      const {job, result} = previous;
      const review = element("div", undefined, "distance-review");
      review.append(element("strong", (result.approximate ? "Approximate road estimate: " : "Road estimate: ") + result.km + " km"));
      function matchedLocation(label, address, point) {
        const row = element("div", undefined, "distance-match");
        row.append(element("p", label + ": " + address));
        if (point?.warning) row.append(element("p", point.warning, "distance-warning"));
        if (Number.isFinite(point?.lat) && Number.isFinite(point?.lon)) {
          const link = element("a", "Check " + label.toLowerCase() + " point on map");
          link.href = "https://www.openstreetmap.org/?mlat=" + encodeURIComponent(point.lat) +
            "&mlon=" + encodeURIComponent(point.lon) + "#map=18/" + point.lat + "/" + point.lon;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          row.append(link);
        }
        return row;
      }
      review.append(
        matchedLocation("Station match", result.origin, result.originPoint),
        matchedLocation("Event match", result.destination, result.destinationPoint),
        element("p", result.approximate
          ? "A street or partial match may be some distance from the actual location. Check the map points before accepting, or enter km manually."
          : "Check both matches. This is a passenger-car road estimate, not the recorded appliance route.")
      );
      review.append(button((result.approximate ? "Use approximate " : "Use ") + result.km + " km", () => {
        if (!distanceStillCurrent(job)) {
          distanceResults.delete(truck.id);
          render("Address or distance changed. Recalculate the estimate.");
          return;
        }
        if (result.approximate && !confirm("This is an approximate distance, not a verified address-to-address route. Have you checked the matched locations and confirmed this distance is suitable?")) return;
        truck.km = String(result.km);
        truck.distanceSource = result.approximate ? "geoapify_street_estimate" : "geoapify_estimate";
        distanceResults.delete(truck.id);
        distanceNotes.delete(truck.id);
        const ok = save();
        render(ok ? "Road estimate saved. You can edit the distance." : "Unable to save responders on this device.");
      }));
      review.append(button("Discard estimate", () => {
        distanceResults.delete(truck.id);
        render();
      }), distanceAttribution());
      panel.append(review);
    }
    if (["geoapify_estimate", "geoapify_street_estimate"].includes(truck.distanceSource)) {
      panel.append(element("p", truck.distanceSource === "geoapify_street_estimate"
        ? "Saved approximate map estimate (partial address match). Edit km if needed."
        : "Saved map estimate. Edit km if the actual route differs."), distanceAttribution());
    }
    return panel;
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
    const members = list("turnoutDemoMembers");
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
        distanceJobs.delete(truck.id);
        distanceResults.delete(truck.id);
        distanceNotes.delete(truck.id);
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
          delete truck.distanceSource;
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
        if (truck.km === "") delete truck.distanceSource;
        else truck.distanceSource = "manual";
        distanceJobs.delete(truck.id);
        distanceResults.delete(truck.id);
        distanceNotes.delete(truck.id);
        // Keep the input focused; stale pending/review controls must be removed immediately.
        const toolsPanel = fields.querySelector?.(".distance-tools");
        if (toolsPanel) toolsPanel.replaceWith(renderDistanceTools(truck));
        save();
      });
      km.addEventListener("blur", saveKm);
      fields.append(codeRow, distanceLabel, km, renderDistanceTools(truck),
        renderCrew(truck, members, brigadeMap, paged));
      card.append(header, fields);
      content.append(card);
    });

    content.append(
      renderAdditional("direct", members, brigadeMap, paged),
      renderAdditional("station", members, brigadeMap, paged),
      renderOic()
    );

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
      if (state.trucks.some(t => !crewOf(t).some(person => person.driver))) {
        status.textContent = "Select a driver for each responding appliance.";
        return;
      }
      if (save()) go("send");
    });
    next.id = "nextSend";
    actions.append(next);
    content.append(actions);
  }

  window.addEventListener("turnoutEventUpdated", sync);
  window.addEventListener("distanceSettingsUpdated", () => {
    resetDistanceTools();
    render();
  });
  ["brigadesUpdated", "stationsUpdated", "appliancesUpdated", "membersUpdated"].forEach(event =>
    window.addEventListener(event, () => render())
  );
  // Refresh suggestions when the Responders tab is opened.
  document.querySelector('nav button[data-page="responders"]')
    .addEventListener("click", sync);
  sync();
})();
