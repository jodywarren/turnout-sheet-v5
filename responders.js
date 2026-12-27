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
  const openResponseDetails=new Set();
  const openAttendance=new Set();

  function resetDistanceTools() {
    distanceJobs.clear();
    distanceResults.clear();
    distanceNotes.clear();
    openResponseDetails.clear();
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
      window.dispatchEvent(new Event("turnoutResponseUpdated"));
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
      openAttendance.clear();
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
    if (state.brigadeId !== window.TurnoutCore.homeId()) { state.brigadeId = window.TurnoutCore.homeId(); save(notice); }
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

  // All member controls use one row. Flags are positive observations only.
  function renderMemberFlags(person,truck=null) {
    const flags=element("div",undefined,"member-tabs");
    flags.setAttribute("role","group");
    flags.setAttribute("aria-label",person.name+" roles and flags");
    for(const [label,key,cls] of [["BA","baUsed","ba-flag"],["Injured","injuryReported","injury-flag"]]){
      const b=button(label,()=>{
        const previous=person[key];
        person[key]=previous!==true;
        if(save(person.name+": "+label+(person[key]?" selected.":" cleared.")))b.setAttribute("aria-pressed",String(person[key]));
        else if(previous===undefined)delete person[key];else person[key]=previous;
      });
      b.className=cls;
      b.setAttribute("aria-label",label+" for "+person.name);
      b.setAttribute("aria-pressed",String(person[key]===true));
      flags.append(b);
    }
    flags.append(renderOicButton(person));
    if(truck)for(const [label,key] of [["Driver","driver"],["CL","crewLeader"]]){
      const b=button(label,()=>{
        const active=person[key]!==true;
        window.TurnoutCore.setTruckRole(crewOf(truck),person.memberId,key,active);
        const ok=save();
        render(ok?(active?person.name+" selected as "+label+".":label+" cleared."):"Unable to save responders.");
      });
      b.className="role-choice";
      b.setAttribute("aria-label",label+" for "+person.name);
      b.setAttribute("aria-pressed",String(person[key]===true));
      flags.append(b);
    }
    return flags;
  }
  function renderCrew(truck,members,brigadeMap,paged) {
    const area=element("div",undefined,"crew-section");
    const crew=crewOf(truck);
    const slots=element("div",undefined,"crew-slots");
    let requestRole=()=>{};
    for(const [key,label] of [["driver","Driver"],["crewLeader","CL"]]){
      const assigned=crew.find(p=>p[key]===true);
      const slot=button("",()=>requestRole(key));
      slot.className="role-slot"+(assigned?" assigned":"");
      slot.setAttribute("aria-label",(assigned?"Change ":"Select ")+label+" for "+truck.name);
      slot.append(element("span",label),element("strong",assigned?.name||"Select"));
      slots.append(slot);
    }
    area.append(slots,element("h3","Crew ("+crew.length+")"));
    if(!crew.length)area.append(element("p","No members added.", "empty-crew"));
    crew.slice().sort((a,b)=>Number(Boolean(b.driver))-Number(Boolean(a.driver))||Number(Boolean(b.crewLeader))-Number(Boolean(a.crewLeader))||a.name.localeCompare(b.name)).forEach(person=>{
      const row=element("div",undefined,"crew-row");
      const top=element("div",undefined,"crew-name");
      const remove=button("Remove",()=>{
        if(!confirm("Remove "+person.name+" from "+truck.name+"?"))return;
        truck.crew=crewOf(truck).filter(p=>p.memberId!==person.memberId);
        const ok=save();render(ok?"Crew member removed.":"Unable to save responders.");
      });
      remove.setAttribute("aria-label","Remove "+person.name+" from "+truck.name);
      top.append(element("strong",person.name),remove);
      row.append(top,renderMemberFlags(person,truck));
      area.append(row);
    });
    requestRole=addMemberPicker(area,{kind:"truck",truck},members,brigadeMap,paged);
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
    return group.kind === "direct" ? "Direct" : "Station";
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
    let roleMode="";
    const picker=element("div",undefined,"member-picker");
    picker.hidden=true;
    const searchLabel=element("label","Search members");
    const search=element("input");
    search.id=truck?"crew-search-"+truck.id:"attendance-search-"+group.kind;
    searchLabel.htmlFor=search.id;
    search.type="search";search.autocomplete="off";search.placeholder="Search by name";
    const results=element("div",undefined,"crew-results");
    const close=button("Close member list",()=>{picker.hidden=true;roleMode="";search.value="";});
    picker.append(searchLabel,search,results,close);
    const add=button(truck?"Add crew":"Add member",()=>openPicker(""));
    add.className="add-crew";
    area.append(add,picker);
    function openPicker(role="") {
      roleMode=role;
      searchLabel.textContent=role==="driver"?"Select driver":role==="crewLeader"?"Select CL":"Search members";
      picker.hidden=false;search.value="";showMatches();
      // The roster is immediately tappable; the keyboard only opens if search is tapped.
      picker.scrollIntoView?.({block:"nearest"});
    }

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
        if (!member.id || !memberName(member) || (!roleMode && currentIds.has(member.id))) return false;
        const haystack = normaliseName(memberName(member));
        return query.length ? query.every(part => haystack.includes(part)) : suggested(member)||currentIds.has(member.id);
      }).sort((a,b) =>
        Number(currentIds.has(b.id))-Number(currentIds.has(a.id)) ||
        Number(suggested(b)) - Number(suggested(a)) ||
        memberName(a).localeCompare(memberName(b))
      );
      if (!matched.length) {
        results.append(element("p", members.length
          ? (query.length ? "No matching members." : "Type a name to search all brigades.")
          : "No members registered in Setup."));
      }
      const limit=query.length?50:100;
      matched.slice(0, limit).forEach(member => {
        const owner = otherGroup(member.id);
        const choice = button("", () => {
          const existing=peopleIn(group).find(person=>person.memberId===member.id);
          if(existing){
            if(truck&&roleMode){
              window.TurnoutCore.setTruckRole(crewOf(truck),member.id,roleMode,true);
              const ok=save();render(ok?memberName(member)+" selected.":"Unable to save.");
            }
            return;
          }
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
          if(truck&&roleMode)window.TurnoutCore.setTruckRole(crewOf(truck),member.id,roleMode,true);
          const ok = save();
          render(ok ? memberName(member) + " added." : "Unable to save responders on this device.");

        });
        choice.className = "crew-suggestion";
        const detail = brigadeMap.get(member.brigadeId)?.name || "Brigade not found";
        choice.append(
          element("strong", memberName(member)),
          element("small", detail + (owner ? " • " + groupName(owner) : ""))
        );
        results.append(choice);
      });
      if (matched.length > limit) results.append(element("p", "Keep typing to narrow the results."));
      results.hidden = false;
    }

    search.addEventListener("focus", showMatches);
    search.addEventListener("input", showMatches);
    search.addEventListener("keydown", event => {
      if (event.key === "Escape") picker.hidden = true;
    });
    return openPicker;
  }

  function renderAdditional(kind, members, brigadeMap, paged) {
    const group = {kind};
    const people = peopleIn(group);
    const area=element("details",undefined,"attendance-panel");
    area.open=openAttendance.has(kind)||people.length>0;
    area.addEventListener("toggle",()=>{if(area.open)openAttendance.add(kind);else openAttendance.delete(kind);});
    area.append(element("summary",groupName(group)+" ("+people.length+")"));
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

  function renderOicButton(person) {
    const control=button("OIC",()=>{
      state.oicMemberId=state.oicMemberId===person.memberId?"":person.memberId;
      const ok=save();
      render(ok?(state.oicMemberId?person.name+" selected as OIC.":"OIC cleared."):"Unable to save OIC.");
    });
    control.className="oic-choice";
    control.setAttribute("aria-label","OIC: "+person.name);
    control.setAttribute("aria-pressed",String(state.oicMemberId===person.memberId));
    return control;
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

    content.append(element("p",brigadeMap.get(state.brigadeId)?.name||"Brigade not selected","brigade-line"));
    if (!state.brigadeId) content.append(button("Choose brigade in Setup",()=>document.getElementById("setupButton").click()));


    const fleet=window.TurnoutCore.fleetSlots(brigades,stations,appliances,state.brigadeId,state.trucks);
    function activate(slot){
      if(!state.brigadeId){status.textContent="Select your brigade in Setup.";return;}
      if(state.trucks.some(t=>t.applianceId===slot.applianceId||t.fleetSlot&&t.fleetSlot===slot.fleetSlot))return;
      state.trucks.push({id:crypto.randomUUID(),applianceId:slot.applianceId,fleetSlot:slot.fleetSlot||"",name:slot.name,stationId:slot.stationId||"",brigadeId:slot.brigadeId||state.brigadeId,code:"",km:"",crew:[]});
      const ok=save();render(ok?"Appliance added.":"Unable to save responders.");
    }
    function inactiveCard(slot){
      const card=element("article",undefined,"truck-card inactive-truck");
      const header=element("div",undefined,"truck-title");
      header.append(element("strong",slot.name),button("Responded",()=>activate(slot)));
      card.append(header,element("p","Not added to this turnout", "inactive-hint"));
      content.append(card);
    }
    function renderTruck(truck,displayName=truck.name) {
      const card = element("article", undefined, "truck-card");
      const header = element("div", undefined, "truck-title");
      const remove = button("Not responding", () => {
        if (!confirm("Remove " + truck.name + " and its crew from this incident?")) return;
        state.trucks = state.trucks.filter(t => t.id !== truck.id);
        distanceJobs.delete(truck.id);
        distanceResults.delete(truck.id);
        distanceNotes.delete(truck.id);
        const ok = save();
        render(ok ? "Appliance removed." : "Unable to save responders on this device.");
      });
      remove.setAttribute("aria-label", "Remove " + truck.name);
      header.append(element("strong", displayName), remove);
      const fields=element("div",undefined,"truck-fields");
      fields.append(renderCrew(truck,members,brigadeMap,paged));
      const responseDetails=element("details",undefined,"response-details compact-details");
      responseDetails.open=openResponseDetails.has(truck.id);
      responseDetails.addEventListener("toggle",()=>{if(responseDetails.open)openResponseDetails.add(truck.id);else openResponseDetails.delete(truck.id);});
      const summary=element("summary");
      function responseSummary(){
        summary.textContent="Response details · "+(truck.code||"Select code")+" · "+(truck.km!==""&&truck.km!=null?truck.km+" km":"km not set");
      }
      responseSummary();responseDetails.append(summary,element("label","Response code"));
      const codeRow = element("div", undefined, "code-row");
      codeRow.setAttribute("role", "group");
      codeRow.setAttribute("aria-label", truck.name + " response code");
      const buttons = ["Code 1", "Code 3"].map(code => {
        const b = button(code, () => {
          truck.code = code;
          save();responseSummary();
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
        save();responseSummary();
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
        save();responseSummary();
      });
      km.addEventListener("blur", saveKm);
      responseDetails.append(codeRow,distanceLabel,km,renderDistanceTools(truck));
      fields.append(responseDetails);
      card.append(header, fields);
      content.append(card);
    }
    if(!fleet.front.length&&!state.trucks.length)content.append(element("p","No home appliances registered. Set them up in Administration."));
    const printed=new Set();
    for(const slot of fleet.front){
      if(slot.truck){renderTruck(slot.truck,slot.name);printed.add(slot.truck.id);}else inactiveCard(slot);
    }
    state.trucks.filter(t=>!printed.has(t.id)).forEach(t=>renderTruck(t));
    if(fleet.extra.length){
      const extra=element("details",undefined,"compact-details extra-appliances");
      extra.append(element("summary","Other appliances"));
      fleet.extra.forEach(slot=>extra.append(button(slot.name,()=>activate(slot))));
      content.append(extra);
    }

    content.append(
      renderAdditional("direct", members, brigadeMap, paged),
      renderAdditional("station", members, brigadeMap, paged)
    );

    const actions = element("div", undefined, "action-row");
    const next = button("Next: Send", () => {
      if (!save()) return;
      const issues=window.TurnoutCore.sendIssues(incident,state);
      if(issues.length){for(const t of state.trucks)if(!["Code 1","Code 3"].includes(t.code))openResponseDetails.add(t.id);render(issues.join(" "));status.scrollIntoView({block:"center"});return;}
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
  window.addEventListener("turnoutPageChanged",e=>{if(e.detail==="responders")sync();});
  window.addEventListener("homeBrigadeUpdated",sync);
  sync();
})();
