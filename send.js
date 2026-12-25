// Local preview only. No report or contact details are transmitted.
(() => {
  "use strict";
  const content = document.getElementById("sendContent");
  const status = document.getElementById("sendStatus");

  function read(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
  }
  function array(value) { return Array.isArray(value) ? value : []; }
  function text(value) { return typeof value === "string" ? value.trim() : ""; }
  function shown(value) { return text(value) || "Not recorded"; }
  function dateLabel(value) {
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(value));
    return parts ? parts[3] + "/" + parts[2] + "/" + parts[1] : "Not recorded";
  }
  function timeLabel(value) {
    return /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(text(value)) ? value : "Not recorded";
  }
  function memberLabel(person, truck = false) {
    const flags = [];
    if (truck && person.driver === true) flags.push("Driver");
    if (truck && person.crewLeader === true) flags.push("Crew leader");
    if (person.baUsed === true) flags.push("BA used");
    if (person.injuryReported === true) flags.push("Injury reported");
    return shown(person.name) + (flags.length ? " (" + flags.join(", ") + ")" : "");
  }
  function kmLabel(truck) {
    const raw = String(truck.km ?? "").trim();
    if (!raw || !Number.isFinite(Number(raw)) || Number(raw) < 0) return "Distance not recorded";
    const qualifier = truck.distanceSource === "geoapify_street_estimate"
      ? " (approximate map estimate)" : truck.distanceSource === "geoapify_estimate"
      ? " (map estimate)" : "";
    return Math.round(Number(raw)) + " km" + qualifier;
  }
  function validCode(value) { return ["Code 1","Code 3"].includes(value); }
  function validRole(value) { return ["Primary","Support"].includes(value); }
  function validStatus(value) { return ["Unknown","Notified","Notified and attended"].includes(value); }

  function buildReport(incident, response, brigades) {
    if (!incident?.id || !(text(incident.number) || text(incident.address))) {
      return {report:"",warnings:[]};
    }
    // Never attach people from a previous incident.
    const current = response?.draftId === incident.id ? response : {};
    const trucks = array(current.trucks);
    const direct = array(current.otherResponders?.direct);
    const station = array(current.otherResponders?.station);
    const people = [...trucks.flatMap(t => array(t.crew)), ...direct, ...station];
    const brigadeMap = new Map(array(brigades).map(b => [b.id || b.code, b.name]));
    const own = text(brigadeMap.get(current.brigadeId));
    const officer = people.find(p => p.memberId && p.memberId === current.oicMemberId);
    const warnings = [];
    if (!text(incident.number)) warnings.push("Event number not recorded.");
    if (!text(incident.address)) warnings.push("Incident address not recorded.");
    if (dateLabel(incident.date) === "Not recorded") warnings.push("Incident date not recorded.");
    if (timeLabel(incident.time) === "Not recorded") warnings.push("Pager time not recorded.");
    if (!text(incident.callType)) warnings.push("Call type not recorded.");
    if (!validRole(incident.role)) warnings.push("Select Primary or Support.");
    if (!own) warnings.push("Select your brigade.");
    if (!officer) warnings.push("Officer in charge not recorded.");
    if (!people.length) warnings.push("No responding members recorded.");
    if (!trucks.length) warnings.push("No appliances recorded. Check if this is correct.");
    const ids = people.map(p => p.memberId).filter(Boolean);
    if (new Set(ids).size !== ids.length) warnings.push("A member is listed more than once.");
    trucks.forEach(t => {
      const name = shown(t.name);
      if (!validCode(t.code)) warnings.push(name + ": response code not recorded.");
      if (kmLabel(t) === "Distance not recorded") warnings.push(name + ": distance not recorded.");
      if (array(t.crew).filter(p => p.driver === true).length !== 1) warnings.push(name + ": check driver selection.");
    });

    const lines = [
      "TURNOUT SHEET",
      "Event: " + shown(incident.number),
      "Date: " + dateLabel(incident.date),
      "Time paged: " + timeLabel(incident.time),
      "Address: " + shown(incident.address),
      "Call type: " + shown(incident.callType),
      "Brigade: " + (own || "Not recorded"),
      "Response: " + (validRole(incident.role) ? incident.role : "Not recorded"),
      "OIC: " + (officer ? shown(officer.name) : "Not recorded")
    ];
    const controller = incident.controller || {};
    if (text(controller.agency)) {
      const agency = controller.agency === "Other" ? text(controller.agencyName) || "Other" : text(controller.agency);
      const details = [agency];
      if (controller.agency !== "Unknown") {
        if (text(controller.name)) details.push(text(controller.name));
        if (controller.agency === "Police") {
          if (text(controller.number)) details.push("No. " + text(controller.number));
          if (text(controller.station)) details.push(text(controller.station));
        }
      }
      lines.push("Incident controller: " + details.join(" | "));
    } else lines.push("Incident controller: Not recorded");
    const paged = [...new Set(array(incident.pager?.brigadeIds).map(id => text(brigadeMap.get(id))).filter(Boolean))];
    if (paged.length) lines.push("Paged brigades: " + paged.join(", "));

    lines.push("", "APPLIANCES (" + trucks.length + ")");
    if (!trucks.length) lines.push("No appliances recorded.");
    trucks.forEach(t => {
      lines.push(shown(t.name) + " | " + (validCode(t.code) ? t.code : "Code not recorded") + " | " + kmLabel(t));
      const crew = array(t.crew);
      crew.forEach(p => lines.push("  " + memberLabel(p, true)));
      if (!crew.length) lines.push("  No crew recorded.");
    });
    lines.push("", "OWN VEHICLE (" + direct.length + ")");
    direct.forEach(p => lines.push("  " + memberLabel(p) + " | Arrival: " + shown(p.arrival)));
    if (!direct.length) lines.push("No members recorded.");
    lines.push("", "STATION (" + station.length + ")");
    station.forEach(p => lines.push("  " + memberLabel(p)));
    if (!station.length) lines.push("No members recorded.");
    lines.push("", "Members recorded: " + new Set(ids).size);

    lines.push("", "OTHER AGENCIES");
    const agencies = incident.agencies || {};
    let agencyCount = 0;
    for (const [key,label] of [["police","Police"],["ambulance","Ambulance Victoria"],["frv","FRV"],["ses","SES"],["other",text(agencies.other?.name)]]) {
      const agency = agencies[key];
      if (!label || !agency || (!validStatus(agency.status) && key !== "other")) continue;
      agencyCount++;
      lines.push(label + ": " + (validStatus(agency.status) ? agency.status : "Not recorded"));
      if (key === "police" && agency.status === "Notified and attended") {
        const info = [text(agency.name), text(agency.number) ? "No. " + text(agency.number) : "", text(agency.station)].filter(Boolean);
        if (info.length) lines.push("  " + info.join(" | "));
      }
    }
    if (!agencyCount) lines.push("Not recorded.");
    if (text(incident.notes)) lines.push("", "NOTES", text(incident.notes));
    return {report:lines.join("\n"),warnings};
  }

  function currentReport() {
    return buildReport(read("turnoutDemoIncident", null), read("turnoutDemoResponse", null), read("turnoutDemoBrigades", []));
  }
  function element(tag, value, cls) {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    if (cls) node.className = cls;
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
  async function copyReport(report, preview) {
    try {
      if (!navigator.clipboard?.writeText) throw Error("Clipboard unavailable");
      await navigator.clipboard.writeText(report);
      status.textContent = "Report copied.";
    } catch {
      try {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(preview);
        selection.removeAllRanges();
        selection.addRange(range);
        status.textContent = "Report selected. Copy it using your device's copy command.";
      } catch {
        status.textContent = "Unable to copy automatically. Select the report and copy it manually.";
      }
    }
  }
  function render() {
    content.replaceChildren();
    status.textContent = "";
    const {report,warnings} = currentReport();
    if (!report) {
      content.append(element("p","Start an event first."), button("Back to Event", () => go("event")));
      return;
    }
    // Missing data is highlighted, never filled with a guess.
    if (warnings.length) {
      const details = element("details", undefined, "report-checks");
      const summary = element("summary", "Review " + warnings.length + (warnings.length === 1 ? " item" : " items"));
      const list = element("ul");
      warnings.forEach(w => list.append(element("li",w)));
      details.append(summary,list);
      content.append(details);
    }
    const preview = element("pre", report, "report-preview");
    preview.id = "reportPreview";
    preview.tabIndex = 0;
    preview.setAttribute("aria-label","Turnout report");
    const actions = element("div",undefined,"send-actions");
    actions.append(button("Copy report", () => copyReport(report, preview)));
    content.append(preview,actions,button("Back to Responders", () => go("responders")));
  }
  window.TurnoutReport = Object.freeze({buildReport,currentReport});
  document.querySelector('nav button[data-page="send"]').addEventListener("click",render);
  window.addEventListener("turnoutEventUpdated",render);
  window.addEventListener("brigadesUpdated",render);
  render();
})();
