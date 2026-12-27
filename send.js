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
    for(const [key,label] of [["police","Police"],["ambulance","AV"],["frv","FRV"],["ses","SES"],["council","Council"],["other",text(agencies.other?.name)]]){
      const a=agencies[key];if(!label||!a||!validStatus(a.status))continue;
      const info=[key==="council"?text(a.area):"",key==="other"?text(a.contactName):text(a.name),text(a.station),text(a.number)?(key==="police"?"Badge ":"ID ")+text(a.number):"",text(a.phone)].filter(Boolean);
      if(info.length||a.status==="Notified")details.push(label+": "+(info.length?info.join(", ")+(a.status==="Notified"?" (Notified)":""):a.status));
      else if(a.status==="Notified and attended"&&!attended.some(n=>n.toUpperCase()===label.toUpperCase()||(key==="ambulance"&&/ambulance/i.test(n))))details.push(label+": Attended");
    }
    // Patient information is retained in the local draft for authorised reporting.
    // Do not include patient identifiers in ordinary SMS or copied turnout reports.
    if(attended.includes("Ambulance Victoria"))details.push(incident.noPatient?"AV: No patient / not applicable":"AV: "+array(incident.patients).length+" patient record(s) held locally");
    for(const [i,v] of (incident.incidentKind==="mva"?array(incident.vehicles):[]).entries()){
      const vehicle=[v.make==="Other"?v.otherMake:v.make,v.model==="Other"||v.make==="Other"?v.otherModel:v.model,v.rego,v.state].filter(Boolean).join(" ");
      const driver=[text(v.driver),text(v.phone)].filter(Boolean).join(" ");
      if(vehicle||driver)details.push("MVA "+(i+1)+": "+[vehicle,driver?"Driver: "+driver:""].filter(Boolean).join(" | "));
    }
    const structure=[incident.structureType,incident.structureArea,incident.structureNotes].map(text).filter(Boolean);
    if(incident.incidentKind==="structure"&&structure.length)details.push("Structure: "+structure.join(" | "));
    const alarm=[incident.alarmType,incident.alarmZone,incident.alarmNotes].map(text).filter(Boolean);
    if(incident.incidentKind==="alarm"&&alarm.length)details.push("Alarm: "+alarm.join(" | "));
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
    if(C.injured(current)&&text(current.injuryNotes??incident.injuryNotes))summary.push("Injury notes: "+text(current.injuryNotes??incident.injuryNotes));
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
  // The pilot recipient rules are Captain + attending officers. Phone numbers
  // come exclusively from the local member registry.
  const officerNames=new Set(["pauldimartino","richielester","tylersmith","blakegrinterwest","jodytuuta","jodietuuta","jodiewarrentuuta"]);
  const captainNames=new Set(["jodytuuta","jodietuuta","jodiewarrentuuta"]);
  const nameKey=name=>String(name||"").toLowerCase().replace(/[^a-z]/g,"");
  function resolveRecipients(incident,response,brigades,members){
    const empty={brigade:null,primary:null,primaryMessage:"Captain's mobile not configured.",others:[]};
    if(!incident?.id||response?.draftId!==incident.id)return empty;
    const brigade=array(brigades).find(b=>(b.id||b.code)===response.brigadeId);
    if(!brigade)return empty;
    const registry=new Map(array(members).filter(m=>m.id).map(m=>[m.id,m]));
    const makeRecipient=m=>{
      if(!m)return null;
      const name=memberName(m),mobile=normaliseMobile(m.phone);
      return name?{id:m.id,name,mobile}:null;
    };
    const nominated=registry.get(brigade.recipientId);
    const isConn=/CONN/i.test(brigade.code||brigade.name||"");
    const captain=isConn?(array(members).find(m=>m.brigadeId===(brigade.id||brigade.code)&&captainNames.has(nameKey(memberName(m))))||null):nominated;
    const primary=makeRecipient(captain);
    const primaryMessage=primary?.mobile?"":"Captain's mobile not configured in Administration.";
    const people=[...array(response.trucks).flatMap(t=>array(t.crew)),...array(response.otherResponders?.direct)];
    const seen=new Set(primary?[primary.id]:[]);
    const others=[];
    for(const p of people){
      const m=registry.get(p.memberId),recipient=makeRecipient(m);
      if(!recipient||!officerNames.has(nameKey(recipient.name))||seen.has(recipient.id))continue;
      seen.add(recipient.id);others.push({...recipient,isOic:p.memberId===response.oicMemberId});
    }
    others.sort((a,b)=>Number(b.isOic)-Number(a.isOic)||a.name.localeCompare(b.name));
    return {brigade,primary,primaryMessage,others};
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
  function openSms(expected, manual, draftId, expectedReport){
    const incident=read("turnoutDemoIncident",null);
    const {report}=currentReport();
    const recipients=currentRecipients();
    const recipient=manual?{name:"other brigade",mobile:normaliseMobile(expected.mobile)}:[recipients.primary,...recipients.others].filter(Boolean).find(r=>r.id===expected.id);
    if(C.sendIssues(incident,read("turnoutDemoResponse",null)).length||incident?.id!==draftId||!report||report!==expectedReport||
       !recipient?.mobile||recipient.mobile!==expected.mobile||(!manual&&recipient.name!==expected.name)){
      render();status.textContent="Report or recipient changed. Review before opening SMS.";return;
    }
    if(!window.confirm("Open SMS to "+recipient.name+" ("+recipient.mobile+")?\n\nTest details only. Check recipient and message before sending."))return;
    try{
      const uri=smsUri(recipient.mobile,report);if(!uri)throw Error("Invalid SMS details");
      status.textContent="SMS draft requested. Check Messages and press Send there. Nothing sent automatically.";
      window.location.href=uri;
    }catch{status.textContent="Unable to open SMS. Copy report into your phone's Messages app.";}
  }
  function smsPanel(report,draftId,blocked){
    const {primary,others,primaryMessage}=currentRecipients();
    const panel=element("div",undefined,"sms-panel");
    panel.append(element("h3","Send turnout report"));
    const label=element("label","Officer / Captain");const select=element("select");select.id="smsMember";label.htmlFor=select.id;
    const placeholder=element("option","Select recipient");placeholder.value="";select.append(placeholder);
    const recipients=[primary,...others].filter(Boolean);
    if(!primary){const o=element("option","Captain · number not configured");o.value="";o.disabled=true;select.append(o);}
    for(const recipient of recipients){
      const option=element("option",recipient.name+(recipient.id===primary?.id?" (Captain)":recipient.isOic?" (OIC)":"")+(recipient.mobile?"":" · no mobile"));
      option.value=recipient.id;option.disabled=!recipient.mobile;select.append(option);
    }
    const send=button("Open SMS",()=>{const r=recipients.find(r=>r.id===select.value);if(r)openSms(r,false,draftId,report);});
    send.disabled=true;
    select.addEventListener("change",()=>{send.disabled=blocked||!recipients.find(r=>r.id===select.value)?.mobile;});
    panel.append(label,select,send);
    if(primaryMessage)panel.append(element("p",primaryMessage,"sms-note"));
    const manual=element("details",undefined,"compact-details");manual.append(element("summary","Other brigade · enter phone number"));
    const input=element("input");input.type="tel";input.placeholder="04XX XXX XXX";input.setAttribute("aria-label","Other brigade mobile number");input.autocomplete="off";
    const sendManual=button("Open SMS to this number",()=>{const mobile=normaliseMobile(input.value);if(mobile)openSms({mobile},true,draftId,report);});sendManual.disabled=true;
    input.addEventListener("input",()=>{sendManual.disabled=blocked||!normaliseMobile(input.value);});
    manual.append(input,sendManual);panel.append(manual);
    if(blocked)panel.append(element("p","Complete the red items above to enable SMS.","sms-note"));
    panel.append(element("p","SMS opens a draft in Messages. You must press Send. If the message text does not appear, copy the report and paste it. Test only.","sms-note"));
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
      patients: incident?.attendance?.some(a=>a.name==="Ambulance Victoria"&&a.status==="attended")&&!incident.noPatient?array(incident.patients).map(p=>({name:text(p.name),gender:text(p.gender),age:text(p.age)})):[],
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
      if(old&&JSON.stringify(old.patients||[])===JSON.stringify(record.patients)&&old.report===report&&JSON.stringify(old.warnings)===JSON.stringify(warnings)&&(old.mediaSignature||"[]")===signature){
        feedback.textContent="This version is already saved.";return;
      }
      if((old||warnings.length)&&!confirm((old?"Update the saved copy? ":"")+(warnings.length?"There are "+warnings.length+" items to review. Save anyway?":"")))return;
      if(items.length){mediaKey="archive:"+crypto.randomUUID();await M.write(mediaKey,items);record.mediaKey=mediaKey;}
      record.mediaSignature=signature;
      if(read("turnoutDemoIncident",null)?.id!==expectedDraft||JSON.stringify(read("turnoutDemoIncident",null)?.patients||[])!==JSON.stringify(incident.patients||[])||currentReport().report!==report||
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
    if(array(record.patients).length){
      const patients=element("details",undefined,"compact-details");patients.append(element("summary","Patient records · local only"));
      record.patients.forEach(p=>patients.append(element("p",[p.name,p.gender,p.age].filter(Boolean).join(" · "))));
      archiveDetail.append(patients);
    }
    if(record.mediaKey){
      const mediaArea=element("div"), pager=element("div",undefined,"local-images"), photos=element("div",undefined,"local-images");
      mediaArea.append(element("h3","Original pager screenshot"),pager);
      archiveDetail.append(mediaArea);
      archiveMediaContainers.push(pager,photos);
      M.read(record.mediaKey).then(items=>{
        if(!mediaArea.isConnected||!archiveDialog.open)return;
        M.render(pager,items,"pager");if(items.some(x=>x.kind==="photo")){mediaArea.append(element("h3","Previously saved incident photos"),photos);M.render(photos,items,"photo");}
        if(!items.some(x=>x.kind==="pager"))pager.textContent="No screenshot saved.";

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
    const notes=element("textarea");
    notes.id="sendEventNotes";notes.value=incident.notes||"";
    const noteLabel=element("label","Event notes");noteLabel.htmlFor=notes.id;
    const saveNotes=button("Update notes",()=>{
      if(!window.TurnoutEvent.updateNotes(incident.id,notes.value))status.textContent="Unable to update notes.";
      else status.textContent="Notes updated.";
    });
    saveNotes.disabled=true;
    const notePanel=element("details",undefined,"compact-details note-tab");
    notePanel.append(element("summary","Edit notes"),noteLabel,notes,saveNotes);content.append(notePanel);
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
    const sms=smsPanel(report,draftId,Boolean(mandatory.length));
    for(const b of actions.querySelectorAll("button"))b.disabled=Boolean(mandatory.length);
    content.append(preview);
    if(incident.attendance?.some(a=>a.name==="Ambulance Victoria"&&a.status==="attended")&&!incident.noPatient&&array(incident.patients).length){
      const patientPanel=element("details",undefined,"compact-details");patientPanel.append(element("summary","Patient records · local only"));
      incident.patients.forEach(p=>patientPanel.append(element("p",[p.name,p.gender,p.age].map(shown).join(" · "))));
      content.append(patientPanel);
    }
    content.append(actions,sms);
    content.append(button("Saved turnouts",openArchive),button("Back to Responders",()=>go("responders")));
    function dirty(){
      saveNotes.disabled=false;actions.hidden=true;sms.hidden=true;
      status.textContent="Update notes before copying or sending.";
      pendingNotes=()=>window.TurnoutEvent.updateNotes(incident.id,notes.value);
    }
    notes.addEventListener("input",dirty);
  }
  window.TurnoutReport = Object.freeze({buildReport,currentReport,normaliseMobile,resolveRecipients,smsUri,makeSavedRecord,filterSaved});
  window.addEventListener("turnoutPageChanged",e=>{if(e.detail==="send")render();});
  window.addEventListener("turnoutEventUpdated",render);
  window.addEventListener("turnoutResponseUpdated",()=>{if(!document.getElementById("send").hidden)render();});
  window.addEventListener("brigadesUpdated",render);
  window.addEventListener("membersUpdated",render);
  render();
})();
