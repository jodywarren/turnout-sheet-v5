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

  function read(key,fallback) { return window.TurnoutCore.read(key,fallback); }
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
  function save(message = "") {
    if(!window.TurnoutDirectory.active())return false;
    try {
      reconcileOic();
      localStorage.setItem(responseKey, JSON.stringify(state));
      window.TurnoutCore.fillIssues(document.getElementById("responseMissing"),window.TurnoutCore.responseIssues(incident,state));
      window.dispatchEvent(new Event("turnoutResponseUpdated"));
      status.textContent = message;
      return true;
    } catch {
      status.textContent = "Unable to save responders on this device.";
      return false;
    }
  }
  function sync() {
    if(!window.TurnoutDirectory.active())return;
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
    if(!Array.isArray(state.noResponse))state.noResponse=[];
    if(typeof state.injuryNotes!=="string")state.injuryNotes=incident.injuryNotes||"";
    if (state.brigadeId !== window.TurnoutCore.homeId()) { state.brigadeId = window.TurnoutCore.homeId(); state.noResponse=[]; save(notice); }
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
    return window.TurnoutCore.capName((String(member.firstName || "") + " " +
      String(member.lastName || "")).trim());
  }

  // All member controls use one row. Flags are positive observations only.
  function renderMemberFlags(person,truck=null,groupKind="truck"){
    const flags=element("div",undefined,"member-tabs");flags.setAttribute("role","group");flags.setAttribute("aria-label",person.name+" roles");
    for(const [label,key]of truck?[["Driver","driver"],["CL","crewLeader"]]:groupKind==="direct"?[["CL","crewLeader"]]:[]){
      const b=button(label,()=>{const active=person[key]!==true;if(truck)window.TurnoutCore.setTruckRole(crewOf(truck),person.memberId,key,active);else person[key]=active;const ok=save();render(ok?(active?person.name+" selected as "+label+".":label+" cleared."):"Unable to save responders.");});
      b.className="role-choice";b.setAttribute("aria-label",label+" for "+person.name);b.setAttribute("aria-pressed",String(person[key]===true));flags.append(b);
    }
    for(const [label,key,cls]of [["BA","baUsed","ba-flag"],["Injured","injuryReported","injury-flag"]]){
      const b=button(label,()=>{const previous=person[key];person[key]=previous!==true;
        if(save(person.name+": "+label+(person[key]?" selected.":" cleared."))){if(key==="injuryReported"||truck&&key==="baUsed")render();else b.setAttribute("aria-pressed",String(person[key]));}
        else if(previous===undefined)delete person[key];else person[key]=previous;});
      b.className=cls;b.setAttribute("aria-label",label+" for "+person.name);b.setAttribute("aria-pressed",String(person[key]===true));flags.append(b);
    }
    flags.append(renderOicButton(person));return flags;
  }
  function renderCrew(truck,members,brigadeMap,paged) {
    const area=element("div",undefined,"crew-section"),crew=crewOf(truck);area.id="crew-"+truck.id;
    if(crew.filter(p=>p.driver===true).length!==1)area.append(element("p","Select driver","driver-needed"));
    crew.forEach(person=>{
      const row=element("div",undefined,"crew-row");
      const top=element("div",undefined,"crew-name");
      const remove=button("×",()=>{if(!confirm("Remove "+person.name+" from "+truck.name+"?"))return;truck.crew=crewOf(truck).filter(p=>p.memberId!==person.memberId);const ok=save();render(ok?"Crew member removed.":"Unable to save.");});
      remove.setAttribute("aria-label","Remove "+person.name+" from "+truck.name);
      top.append(element("strong",person.name),remove);
      row.append(top,renderMemberFlags(person,truck));area.append(row);
    });
    addMemberPicker(area,{kind:"truck",truck},members,brigadeMap,paged);
    area.append(element("p",crew.length+" of 5 members","crew-count"));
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
    if (state.oicMemberId && !allResponders().some(({person,group}) =>
      person.memberId === state.oicMemberId && group.kind!=="station")) state.oicMemberId = "";
  }

  function addMemberPicker(area,group,members,brigadeMap,paged){
    const truck=group.truck;
    if(truck&&peopleIn(group).length>=5)return;
    const picker=element("div",undefined,"member-picker inline-picker");
    const search=element("input");search.id=truck?"crew-search-"+truck.id:"attendance-search-"+group.kind;
    search.type="search";search.autocapitalize="words";search.autocomplete="off";search.placeholder=truck?"Add crew · type name":"Add member · type name";
    search.setAttribute("aria-label",truck?"Add crew to "+truck.name:"Add "+groupName(group)+" member");
    const results=element("div",undefined,"crew-results");results.hidden=true;
    picker.append(search,results);area.append(picker);
    function suggested(member){return member.brigadeId===truck?.brigadeId||member.brigadeId===state.brigadeId||paged.has(member.brigadeId);}
    function showMatches(){
      const query=normaliseName(search.value).split(/\s+/).filter(Boolean);
      const assigned=new Set(allResponders().map(({person})=>person.memberId));
      const matched=members.filter(m=>m.id&&memberName(m)&&!assigned.has(m.id)&&(query.length?query.every(part=>normaliseName(memberName(m)).includes(part)):suggested(m)))
      .sort((a,b)=>Number(suggested(b))-Number(suggested(a))||memberName(a).localeCompare(memberName(b)));
      results.replaceChildren();results.hidden=false;
      if(!matched.length)results.append(element("p",members.length?"No available matching members.":"No available members. Contact your brigade administrator."));
      for(const member of matched.slice(0,50)){
        const choice=button("",()=>{
          if(allResponders().some(({person})=>person.memberId===member.id)||truck&&peopleIn(group).length>=5){render("Member already assigned or truck full.");return;}
          const person={memberId:member.id,name:memberName(member),brigadeId:member.brigadeId};
          if(group.kind!=="station")Object.assign(person,{baUsed:false,injuryReported:false,crewLeader:false});
          if(truck)person.driver=false;
          peopleIn(group).push(person);const ok=save();render(ok?memberName(member)+" added.":"Unable to save.");
        });
        choice.className="crew-suggestion";choice.append(element("strong",memberName(member)),element("small",brigadeMap.get(member.brigadeId)?.name||member.brigadeName||""));results.append(choice);
      }
      if(matched.length>50)results.append(element("p","Keep typing to narrow the list."));
    }
    search.addEventListener("focus",showMatches);search.addEventListener("input",showMatches);
    search.addEventListener("keydown",e=>{if(e.key==="Escape"){results.hidden=true;search.blur();}if(e.key==="Enter")e.preventDefault();});
    picker.addEventListener("focusout",e=>{if(e.relatedTarget&&!picker.contains(e.relatedTarget))results.hidden=true;});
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
      if(kind==="direct")row.append(renderMemberFlags(person,null,"direct"));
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
    control.className="oic-choice";control.id="oic-"+person.memberId;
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
    return Boolean(window.TurnoutDirectory.online() && state && incident && state.draftId === job.draftId &&
      state.trucks.includes(job.truck) && incident.address === job.address &&
      stationAddress(job.truck) === job.station && job.truck.km === job.km);
  }

  function renderDistanceTools(truck) {
    const panel = element("div", undefined, "distance-tools");
    if(!window.TurnoutDirectory.online()){panel.append(element("p","Offline: enter one-way kilometres manually."));return panel;}
    const pending = distanceJobs.get(truck.id);
    const previous = distanceResults.get(truck.id);
    const calc = button(pending ? "Calculating..." : "Calculate km (test)", async () => {
      if (!window.TurnoutDirectory.online()||distanceJobs.has(truck.id)) return;
      const address = String(incident?.address || "").trim();
      const station = stationAddress(truck);
      if (!address || !station) {
        distanceNotes.set(truck.id, "Add the event address and station address first.");
        render();
        return;
      }
      if (!window.TurnoutDistance?.isConfigured()) {
        distanceNotes.set(truck.id, "Map service is not configured by the administrator. Enter km manually.");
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
    if(!window.TurnoutDirectory.active())return;
    status.textContent = message;
    if (!incident || !state) {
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
    if (!state.brigadeId) content.append(button("Check access in Setup",()=>document.getElementById("setupButton").click()));


    const fleet=window.TurnoutCore.fleetSlots(brigades,stations,appliances,state.brigadeId,state.trucks);
    function shortTruck(name){
      if(/CONN.*(?:TANKER|TKR|T)\s*1$/i.test(name))return "CONN T1";
      if(/CONN.*(?:TANKER|TKR|T)\s*2$/i.test(name))return "CONN T2";
      if(/(?:MTD|MOUNT.DUNEED).*?(?:PUMPER.TANKER|PT)/i.test(name))return "MTDU PT";
      return name;
    }
    function activate(slot,code){
      if(!state.brigadeId){status.textContent="Check device access in Setup.";return;}
      if(state.trucks.some(t=>t.applianceId===slot.applianceId||t.fleetSlot&&t.fleetSlot===slot.fleetSlot))return;
      state.noResponse=state.noResponse.filter(k=>k!==(slot.fleetSlot||slot.applianceId));
      state.trucks.push({id:crypto.randomUUID(),applianceId:slot.applianceId,fleetSlot:slot.fleetSlot||"",name:slot.name,stationId:slot.stationId||"",brigadeId:slot.brigadeId||state.brigadeId,code,km:"",crew:[],delay:"No",fourWD:"Not used",cancelled:false});
      const ok=save();render(ok?"Appliance added.":"Unable to save responders.");
    }
    function inactiveCard(slot){
      const key=slot.fleetSlot||slot.applianceId;
      const acknowledged=state.noResponse.includes(key);
      const card=element("article",undefined,"truck-card "+(acknowledged?"not-responding-truck confirmed":"inactive-truck"));card.id="fleet-"+key;
      const row=element("div",undefined,"inactive-code-row");
      row.append(element("strong",shortTruck(slot.name)+(acknowledged?" · Did not respond":"")));
      if(acknowledged){
        const b=button("🔒",()=>{state.noResponse=state.noResponse.filter(k=>k!==key);save();render();});b.setAttribute("aria-label","Change "+shortTruck(slot.name)+" response");row.append(b);
      }else{
        for(const code of ["Code 1","Code 3"]){const b=button(code,()=>activate(slot,code));b.setAttribute("aria-label",shortTruck(slot.name)+" "+code);row.append(b);}
        const no=button("Did not respond",()=>{state.noResponse.push(key);save();render();});no.className="no-response-choice";card.append(row,no);content.append(card);return;
      }
      card.append(row);content.append(card);
    }
    function renderTruck(truck,displayName=truck.name){
      const card=element("article",undefined,"truck-card active-truck");
      const header=element("div",undefined,"truck-title "+(truck.code?"confirmed":"attention"));
      const codeEditor=element("div",undefined,"truck-code-edit");codeEditor.id="code-"+truck.id;codeEditor.hidden=true;
      const title=element("strong",shortTruck(displayName)+(truck.code?" - "+truck.code:" - Select code"));
      const change=button("✎",()=>{codeEditor.hidden=!codeEditor.hidden;});change.setAttribute("aria-label","Change response code for "+displayName);
      header.append(title,change);
      for(const code of ["Code 1","Code 3"]){
        const b=button(code,()=>{truck.code=code;save();render();});b.setAttribute("aria-pressed",String(truck.code===code));codeEditor.append(b);
      }
      codeEditor.append(button("Did not respond",()=>{
        if(!confirm("Remove "+truck.name+" and its crew from this turnout?"))return;
        state.trucks=state.trucks.filter(t=>t.id!==truck.id);const key=truck.fleetSlot||truck.applianceId;if(!state.noResponse.includes(key))state.noResponse.push(key);distanceJobs.delete(truck.id);distanceResults.delete(truck.id);distanceNotes.delete(truck.id);
        save();render("Appliance removed.");
      }));
      if(!truck.code)codeEditor.hidden=false;
      const fields=element("div",undefined,"truck-fields");
      fields.append(renderCrew(truck,members,brigadeMap,paged));
      const kmWrap=element("div",undefined,"km-line "+(window.TurnoutCore.validKm(truck.km)?"confirmed":"attention"));
      const label=element("label","One-way km");label.htmlFor="km-"+truck.id;
      const km=element("input");km.id=label.htmlFor;km.type="number";km.min="0";km.step="any";km.inputMode="decimal";km.placeholder="Enter km";km.value=truck.km??"";
      function updateKm(){
        const n=km.valueAsNumber;truck.km=Number.isFinite(n)&&n>=0&&km.value!==""?String(Math.round(n)):"";
        if(truck.km==="")delete truck.distanceSource;else truck.distanceSource="manual";
        distanceJobs.delete(truck.id);distanceResults.delete(truck.id);distanceNotes.delete(truck.id);
        kmWrap.classList.toggle("confirmed",window.TurnoutCore.validKm(truck.km));kmWrap.classList.toggle("attention",!window.TurnoutCore.validKm(truck.km));
        const tools=fields.querySelector?.(".distance-tools");if(tools)tools.replaceWith(renderDistanceTools(truck));save();
      }
      km.addEventListener("input",updateKm);km.addEventListener("change",()=>{km.value=truck.km;});
      kmWrap.append(label,km);fields.append(kmWrap,renderDistanceTools(truck));
      const details=element("details",undefined,"response-details compact-details");details.open=openResponseDetails.has(truck.id);
      details.addEventListener("toggle",()=>{if(details.open)openResponseDetails.add(truck.id);else openResponseDetails.delete(truck.id);});
      const detailTitle=element("summary",truck.cancelled?"Appliance details · Cancelled en route":"Appliance details");details.append(detailTitle);
      const cancelled=button(truck.cancelled?"Cancelled en route ✓":"Cancelled en route",()=>{truck.cancelled=!truck.cancelled;save();render();});
      cancelled.className="wide-choice";cancelled.setAttribute("aria-pressed",String(Boolean(truck.cancelled)));details.append(cancelled);
      function choiceRow(labelText,key,values,defaultValue){
        const row=element("div",undefined,"response-choice");row.append(element("strong",labelText));
        const choices=element("div",undefined,"code-row");
        for(const v of values){const b=button(v,()=>{truck[key]=v;if(key==="delay"&&v!=="Yes")truck.delayNotes="";save();render();});b.setAttribute("aria-pressed",String((truck[key]||defaultValue)===v));choices.append(b);}
        row.append(choices);details.append(row);
      }
      choiceRow("Delays","delay",["No","Yes"],"No");
      if(truck.delay==="Yes"){
        const input=element("input");input.id="delay-"+truck.id;input.placeholder="Reason for delay";input.value=truck.delayNotes||"";input.setAttribute("aria-label","Reason for delay");input.addEventListener("input",()=>{truck.delayNotes=input.value;save();});details.append(input);
      }
      choiceRow("4WD","fourWD",["Not used","Used"],"Not used");
      const ba=crewOf(truck).filter(p=>p.baUsed===true).length;
      const baRow=element("div",undefined,"ba-sets");const baLabel=element("label","BA sets used");baLabel.htmlFor="ba-"+truck.id;
      const count=element("input");count.type="number";count.id=baLabel.htmlFor;count.min="0";count.step="1";count.inputMode="numeric";count.value=truck.baSets??String(ba);
      count.addEventListener("input",()=>{const n=count.valueAsNumber;if(Number.isInteger(n)&&n>=0)truck.baSets=n;else delete truck.baSets;save();});
      baRow.append(baLabel,count,button("Use crew count",()=>{delete truck.baSets;save();render();}));details.append(baRow,element("p",ba+" BA users selected in crew.","crew-count"));
      fields.append(details);card.append(header,codeEditor,fields);content.append(card);
    }
    if(!fleet.front.length&&!state.trucks.length)content.append(element("p","No home appliances registered. Contact your brigade administrator."));
    const printed=new Set();
    for(const slot of fleet.front){if(slot.truck){renderTruck(slot.truck,slot.name);printed.add(slot.truck.id);}else inactiveCard(slot);}
    // Keep existing active legacy appliances to avoid deleting recorded crew.
    state.trucks.filter(t=>!printed.has(t.id)).forEach(t=>renderTruck(t));
    content.append(renderAdditional("direct",members,brigadeMap,paged),renderAdditional("station",members,brigadeMap,paged));

    if(window.TurnoutCore.injured(state)){
      const panel=element("div",undefined,"injury-notes "+(state.injuryNotes.trim()?"confirmed":"attention"));
      const label=element("label","Injury notes · required");label.htmlFor="responseInjuryNotes";
      const field=element("textarea");field.id=label.htmlFor;field.value=state.injuryNotes;field.placeholder="Who was injured, what happened, action taken";
      field.addEventListener("input",()=>{state.injuryNotes=field.value;panel.classList.toggle("confirmed",!!field.value.trim());panel.classList.toggle("attention",!field.value.trim());save();});
      panel.append(label,field);content.append(panel);
    }
    const missing=element("div",undefined,"missing-report");missing.id="responseMissing";content.append(missing);
    window.TurnoutCore.fillIssues(missing,window.TurnoutCore.responseIssues(incident,state));
    const actions = element("div", undefined, "action-row");
    const next=button("Next: Send",()=>{if(save())go("send");});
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
  window.addEventListener("turnoutAccessModeChanged",()=>{resetDistanceTools();render();});
  window.addEventListener("turnoutDirectoryLocked",()=>{resetDistanceTools();incident=null;state=null;content.replaceChildren();});
  sync();
})();
