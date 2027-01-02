(() => {
  const C = window.TurnoutCore, M = window.TurnoutMedia;
  const key = "turnoutDemoIncident", form = document.getElementById("eventForm");
  const status = document.getElementById("eventStatus");
  const pagerImages = document.getElementById("pagerImages");
  const screenshot = document.getElementById("addPagerScreenshot");
  const manualButton=document.getElementById("enterManualEvent"), basics=document.getElementById("incidentBasics");
  const D=window.TurnoutDirectory;
  const vehicleList = document.getElementById("vehicleList");
  let draftId = null, pagerData = null, roleSource = "", vehicles = [], media = [], busy = false, mediaError = false, loadToken = 0;
  let controlLocked=false, debrief="", aar="", attendance=[], manualMode=false, incidentKind="", vehicleMode="", patients=[], noPatient=false;
  const byId=id=>document.getElementById(id);
  const fileInput = document.createElement("input");
  fileInput.type = "file"; fileInput.accept = "image/*"; fileInput.hidden = true;
  screenshot.after(fileInput);
  const fields = ["number","date","time","address","callType","areaCode","dispatchFamily","dispatchCode","role","notes","injuryNotes","controlName","weather","structureType","structureArea","structureNotes","alarmType","alarmZone","alarmNotes","firstOnScene","firstCfaDetail"];
  const agencyKeys = ["police","ambulance","frv","ses","council","other"];
  const field = name => form.elements.namedItem(name);
  const val = name => field(name)?.value.trim() || "";
  const set = (name,value) => { if (field(name)) field(name).value = typeof value === "string" ? value : ""; };
  const contactName = k => k === "other" ? "otherContactName" : k+"Name";
  const attended = value => value==="Notified and attended";
  function collectAgencies() {
    return Object.fromEntries(agencyKeys.map(k=>{
      const a = {status:val(k+"Status")};
      if(k === "other") a.name = val("otherAgencyName");
      if(k === "council") a.area=val("councilArea");
      if(attended(a.status)) {
        a[k === "other" ? "contactName" : "name"] = val(contactName(k));
        for(const f of ["Number","Station","Phone"]) a[f.toLowerCase()] = val(k+f);
      }
      return [k,a];
    }));
  }
  function controller() {
    const agency = val("controllerAgency");
    return {agency, ...(agency && !["Unknown","Police"].includes(agency) ? {name:val("controllerName"),...(agency==="Other"?{agencyName:val("controllerAgencyName")}:{})}: {})};
  }
  function visibility() {
    for(const k of agencyKeys){
      const panel=byId(k+"AttendanceDetails"), show=attended(val(k+"Status"))&&(k!=="other"||Boolean(val("otherAgencyName")));
      if(show&&panel.hidden)panel.open=true;
      panel.hidden=!show;
    }
    const policeMva=incidentKind==="mva"&&attended(val("policeStatus"));
    byId("policeContactPrompt").hidden=!policeMva;
    byId("noPatient").checked=noPatient;
    byId("patientList").hidden=byId("addPatient").hidden=noPatient;
    const a = val("controllerAgency");
    document.getElementById("controllerDetails").hidden = !a || ["Unknown","Police"].includes(a);
    document.getElementById("controllerOtherDetails").hidden = a!=="Other";
    if(a==="Other")byId("controllerDetails").open=true;
  }
  function restoreAgencies(e) {
    for(const k of agencyKeys) {
      const a=e.agencies?.[k]||{};
      set(k+"Status",a.status); set(contactName(k),k==="other"?a.contactName:a.name);
      for(const f of ["Number","Station","Phone"]) set(k+f,a[f.toLowerCase()]);
    }
    set("otherAgencyName",e.agencies?.other?.name);set("councilArea",e.agencies?.council?.area);
    for(const f of ["Agency","AgencyName","Name"]) set("controller"+f,e.controller?.[f[0].toLowerCase()+f.slice(1)]);
    // Migrate older controller police contact details into the single contact.
    if(e.controller?.agency==="Police"){
      for(const [suffix,key] of [["Name","name"],["Number","number"],["Station","station"]])if(!val("police"+suffix))set("police"+suffix,e.controller[key]);
      set("policeStatus","Notified and attended");
    }
    visibility();
    document.getElementById("agencyDetails").open = false;
  }
  function collect() {
    return {id:draftId,directoryBrigadeId:C.homeId(),...Object.fromEntries(fields.map(f=>[f,val(f)])),controlLocked,debrief,aar,attendance,manualMode,incidentKind,vehicleMode,patients,noPatient,roleSource,pager:pagerData,agencies:collectAgencies(),controller:controller(),vehicles,weather:val("role")==="Support"?"":val("weather"),firstCfaDetail:val("firstOnScene")==="CFA"?val("firstCfaDetail"):""};
  }
  function button(label,fn,cls=""){const b=document.createElement("button");b.type="button";b.textContent=label;b.className=cls;b.onclick=fn;return b;}
  function unknownButton(input){
    const b=button("Unknown",()=>{input.value="Unknown";input.dispatchEvent(new Event("input",{bubbles:true}));},"unknown-number");
    b.setAttribute("aria-label","Mark "+(input.getAttribute("aria-label")||input.labels?.[0]?.textContent||"number")+" unknown");
    return b;
  }
  for(const id of ["policeNumber","policePhone","sesPhone","councilPhone"]){
    const input=byId(id);input.after(unknownButton(input));
  }
  function selectState(id,prefix="",required=true){
    const select=byId(id), selected=select.value;
    for(const o of select.options){if(!o.dataset.label)o.dataset.label=o.textContent;const value=o.value;o.value=value;o.textContent=value&&value===selected&&prefix?prefix+" - "+o.dataset.label:o.dataset.label;}
    select.classList.toggle("confirmed",Boolean(selected));select.classList.toggle("attention",required&&!selected);
  }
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
  const contactKey=name=>({"POLICE":"police","AMBULANCE":"ambulance","AMBULANCE VICTORIA":"ambulance","FRV":"frv","SES":"ses","COUNCIL":"council"}[name.toUpperCase()]||(val("otherAgencyName")&&val("otherAgencyName").toUpperCase()===name.toUpperCase()?"other":""));
  function labelName(name){const names={CGROV:"GROV",CFRES:"FRES",CMTDU:"MTDU",CCONN:"CONN",GROVEDALE:"GROV","FRESHWATER CREEK":"FRES","MOUNT DUNEED":"MTDU",AFP:"Police",AFPR:"Police",AV:"Ambulance Victoria",POLICE:"Police",AMBULANCE:"Ambulance Victoria","AMBULANCE VICTORIA":"Ambulance Victoria",FRV:"FRV",SES:"SES",COUNCIL:"Council"};const v=name.trim();return names[v.toUpperCase()]||(/^[a-z]{4}$/i.test(v)?v.toUpperCase():v);}
  function renderAttendance(){
    const root=byId("pagedChips");root.replaceChildren();
    for(const entry of attendance){
      const row=document.createElement("div");row.className="agency-chip "+(entry.status==="attended"?"confirmed":"attention");
      const select=button(entry.name+(entry.status==="attended"?" ✓":""),()=>{
        const k=contactKey(entry.name);
        if(entry.status==="attended"){
          if(k){const panel=byId(k+"AttendanceDetails");panel.open=true;panel.scrollIntoView({block:"nearest",behavior:"smooth"});}
          return;
        }
        entry.status="attended";
        if(k&&entry.status==="attended"){set(k+"Status","Notified and attended");byId(k+"AttendanceDetails").open=true;if(k==="ambulance"&&!patients.length&&!noPatient){patients.push({id:crypto.randomUUID()});renderPatients();}}
        else if(k&&val(k+"Status")==="Notified and attended")set(k+"Status","");
        visibility();renderAttendance();refreshCfaDetail();save();
      },"chip-label");
      select.setAttribute("aria-pressed",String(entry.status==="attended"));select.setAttribute("aria-label",entry.name+(entry.status==="attended"?" attended":" confirm attendance"));
      const remove=button("×",()=>{if(entry.name==="Police"&&(val("controllerAgency")==="Police"||val("firstOnScene")==="Police")){status.textContent="Change who controlled or arrived first before removing Police.";return;}if(entry.status==="attended"&&!confirm("Remove "+entry.name+" from attending agencies?"))return;attendance=attendance.filter(a=>a!==entry);const k=contactKey(entry.name);if(k&&val(k+"Status")==="Notified and attended")set(k+"Status","");visibility();renderAttendance();refreshCfaDetail();save();},"chip-remove");
      remove.setAttribute("aria-label","Remove "+entry.name);row.append(select,remove);root.append(row);
    }
  }
  function selectAgency(name, persist=true){
    const existing=attendance.find(a=>a.name.toUpperCase()===name.toUpperCase());
    if(existing)existing.status="attended";else attendance.push({name,status:"attended"});
    const k=contactKey(name);
    if(k){set(k+"Status","Notified and attended");byId(k+"AttendanceDetails").open=true;}
    if(k==="ambulance"&&!patients.length&&!noPatient){patients.push({id:crypto.randomUUID()});renderPatients();}
    byId("agencyDetails").open=false;visibility();renderAttendance();refreshCfaDetail();if(persist)save();
  }
  document.querySelectorAll("[data-agency]").forEach(b=>b.onclick=()=>selectAgency(b.dataset.agency));
  function renderPatients(){
    const root=byId("patientList");root.replaceChildren();
    patients.forEach((patient,i)=>{
      const card=document.createElement("div");card.className="patient-card";
      const h=document.createElement("strong");h.textContent="Patient "+(i+1);card.append(h);
      for(const key of ["name","gender","age"]){
        const label=document.createElement("label");label.textContent=key==="name"?"Patient name":key==="gender"?"Gender":"Age";
        const input=document.createElement(key==="gender"?"select":"input");input.id="patient-"+patient.id+"-"+key;label.htmlFor=input.id;
        if(key==="gender"){input.add(new Option("Select gender",""));for(const v of ["Female","Male","Other","Unknown"])input.add(new Option(v,v));}else {
          input.placeholder=key==="name"?"Name":"Age";
          if(key==="name"){input.dataset.nameInput="";input.autocapitalize="words";}
          if(key==="age")input.inputMode="numeric";
        }
        input.value=patient[key]||"";input.classList.toggle("field-needed",!input.value);input.classList.toggle("field-filled",!!input.value);
        input.addEventListener(key==="gender"?"change":"input",event=>{event.stopPropagation();patient[key]=input.value;input.classList.toggle("field-filled",!!input.value.trim());input.classList.toggle("field-needed",!input.value.trim());save();});
        card.append(label,input);if(key==="age")card.append(unknownButton(input));
      }
      card.append(button("Remove patient",()=>{if(!confirm("Remove this patient record?"))return;patients=patients.filter(p=>p!==patient);renderPatients();save();}));root.append(card);
    });
  }
  byId("addPatient").onclick=()=>{patients.push({id:crypto.randomUUID()});renderPatients();save();};
  byId("noPatient").onchange=()=>{noPatient=byId("noPatient").checked;if(!noPatient&&!patients.length)patients.push({id:crypto.randomUUID()});renderPatients();visibility();save();};
  function mergeAttendance(items){for(const item of items||[])if(!attendance.some(a=>a.name.toUpperCase()===item.name.toUpperCase()))attendance.push({...item});}
  byId("addAgency").onclick=()=>{const input=byId("addAgencyName"), name=labelName(input.value).slice(0,80);if(!name)return;input.value="";if(contactKey(name)){selectAgency(name);return;}mergeAttendance([{name,status:"pending"}]);renderAttendance();save();};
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
  function ensureVehicle(){if(!vehicles.length)vehicles.push({id:crypto.randomUUID()});}
  function setVehicleMode(mode){vehicleMode=mode;if(mode==="details")ensureVehicle();renderVehicles();renderType();visibility();save();}
  byId("mvaEnterDetails").onclick=()=>setVehicleMode("details");
  byId("mvaNoDetails").onclick=()=>setVehicleMode("none");
  function renderType() {
    const mva=incidentKind==="mva", ready=!!incidentKind&&(!mva||C.vehicleIssues(collect()).length===0);
    byId("incidentTypeOptions").hidden=!!incidentKind;
    const locked=byId("incidentTypeLocked");
    locked.hidden=!incidentKind;locked.classList.toggle("attention",!ready);locked.classList.toggle("confirmed",ready);
    byId("incidentTypeChoice").classList.toggle("attention",!ready);
    byId("incidentTypeChoice").classList.toggle("confirmed",ready);
    byId("incidentTypeName").textContent=mva&&vehicleMode==="none"?"MVA · No vehicle details required":({mva:"MVA",structure:"Structure",alarm:"Alarm",other:"Other incident"})[incidentKind]||"";
    byId("mvaDecision").hidden=!mva||vehicleMode==="none";
    byId("mvaEnterDetails").hidden=vehicleMode==="details";
    byId("mvaPanel").hidden=!mva||vehicleMode!=="details";
    for(const type of ["structure","alarm"])byId(type+"Panel").hidden=incidentKind!==type;
  }
  typeTabs.forEach(tab=>tab.addEventListener("click",()=>{
    incidentKind=tab.dataset.detail;
    if(incidentKind==="mva"){vehicleMode="details";ensureVehicle();renderVehicles();}
    renderType();visibility();save();
  }));
  byId("unlockIncidentType").onclick=()=>{incidentKind="";vehicleMode="";renderType();visibility();save();};
  function updateSummary() {
    const e=collect();
    manualButton.textContent=draftId?"Edit event details":"Enter event details manually";
    byId("weatherBlock").hidden=e.role!=="Primary";
    selectState("eventWeather","Weather",e.role==="Primary");
    selectState("firstOnScene","First on scene",e.role==="Primary");
    selectState("firstCfaDetail","",false);
    selectState("controllerAgency","Incident controlled by",e.role==="Primary");
    byId("eventNotesLabel").textContent="Event notes"+(e.notes?" ✓":" · required");
    byId("eventNotesPanel").classList.toggle("confirmed",Boolean(e.notes));byId("eventNotesPanel").classList.toggle("attention",!e.notes);
    C.fillIssues(byId("eventMissing"),C.eventIssues(e));
    for(const k of agencyKeys){const panel=byId(k+"AttendanceDetails");if(panel.hidden)continue;const label=({police:"Police",ambulance:"AV",ses:"SES",council:"Council",frv:"FRV",other:"Other agency"})[k];const complete=!C.agencyIssues(e).some(v=>v.startsWith(label));panel.classList.toggle("confirmed",complete);panel.classList.toggle("attention",!complete);}

    renderChoices();
    // Optional details stay neutral until entered; required manual fields get
    // a red border without turning every unused optional control red.
    const required=new Set(["number","address","date","time","role"]);
    for(const field of Array.from(form.elements)){
      if(!field.name||field.type==="hidden"||!["INPUT","SELECT","TEXTAREA"].includes(field.tagName)||field.classList.contains("state-select")||field.name==="controlName")continue;
      const value=String(field.value||"").trim(),needed=required.has(field.name);
      const valid=field.name==="time"?C.validTime(value):Boolean(value);
      field.classList.toggle("field-filled",valid);field.classList.toggle("field-needed",needed&&!valid);
    }
    renderType();
  }
  function save(message = "") {
    if(!window.TurnoutDirectory.active())return false;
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
  function refreshRole() { if(C.homeId()&&roleSource === "pager") set("role",C.primaryRole(val("areaCode"),C.homeId())); }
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
    if(pagerData&&!media.some(x=>x.kind==="pager")&&!busy&&!mediaError) pagerImages.textContent="";
    const present=media.some(x=>x.kind==="pager");
    screenshot.classList.toggle("confirmed",present);
    screenshot.classList.toggle("attention",!present);
    screenshot.textContent=present?"Add pager screenshot ✓":"Add pager screenshot";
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
    if(opts){
      const blank=new Option(label,"");blank.disabled=true;blank.hidden=true;input.add(blank);
      opts.forEach(o=>input.add(new Option(o,o)));
    }
    else {
      input.type=k==="phone"?"tel":"text";input.placeholder="";
      if(k==="rego")input.autocapitalize="characters";
      if(k==="driver"){input.dataset.nameInput="";input.autocapitalize="words";}
      if(k==="phone")input.inputMode="tel";
      if(k==="occupants"){input.type="number";input.inputMode="numeric";input.min="0";input.step="1";}
    }
    input.value=v[k]||"";input.classList.toggle("field-filled",Boolean(input.value));input.classList.toggle("field-needed",k!=="occupants"&&!input.value);
    input.addEventListener(opts?"change":"input",()=>{
      v[k]=k==="rego"?input.value.toUpperCase():k==="driver"?C.capName(input.value):k==="occupants"&&(!Number.isInteger(input.valueAsNumber)||input.valueAsNumber<0)?"":input.value;
      if(k==="rego")input.value=v[k];
      input.classList.toggle("field-filled",Boolean(input.value.trim()));input.classList.toggle("field-needed",k!=="occupants"&&!input.value.trim());
      if(k==="make"){v.model="";v.otherMake="";v.otherModel="";renderVehicles();}
      if(k==="model"){v.otherModel="";renderVehicles();}
      save();
    });
    // Vehicle controls have their own event listener, not generic form edits.
    input.addEventListener("input",e=>e.stopPropagation());
    input.addEventListener("change",e=>e.stopPropagation());
    p.append(l,input);if(k==="phone")p.append(unknownButton(input));card.append(p);
  }
  function renderVehicles() {
    vehicleList.replaceChildren();
    vehicles.forEach((v,i)=>{
      const card=document.createElement("div");card.className="vehicle-card";
      const h=document.createElement("h4");h.textContent="Vehicle "+(i+1);card.append(h);
      const common=["Toyota","Nissan","Ford","Mitsubishi","Subaru","Mazda"];
      const makes=[...common.filter(x=>x in window.TurnoutVehicles),...Object.keys(window.TurnoutVehicles).filter(x=>x!=="Other"&&!common.includes(x)).sort(),"Other","Unknown"];
      makeInput(card,v,"make","Make",makes);
      if(v.make==="Other")makeInput(card,v,"otherMake","Enter make");
      if(v.make && !["Other","Unknown"].includes(v.make))makeInput(card,v,"model","Model",[...(window.TurnoutVehicles[v.make]||[]),"Other","Unknown"]);
      if(v.make==="Other" || v.model==="Other")makeInput(card,v,"otherModel","Enter model");
      makeInput(card,v,"rego","Rego");
      makeInput(card,v,"state","State",["VIC","NSW","QLD","SA","WA","TAS","NT","ACT","Unknown"]);
      makeInput(card,v,"driver","Driver name");
      makeInput(card,v,"phone","Driver contact number");
      makeInput(card,v,"occupants","Other occupants (optional)");
      const b=document.createElement("button");b.type="button";b.textContent="Remove vehicle";
      b.onclick=()=>{if(confirm("Remove this vehicle?")){vehicles=vehicles.filter(x=>x.id!==v.id);renderVehicles();save();}};
      card.append(b);vehicleList.append(card);
    });
  }
  function reset(e={}) {
    form.reset();draftId=e.id||null;pagerData=e.pager||null;roleSource=e.roleSource||"manual";
    incidentKind=Object.hasOwn(e,"incidentKind")?e.incidentKind:(C.kindOf(e)||(e.vehicles?.length?"mva":""));
    patients=Array.isArray(e.patients)?e.patients.map(p=>({...p})):[];noPatient=e.noPatient===true;
    vehicles=Array.isArray(e.vehicles)?e.vehicles:[];vehicleMode=e.vehicleMode||(vehicles.length?"details":"");
    if(incidentKind==="mva"&&vehicleMode==="details")ensureVehicle();
    controlLocked=e.controlLocked===true;debrief=e.debrief||"";aar=e.aar||"";
    attendance=Array.isArray(e.attendance)?e.attendance.map(a=>({...a})):C.attendanceLabels(pagerData?.paged||C.list("turnoutDemoBrigades").filter(b=>pagerData?.brigadeIds?.includes(C.id(b))).map(b=>b.code),C.homeId());
    for(const f of fields)set(f,e[f]);
    if(!e.areaCode && e.pager?.alert)set("areaCode",e.pager.alert);
    if(!e.dispatchCode && e.pager?.dispatchCode)set("dispatchCode",e.pager.dispatchCode);
    restoreAgencies(e);
    for(const [name,k] of [["Police","police"],["Ambulance Victoria","ambulance"],["FRV","frv"],["SES","ses"],["Council","council"]])if(e.agencies?.[k]?.status==="Notified and attended"||(k==="police"&&e.controller?.agency==="Police")){
      const found=attendance.find(a=>a.name===name);if(found)found.status="attended";else attendance.push({name,status:"attended"});
    }
    manualMode=e.manualMode===true;basics.open=manualMode||Boolean(e.id&&(!e.number||!e.address||!e.date||!C.validTime(e.time)||!e.role));refreshCfaDetail(e.firstCfaDetail||"");renderAttendance();renderVehicles();renderPatients();renderType();visibility();updateSummary();
  }
  function lock(value) {
    busy=value;screenshot.disabled=value;manualButton.disabled=value;byId("confirmControl").disabled=value;byId("unlockControl").disabled=value;
    Array.from(form.elements).forEach(x=>x.disabled=value);
  }
  manualButton.onclick=()=>{
    if(busy||!D.active())return;
    if(!draftId){
      const previous=C.read(key,{});
      reset({id:crypto.randomUUID(),manualMode:true,roleSource:"manual"});
      form.hidden=false;
      if(!save("Enter the event details, then complete the report.")){reset(previous);form.hidden=!previous.id;return;}
    }else if(!pagerData&&!manualMode){
      manualMode=true;save("Enter the event details manually.");
    }
    basics.open=true;field("number")?.focus();
    manualButton.textContent="Edit event details";
  };
  screenshot.onclick=()=>{if(busy||!D.active())return;fileInput.value="";fileInput.click();};
  async function scan(blob){
    const {readScreenshot,parsePager}=await import("./pager.js?v=6540");
    const result=await readScreenshot(blob,m=>status.textContent=m);
    const parsed=result.text?parsePager(result.text,""):{};
    return {parsed,crop:result.crop||null,warning:parsed.warning||(!parsed.event||!parsed.address?"Pager not fully read. Add the pager screenshot again.":"")};
  }
  function parsedFields(parsed){return {number:parsed.event||"",date:parsed.date||"",time:String(parsed.time||"").slice(0,5),address:parsed.address||"",callType:parsed.dispatch||"",areaCode:parsed.alertAreaCode||"",dispatchFamily:parsed.incidentFamily||"",dispatchCode:parsed.dispatchCode||"",incidentKind:C.kindOf({dispatchFamily:parsed.incidentFamily,callType:[parsed.dispatch,parsed.messageText].filter(Boolean).join(" ")})};}
  fileInput.onchange=async()=>{
    const file=fileInput.files?.[0];if(!file||busy)return;
    if(!await window.TurnoutDirectory.check()){fileInput.value="";return;}
    if(busy)return;
    const approvedBrigade=C.homeId();
    const previous=C.read(key,{}),priorId=draftId,previousMedia=media.slice();
    let newId=crypto.randomUUID(),staged=false,committed=false;
    lock(true);
    try{
      const original=M.item(file,"pager");
      // Offline photos can be retained without invoking the internet-hosted OCR engine.
      if(!D.online()){
        if(priorId&&!confirm("Attach this pager screenshot to the current incident? Confirm it is the correct job."))return;
        newId=priorId||newId;
        await M.write(M.draftKey(newId),[...previousMedia.filter(x=>x.kind!=="pager"),original]);staged=true;
        const pager={...(previous.pager||{}),warning:"Screenshot attached without OCR. Confirm event details manually."};
        reset(priorId?{...previous,pager,manualMode:true}:{id:newId,pager,manualMode:true,roleSource:"manual"});
        form.hidden=false;basics.open=true;
        if(C.homeId()!==approvedBrigade||!save("Screenshot attached. Enter or verify the event details manually."))throw Error("Access or storage changed");
        committed=true;++loadToken;media=[...previousMedia.filter(x=>x.kind!=="pager"),original];mediaError=false;showMedia();return;
      }
      let parsed={},warning="";
      try{const result=await scan(file);parsed=result.parsed;warning=result.warning;if(result.crop)original.crop=result.crop;}
      catch{warning="Unable to read the pager. Enter event details manually.";}
      if(!window.TurnoutDirectory.active()||C.homeId()!==approvedBrigade){status.textContent="Access changed. Previous draft kept.";return;}
      const next=parsedFields(parsed);
      // A failed re-upload must not destroy an existing turnout.
      if(priorId&&(!next.number||!next.address||!next.date||!C.validTime(next.time))){
        status.textContent="Pager not fully read. Existing turnout kept. Add the screenshot again.";return;
      }
      const same=Boolean(priorId&&previous.number&&next.number===previous.number);
      if(priorId&&!same&&!confirm("Start a new turnout? The current unsaved draft will be replaced.")){
        status.textContent="Existing turnout kept.";return;
      }
      const match=matchBrigades(parsed.raw,parsed);
      const pager={...match,dispatchCode:parsed.dispatchCode||"",warning};
      const nextAttendance=C.attendanceLabels(match.paged,C.homeId());
      if(same){
        newId=priorId;
        // Store new screenshot first. The old draft stays recoverable if saving fails.
        await M.write(M.draftKey(newId),[...previousMedia.filter(x=>x.kind!=="pager"),original]);staged=true;
        const merged=(previous.attendance||[]).map(a=>({...a}));
        const formerlyPaged=new Set(C.attendanceLabels(previous.pager?.paged||[],C.homeId()).map(a=>a.name));
        for(const a of nextAttendance)if(!formerlyPaged.has(a.name)&&!merged.some(b=>b.name===a.name))merged.push(a);
        reset({...previous,...next,incidentKind:previous.incidentKind||next.incidentKind,roleSource:"pager",pager,attendance:merged});
      }else{
        await M.write(M.draftKey(newId),[original]);staged=true;
        reset({id:newId,...next,roleSource:"pager",manualMode:!next.number||!next.address||!next.date||!C.validTime(next.time),pager,attendance:nextAttendance});
      }
      refreshRole();form.hidden=false;
      if(!val("role")||!val("number")||!val("address")||!val("date")||!C.validTime(val("time")))basics.open=true;
      if(C.homeId()!==approvedBrigade||!save(warning||"")){
        if(same)await M.write(M.draftKey(newId),previousMedia).catch(()=>{});
        else await M.erase(M.draftKey(newId)).catch(()=>{});
        staged=false;reset(previous);form.hidden=!previous.id;updateImages();return;
      }
      committed=true;++loadToken;media=same?[...previousMedia.filter(x=>x.kind!=="pager"),original]:[original];mediaError=false;showMedia();
      if(priorId&&!same)M.erase(M.draftKey(priorId)).catch(()=>{});
    }catch{
      if(staged&&!committed){
        if(newId===priorId)await M.write(M.draftKey(newId),previousMedia).catch(()=>{});
        else await M.erase(M.draftKey(newId)).catch(()=>{});
      }
      if(!committed){reset(previous);form.hidden=!previous.id;media=previousMedia;showMedia();}
      status.textContent="Unable to store the screenshot. Previous draft kept.";
    }
    finally{lock(false);fileInput.value="";}
  };
  document.getElementById("addVehicle").onclick=()=>{if(busy)return;vehicles.push({id:crypto.randomUUID()});renderVehicles();save();};
  function edit(e) {
    if(busy)return;
    const name=e.target.name;if(!name)return;
    if(name==="controlName"&&controlLocked)return;
    if(name==="controlName"&&window.TurnoutSaveNotes&&!window.TurnoutSaveNotes()){status.textContent="Save your Send notes before editing the control name.";return;}
    if(name==="time"&&e.target.type!=="time"){
      const d=val("time").replace(/\D/g,"").slice(0,4);set("time",d.length>2?d.slice(0,2)+":"+d.slice(2):d);
    }
    if(name==="areaCode"){set("areaCode",val("areaCode").toUpperCase());if(!manualMode||!val("role")){roleSource="pager";refreshRole();}}
    if(name==="role"){roleSource="manual";if(val("role")==="Support")set("weather","");}
    if(name==="firstOnScene"){
      refreshCfaDetail("");
      const agency=({Police:"Police",Ambulance:"Ambulance Victoria",SES:"SES",FRV:"FRV"})[val(name)];
      if(agency)selectAgency(agency,false);
    }
    if(name==="controllerAgency"){
      ["controllerName","controllerAgencyName"].forEach(f=>set(f,""));
      const agency=({Police:"Police","Ambulance Victoria":"Ambulance Victoria",SES:"SES",FRV:"FRV"})[val(name)];
      if(agency)selectAgency(agency,false);
    }
    if(name.endsWith("Status")&&e.target.type!=="hidden"){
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
  byId("confirmControl").onclick=()=>{if(busy||!val("controlName"))return;if(window.TurnoutSaveNotes&&!window.TurnoutSaveNotes())return;controlLocked=true;save();};
  byId("unlockControl").onclick=()=>{if(busy)return;if(window.TurnoutSaveNotes&&!window.TurnoutSaveNotes())return;controlLocked=false;save();byId("controlName").focus();};
  form.addEventListener("input",e=>{if(e.target.tagName!=="SELECT"&&e.target.type!=="date")edit(e);});
  form.addEventListener("change",e=>{if(e.target.tagName==="SELECT"||e.target.type==="date"||e.target.type==="time")edit(e);});
  form.addEventListener("submit",e=>{e.preventDefault();if(!busy&&save())document.querySelector('nav button[data-page="responders"]').click();});
  window.addEventListener("turnoutResponseUpdated",()=>{const old=val("firstCfaDetail");refreshCfaDetail(old);if(old&&old!==val("firstCfaDetail")&&draftId&&!busy)save();});
  document.getElementById("clearEvent").onclick=()=>{
    if(busy||!D.active()||!confirm("Clear the current draft and its responders? Saved turnouts will not be removed."))return;
    try{
      const old=draftId;localStorage.removeItem(key);++loadToken;reset();media=[];mediaError=false;showMedia();form.hidden=true;manualButton.textContent="Enter event details manually";
      window.dispatchEvent(new Event("turnoutEventUpdated"));status.textContent="Draft cleared.";
      if(old)M.erase(M.draftKey(old)).catch(()=>{status.textContent="Draft cleared, but image storage could not be cleaned.";});
    }catch{status.textContent="Unable to clear draft.";}
  };
  window.addEventListener("homeBrigadeUpdated",()=>{if(draftId&&roleSource==="pager"&&!busy&&window.TurnoutDirectory.active()){refreshRole();save();}});
  window.TurnoutEvent={busy:()=>busy,mediaError:()=>mediaError,updateNotes:(id,notes,injuries)=>{
    if(id!==draftId||busy)return false;
    set("notes",notes);if(typeof injuries==="string")set("injuryNotes",injuries);return save();
  }};
  const old=C.read(key,{});
  reset(old);
  if(old.id||old.number||old.address){form.hidden=false;if(!draftId&&window.TurnoutDirectory.active())save();const before=val("role");refreshRole();if(val("role")!==before)save();updateSummary();}
  updateImages();
})();
