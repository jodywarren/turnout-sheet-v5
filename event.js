(() => {
  const C = window.TurnoutCore, M = window.TurnoutMedia;
  const key = "turnoutDemoIncident", form = document.getElementById("eventForm");
  const status = document.getElementById("eventStatus");
  const pagerImages = document.getElementById("pagerImages"), photos = document.getElementById("incidentPhotos");
  const screenshot = document.getElementById("addPagerScreenshot"), manual = document.getElementById("manualEvent");
  const cameraInput = document.getElementById("cameraInput");
  const photoInput = document.getElementById("photoInput"), vehicleList = document.getElementById("vehicleList");
  let draftId = null, pagerData = null, roleSource = "", vehicles = [], media = [], busy = false, mediaError = false, loadToken = 0;
  const fileInput = document.createElement("input");
  fileInput.type = "file"; fileInput.accept = "image/*"; fileInput.hidden = true;
  screenshot.after(fileInput);
  const fields = ["number","date","time","address","callType","areaCode","dispatchFamily","dispatchCode","role","notes","injuryNotes","controlName","weather","structureType","structureArea","structureNotes","alarmType","alarmZone","alarmNotes"];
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
    return {id:draftId,...Object.fromEntries(fields.map(f=>[f,val(f)])),roleSource,pager:pagerData,agencies:collectAgencies(),controller:controller(),vehicles};
  }
  const correction = document.getElementById("eventCorrections");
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
    document.getElementById("eventWhen").textContent=C.when(collect())||"Not recorded";
    document.getElementById("eventRoleText").textContent=val("role")||"Not selected";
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
    const tokens = new Set(String(raw||"").toUpperCase().match(/[A-Z0-9]+/g)||[]);
    const alert=parsed.alertAreaCode||"", old=new Set(parsed.paged||[]);
    const matches = x => {
      const a=String(x||"").toUpperCase();
      return a && (alert===a || (alert.startsWith(a)&&/^\d{1,2}$/.test(alert.slice(a.length))) || tokens.has("C"+a) || old.has(a));
    };
    const brigadeIds=new Set(), stationIds=[];
    C.list("turnoutDemoBrigades").forEach(b=>{if(matches(b.code))brigadeIds.add(C.id(b));});
    C.list("turnoutDemoStations").forEach(s=>{if(matches(s.pager)){stationIds.push(s.id);brigadeIds.add(s.brigadeId);}});
    return {brigadeIds:[...brigadeIds],stationIds,alert};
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
    const names=C.list("turnoutDemoBrigades").filter(b=>pagerData?.brigadeIds?.includes(C.id(b))).map(b=>b.name);
    document.getElementById("pagedBrigades").textContent=names.length?"Paged brigades: "+names.join(", "):"";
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
    input.value=v[k]||"";
    input.addEventListener(opts?"change":"input",()=>{
      v[k]=k==="rego"?input.value.toUpperCase():input.value;
      if(k==="rego")input.value=v[k];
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
    vehicles=Array.isArray(e.vehicles)?e.vehicles:[];
    for(const f of fields)set(f,e[f]);
    if(!e.areaCode && e.pager?.alert)set("areaCode",e.pager.alert);
    if(!e.dispatchCode && e.pager?.dispatchCode)set("dispatchCode",e.pager.dispatchCode);
    restoreAgencies(e);renderVehicles();
    openType();correction.open=false;updateSummary();
  }
  function lock(value) {
    busy=value;screenshot.disabled=value;manual.disabled=value;
    Array.from(form.elements).forEach(x=>x.disabled=value);
  }
  manual.onclick=()=>{form.hidden=false;correction.open=true;field("number").focus();status.textContent="Enter the incident details.";window.dispatchEvent(new Event("turnoutManualOpened"));};
  screenshot.onclick=()=>{
    if(busy)return;
    if(draftId && !confirm("Start a new incident and replace the current draft?"))return;
    fileInput.value="";fileInput.click();
  };
  fileInput.onchange=async()=>{
    const file=fileInput.files?.[0];if(!file||busy)return;
    const previous=C.read(key,{}), priorId=draftId, newId=crypto.randomUUID();
    lock(true);
    try {
      const original=M.item(file,"pager");
      await M.write(M.draftKey(newId),[original]);
      let parsed={}, warning="";
      try{
        const {readScreenshot,parsePager}=await import("./pager.js?v=6500");
        const result=await readScreenshot(file,m=>status.textContent=m);
        if(!result.text)throw Error("No readable pager message");
        parsed=parsePager(result.text,"");
        warning=parsed.warning||"";
        if(!parsed.event&&!parsed.address)warning="Check details manually. The pager could not be read reliably.";
        parsed.raw=result.text;
      }catch{warning="Screenshot saved. Unable to read the message. Enter details manually.";}
      reset({id:newId,number:parsed.event||"",date:parsed.date||"",time:String(parsed.time||"").slice(0,5),address:parsed.address||"",callType:parsed.dispatch||"",areaCode:parsed.alertAreaCode||"",dispatchFamily:parsed.incidentFamily||"",dispatchCode:parsed.dispatchCode||"",roleSource:"pager",pager:{...matchBrigades(parsed.raw,parsed),dispatchCode:parsed.dispatchCode||"",warning}});
      refreshRole();form.hidden=false;correction.open=!val("role")||!val("time")||!val("date");
      if(!save(warning||"Screenshot read. Check the details and response.")){
        await M.erase(M.draftKey(newId)).catch(()=>{});
        reset(previous);updateImages();return;
      }
      ++loadToken;media=[original];mediaError=false;showMedia();
      if(priorId)M.erase(M.draftKey(priorId)).catch(()=>{});
    }catch{status.textContent="Unable to store the screenshot. The previous draft has not been replaced.";}
    finally{lock(false);fileInput.value="";}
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
    const name=e.target.name;
    if(name==="controlName"&&window.TurnoutSaveNotes&&!window.TurnoutSaveNotes()){status.textContent="Save your Send notes before editing the control name.";return;}
    if(name==="time"){
      const d=val("time").replace(/\D/g,"").slice(0,4);set("time",d.length>2?d.slice(0,2)+":"+d.slice(2):d);
    }
    if(name==="areaCode"){set("areaCode",val("areaCode").toUpperCase());roleSource="pager";refreshRole();}
    if(name==="role")roleSource="manual";
    if(name==="controllerAgency")["controllerName","controllerAgencyName","controllerNumber","controllerStation"].forEach(f=>set(f,""));
    if(name?.endsWith("Status")&&!attended(val(name))){
      const k=name.slice(0,-6);set(contactName(k),"");
      ["Number","Station","Phone"].forEach(f=>set(k+f,""));
    }
    visibility();save();
  }
  document.getElementById("controlName").addEventListener("input",edit);
  document.getElementById("controlName").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();e.target.blur();}});
  form.addEventListener("input",e=>{if(e.target.tagName!=="SELECT"&&e.target.type!=="date")edit(e);});
  form.addEventListener("change",e=>{if(e.target.tagName==="SELECT"||e.target.type==="date")edit(e);});
  form.addEventListener("submit",e=>{
    e.preventDefault();if(busy)return;
    const issues=C.eventIssues(collect()).filter(x=>x!=="Enter an event number or address."||!(val("number")||val("address")));
    if(issues.length){if(issues.some(x=>/Primary or Support|valid time/.test(x)))correction.open=true;status.textContent=issues.join(" ");return;}
    if(save())document.querySelector('nav button[data-page="responders"]').click();
  });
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
  if(old.id||old.number||old.address){form.hidden=false;if(!draftId)save();const before=val("role");refreshRole();if(val("role")!==before)save();correction.open=!val("role")||!val("time")||!val("date");updateSummary();}
  updateImages();
})();
