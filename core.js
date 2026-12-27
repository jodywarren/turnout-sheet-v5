// Shared local draft, display and validation helpers.
(() => {
  const read = (key, fallback = null) => {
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
    return p ? {...p, phone: String(members.find(m => m.id === p.memberId)?.phone || "").trim()} : null;
  };
  function primaryRole(area, brigadeId) {
    const a = String(area || "").trim().toUpperCase();
    const b = list("turnoutDemoBrigades").find(b => id(b) === brigadeId);
    if (!b || !/^[A-Z]{4}\d{1,2}$/.test(a)) return "";
    const aliases = [b.code, ...list("turnoutDemoStations").filter(s => s.brigadeId === brigadeId).map(s => s.pager)].filter(Boolean).map(x => x.toUpperCase());
    if(aliases.includes("CONN"))aliases.push("MTDU");
    return aliases.some(x => a === x || (a.startsWith(x) && /^\d{1,2}$/.test(a.slice(x.length)))) ? "Primary" : "Support";
  }
  const arrivalOptions=["Ambulance","CFA","DELWP","FRV","NSW FS","Police","SES","SA FS","Undetermined"];
  const weatherOptions=["Clear","Cloudy/Overcast","Electrical storm","Fog, mist","Hail","High winds","Rain","Snow, sleet"];
  const validKm=v=>v!==null&&v!==undefined&&String(v).trim()!==""&&Number.isFinite(Number(v))&&Number(v)>=0;
  const controlLabel=s=>{const name=String(s||"").trim();return name?(/\bcontrol$/i.test(name)?name:name+" Control"):"";};
  function eventIssues(e) {
    const issues=[];
    if(!e?.id)return ["Start an event."];
    if(!e.number)issues.push("Event number missing.");
    if(!e.address)issues.push("Incident address missing.");
    if(!e.date||!/^\d{4}-\d{2}-\d{2}$/.test(e.date))issues.push("Date missing.");
    if(!validTime(e.time))issues.push("Time paged missing or invalid.");
    if(!e.callType&&!e.dispatchFamily)issues.push("Call type missing.");
    if(!["Primary","Support"].includes(e.role))issues.push("Primary or Support not selected.");
    if(!e.controlName?.trim()||e.controlLocked!==true)issues.push("Confirm control name.");
    if(e.role==="Primary"){
      if(!weatherOptions.includes(e.weather))issues.push("Select weather.");
      if(!arrivalOptions.includes(e.firstOnScene))issues.push("Select who arrived first.");
      if(!e.controller?.agency||(e.controller.agency==="Other"&&!e.controller.agencyName))issues.push("Select who controlled the incident.");
    }
    if((e.attendance||[]).some(a=>a.status==="pending"))issues.push("Confirm or remove paged brigades and agencies.");
    if(!["Yes","No"].includes(e.debrief))issues.push("Confirm quick debrief.");
    if(!["Yes","No"].includes(e.aar))issues.push("Confirm AAR required.");
    return issues;
  }
  function sendIssues(e,r) {
    const issues=eventIssues(e);
    if(!homeId()||r?.brigadeId!==homeId())issues.push("Select your brigade in Setup.");
    if(!e?.id||r?.draftId!==e.id)return [...issues,"Add responders and select the OIC."];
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
        matches.forEach(a=>used.add(a.id));
        if(existing)usedTrucks.add(existing.id);
        front.push({fleetSlot,name,applianceId:registeredMatch?.id||"local-"+fleetSlot,stationId:registeredMatch?.stationId||station?.id||"",brigadeId:registeredMatch?.brigadeId||station?.brigadeId||home,truck:existing});
      }
    }else{
      registered.filter(a=>a.brigadeId===home).sort((a,b)=>a.name.localeCompare(b.name)).forEach(a=>{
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
  window.TurnoutCore = {arrivalOptions,weatherOptions,validKm,controlLabel,attendanceLabels,fleetSlots,setTruckRole,read,list,id,homeId,validTime,when,title,people,officer,primaryRole,eventIssues,sendIssues};
})();
