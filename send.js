// Local report preview and SMS drafts. The phone owner decides whether to send.
(() => {
  "use strict";
  const content = document.getElementById("sendContent");
  const status = document.getElementById("sendStatus");
  const C=window.TurnoutCore, M=window.TurnoutMedia;
  let saving=false, pendingNotes=null;
  window.TurnoutSaveNotes=()=>pendingNotes?pendingNotes():true;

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

  function buildReport(incident,response,brigades){
    if(!incident?.id)return {report:"",warnings:[]};
    const current=response?.draftId===incident.id?response:{};
    const trucks=array(current.trucks),direct=array(current.otherResponders?.direct),station=array(current.otherResponders?.station);
    const officer=C.officer(incident,current);
    const warnings=C.sendIssues(incident,response);
    const lines=[C.controlLabel(incident.controlName)||"Turnout Sheet",C.title(incident)||"Incident",text(incident.address),C.when(incident),text(incident.number),validRole(incident.role)?incident.role:""].filter(Boolean);
    const section=(heading,items)=>{const list=items.filter(Boolean);if(list.length)lines.push("",heading,...list);};
    const details=[];
    const brigadeResponse=[];
    if(incident.role==="Primary"&&incident.weather)details.push("Weather - "+incident.weather);
    if(incident.firstOnScene)brigadeResponse.push("First on scene: "+incident.firstOnScene+(incident.firstOnScene==="CFA"&&incident.firstCfaDetail?" ("+incident.firstCfaDetail+")":""));
    const attended=array(incident.attendance).filter(a=>a.status==="attended").map(a=>a.name);
    if(attended.length)details.push("Other brigades / agencies: "+attended.join(", "));
    const agencies=incident.agencies||{};
    for(const [key,label] of [["police","Police"],["ambulance","AV"],["frv","FRV"],["ses","SES"],["other",text(agencies.other?.name)]]){
      const a=agencies[key];if(!label||!a||!validStatus(a.status))continue;
      const info=[key==="other"?text(a.contactName):text(a.name),text(a.station),text(a.number)?(key==="police"?"Badge ":"ID ")+text(a.number):"",text(a.phone)].filter(Boolean);
      if(info.length||a.status==="Notified")details.push(label+": "+(info.length?info.join(", ")+(a.status==="Notified"?" (Notified)":""):a.status));
      else if(a.status==="Notified and attended"&&!attended.some(n=>n.toUpperCase()===label.toUpperCase()||(key==="ambulance"&&/ambulance/i.test(n))))details.push(label+": Attended");
    }
    for(const [i,v] of array(incident.vehicles).entries()){
      const vehicle=[v.make==="Other"?v.otherMake:v.make,v.model==="Other"||v.make==="Other"?v.otherModel:v.model,v.rego,v.state].filter(Boolean).join(" ");
      const driver=[text(v.driver),text(v.phone)].filter(Boolean).join(" ");
      if(vehicle||driver)details.push("MVA "+(i+1)+": "+[vehicle,driver?"Driver: "+driver:""].filter(Boolean).join(" | "));
    }
    const structure=[incident.structureType,incident.structureArea,incident.structureNotes].map(text).filter(Boolean);
    if(structure.length)details.push("Structure: "+structure.join(" | "));
    const alarm=[incident.alarmType,incident.alarmZone,incident.alarmNotes].map(text).filter(Boolean);
    if(alarm.length)details.push("Alarm: "+alarm.join(" | "));
    section("Further incident details",details);
    function shortMember(p,truck=false){
      const roles=[truck&&p.driver?"Driver":"",p.crewLeader?"CL":""].filter(Boolean);
      const flags=[p.baUsed?"BA":"",p.injuryReported?"Injured":""].filter(Boolean);
      return (roles.length?roles.join(" / ")+": ":"")+shown(p.name)+(flags.length?" ("+flags.join(", ")+")":"");
    }
    const applianceLines=[];
    for(const t of trucks){
      const crew=array(t.crew),ba=crew.filter(p=>p.baUsed===true).length;
      const baSets=Number.isInteger(t.baSets)&&t.baSets>=0?t.baSets:ba;
      const info=[validCode(t.code)?t.code:"Code missing",kmLabel(t),t.cancelled?"Cancelled en route":"",t.delay==="Yes"?"Delay: "+(t.delayNotes||"Not recorded"):"No delay",t.fourWD==="Used"?"4WD used":"4WD not used","BA sets: "+baSets].filter(Boolean);
      applianceLines.push(shown(t.name)+" | "+info.join(" | "));
    }
    section("Appliances",applianceLines);
    const peopleLines=[];
    for(const t of trucks){
      if(peopleLines.length)peopleLines.push("");
      peopleLines.push(shown(t.name),...array(t.crew).slice().sort((a,b)=>Number(Boolean(b.driver))-Number(Boolean(a.driver))||Number(Boolean(b.crewLeader))-Number(Boolean(a.crewLeader))).map(p=>shortMember(p,true)));
    }
    if(direct.length)peopleLines.push("","Direct",...direct.map(p=>shortMember(p)));
    if(station.length)peopleLines.push("","Station",...station.map(p=>shown(p.name)));
    section("People",peopleLines.filter((x,i)=>x||i>0));
    const controller=incident.controller||{};
    const summary=[];
    if(officer)brigadeResponse.push("OIC: "+officer.name+(officer.phone?" "+officer.phone:""));
    if(controller.agency)brigadeResponse.push("Incident controlled by "+[controller.agency==="Other"?controller.agencyName||"Other":controller.agency,controller.name,controller.station,controller.number].filter(Boolean).join(", "));
    section("Brigade response",brigadeResponse);
    if(text(incident.injuryNotes))summary.push("Injury notes: "+text(incident.injuryNotes));
    if(text(incident.notes))summary.push("Event notes: "+text(incident.notes));
    if(incident.debrief==="Yes")summary.push("Quick debrief held");else if(incident.debrief==="No")summary.push("Quick debrief not held");
    if(incident.aar==="Yes")summary.push("AAR required");else if(incident.aar==="No")summary.push("AAR not required");
    section("Incident summary",summary);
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
  async function copyReport(report, preview, feedback = status) {
    try {
      if (!navigator.clipboard?.writeText) throw Error("Clipboard unavailable");
      await navigator.clipboard.writeText(report);
      feedback.textContent = "Report copied.";
    } catch {
      try {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(preview);
        selection.removeAllRanges();
        selection.addRange(range);
        feedback.textContent = "Report selected. Copy it using your device's copy command.";
      } catch {
        feedback.textContent = "Unable to copy automatically. Select the report and copy it manually.";
      }
    }
  }
  // Resolve SMS destinations against the local registry at the moment of use.
  function normaliseMobile(value) {
    const number = text(value).replace(/[ ()-]/g, "");
    if (/^04[0-9]{8}$/.test(number)) return "+61" + number.slice(1);
    if (/^614[0-9]{8}$/.test(number)) return "+" + number;
    if (/^\+614[0-9]{8}$/.test(number)) return number;
    return "";
  }
  function memberName(member) {
    return [text(member.firstName), text(member.lastName)].filter(Boolean).join(" ");
  }
  function resolveRecipients(incident, response, brigades, members) {
    const empty = {brigade: null, primary: null, primaryMessage: "Select your brigade in Setup.", others: []};
    if (!incident?.id || response?.draftId !== incident.id) return empty;
    const brigade = array(brigades).find(b => (b.id || b.code) === response.brigadeId);
    if (!brigade) return empty;
    const registry = new Map(array(members).filter(m => m.id).map(m => [m.id, m]));
    const nominated = registry.get(brigade.recipientId);
    const makeRecipient = member => {
      if (!member) return null;
      const name = memberName(member);
      const mobile = normaliseMobile(member.phone);
      return name && mobile ? {id:member.id, name, mobile} : null;
    };
    const primary = nominated?.brigadeId === (brigade.id || brigade.code) ? makeRecipient(nominated) : null;
    const primaryMessage = primary ? "" : "Set a report recipient with a valid mobile number in Administration.";
    const people = [
      ...array(response.trucks).flatMap(t => array(t.crew)),
      ...array(response.otherResponders?.direct),
      ...array(response.otherResponders?.station)
    ];
    const seen = new Set(primary ? [primary.mobile] : []);
    const others = [];
    // Give the OIC first position, followed by other recorded responders.
    people.sort((a,b) => Number(b.memberId === response.oicMemberId) - Number(a.memberId === response.oicMemberId));
    for (const person of people) {
      const recipient = makeRecipient(registry.get(person.memberId));
      if (!recipient || recipient.id === primary?.id || seen.has(recipient.mobile)) continue;
      seen.add(recipient.mobile);
      others.push({...recipient, isOic:person.memberId === response.oicMemberId});
    }
    return {brigade, primary, primaryMessage, others};
  }
  function currentRecipients() {
    return resolveRecipients(read("turnoutDemoIncident", null),
      read("turnoutDemoResponse", null), read("turnoutDemoBrigades", []),
      read("turnoutDemoMembers", []));
  }
  function smsUri(mobile, report) {
    const number = normaliseMobile(mobile);
    return number && report ? "sms:" + number + "?body=" + encodeURIComponent(report) : "";
  }
  function openSms(expected, primary, draftId, expectedReport) {
    // Resolve again at the moment of use so stale names, numbers and incidents cannot be used.
    const incident = read("turnoutDemoIncident", null);
    const {report,warnings} = currentReport();
    const recipients = currentRecipients();
    const recipient = primary ? recipients.primary : recipients.others.find(r => r.id === expected.id);
    if (C.sendIssues(incident,read("turnoutDemoResponse",null)).length || incident?.id !== draftId || !report || report !== expectedReport ||
        !recipient || recipient.id !== expected.id || recipient.mobile !== expected.mobile ||
        recipient.name !== expected.name) {
      render();
      status.textContent = "The report or recipient changed. Review it before opening SMS.";
      return;
    }
    let prompt = "Open an SMS draft to " + recipient.name + "?\n\nUse fictional test details only. Check the recipient and message before sending.";
    if (warnings.length) prompt += "\n\nThere are " + warnings.length + " items to review in this report.";
    if (!window.confirm(prompt)) return;
    try {
      const uri = smsUri(recipient.mobile, report);
      if (!uri) throw Error("Invalid SMS details");
      status.textContent = "SMS draft requested for " + recipient.name + ". Check your Messages app. Nothing has been sent by Turnout Sheet.";
      window.location.href = uri;
    } catch {
      status.textContent = "Unable to open SMS. Copy the report and use your phone's Messages app.";
    }
  }
  function smsPanel(report, draftId) {
    const recipients = currentRecipients();
    const panel = element("div", undefined, "sms-panel");
    panel.append(element("h3", "Send by SMS"),
      element("p", "Test only. Use fictional details and a mobile number you have permission to test."));
    const primary = recipients.primary;
    panel.append(element("h4", recipients.brigade ? "Report recipient · " + recipients.brigade.name : "Report recipient"));
    if (primary) {
      panel.append(element("p", primary.name, "recipient-name"),
        button("SMS to "+primary.name, () => openSms(primary, true, draftId, report)));
    } else {
      const send = button("SMS to brigade recipient", () => {});
      send.disabled = true;
      panel.append(element("p", recipients.primaryMessage), send);
    }
    panel.append(element("h4", "Send a separate copy"));
    const oic=recipients.others.find(r=>r.isOic);
    if(oic)panel.append(button("SMS to "+oic.name+" (OIC)",()=>openSms(oic,false,draftId,report)));
    const label = element("label", "Responding member");
    const select = element("select");
    select.id = "smsMember";
    label.htmlFor = select.id;
    const placeholder = element("option", recipients.others.length ? "Select a member" : "No other members with a valid mobile");
    placeholder.value = "";
    select.append(placeholder);
    for (const recipient of recipients.others) {
      const option = element("option", recipient.name + (recipient.isOic ? " (OIC)" : ""));
      option.value = recipient.id;
      select.append(option);
    }
    select.disabled = !recipients.others.length;
    const sendMember = button("SMS to selected member", () => {
      const selected = recipients.others.find(r => r.id === select.value);
      if (selected) openSms(selected, false, draftId, report);
    });
    sendMember.disabled = true;
    select.addEventListener("change", () => {
      sendMember.disabled = !recipients.others.some(r => r.id === select.value);
    });
    panel.append(label,select,sendMember,
      element("p", "Your phone opens a message draft. You must press Send there. If the text does not appear, use Copy report and paste it into the message. Long reports may be split into multiple messages.", "sms-note"));
    return panel;
  }
  // Saved turnouts are read-only report snapshots, separate from the active draft.
  const archiveKey = "turnoutDemoSavedTurnouts";
  const archiveDialog = document.getElementById("savedTurnouts");
  const archiveSearch = document.getElementById("savedSearch");
  const archiveList = document.getElementById("savedList");
  const archiveDetail = document.getElementById("savedDetail");
  const archiveStatus = document.getElementById("savedStatus");
  const archiveListView = document.getElementById("savedListView");

  function loadSaved() {
    const raw = localStorage.getItem(archiveKey);
    if (raw === null) return [];
    const records = JSON.parse(raw);
    if (!Array.isArray(records) || records.some(r => !r ||
        typeof r.draftId !== "string" || typeof r.brigadeId !== "string" ||
        typeof r.report !== "string" || !Array.isArray(r.warnings))) {
      throw Error("Invalid saved turnouts");
    }
    return records;
  }
  function writeSaved(records) {
    localStorage.setItem(archiveKey, JSON.stringify(records));
  }
  function sameRecord(a, b) {
    return a.draftId === b.draftId && a.brigadeId === b.brigadeId;
  }
  function makeSavedRecord(incident, response, brigades, report, warnings, now) {
    const current = response?.draftId === incident?.id ? response : {};
    const brigadeId = text(current.brigadeId);
    const brigade = array(brigades).find(b => (b.id || b.code) === brigadeId);
    return {
      draftId: text(incident?.id),
      brigadeId,
      number: text(incident?.number),
      date: text(incident?.date),
      time: text(incident?.time),
      address: text(incident?.address),
      brigade: text(brigade?.name),
      report,
      warnings: warnings.slice(),
      savedAt: now
    };
  }
  function filterSaved(records, query) {
    const words = text(query).toLowerCase().split(/\s+/).filter(Boolean);
    return records.filter(record => {
      const haystack = [record.number, record.address, record.date,
        dateLabel(record.date), record.brigade].map(text).join(" ").toLowerCase();
      return words.every(word => haystack.includes(word));
    }).sort((a,b) => {
      const date = (text(b.date) + " " + text(b.time)).localeCompare(text(a.date) + " " + text(a.time));
      return date || text(b.savedAt).localeCompare(text(a.savedAt));
    });
  }
  async function saveCurrent(expectedDraft,expectedReport,feedback) {
    if(saving)return;
    const incident=read("turnoutDemoIncident",null), response=read("turnoutDemoResponse",null);
    const brigades=read("turnoutDemoBrigades",[]);
    const {report,warnings}=currentReport(), issues=C.sendIssues(incident,response);
    if(issues.length||incident?.id!==expectedDraft||!report||report!==expectedReport){
      render();status.textContent=issues.join(" ")||"Review the changed draft before saving.";return;
    }
    if(window.TurnoutEvent?.busy()||window.TurnoutEvent?.mediaError()){feedback.textContent="Wait for the images or resolve the image storage problem.";return;}
    saving=true;
    let mediaKey="";
    try {
      const record=makeSavedRecord(incident,response,brigades,report,warnings,new Date().toISOString());
      const items=await M.read(M.draftKey(expectedDraft));
      const signature=JSON.stringify(items.map(x=>[x.id,x.crop?.size||0]));
      const records=loadSaved(), index=records.findIndex(r=>sameRecord(r,record)), old=records[index];
      if(old&&old.report===report&&JSON.stringify(old.warnings)===JSON.stringify(warnings)&&(old.mediaSignature||"[]")===signature){
        feedback.textContent="This version is already saved.";return;
      }
      if((old||warnings.length)&&!confirm((old?"Update the saved copy? ":"")+(warnings.length?"There are "+warnings.length+" items to review. Save anyway?":"")))return;
      if(items.length){mediaKey="archive:"+crypto.randomUUID();await M.write(mediaKey,items);record.mediaKey=mediaKey;}
      record.mediaSignature=signature;
      if(read("turnoutDemoIncident",null)?.id!==expectedDraft||currentReport().report!==report||
         C.sendIssues(read("turnoutDemoIncident"),read("turnoutDemoResponse")).length||
         JSON.stringify((await M.read(M.draftKey(expectedDraft))).map(x=>[x.id,x.crop?.size||0]))!==signature){
        throw Error("Draft changed while saving.");
      }
      // Merge with the latest archive so another saved turnout is not lost.
      const latest=loadSaved(), n=latest.findIndex(r=>sameRecord(r,record));
      if(n>=0){if(latest[n].savedAt!==old?.savedAt)throw Error("Saved copy changed.");latest[n]=record;}
      else latest.push(record);
      writeSaved(latest);mediaKey="";
      if(old?.mediaKey)M.erase(old.mediaKey).catch(()=>{});
      feedback.textContent="Turnout saved on this device, including original images.";
    }catch{
      if(mediaKey)M.erase(mediaKey).catch(()=>{});
      feedback.textContent="Unable to save turnout. Check storage or review the draft before trying again.";
    }finally{saving=false;}
  }
  let archiveMediaContainers=[];
  function releaseArchiveMedia(){archiveMediaContainers.forEach(c=>M.release(c));archiveMediaContainers=[];}
  function renderArchiveList() {
    archiveListView.hidden = false;
    archiveDetail.hidden = true;
    releaseArchiveMedia();
    archiveDetail.replaceChildren();
    archiveList.replaceChildren();
    archiveStatus.textContent = "";
    try {
      const records = loadSaved();
      const matches = filterSaved(records,archiveSearch.value);
      archiveStatus.textContent = matches.length + " of " + records.length + " saved turnouts";
      if (!matches.length) {
        archiveList.append(element("p",records.length ? "No matching turnouts." : "No saved turnouts yet."));
        return;
      }
      matches.forEach(record => {
        const card = element("button",undefined,"saved-record");
        card.type = "button";
        card.append(
          element("strong",shown(record.number)),
          element("span",dateLabel(record.date) + " · " + timeLabel(record.time)),
          element("span",shown(record.address)),
          element("span",shown(record.brigade) + (record.warnings.length ? " · Needs review" : ""))
        );
        card.addEventListener("click",() => showSaved(record));
        archiveList.append(card);
      });
    } catch {
      archiveStatus.textContent = "Saved turnouts could not be read. Your existing records have not been changed.";
    }
  }
  function showSaved(expected) {
    let record;
    try { record = loadSaved().find(r => sameRecord(r,expected)); }
    catch {
      archiveStatus.textContent = "Saved turnouts could not be read.";
      return;
    }
    if (!record) { renderArchiveList(); return; }
    archiveListView.hidden = true;
    archiveDetail.hidden = false;
    archiveStatus.textContent = "";
    releaseArchiveMedia();
    archiveDetail.replaceChildren();
    archiveDetail.append(button("Back to saved turnouts",renderArchiveList),
      element("h3",shown(record.number)),
      element("p",dateLabel(record.date) + " · " + shown(record.brigade)));
    if (record.warnings.length) {
      const details = element("details",undefined,"report-checks");
      const list = element("ul");
      record.warnings.forEach(w => list.append(element("li",String(w))));
      details.append(element("summary","Saved with " + record.warnings.length + " items to review"),list);
      archiveDetail.append(details);
    }
    const preview = element("pre",record.report,"report-preview");
    preview.tabIndex = 0;
    preview.setAttribute("aria-label","Saved turnout report");
    archiveDetail.append(preview);
    if(record.mediaKey){
      const mediaArea=element("div"), pager=element("div",undefined,"local-images"), photos=element("div",undefined,"local-images");
      mediaArea.append(element("h3","Original pager screenshot"),pager,element("h3","Incident photos"),photos);
      archiveDetail.append(mediaArea);
      archiveMediaContainers.push(pager,photos);
      M.read(record.mediaKey).then(items=>{
        if(!mediaArea.isConnected||!archiveDialog.open)return;
        M.render(pager,items,"pager");M.render(photos,items,"photo");
        if(!items.some(x=>x.kind==="pager"))pager.textContent="No screenshot saved.";
        if(!items.some(x=>x.kind==="photo"))photos.textContent="No photos saved.";
      }).catch(()=>{mediaArea.textContent="Saved images could not be opened.";});
    }
    archiveDetail.append(
      button("Copy saved report",() => copyReport(record.report,preview,archiveStatus)),
      button("Delete saved turnout",() => {
        if (!window.confirm("Delete this saved turnout from this device? The active draft will not be changed.")) return;
        try {
          const records = loadSaved();
          const current = records.find(r => sameRecord(r,record));
          // Do not delete a newer saved copy from another tab.
          if (!current || current.savedAt !== record.savedAt || current.report !== record.report) {
            renderArchiveList();
            archiveStatus.textContent = "The saved turnout changed. Open it again.";
            return;
          }
          writeSaved(records.filter(r => !sameRecord(r,record)));
          if(record.mediaKey) M.erase(record.mediaKey).catch(()=>{});
          renderArchiveList();
          archiveStatus.textContent = "Saved turnout deleted.";
        } catch {
          archiveStatus.textContent = "Unable to delete the saved turnout.";
        }
      })
    );
  }
  function openArchive() {
    archiveSearch.value = "";
    renderArchiveList();
    if (!archiveDialog.open) archiveDialog.showModal();
  }
  document.getElementById("openSavedTurnouts").addEventListener("click",openArchive);
  document.getElementById("closeSavedTurnouts").addEventListener("click",() => archiveDialog.close());
  archiveSearch.addEventListener("input",renderArchiveList);
  archiveDialog.addEventListener("close",releaseArchiveMedia);

  function render() {
    pendingNotes=null;
    content.replaceChildren();
    status.textContent = "";
    const {report,warnings} = currentReport();
    if (!report) {
      content.append(element("p","Start an event first."), button("Back to Event", () => go("event")), button("Saved turnouts", openArchive));
      return;
    }
    const incident=read("turnoutDemoIncident",null), response=read("turnoutDemoResponse",null);
    const mandatory=C.sendIssues(incident,response);
    if(mandatory.length){
      const missing=element("div",undefined,"missing-report");
      missing.append(element("strong","Missing information"));
      const list=element("ul");mandatory.forEach(x=>list.append(element("li",x)));missing.append(list);
      const buttons=element("div",undefined,"review-actions");
      buttons.append(button("Back to Event",()=>go("event")),button("Back to Responders",()=>go("responders")));
      missing.append(buttons);content.append(missing);
    }else content.append(element("p","Report ready to review.","report-ready"));
    const notes=element("textarea"), injuries=element("textarea");
    notes.id="sendEventNotes";notes.value=incident.notes||"";
    injuries.id="sendInjuryNotes";injuries.value=incident.injuryNotes||"";
    const noteLabel=element("label","Event notes");noteLabel.htmlFor=notes.id;
    const injuryLabel=element("label","Injury notes");injuryLabel.htmlFor=injuries.id;
    const saveNotes=button("Update notes",()=>{
      if(!window.TurnoutEvent.updateNotes(incident.id,notes.value,injuries.value))status.textContent="Unable to update notes.";
      else status.textContent="Notes updated.";
    });
    saveNotes.disabled=true;
    const notePanel=element("details",undefined,"compact-details note-tab");
    notePanel.append(element("summary","Edit notes"),noteLabel,notes,injuryLabel,injuries,saveNotes);content.append(notePanel);
    const preview = element("pre", report, "report-preview");
    preview.id = "reportPreview";
    preview.tabIndex = 0;
    preview.setAttribute("aria-label","Turnout report");
    const actions = element("div",undefined,"send-actions");
    const draftId = read("turnoutDemoIncident", null)?.id;
    const saveFeedback = element("p");
    saveFeedback.setAttribute("role","status");
    actions.append(button("Copy report", () => copyReport(report, preview)),
      button("Save turnout", () => saveCurrent(draftId, report, saveFeedback)),saveFeedback);
    const sms=smsPanel(report,draftId);
    content.append(preview);
    if(!mandatory.length)content.append(actions,sms);
    content.append(button("Saved turnouts",openArchive),button("Back to Responders",()=>go("responders")));
    function dirty(){
      saveNotes.disabled=false;actions.hidden=true;sms.hidden=true;
      status.textContent="Update notes before copying or sending.";
      pendingNotes=()=>window.TurnoutEvent.updateNotes(incident.id,notes.value,injuries.value);
    }
    notes.addEventListener("input",dirty);injuries.addEventListener("input",dirty);
  }
  window.TurnoutReport = Object.freeze({buildReport,currentReport,normaliseMobile,resolveRecipients,smsUri,makeSavedRecord,filterSaved});
  window.addEventListener("turnoutPageChanged",e=>{if(e.detail==="send")render();});
  window.addEventListener("turnoutEventUpdated",render);
  window.addEventListener("turnoutResponseUpdated",()=>{if(!document.getElementById("send").hidden)render();});
  window.addEventListener("brigadesUpdated",render);
  window.addEventListener("membersUpdated",render);
  render();
})();
