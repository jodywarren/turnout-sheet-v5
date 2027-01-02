// Shared local draft, display and validation helpers.
(() => {
  const read = (key, fallback = null) => {
    if(window.TurnoutDirectory.handles(key))return window.TurnoutDirectory.read(key,fallback);
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
  };
  const list = key => Array.isArray(read(key)) ? read(key) : [];
  const id = b => b.id || b.code;
  const homeId = () => {
    const value = read("turnoutHomeBrigade", "");
    return list("turnoutDemoBrigades").some(b => id(b) === value) ? value : "";
  };
  const validTime = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value || "");
  const when = e => [validTime(e?.time) ? e.time + "hrs" : "", /^\d{4}-\d{2}-\d{2}$/.test(e?.date || "") ? e.date.slice(8)+"/"+e.date.slice(5,7)+"/"+e.date.slice(2,4) : ""].filter(Boolean).join(" ");
  const title = e => [e?.areaCode || "", e?.dispatchFamily || e?.callType || "", e?.dispatchCode || ""].filter(Boolean).join(" ");
  const people = r => [...(r?.trucks || []).flatMap(t => t.crew || []), ...(r?.otherResponders?.direct || []), ...(r?.otherResponders?.station || [])];
  const officer = (e,r,members = list("turnoutDemoMembers")) => {
    if (!e?.id || r?.draftId !== e.id) return null;
    const p = [...(r?.trucks || []).flatMap(t => t.crew || []), ...(r?.otherResponders?.direct || [])].find(p => p.memberId && p.memberId === r.oicMemberId);
    return p ? {...p, phone: window.TurnoutDirectory.phone(p.memberId)} : null;
  };
  function primaryRole(area, brigadeId) {
    const a = String(area || "").trim().toUpperCase();
    const b = list("turnoutDemoBrigades").find(b => id(b) === brigadeId);
    if (!b || !/^[A-Z]{4}\d{1,2}$/.test(a)) return "";
    const aliases = [b.code, ...list("turnoutDemoStations").filter(s => s.brigadeId === brigadeId).map(s => s.pager)].filter(Boolean).map(x => x.toUpperCase());
    if(aliases.includes("CONN"))aliases.push("MTDU");
    return aliases.some(x => a === x || (a.startsWith(x) && /^\d{1,2}$/.test(a.slice(x.length)))) ? "Primary" : "Support";
  }
  const arrivalOptions=["Ambulance","CFA","DELWP","FRV","Police","SES","Undetermined"];
  const weatherOptions=["Clear","Cloudy/Overcast","Electrical storm","Fog, mist","Hail","High winds","Rain","Snow, sleet"];
  const validKm=v=>v!==null&&v!==undefined&&String(v).trim()!==""&&Number.isFinite(Number(v))&&Number(v)>=0;
  const controlLabel=s=>{const name=String(s||"").trim();return name?(/\bcontrol$/i.test(name)?name:name+" Control"):"";};
  const capName = v => String(v??"").replace(/(^|[\s\-’'])\p{L}/gu, s=>s.toUpperCase());
  const filled = v => Boolean(String(v??"").trim());
  const injured = r => people(r).some(p=>p.injuryReported===true);
  const kindOf=e=>{
    const text=[e?.dispatchFamily,e?.callType].join(" ").toUpperCase();
    if(/\b(MVA|MVC|VEHICLE (?:ACCIDENT|COLLISION)|CAR (?:ACCIDENT|COLLISION))\b/.test(text))return "mva";
    if(/\b(?:STRUC?\d*|STRUCTURE)\b/.test(text))return "structure";
    if(/\b(?:ALAR\d*|ALARM)\b/.test(text))return "alarm";
    if(/\b(NSTR|INCI)\b|G&S/.test(text))return "other";
    return "";
  };
  function agencyIssues(e){
    const out=[];
    const active=(name)=>(e.attendance||[]).some(a=>a.status==="attended"&&a.name===name);
    const a=e.agencies||{};
    const require=(key,label,fields)=>{for(const [f,name] of fields)if(!filled(a[key]?.[f]))out.push(label+": "+name+" missing.");};
    if(active("Police"))require("police","Police",[["name","name"],["number","badge / ID"],["station","station"],["phone","contact number"]]);
    if(active("SES"))require("ses","SES",[["name","OIC name"],["station","station"],["phone","contact number"]]);
    if(active("Council"))require("council","Council",[["area","council"],["name","contact name"],["phone","contact number"]]);
    if(active("Ambulance Victoria")&&!e.noPatient){
      if(!(e.patients||[]).length)out.push("AV: record patient details or no patient.");
      (e.patients||[]).forEach((p,i)=>{for(const f of ["name","gender","age"])if(!filled(p[f]))out.push("AV patient "+(i+1)+": "+f+" missing.");});
    }
    return out;
  }
  function fillIssues(root,issues){
    if(!root)return;
    root.hidden=!issues.length;root.replaceChildren();
    if(issues.length){const h=document.createElement("strong");h.textContent="Needs attention";const ul=document.createElement("ul");for(const issue of issues){const li=document.createElement("li");li.textContent=issue;ul.append(li);}root.append(h,ul);}
  }
  function vehicleIssues(e){
    const issues=[];
    if(e.incidentKind!=="mva"||e.vehicleMode==="none")return issues;
    if(!e.vehicleMode&&!(e.vehicles||[]).length){issues.push("MVA: select vehicle details or no details required.");return issues;}
      if(!(e.vehicles||[]).length)issues.push("MVA: add vehicle details.");
      (e.vehicles||[]).forEach((v,i)=>{
        const prefix="MVA vehicle "+(i+1)+": ";
        if(!filled(v.make)||(v.make==="Other"&&!filled(v.otherMake)))issues.push(prefix+"make missing.");
        if(v.make!=="Unknown"&&(!(v.make==="Other"||v.model)||((v.model==="Other"||v.make==="Other")&&!filled(v.otherModel))))issues.push(prefix+"model missing.");
        for(const [k,label] of [["rego","rego"],["state","registration state"],["driver","driver name"],["phone","driver contact"]])if(!filled(v[k]))issues.push(prefix+label+" missing.");
      });
        return issues;
  }
  function eventIssues(e) {
    const issues=[];
    if(!e?.id)return ["Start an event."];
    if(!e.pager&&!e.manualMode)issues.push("Add pager screenshot or enter details manually.");
    if(!e.number)issues.push("Event number missing.");
    if(!e.address)issues.push("Incident address missing.");
    if(!e.date||!/^\d{4}-\d{2}-\d{2}$/.test(e.date))issues.push("Date missing.");
    if(!validTime(e.time))issues.push("Time paged missing or invalid.");
    if(!["Primary","Support"].includes(e.role))issues.push("Primary or Support not selected.");
    if(!e.controlName?.trim()||e.controlLocked!==true)issues.push("Confirm control name.");
    if(e.role==="Primary"){
      if(!weatherOptions.includes(e.weather))issues.push("Select weather.");
      if(!arrivalOptions.includes(e.firstOnScene))issues.push("Select who arrived first.");
      if(!e.controller?.agency||["NSW FS","SA FS"].includes(e.controller.agency)||(e.controller.agency==="Other"&&!e.controller.agencyName))issues.push("Select who controlled the incident.");
    }
    if((e.attendance||[]).some(a=>a.status==="pending"))issues.push("Confirm or remove paged brigades and agencies.");
    if(!["mva","structure","alarm","other"].includes(e.incidentKind))issues.push("Confirm incident type.");
    issues.push(...vehicleIssues(e));
    if(!filled(e.notes))issues.push("Enter event notes.");
    issues.push(...agencyIssues(e));
    if(!["Yes","No"].includes(e.debrief))issues.push("Confirm quick debrief.");
    if(!["Yes","No"].includes(e.aar))issues.push("Confirm AAR required.");
    return issues;
  }
  function responseIssues(e,r) {
    const issues=[];
    if(!homeId()||r?.brigadeId!==homeId())issues.push("Verify device access in Setup.");
    if(!e?.id||r?.draftId!==e.id)return [...issues,"Add responders and select the OIC."];
    const fleet=fleetSlots(list("turnoutDemoBrigades"),list("turnoutDemoStations"),list("turnoutDemoAppliances"),r.brigadeId,r.trucks||[]);
    for(const slot of fleet.front)if(!slot.truck&&!(r.noResponse||[]).includes(slot.fleetSlot||slot.applianceId))issues.push(slot.name+": confirm response or did not respond.");
    if(injured(r)&&!filled(r.injuryNotes??e.injuryNotes))issues.push("Enter injury notes.");
    if(!officer(e,r))issues.push("Select OIC beside a responding member.");
    const assigned=people(r).map(p=>p.memberId).filter(Boolean);
    if(new Set(assigned).size!==assigned.length)issues.push("A member is listed more than once.");
    for(const t of r.trucks||[]){
      if(!["Code 1","Code 3"].includes(t.code))issues.push(t.name+": select Code 1 or Code 3.");
      if(!validKm(t.km))issues.push(t.name+": enter one-way kilometres.");
      if((t.crew||[]).length>5)issues.push(t.name+": maximum five crew.");
      if((t.crew||[]).filter(p=>p.driver===true).length!==1)issues.push(t.name+": select one driver.");
      if((t.crew||[]).filter(p=>p.crewLeader===true).length>1)issues.push(t.name+": select only one CL.");
      if(t.delay==="Yes"&&!String(t.delayNotes||"").trim())issues.push(t.name+": enter delay reason.");
    }
    return issues;
  }
  function sendIssues(e,r){return [...eventIssues(e),...responseIssues(e,r)];}
  // Validation messages carry a destination for the Send page. Keep string
  // lists for existing completion and report checks.
  function issueDetails(e,r){
    const eventTarget=msg=>{
      if(msg==="Start an event."||msg.startsWith("Add pager screenshot"))return "enterManualEvent";
      if(msg.startsWith("Event number missing"))return "eventNumber";
      if(msg.startsWith("Incident address missing"))return "eventAddress";
      if(msg.startsWith("Date missing"))return "eventDate";
      if(msg.startsWith("Time paged missing"))return "eventTime";
      if(msg.startsWith("Primary or Support"))return homeId()?"eventRole":"homeBrigade";
      if(msg.startsWith("Confirm control"))return e?.controlName?.trim()?"confirmControl":"controlName";
      if(msg.startsWith("Select weather"))return "eventWeather";
      if(msg.startsWith("Select who arrived"))return "firstOnScene";
      if(msg.startsWith("Select who controlled"))return e?.controller?.agency==="Other"?"controllerAgencyName":"controllerAgency";
      if(msg.startsWith("Confirm or remove"))return "pagedChips";
      if(msg.startsWith("Confirm incident type"))return "incidentTypeChoice";
      if(msg.startsWith("MVA:"))return e?.vehicleMode==="details"?"addVehicle":"mvaDecision";
      const car=msg.match(/^MVA vehicle (\d+): (.+) missing\.$/);
      if(car){
        const v=e?.vehicles?.[Number(car[1])-1];
        if(v){
          const k=({"make":v.make==="Other"?"otherMake":"make","model":v.make==="Other"||v.model==="Other"?"otherModel":"model","rego":"rego","registration state":"state","driver name":"driver","driver contact":"phone"})[car[2]];
          return "vehicle-"+v.id+"-"+(k==="model"&&!v.make?"make":k);
        }
        return "mvaDecision";
      }
      if(msg.startsWith("Enter event notes"))return "eventNotes";
      if(msg.startsWith("Confirm quick"))return "debriefChoice";
      if(msg.startsWith("Confirm AAR"))return "aarChoice";
      if(msg.startsWith("AV:"))return "ambulanceAttendanceDetails";
      const patient=msg.match(/^AV patient (\d+): (name|gender|age) missing\.$/);
      if(patient){const p=e?.patients?.[Number(patient[1])-1];return p?"patient-"+p.id+"-"+patient[2]:"ambulanceAttendanceDetails";}
      const agency=msg.match(/^(Police|SES|Council): (.+) missing\.$/);
      if(agency){
        const prefix=agency[1].toLowerCase(), suffix=({"name":"Name","OIC name":"Name","contact name":"Name","badge / ID":"Number","station":"Station","contact number":"Phone","council":"Area"})[agency[2]];
        if(suffix)return prefix+suffix;
      }
      return "eventForm";
    };
    const responseTarget=msg=>{
      if(msg.startsWith("Verify device access"))return "homeBrigade";
      if(msg.startsWith("Enter injury notes"))return "responseInjuryNotes";
      if(msg.startsWith("Select OIC")||msg.startsWith("Add responders")){
        const p=[...(r?.trucks||[]).flatMap(t=>t.crew||[]),...(r?.otherResponders?.direct||[])][0];
        return p?"oic-"+p.memberId:(r?.trucks?.[0]?"crew-search-"+r.trucks[0].id:"attendance-search-direct");
      }
      if(msg.startsWith("A member is listed"))return "responderContent";
      const slot=fleetSlots(list("turnoutDemoBrigades"),list("turnoutDemoStations"),list("turnoutDemoAppliances"),r?.brigadeId,r?.trucks||[]).front.find(t=>msg.startsWith(t.name+": confirm response"));
      if(slot)return "fleet-"+(slot.fleetSlot||slot.applianceId);
      const t=(r?.trucks||[]).find(t=>msg.startsWith(t.name+":"));
      if(t){
        if(msg.includes("one-way kilometres"))return "km-"+t.id;
        if(msg.includes("select Code"))return "code-"+t.id;
        if(msg.includes("delay reason"))return "delay-"+t.id;
        return "crew-"+t.id;
      }
      return "responderContent";
    };
    return [...eventIssues(e).map(message=>({page:"event",message,target:eventTarget(message)})),...responseIssues(e,r).map(message=>({page:"responders",message,target:responseTarget(message)}))];
  }
  // Codes are resolved from the selected emergency block, not unrelated messages.
  function attendanceLabels(paged,brigadeId,brigades=list("turnoutDemoBrigades"),stations=list("turnoutDemoStations")){
    const own=brigades.find(b=>id(b)===brigadeId);
    const ownCodes=new Set([own?.code].filter(Boolean).map(v=>String(v).toUpperCase()));
    const named={"GROV":"GROV","FRES":"FRES","MTDU":"MTDU","CONN":"CONN","AFP":"Police","AFPR":"Police","FP":"Police","POLICE":"Police","AV":"Ambulance Victoria","FRV":"FRV","SES":"SES"};
    const out=new Set();
    for(const v of paged||[]){
      let token=String(v||"").toUpperCase().trim();
      if(/^C[A-Z]{4}$/.test(token))token=token.slice(1);
      if(ownCodes.has(token))continue;
      if(named[token])out.add(named[token]);
      else if(/^P\d{2}[A-Z]?$|^R\d{2}[A-Z]?$|^LP63$/.test(token))out.add("FRV");
      else if(brigades.some(b=>String(b.code).toUpperCase()===token))out.add(token);
      else if(/^[A-Z]{4}$/.test(token))out.add(token);
    }
    return [...out].map(name=>({name,status:"pending"}));
  }
  // The Connewarre fleet is pinned by name. Registered appliance/station IDs are
  // reused when available, keeping map distances and existing drafts compatible.
  const normal = x=>String(x||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
  function fleetSlots(brigades,stations,appliances,home,trucks=[]) {
    const brigade=brigades.find(b=>id(b)===home);
    const stationMap=new Map(stations.map(s=>[s.id,s]));
    const mount=s=>/^(MTDU|MTD|MOUNTDUNEED|MTDUNEED)/.test(normal(s?.pager))||/MOUNTDUNEED|MTDUNEED/.test(normal(s?.name));
    const local= Boolean(brigade && (/^CONN/.test(normal(brigade.code))||/CONNEWARRE/.test(normal(brigade.name))));
    const registered=appliances.filter(a=>stationMap.has(a.stationId)).map(a=>({...a,applianceId:a.id,brigadeId:stationMap.get(a.stationId).brigadeId}));
    function canonical(a) {
      const n=normal(a.name), st=stationMap.get(a.stationId);
      if(a.fleetSlot && ["conn-t1","conn-t2","mtd-pt"].includes(a.fleetSlot))return a.fleetSlot;
      if((/^(MTDU|MTD|MOUNTDUNEED|MTDUNEED)/.test(n)||mount(st))&&/(PUMPERTANKER|PT)([0-9]+)?$/.test(n))return "mtd-pt";
      const isConn=/^(CONN|CONNEWARRE)/.test(n)||((a.brigadeId===home||st?.brigadeId===home)&&!mount(st));
      if(isConn&&/(TANKER|TKR|T)1$/.test(n))return "conn-t1";
      if(isConn&&/(TANKER|TKR|T)2$/.test(n))return "conn-t2";
      return "";
    }
    const used=new Set(),usedTrucks=new Set();
    const front=[];
    if(local){
      const main=stations.find(s=>s.brigadeId===home&&!mount(s)&&/^CONN/.test(normal(s.pager)))||stations.find(s=>s.brigadeId===home&&!mount(s));
      const satellite=stations.find(s=>s.brigadeId===home&&mount(s))||stations.find(mount);
      for(const [fleetSlot,name,station] of [["conn-t1","CONN Tanker 1",main],["conn-t2","CONN Tanker 2",main],["mtd-pt","MT Duneed Pumper Tanker",satellite]]){
        const matches=registered.filter(a=>canonical(a)===fleetSlot);
        const existing=trucks.find(t=>!usedTrucks.has(t.id)&&(t.fleetSlot===fleetSlot||matches.some(a=>a.id===t.applianceId)||canonical(t)===fleetSlot));
        const registeredMatch=matches.find(a=>a.id===existing?.applianceId)||matches[0];
        if(!registeredMatch)continue;
        used.add(registeredMatch.id);
        if(existing)usedTrucks.add(existing.id);
        front.push({fleetSlot,name,applianceId:registeredMatch?.id||"local-"+fleetSlot,stationId:registeredMatch?.stationId||station?.id||"",brigadeId:registeredMatch?.brigadeId||station?.brigadeId||home,truck:existing});
      }
    }
    {
      registered.filter(a=>a.brigadeId===home&&!used.has(a.id)).sort((a,b)=>a.name.localeCompare(b.name)).forEach(a=>{
        used.add(a.id);
        const truck=trucks.find(t=>t.applianceId===a.id);
        if(truck)usedTrucks.add(truck.id);
        front.push({...a,truck});
      });
    }
    // Do not offer a second record for an already active appliance.
    const extra=registered.filter(a=>!used.has(a.id)&&!trucks.some(t=>t.applianceId===a.id)).sort((a,b)=>a.name.localeCompare(b.name));
    return {front,extra};
  }
  function setTruckRole(crew,memberId,key,active) {
    if(!["driver","crewLeader"].includes(key))return;
    const person=crew.find(p=>p.memberId===memberId);
    if(!person)return;
    if(active)crew.forEach(p=>p[key]=p===person);else person[key]=false;
  }
  window.TurnoutCore = {arrivalOptions,weatherOptions,validKm,controlLabel,attendanceLabels,fleetSlots,setTruckRole,read,list,id,homeId,validTime,when,title,people,officer,primaryRole,eventIssues,responseIssues,sendIssues,agencyIssues,kindOf,injured,fillIssues,vehicleIssues,issueDetails,capName};
})();
