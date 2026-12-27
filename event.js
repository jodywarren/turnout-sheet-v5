(() => {
  const C = window.TurnoutCore, M = window.TurnoutMedia;
  const key = "turnoutDemoIncident", form = document.getElementById("eventForm");
  const status = document.getElementById("eventStatus");
  const pagerImages = document.getElementById("pagerImages"), photos = document.getElementById("incidentPhotos");
  const screenshot = document.getElementById("addPagerScreenshot"), manual = document.getElementById("manualEvent");
  const cameraInput = document.getElementById("cameraInput");
  const photoInput = document.getElementById("photoInput"), vehicleList = document.getElementById("vehicleList");
  let draftId = null, pagerData = null, roleSource = "", vehicles = [], media = [], busy = false, mediaError = false, loadToken = 0;
  let controlLocked=false, debrief="", aar="", attendance=[], manualMode=false;
  const byId=id=>document.getElementById(id);
  const fileInput = document.createElement("input");
  fileInput.type = "file"; fileInput.accept = "image/*"; fileInput.hidden = true;
  screenshot.after(fileInput);
  const fields = ["number","date","time","address","callType","areaCode","dispatchFamily","dispatchCode","role","notes","injuryNotes","controlName","weather","structureType","structureArea","structureNotes","alarmType","alarmZone","alarmNotes","firstOnScene","firstCfaDetail"];
  const agencyKeys = ["police","ambulance","frv","ses","other"];
  const field = name => form.elements.namedItem(name);
  const val = name => field(name)?.value.trim() || "";
  const set = (name,value) => { if (field(name)) field(name).value = typeof value === "string" ? value : ""; };
  const contactName = k => k === "other" ? "otherContactName" : k+"Name";
  const attended = value => ["Notified","Notified and attended"].includes(value);
  function collectAgencies() {
    return Object.fromEntries(agencyKeys.map(k=>{
      const a = {status:val(k+"Status")};
      if(k === "other") a.name = val("otherAgencyName");
      if(attended(a.status)) {
        a[k === "other" ? "contactName" : "name"] = val(contactName(k));
        for(const f of ["Number","Station","Phone"]) a[f.toLowerCase()] = val(k+f);
      }
      return [k,a];
    }));
  }
  function controller() {
    const agency = val("controllerAgency");
    return {agency, ...(agency && agency !== "Unknown" ? {name:val("controllerName"),...(agency==="Other"?{agencyName:val("controllerAgencyName")}:{}),...(agency==="Police"?{number:val("controllerNumber"),station:val("controllerStation")}:{})}: {})};
  }
  function visibility() {
    for(const k of agencyKeys) document.getElementById(k+"AttendanceDetails").hidden = !attended(val(k+"Status")) || (k === "other" && !val("otherAgencyName"));
    const a = val("controllerAgency");
    document.getElementById("controllerDetails").hidden = !a || a==="Unknown";
    document.getElementById("controllerOtherDetails").hidden = a!=="Other";
    document.getElementById("controllerPoliceDetails").hidden = a!=="Police";
  }
  function restoreAgencies(e) {
    for(const k of agencyKeys) {
      const a=e.agencies?.[k]||{};
      set(k+"Status",a.status); set(contactName(k),k==="other"?a.contactName:a.name);
      for(const f of ["Number","Station","Phone"]) set(k+f,a[f.toLowerCase()]);
    }
    set("otherAgencyName",e.agencies?.other?.name);
    for(const f of ["Agency","AgencyName","Name","Number","Station"]) set("controller"+f,e.controller?.[f[0].toLowerCase()+f.slice(1)]);
    visibility();
    document.getElementById("agencyDetails").open = Object.values(e.agencies||{}).some(a=>a.status||a.name)||Boolean(e.controller?.agency);
  }
  function collect() {
    return {id:draftId,...Object.fromEntries(fields.map(f=>[f,val(f)])),controlLocked,debrief,aar,attendance,manualMode,roleSource,pager:pagerData,agencies:collectAgencies(),controller:controller(),vehicles,weather:val("role")==="Support"?"":val("weather"),firstCfaDetail:val("firstOnScene")==="CFA"?val("firstCfaDetail"):""};
  }
  const manualFields=byId("manualPagerFields"), summary=byId("pagerSummary");
  function button(label,fn,cls=""){const b=document.createElement("button");b.type="button";b.textContent=label;b.className=cls;b.onclick=fn;return b;}
  function selectState(id,prefix="",required=true){
    const select=byId(id), selected=select.value;
    for(const o of select.options){if(!o.dataset.label)o.dataset.label=o.textContent;const value=o.value;o.value=value;o.textContent=value&&value===selected&&prefix?prefix+" - "+o.dataset.label:o.dataset.label;}
    select.classList.toggle("confirmed",Boolean(selected));select.classList.toggle("attention",required&&!selected);
  }
  function showManual(value){manualMode=value;manualFields.hidden=!value;summary.hidden=value;}
  function refreshCfaDetail(saved=val("firstCfaDetail")){
    const select=byId("firstCfaDetail"), response=C.read("turnoutDemoResponse",null);
    const choices=new Set(attendance.filter(a=>a.status==="attended"&&/^[A-Z]{4}$/.test(a.name)).map(a=>a.name));
    if(response?.draftId===draftId){
      for(const t of response.trucks||[])if(!t.cancelled)choices.add(t.name);
      for(const person of response.otherResponders?.direct||[])if(person.name)choices.add(person.name+" (Direct)");
    }
    select.replaceChildren(new Option("CFA appliance / member (optional)",""));
    [...choices].sort().forEach(x=>select.add(new Option(x,x)));
    if(saved&&choices.has(saved))select.value=saved;
    else select.value="";
    select.hidden=val("firstOnScene")!=="CFA";
  }
  const contactKey=name=>({"POLICE":"police","AMBULANCE":"ambulance","AMBULANCE VICTORIA":"ambulance","FRV":"frv","SES":"ses"}[name.toUpperCase()]||(val("otherAgencyName")&&val("otherAgencyName").toUpperCase()===name.toUpperCase()?"other":""));
  function labelName(name){const names={CGROV:"GROV",CFRES:"FRES",CMTDU:"MTDU",CCONN:"CONN",GROVEDALE:"GROV","FRESHWATER CREEK":"FRES","MOUNT DUNEED":"MTDU",AFP:"Police",AFPR:"Police",AV:"Ambulance Victoria",POLICE:"Police",AMBULANCE:"Ambulance Victoria","AMBULANCE VICTORIA":"Ambulance Victoria",FRV:"FRV",SES:"SES"};const v=name.trim();return names[v.toUpperCase()]||(/^[a-z]{4}$/i.test(v)?v.toUpperCase():v);}
  function renderAttendance(){
    const root=byId("pagedChips");root.replaceChildren();
    for(const entry of attendance){
      const row=document.createElement("div");row.className="agency-chip "+(entry.status==="attended"?"confirmed":"attention");
      const select=button(entry.name+(entry.status==="attended"?" ✓":""),()=>{
        entry.status=entry.status==="attended"?"pending":"attended";
        const k=contactKey(entry.name);
        if(k&&entry.status==="attended")set(k+"Status","Notified and attended");
        else if(k&&val(k+"Status")==="Notified and attended")set(k+"Status","");
        visibility();renderAttendance();refreshCfaDetail();save();
      },"chip-label");
      select.setAttribute("aria-pressed",String(entry.status==="attended"));select.setAttribute("aria-label",entry.name+(entry.status==="attended"?" attended":" confirm attendance"));
      const remove=button("×",()=>{if(entry.status==="attended"&&!confirm("Remove "+entry.name+" from attending agencies?"))return;attendance=attendance.filter(a=>a!==entry);const k=contactKey(entry.name);if(k&&val(k+"Status")==="Notified and attended")set(k+"Status","");visibility();renderAttendance();refreshCfaDetail();save();},"chip-remove");
      remove.setAttribute("aria-label","Remove "+entry.name);row.append(select,remove);root.append(row);
    }
  }
  function mergeAttendance(items){for(const item of items||[])if(!attendance.some(a=>a.name.toUpperCase()===item.name.toUpperCase()))attendance.push({...item});}
  byId("addAgency").onclick=()=>{const input=byId("addAgencyName"), name=labelName(input.value).slice(0,80);if(!name)return;mergeAttendance([{name,status:"pending"}]);input.value="";renderAttendance();save();};
  byId("addAgencyName").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();byId("addAgency").click();}});
  const choices=[["debriefChoice","Quick debrief?","Quick debrief held","Quick debrief not held",()=>debrief,v=>debrief=v],["aarChoice","AAR required?","AAR required","AAR not required",()=>aar,v=>aar=v]];
  function renderChoices(){
    for(const [id,q,yes,no,get,assign]of choices){
      const root=byId(id), value=get();root.replaceChildren();root.classList.toggle("confirmed",Boolean(value));root.classList.toggle("attention",!value);
      const label=document.createElement("strong");label.textContent=value==="Yes"?yes:value==="No"?no:q;root.append(label);
      if(value){const unlock=button("🔒",()=>{assign("");save();},"unlock-choice");unlock.setAttribute("aria-label","Change "+q);root.append(unlock);}
      else for(const answer of ["Yes","No"])root.append(button(answer,()=>{assign(answer);save();}));
    }
  }

  const typeTabs = [...document.querySelectorAll(".incident-type-tab")];
  function openType(which="") {
    for(const tab of typeTabs) {
      const open=tab.dataset.detail===which;
      tab.setAttribute("aria-expanded",String(open));
      document.getElementById(tab.getAttribute("aria-controls")).hidden=!open;
    }
  }
  typeTabs.forEach(tab=>tab.addEventListener("click",()=>openType(tab.getAttribute("aria-expanded")==="true"?"":tab.dataset.detail)));
  function updateSummary() {
    const e=collect();
    byId("eventNumberText").textContent=e.number||"Not recorded";
    byId("eventWhen").textContent=C.when(e)||"Time not recorded";
    byId("eventRoleText").textContent=e.role||"Not selected";
    byId("eventTitleText").textContent=C.title(e)||e.callType||"Call type not recorded";
    byId("eventAddressText").textContent=e.address||"Address not recorded";
    summary.classList.toggle("incomplete",!e.number||!e.address||!C.validTime(e.time)||!e.date||!e.role||!(e.callType||e.dispatchFamily));
    byId("weatherBlock").hidden=e.role!=="Primary";
    selectState("eventWeather","Weather",e.role==="Primary");
    selectState("firstOnScene","First on scene",e.role==="Primary");
    selectState("firstCfaDetail","",false);
    selectState("controllerAgency","Incident controlled by",e.role==="Primary");
    byId("eventNotesLabel").textContent="Event notes"+(e.notes?" ✓":"");
    byId("injuryNotesLabel").textContent="Injury notes"+(e.injuryNotes?" ✓":"");
    renderChoices();
    // Optional details stay neutral until entered; required manual fields get
    // a red border without turning every unused optional control red.
    const required=new Set(["number","address","date","time","role"]);
    for(const field of Array.from(form.elements)){
      if(!field.name||!["INPUT","SELECT","TEXTAREA"].includes(field.tagName)||field.classList.contains("state-select")||field.name==="controlName")continue;
      const value=String(field.value||"").trim(),needed=required.has(field.name)||(field.name==="callType"&&!e.dispatchFamily);
      const valid=field.name==="time"?C.validTime(value):Boolean(value);
      field.classList.toggle("field-filled",valid);field.classList.toggle("field-needed",needed&&!valid);
    }
    const has={mva:vehicles.length>0,structure:["structureType","structureArea","structureNotes"].some(val),alarm:["alarmType","alarmZone","alarmNotes"].some(val)};
    for(const tab of typeTabs) tab.classList.toggle("has-details",has[tab.dataset.detail]);
  }
  function save(message = "Draft saved on this device.") {
    try {
      draftId ||= crypto.randomUUID();
      localStorage.setItem(key,JSON.stringify(collect()));
      updateSummary();
      status.textContent = message;
      window.dispatchEvent(new Event("turnoutEventUpdated"));
      return true;
    } catch {
      status.textContent = "Unable to save the draft. Check device storage.";
      return false;
    }
  }
  function refreshRole() { if(roleSource === "pager") set("role",C.primaryRole(val("areaCode"),C.homeId())); }
  function matchBrigades(raw,parsed) {
    const tokens=new Set(String(parsed.messageText||raw||"").toUpperCase().match(/[A-Z0-9]+/g)||[]);
    const alert=parsed.alertAreaCode||"", paged=new Set(parsed.paged||[]);
    const matches=x=>{const a=String(x||"").toUpperCase();return a&&(alert===a||(alert.startsWith(a)&&/^\d{1,2}$/.test(alert.slice(a.length)))||tokens.has("C"+a)||paged.has(a));};
    const brigadeIds=new Set(),stationIds=[];
    C.list("turnoutDemoBrigades").forEach(b=>{if(matches(b.code)){brigadeIds.add(C.id(b));paged.add(b.code);}});
    C.list("turnoutDemoStations").forEach(s=>{if(matches(s.pager)){stationIds.push(s.id);brigadeIds.add(s.brigadeId);paged.add(s.pager);}});
    return {brigadeIds:[...brigadeIds],stationIds,alert,paged:[...paged]};
  }
  function showMedia() {
    M.render(pagerImages,media,"pager");
    if(pagerData&&!media.some(x=>x.kind==="pager")&&!busy&&!mediaError) pagerImages.textContent="Original screenshot was not saved by the earlier version.";
    M.render(photos,media,"photo",async id=>{
      if(busy||mediaError||!confirm("Remove this photo from the current draft?")) return;
      busy=true;
      try {
        const next=media.filter(m=>m.id!==id);
        await M.write(M.draftKey(draftId),next); media=next; showMedia();
      }catch{status.textContent="Unable to remove the photo.";}
      finally{busy=false;}
    });
    byId("rereadPager").hidden=!media.some(x=>x.kind==="pager");
  }
  function updateImages() {
    const token=++loadToken, id=draftId;
    media=[]; mediaError=false; showMedia();
    if (!id) return;
    busy=true;
    M.read(M.draftKey(id)).then(items=>{if(token===loadToken){media=items;busy=false;showMedia();}})
      .catch(()=>{if(token===loadToken){mediaError=true;status.textContent="Original images could not be opened. Do not clear the draft until checked.";}})
      .finally(()=>{if(token===loadToken)busy=false;});
  }
  function makeInput(card,v,k,label,opts) {
    const p=document.createElement("p"), l=document.createElement("label");
    const input=document.createElement(opts?"select":"input");
    input.id="vehicle-"+v.id+"-"+k; l.htmlFor=input.id;l.textContent=label;
    if(opts){input.add(new Option("Select "+label.toLowerCase(),""));opts.forEach(o=>input.add(new Option(o,o)));}
    else { input.type=k==="phone"?"tel":"text"; if(k==="rego")input.autocapitalize="characters"; }
    input.value=v[k]||"";input.classList.toggle("field-filled",Boolean(input.value));
    input.addEventListener(opts?"change":"input",()=>{
      v[k]=k==="rego"?input.value.toUpperCase():input.value;
      if(k==="rego")input.value=v[k];
      input.classList.toggle("field-filled",Boolean(input.value.trim()));
      if(k==="make"){v.model="";v.otherMake="";v.otherModel="";renderVehicles();}
      if(k==="model"){v.otherModel="";renderVehicles();}
      save();
    });
    // Vehicle controls have their own event listener, not generic form edits.
    input.addEventListener("input",e=>e.stopPropagation());
    input.addEventListener("change",e=>e.stopPropagation());
    p.append(l,input);card.append(p);
  }
  function renderVehicles() {
    vehicleList.replaceChildren();
    vehicles.forEach((v,i)=>{
      const card=document.createElement("div");card.className="vehicle-card";
      const h=document.createElement("h4");h.textContent="Vehicle "+(i+1);card.append(h);
      const makes=Object.keys(window.TurnoutVehicles).filter(x=>x!=="Other").sort().concat("Other");
      makeInput(card,v,"make","Make",makes);
      if(v.make==="Other")makeInput(card,v,"otherMake","Enter make");
      if(v.make && v.make!=="Other")makeInput(card,v,"model","Model",[...(window.TurnoutVehicles[v.make]||[]),"Other"]);
      if(v.make==="Other" || v.model==="Other")makeInput(card,v,"otherModel","Enter model");
      makeInput(card,v,"rego","Rego");
      makeInput(card,v,"state","State",["VIC","NSW","QLD","SA","WA","TAS","NT","ACT"]);
      makeInput(card,v,"driver","Driver name");
      makeInput(card,v,"phone","Driver contact number");
      const b=document.createElement("button");b.type="button";b.textContent="Remove vehicle";
      b.onclick=()=>{if(confirm("Remove this vehicle?")){vehicles=vehicles.filter(x=>x.id!==v.id);renderVehicles();save();}};
      card.append(b);vehicleList.append(card);
    });
  }
  function reset(e={}) {
    form.reset();draftId=e.id||null;pagerData=e.pager||null;roleSource=e.roleSource||"manual";
    vehicles=Array.isArray(e.vehicles)?e.vehicles:[];controlLocked=e.controlLocked===true;debrief=e.debrief||"";aar=e.aar||"";
    attendance=Array.isArray(e.attendance)?e.attendance.map(a=>({...a})):C.attendanceLabels(pagerData?.paged||C.list("turnoutDemoBrigades").filter(b=>pagerData?.brigadeIds?.includes(C.id(b))).map(b=>b.code),C.homeId());
    for(const f of fields)set(f,e[f]);
    if(!e.areaCode && e.pager?.alert)set("areaCode",e.pager.alert);
    if(!e.dispatchCode && e.pager?.dispatchCode)set("dispatchCode",e.pager.dispatchCode);
    restoreAgencies(e);
    for(const [name,k] of [["Police","police"],["Ambulance Victoria","ambulance"],["FRV","frv"],["SES","ses"]])if(e.agencies?.[k]?.status==="Notified and attended"){
      const found=attendance.find(a=>a.name===name);if(found)found.status="attended";else attendance.push({name,status:"attended"});
    }
    const savedMode=e.manualMode??!pagerData;
    showManual(savedMode);refreshCfaDetail(e.firstCfaDetail||"");renderAttendance();renderVehicles();openType();updateSummary();
  }
  function lock(value) {
    busy=value;screenshot.disabled=value;manual.disabled=value;byId("rereadPager").disabled=value;byId("confirmControl").disabled=value;byId("unlockControl").disabled=value;
    Array.from(form.elements).forEach(x=>x.disabled=value);
  }
  manual.onclick=()=>{
    if(busy)return;
    if(pagerData&&!manualMode&&!confirm("Switch to manual entry for this event? The screenshot is kept."))return;
    form.hidden=false;showManual(true);roleSource="manual";save("Enter incident details.");field("number").focus();window.dispatchEvent(new Event("turnoutManualOpened"));
  };
  screenshot.onclick=()=>{if(busy)return;if(draftId&&!confirm("Start a new incident and replace the current draft?"))return;fileInput.value="";fileInput.click();};
  async function scan(blob){
    const {readScreenshot,parsePager}=await import("./pager.js?v=6520");
    const result=await readScreenshot(blob,m=>status.textContent=m);
    const parsed=result.text?parsePager(result.text,""):{};
    return {parsed,crop:result.crop||null,warning:parsed.warning||(!parsed.event||!parsed.address?"Pager not fully read. Re-read or enter manually.":"")};
  }
  function parsedFields(parsed){return {number:parsed.event||"",date:parsed.date||"",time:String(parsed.time||"").slice(0,5),address:parsed.address||"",callType:parsed.dispatch||"",areaCode:parsed.alertAreaCode||"",dispatchFamily:parsed.incidentFamily||"",dispatchCode:parsed.dispatchCode||""};}
  fileInput.onchange=async()=>{
    const file=fileInput.files?.[0];if(!file||busy)return;
    const previous=C.read(key,{}),priorId=draftId,newId=crypto.randomUUID();lock(true);
    try{
      const original=M.item(file,"pager");
      await M.write(M.draftKey(newId),[original]);
      let parsed={},warning="";
      try{const result=await scan(file);parsed=result.parsed;warning=result.warning;if(result.crop){original.crop=result.crop;await M.write(M.draftKey(newId),[original]);}}
      catch{warning="Screenshot saved. Unable to read the message. Re-read or enter manually.";}
      const match=matchBrigades(parsed.raw,parsed);
      reset({id:newId,...parsedFields(parsed),roleSource:"pager",manualMode:false,pager:{...match,dispatchCode:parsed.dispatchCode||"",warning},attendance:C.attendanceLabels(match.paged,C.homeId())});
      refreshRole();form.hidden=false;showManual(false);
      if(!save(warning||"Pager read.")){await M.erase(M.draftKey(newId)).catch(()=>{});reset(previous);updateImages();return;}
      ++loadToken;media=[original];mediaError=false;showMedia();
      if(priorId)M.erase(M.draftKey(priorId)).catch(()=>{});
    }catch{status.textContent="Unable to store the screenshot. Previous draft kept.";}
    finally{lock(false);fileInput.value="";}
  };
  byId("rereadPager").onclick=async()=>{
    const original=media.find(x=>x.kind==="pager");if(!original||busy)return;
    if(!confirm("Re-read this screenshot? Pager details may update. Crew and notes are kept."))return;
    lock(true);
    try{
      const result=await scan(original.blob),parsed=result.parsed;
      if(!parsed.event||!parsed.address){status.textContent="Unable to read reliable event details. Use manual entry.";return;}
      // Never silently transfer existing crew/notes to a different incident.
      if(val("number")&&val("number")!==parsed.event&&!confirm("The event number changed to "+parsed.event+". Is this the same incident?")){status.textContent="Pager details not changed.";return;}
      const pagerDataPrevious=pagerData;
      for(const [k,v] of Object.entries(parsedFields(parsed)))if(v)set(k,v);
      const match=matchBrigades(parsed.raw,parsed);pagerData={...match,dispatchCode:parsed.dispatchCode||"",warning:result.warning};roleSource="pager";
      refreshRole();const previousPaged=new Set(C.attendanceLabels(pagerDataPrevious?.paged||[],C.homeId()).map(a=>a.name));mergeAttendance(C.attendanceLabels(match.paged,C.homeId()).filter(a=>!previousPaged.has(a.name)));renderAttendance();showManual(false);
      if(result.crop){const next=media.map(x=>x.id===original.id?{...x,crop:result.crop}:x);await M.write(M.draftKey(draftId),next);media=next;}
      showMedia();save(result.warning||"Pager read again. Details updated.");
    }catch{status.textContent="Unable to re-read screenshot. Use manual entry.";}
    finally{lock(false);}
  };
  document.getElementById("addVehicle").onclick=()=>{if(busy)return;vehicles.push({id:crypto.randomUUID()});renderVehicles();save();};
  document.getElementById("addPhotos").onclick=()=>{if(!busy&&!mediaError){photoInput.value="";photoInput.click();}};
  document.getElementById("takePhoto").onclick=()=>{if(!busy&&!mediaError){cameraInput.value="";cameraInput.click();}};
  async function addPhotos(input){
    if(busy||mediaError||!input.files.length)return;
    busy=true;
    try{
      if(!draftId&&!save())return;
      const next=[...media,...Array.from(input.files,f=>M.item(f,"photo"))];
      if(next.filter(x=>x.kind==="photo").length>10)throw Error("Up to 10 incident photos.");
      await M.write(M.draftKey(draftId),next);media=next;showMedia();status.textContent="Photos saved on this device.";
    }catch(e){status.textContent=e.message||"Unable to save photos.";}
    finally{busy=false;input.value="";}
  }
  photoInput.onchange=()=>addPhotos(photoInput);cameraInput.onchange=()=>addPhotos(cameraInput);
  function edit(e) {
    if(busy)return;
    const name=e.target.name;if(!name)return;
    if(name==="controlName"&&controlLocked)return;
    if(name==="controlName"&&window.TurnoutSaveNotes&&!window.TurnoutSaveNotes()){status.textContent="Save your Send notes before editing the control name.";return;}
    if(name==="time"){
      const d=val("time").replace(/\D/g,"").slice(0,4);set("time",d.length>2?d.slice(0,2)+":"+d.slice(2):d);
    }
    if(name==="areaCode"){set("areaCode",val("areaCode").toUpperCase());roleSource="pager";refreshRole();}
    if(name==="role"){roleSource="manual";if(val("role")==="Support")set("weather","");}
    if(name==="firstOnScene")refreshCfaDetail("");
    if(name==="controllerAgency")["controllerName","controllerAgencyName","controllerNumber","controllerStation"].forEach(f=>set(f,""));
    if(name.endsWith("Status")){
      const k=name.slice(0,-6),label=({police:"Police",ambulance:"Ambulance Victoria",frv:"FRV",ses:"SES",other:val("otherAgencyName")})[k];
      if(!attended(val(name))){set(contactName(k),"");["Number","Station","Phone"].forEach(f=>set(k+f,""));}
      if(label){
        const entry=attendance.find(a=>a.name.toUpperCase()===label.toUpperCase());
        if(val(name)==="Notified and attended"){if(entry)entry.status="attended";else mergeAttendance([{name:label,status:"attended"}]);}
        else if(entry?.status==="attended")entry.status="pending";
        renderAttendance();
      }
    }
    visibility();save();
  }
  byId("controlName").addEventListener("input",edit);
  byId("controlName").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();byId("confirmControl").click();e.target.blur();}});
  byId("confirmControl").onclick=()=>{if(busy||!val("controlName"))return;if(window.TurnoutSaveNotes&&!window.TurnoutSaveNotes())return;controlLocked=true;save("Control confirmed.");};
  byId("unlockControl").onclick=()=>{if(busy)return;if(window.TurnoutSaveNotes&&!window.TurnoutSaveNotes())return;controlLocked=false;save("Control unlocked.");byId("controlName").focus();};
  form.addEventListener("input",e=>{if(e.target.tagName!=="SELECT"&&e.target.type!=="date")edit(e);});
  form.addEventListener("change",e=>{if(e.target.tagName==="SELECT"||e.target.type==="date")edit(e);});
  form.addEventListener("submit",e=>{e.preventDefault();if(!busy&&save())document.querySelector('nav button[data-page="responders"]').click();});
  window.addEventListener("turnoutResponseUpdated",()=>{const old=val("firstCfaDetail");refreshCfaDetail(old);if(old&&old!==val("firstCfaDetail")&&draftId&&!busy)save("First on scene detail updated.");});
  document.getElementById("clearEvent").onclick=()=>{
    if(busy||!confirm("Clear the current draft and its responders? Saved turnouts will not be removed."))return;
    try{
      const old=draftId;localStorage.removeItem(key);++loadToken;reset();media=[];mediaError=false;showMedia();form.hidden=true;
      window.dispatchEvent(new Event("turnoutEventUpdated"));status.textContent="Draft cleared.";
      if(old)M.erase(M.draftKey(old)).catch(()=>{status.textContent="Draft cleared, but image storage could not be cleaned.";});
    }catch{status.textContent="Unable to clear draft.";}
  };
  window.addEventListener("homeBrigadeUpdated",()=>{if(draftId&&roleSource==="pager"&&!busy){refreshRole();save();}});
  window.TurnoutEvent={busy:()=>busy,mediaError:()=>mediaError,updateNotes:(id,notes,injuries)=>{
    if(id!==draftId||busy)return false;
    set("notes",notes);set("injuryNotes",injuries);return save();
  }};
  const old=C.read(key,{});
  reset(old);
  if(old.id||old.number||old.address){form.hidden=false;if(!draftId)save();const before=val("role");refreshRole();if(val("role")!==before)save();updateSummary();}
  updateImages();
})();
