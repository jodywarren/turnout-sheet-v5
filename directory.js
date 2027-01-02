/* Turnout Sheet 6.6.0: online, read-only, device-scoped directory.
   The only persistent authentication data is the existing device session.
   No directory rows or report contact numbers are written to browser storage. */
(() => {
  "use strict";
  const URL = "https://utpdbwwdqxucljybswct.supabase.co";
  const KEY = "sb_publishable_dNOlNmUn_eaOCbGHIdfm8Q_TWFJDvFf";
  const STORAGE = "turnout-device-pilot-session";
  const KEYS = ["turnoutDemoBrigades","turnoutDemoStations","turnoutDemoAppliances","turnoutDemoMembers","turnoutHomeBrigade"];
  const MAX_AGE = 30000, TIMEOUT = 10000;
  const $ = id => document.getElementById(id);
  const uuid = s => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
  const str = x => typeof x === "string" ? x : "";
  let db, data = null, checked = 0, epoch = 0, flight = null, contactData = null, contactEpoch = 0, expiryTimer, contactTimer;
  const emit = name => window.dispatchEvent(new Event(name));
  const active = () => !!data && Date.now()-checked < MAX_AGE;
  const home = () => active() ? data.turnoutHomeBrigade : "";
  const read = (key,fallback) => active() ? (data[key]??fallback) : fallback;
  const contactKey = ids => [...new Set(ids)].sort().join(",");
  function clearContacts(notify=true) {
    contactEpoch++;clearTimeout(contactTimer);const had=!!contactData;contactData=null;
    if(had&&notify)emit("turnoutContactsUpdated");
  }
  function contacts(ids) {
    return active() && contactData?.key===contactKey(ids) && Date.now()-contactData.at<MAX_AGE ? contactData.value : null;
  }
  function phone(id) {
    if(!active()||!contactData||Date.now()-contactData.at>=MAX_AGE)return "";
    return [contactData.value.recipient,...contactData.value.officers].find(p=>p?.id===id)?.mobile||"";
  }
  function normalise(result) {
    const b=result?.brigade;
    if(result?.status!=="active"||!uuid(b?.id)||!str(b.name)||!Array.isArray(result.stations)||!Array.isArray(result.appliances)||!Array.isArray(result.members))throw Error("Invalid directory response");
    const stations=result.stations.map(s=>({id:s.id,name:str(s.name),address:str(s.address),pager:str(s.pager_code),brigadeId:b.id}));
    if(stations.some(s=>!uuid(s.id)||!s.name))throw Error("Invalid station");
    const stationIds=new Set(stations.map(s=>s.id));
    const appliances=result.appliances.map(a=>({id:a.id,name:str(a.name),stationId:a.station_id}));
    if(appliances.some(a=>!uuid(a.id)||!a.name||!stationIds.has(a.stationId)))throw Error("Invalid appliance");
    const members=result.members.map(m=>({id:m.id,firstName:str(m.first_name),lastName:str(m.last_name),isOfficer:m.is_officer===true,brigadeId:m.brigade_id,brigadeName:str(m.brigade_name)}));
    if(members.some(m=>!uuid(m.id)||!uuid(m.brigadeId)))throw Error("Invalid member");
    return {turnoutHomeBrigade:b.id,turnoutDemoBrigades:[{id:b.id,name:b.name,code:str(b.pager_code)}],turnoutDemoStations:stations,turnoutDemoAppliances:appliances,turnoutDemoMembers:members};
  }
  function gate(kind,title,detail) {
    $("deviceGate").hidden=false;$("deviceGate").dataset.state=kind;
    $("deviceTitle").textContent=title;$("deviceDetail").textContent=detail;
    $("deviceActivate").hidden=!(kind==="revoked"||kind==="unapproved");
    $("discardLegacyDraft").hidden=kind!=="draft";
    $("deviceRetry").disabled=kind==="checking";
    document.body.classList.remove("directory-active");
    for(const id of ["setup","savedTurnouts"]){const dialog=$(id);if(dialog?.open)dialog.close();}
    $("homeBrigade").replaceChildren();
    $("oicPhone").textContent="";$("oicPhone").removeAttribute("href");$("oicPhone").hidden=true;
    $("responderContent").replaceChildren();$("sendContent").replaceChildren();
    $("savedList").replaceChildren();$("savedDetail").replaceChildren();
  }
  function lock(kind,title,detail) {
    // Preserve any pending locally typed notes before dropping the verified session.
    if(active())window.TurnoutSaveNotes?.();
    epoch++;flight=null;clearTimeout(expiryTimer);data=null;checked=0;clearContacts(false);
    gate(kind,title,detail);emit("turnoutDirectoryLocked");
  }
  function readDraft() {
    const raw=localStorage.getItem("turnoutDemoIncident");
    return raw?JSON.parse(raw):null;
  }
  function compatible(b) {
    const draft=readDraft();
    if(!draft?.id&&!draft?.number&&!draft?.address)return true;
    return draft.directoryBrigadeId===b;
  }
  function verified(next) {
    if(!compatible(next.turnoutHomeBrigade)){
      lock("draft","Previous draft needs attention","This draft belongs to the earlier local version or another brigade. It has not been changed. To keep it, restore the previous app or use the original brigade. Only discard it if you no longer need it.");return false;
    }
    const changed=JSON.stringify(next)!==JSON.stringify(data);
    // Retire the unprotected local directory after a successful verification.
    // Never delete the local incident, archive or map settings.
    for(const key of KEYS)localStorage.removeItem(key);
    if(changed){if(active())window.TurnoutSaveNotes?.();clearContacts(false);}
    data=next;checked=Date.now();clearTimeout(expiryTimer);
    expiryTimer=setTimeout(()=>{if(!active())lock("error","Access not verified","Recheck access online. Your local draft has been retained.");},MAX_AGE+20);
    $("deviceGate").hidden=true;document.body.classList.add("directory-active");
    $("homeStatus").textContent="Device approved · directory verified "+new Date(checked).toLocaleTimeString("en-AU",{hour:"2-digit",minute:"2-digit",hour12:false});
    if(changed)emit("brigadesUpdated");
    return true;
  }
  function bounded(promise) {
    let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Connection timed out")),TIMEOUT);})]).finally(()=>clearTimeout(timer));
  }
  function unwrap(res){if(res.error)throw res.error;return res.data;}
  function check() {
    if(flight)return flight;
    if(navigator.onLine===false){lock("error","Internet required","Connect to the internet to verify your device. Your local draft is retained.");return Promise.resolve(false);}
    if(!db){lock("error","Access not verified","The connection library could not load. Reload this page while online.");return Promise.resolve(false);}
    if(!active())gate("checking","Checking access","Connecting to the brigade directory…");
    const token=++epoch;
    const valid=()=>token===epoch&&document.visibilityState!=="hidden";
    flight=(async()=>{
      try {
        const sessionResult=await bounded(db.auth.getSession());
        if(sessionResult.error)throw sessionResult.error;
        const session=sessionResult.data?.session;
        if(!valid())return false;
        if(!session?.user?.is_anonymous){lock("unapproved","Device not activated","Use your administrator’s private invitation on this browser.");return false;}
        const result=unwrap(await bounded(db.rpc("turnout_device_pilot",{})));
        if(!valid())return false;
        if(result?.status==="revoked"){lock("revoked","Access revoked","Your administrator has withdrawn this device’s access. Contact them for a new invitation.");return false;}
        if(result?.status==="unapproved"){lock("unapproved","Device not activated","Use your administrator’s private invitation on this browser.");return false;}
        return verified(normalise(result));
      }catch{if(valid())lock("error","Access not verified","Connect to the internet and check access again. Your local draft is retained.");return false;}
      finally{if(token===epoch)flight=null;}
    })();
    return flight;
  }
  async function loadContacts(ids) {
    if(!active()||!Array.isArray(ids)||ids.length>32||ids.some(id=>!uuid(id)))throw Error("Report contacts unavailable");
    // Recheck device approval before requesting contacts. The RPC also independently
    // enforces device status and the brigade scope.
    if(!await check())throw Error("Access not verified");
    clearContacts(false);
    const b=home(),requested=new Set(ids),token=++contactEpoch;
    const eligible=new Set(data.turnoutDemoMembers.filter(m=>m.brigadeId===b&&m.isOfficer).map(m=>m.id));
    if(ids.some(id=>!eligible.has(id)))throw Error("Officer selection changed");
    const result=unwrap(await bounded(db.rpc("turnout_report_contacts",{p_officer_ids:[...requested]})));
    if(!active()||home()!==b||token!==contactEpoch||document.visibilityState==="hidden")throw Error("Access changed");
    if(result?.status==="revoked"||result?.status==="unapproved"){
      lock(result.status,result.status==="revoked"?"Access revoked":"Device not activated","Contact your administrator.");throw Error("Access changed");
    }
    if(result?.status!=="active"||result.brigade_id!==b||!Array.isArray(result.officers))throw Error("Invalid contacts response");
    const person=p=>p&&uuid(p.id)?{id:p.id,firstName:str(p.first_name),lastName:str(p.last_name),mobile:str(p.mobile)}:null;
    const recipient=person(result.recipient),officers=result.officers.filter(p=>requested.has(p.id)&&eligible.has(p.id)&&p.id!==recipient?.id).map(person).filter(Boolean);
    contactData={key:contactKey(ids),value:{recipient,officers},at:Date.now()};
    contactTimer=setTimeout(()=>clearContacts(),MAX_AGE);
    emit("turnoutContactsUpdated");
    return contactData.value;
  }
  window.TurnoutDirectory=Object.freeze({handles:k=>KEYS.includes(k),read,active,home,check,contacts,loadContacts,phone,clearContacts});
  function start() {
    $("deviceRetry").onclick=check;
    $("refreshDirectory").onclick=check;
    $("discardLegacyDraft").onclick=()=>{
      if(!confirm("Discard the previous local incident draft and its responder selections? Saved turnouts will not be deleted."))return;
      try{localStorage.removeItem("turnoutDemoIncident");localStorage.removeItem("turnoutDemoResponse");location.reload();}
      catch{$("deviceDetail").textContent="Unable to clear the draft. No access granted.";}
    };
    try{db=window.supabase.createClient(URL,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,storageKey:STORAGE},global:{fetch:(url,options)=>fetch(url,{...options,cache:"no-store"})}});}catch{}
    window.addEventListener("offline",()=>lock("error","Internet required","Reconnect to check access. Your local draft is retained."));
    window.addEventListener("online",check);
    window.addEventListener("storage",e=>{if(e.key===STORAGE||e.key===null){lock("checking","Checking access","Device session changed.");check();}});
    document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")lock("checking","Checking access","Access will be checked when you return.");else check();});
    window.addEventListener("pageshow",e=>{if(e.persisted)check();});
    setInterval(()=>{if(document.visibilityState!=="hidden"){
      if(contactData&&Date.now()-contactData.at>=MAX_AGE)clearContacts();
      check();
    }},20000);
    check();
  }
  document.addEventListener("DOMContentLoaded",start,{once:true});
})();
