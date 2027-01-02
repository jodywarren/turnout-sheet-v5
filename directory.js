/* Turnout Sheet 6.6.1. Approved, read-only brigade directory.
   Online: server approval and scope are authoritative.
   Offline: an explicitly limited, identity-bound local snapshot, valid for
   up to 24 hours after a successful server check. This is a browser UI
   safeguard, not tamper-resistant storage. Never store report contact numbers. */
(() => {
  "use strict";
  const URL = "https://utpdbwwdqxucljybswct.supabase.co";
  const KEY = "sb_publishable_dNOlNmUn_eaOCbGHIdfm8Q_TWFJDvFf";
  const STORAGE = "turnout-device-pilot-session";
  const CACHE = "turnoutDirectoryOfflineV1";
  const REVOKED = "turnoutDirectoryRevokedV1";
  const KEYS = ["turnoutDemoBrigades","turnoutDemoStations","turnoutDemoAppliances","turnoutDemoMembers","turnoutHomeBrigade"];
  const ONLINE_AGE = 30000, OFFLINE_AGE = 24*60*60*1000, TIMEOUT = 10000;
  const $ = id => document.getElementById(id);
  const uuid = s => typeof s==="string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
  const str = s => typeof s==="string"?s:"";
  const emit = name => window.dispatchEvent(new Event(name));
  const now = () => Date.now();
  const timeLabel = value => new Date(value).toLocaleString("en-AU",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hour12:false});
  let db, sdkFlight, data=null, identity="", checked=0, mode="locked", cacheReady=false, cacheBlocked=false;
  let epoch=0, flight=null, contactData=null, contactEpoch=0, expiryTimer, contactTimer;
  let maxSeen=0;
  class TransportError extends Error {}
  function localIdentity() {
    // Read only the identity from the SDK's existing saved browser session.
    // This is for matching a local snapshot, NOT server-side authentication.
    try{
      const session=JSON.parse(localStorage.getItem(STORAGE)||"null");
      return session?.user?.is_anonymous===true&&uuid(session.user.id)&&session.refresh_token?session.user.id:"";
    }catch{return "";}
  }
  function clockValid(at,age) {
    const t=now();
    if(!Number.isSafeInteger(at)||at<=0||t<at||t<maxSeen||t-at>=age)return false;
    maxSeen=Math.max(maxSeen,t);
    return true;
  }
  const active = () => !!data&&!!identity&&localIdentity()===identity&&!knownRevoked(identity)&&
    (mode==="offline"?clockValid(checked,OFFLINE_AGE)&&!cacheBlocked&&cacheExists():
     mode==="online"?clockValid(checked,ONLINE_AGE):false);
  const online = () => active()&&mode==="online"&&navigator.onLine!==false;
  const home = () => active()?data.turnoutHomeBrigade:"";
  const read = (key,fallback) => active()?(data[key]??fallback):fallback;
  const contactKey = ids => [...new Set(ids)].sort().join(",");
  function clearContacts(notify=true) {
    contactEpoch++;clearTimeout(contactTimer);const had=!!contactData;contactData=null;
    if(had&&notify)emit("turnoutContactsUpdated");
  }
  function contacts(ids) {
    return online()&&contactData?.key===contactKey(ids)&&now()-contactData.at<ONLINE_AGE?contactData.value:null;
  }
  function phone(id) {
    if(!online()||!contactData||now()-contactData.at>=ONLINE_AGE)return "";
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
  // Whitelist only the directory fields needed for crew/appliance selection.
  // In particular: no station addresses, mobiles, contact records, tokens or
  // incident data are included in the offline directory snapshot.
  function snapshot(next,uid,at) {
    const b=next.turnoutDemoBrigades[0];
    return {version:1,userId:uid,verifiedAt:at,directory:{
      status:"active",brigade:{id:b.id,name:b.name,pager_code:b.code},
      stations:next.turnoutDemoStations.map(s=>({id:s.id,name:s.name,pager_code:s.pager})),
      appliances:next.turnoutDemoAppliances.map(a=>({id:a.id,name:a.name,station_id:a.stationId})),
      members:next.turnoutDemoMembers.map(m=>({id:m.id,first_name:m.firstName,last_name:m.lastName,is_officer:m.isOfficer,brigade_id:m.brigadeId,brigade_name:m.brigadeName}))
    }};
  }
  function knownRevoked(uid=localIdentity()){
    try{return !!uid&&localStorage.getItem(REVOKED)===uid;}catch{return false;}
  }
  function cacheExists(){try{return !!localStorage.getItem(CACHE)&&!knownRevoked();}catch{return false;}}
  function purgeCache(){
    cacheReady=false;cacheBlocked=true;
    try{localStorage.removeItem(CACHE);}catch{}
  }
  function saveCache(next,uid,at){
    try{
      localStorage.setItem(CACHE,JSON.stringify(snapshot(next,uid,at)));
      cacheReady=true;cacheBlocked=false;return true;
    }catch{purgeCache();return false;}
  }
  function getCache(){
    try{
      if(cacheBlocked||knownRevoked())return null;
      const raw=localStorage.getItem(CACHE);
      if(!raw)return null;
      const saved=JSON.parse(raw);
      if(saved.version!==1||!uuid(saved.userId)||saved.userId!==localIdentity()||!clockValid(saved.verifiedAt,OFFLINE_AGE)){
        purgeCache();return null;
      }
      // Rebuild via the same allowlist instead of exposing arbitrary cached fields.
      return {uid:saved.userId,at:saved.verifiedAt,next:normalise(saved.directory)};
    }catch{purgeCache();return null;}
  }
  function gate(kind,title,detail) {
    $("deviceGate").hidden=false;$("deviceGate").dataset.state=kind;
    $("deviceTitle").textContent=title;$("deviceDetail").textContent=detail;
    $("deviceActivate").hidden=!(kind==="revoked"||kind==="unapproved");
    $("discardLegacyDraft").hidden=kind!=="draft";
    $("deviceRetry").disabled=kind==="checking";
    $("offlineNotice").hidden=true;
    document.body.classList.remove("directory-active");
    for(const id of ["setup","savedTurnouts"]){const dialog=$(id);if(dialog?.open)dialog.close();}
    $("homeBrigade").replaceChildren();
    $("oicPhone").textContent="";$("oicPhone").removeAttribute("href");$("oicPhone").hidden=true;
    $("responderContent").replaceChildren();$("sendContent").replaceChildren();
    $("savedList").replaceChildren();$("savedDetail").replaceChildren();
  }
  function lock(kind,title,detail,purge=false) {
    if(active())window.TurnoutSaveNotes?.();
    if(kind==="revoked"){
      const uid=localIdentity();if(uid)try{localStorage.setItem(REVOKED,uid);}catch{}
    }
    epoch++;flight=null;clearTimeout(expiryTimer);data=null;identity="";checked=0;mode="locked";clearContacts(false);
    if(purge)purgeCache();
    gate(kind,title,detail);emit("turnoutDirectoryLocked");
  }
  function readDraft(){
    const raw=localStorage.getItem("turnoutDemoIncident");
    return raw?JSON.parse(raw):null;
  }
  function compatible(b){
    const draft=readDraft();
    return (!draft?.id&&!draft?.number&&!draft?.address)||draft.directoryBrigadeId===b;
  }
  function statusBanner(){
    const offline=mode==="offline";
    $("offlineNotice").hidden=!offline;
    if(offline)$("offlineNotice").textContent="OFFLINE · Directory valid until "+timeLabel(checked+OFFLINE_AGE)+". Enter km manually. Report contacts unavailable.";
    $("homeStatus").textContent=offline?"Offline access · last verified "+timeLabel(checked)+" · expires "+timeLabel(checked+OFFLINE_AGE):
      "Device approved · verified "+timeLabel(checked)+(cacheReady?" · offline access until "+timeLabel(checked+OFFLINE_AGE):" · offline cache unavailable");
  }
  function setAccess(next,uid,at,nextMode){
    if(!compatible(next.turnoutHomeBrigade)){
      lock("draft","Previous draft needs attention","This draft belongs to the earlier local version or another brigade. It has not been changed. Use the original brigade, or discard it only if no longer needed.",true);return false;
    }
    const changed=mode!==nextMode||identity!==uid||JSON.stringify(next)!==JSON.stringify(data);
    if(changed){if(active())window.TurnoutSaveNotes?.();clearContacts(false);}
    data=next;identity=uid;checked=at;mode=nextMode;maxSeen=Math.max(maxSeen,at);
    clearTimeout(expiryTimer);
    const duration=(mode==="offline"?OFFLINE_AGE:ONLINE_AGE)-(now()-checked);
    expiryTimer=setTimeout(()=>{
      if(active())return;
      if(mode==="offline"){
        lock("expired","Offline access expired","The 24-hour offline directory has expired. Connect to the internet to verify approval. Your local draft has been retained.",true);
      }else if(mode==="online"){
        // Do not extend an online proof silently; recheck or use a valid
        // snapshot only after a transport failure or confirmed disconnection.
        lock("checking","Checking access","Reconnecting to verify device approval.");
        check();
      }
    },Math.max(0,duration)+20);
    $("deviceGate").hidden=true;document.body.classList.add("directory-active");
    statusBanner();
    if(changed){emit("brigadesUpdated");emit("turnoutAccessModeChanged");}
    return true;
  }
  function verified(next,uid){
    if(localIdentity()!==uid){lock("unapproved","Device not activated","The saved device session changed. Verify online.",true);return false;}
    if(knownRevoked(uid)){lock("revoked","Access revoked","Your administrator has withdrawn this device’s access. Contact them for a new invitation.",true);return false;}
    if(!compatible(next.turnoutHomeBrigade)){
      lock("draft","Previous draft needs attention","This draft belongs to the earlier local version or another brigade. It has not been changed. Use the original brigade or discard it only if no longer needed.",true);return false;
    }
    const at=now();
    // An online server check is allowed to recover after a clock correction.
    maxSeen=at;
    for(const key of KEYS)localStorage.removeItem(key);
    saveCache(next,uid,at);
    return setAccess(next,uid,at,"online");
  }
  function offlineFallback(){
    // Discard online-only contacts immediately, even if the directory is valid.
    clearContacts();
    if(knownRevoked()){
      lock("revoked","Access revoked","Your administrator has withdrawn this device’s access. Contact them for a new invitation.",true);return false;
    }
    const saved=getCache();
    if(!saved){
      lock("expired","Internet required","No valid offline directory is available. Verify device approval online. Your local draft has been retained.",true);return false;
    }
    cacheReady=true;
    return setAccess(saved.next,saved.uid,saved.at,"offline");
  }
  function bounded(promise){
    let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new TransportError("Connection timed out")),TIMEOUT);})]).finally(()=>clearTimeout(timer));
  }
  function transportFailure(error){
    if(error instanceof TransportError)return true;
    if([401,403,429].includes(Number(error?.status)))return false;
    if(error?.name==="AuthRetryableFetchError"||error?.name==="AbortError")return true;
    if([502,503,504].includes(Number(error?.status)))return true;
    const message=String(error?.message||"");
    return (error instanceof TypeError||error?.code==="")&&/failed to fetch|fetch failed|networkerror|network error|load failed|network request failed|connection timed out/i.test(message);
  }
  async function getDb(){
    if(db)return db;
    if(!window.supabase?.createClient){
      if(!sdkFlight){
        sdkFlight=bounded(new Promise((resolve,reject)=>{
          const script=document.createElement("script");script.async=true;
          script.src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0";
          script.onload=resolve;script.onerror=()=>reject(new TransportError("Connection library unavailable"));
          document.head.append(script);
        })).finally(()=>{sdkFlight=null;});
      }
      await sdkFlight;
    }
    if(!window.supabase?.createClient)throw new TransportError("Connection library unavailable");
    db=window.supabase.createClient(URL,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,storageKey:STORAGE},global:{fetch:(url,options)=>fetch(url,{...options,cache:"no-store"})}});
    return db;
  }
  function unwrap(res){if(res.error){if(res.status&&!res.error.status)res.error.status=res.status;throw res.error;}return res.data;}
  function check(){
    if(document.visibilityState==="hidden")return Promise.resolve(false);
    if(navigator.onLine===false){
      epoch++;flight=null;
      try{return Promise.resolve(offlineFallback());}
      catch{lock("error","Access not verified","The local directory could not be read. Connect to verify approval.",true);return Promise.resolve(false);}
    }
    if(flight)return flight;
    if(knownRevoked()){lock("revoked","Access revoked","Your administrator has withdrawn this device’s access. Contact them for a new invitation.",true);return Promise.resolve(false);}
    if(!localIdentity()){lock("unapproved","Device not activated","Use your administrator’s private invitation on this browser.",true);return Promise.resolve(false);}
    if(!active())gate("checking","Checking access","Connecting to the brigade directory…");
    const token=++epoch,valid=()=>token===epoch&&document.visibilityState!=="hidden";
    flight=(async()=>{
      try{
        const client=await getDb();if(!valid())return false;
        const sessionResult=await bounded(client.auth.getSession());if(!valid())return false;
        if(sessionResult.error)throw sessionResult.error;
        const session=sessionResult.data?.session;
        if(!session?.user?.is_anonymous||!uuid(session.user.id)||session.user.id!==localIdentity()){
          lock("unapproved","Device not activated","Use your administrator’s private invitation on this browser.",true);return false;
        }
        const result=unwrap(await bounded(client.rpc("turnout_device_pilot",{})));
        if(localIdentity()===session.user.id&&result?.status==="revoked"){lock("revoked","Access revoked","Your administrator has withdrawn this device’s access. Contact them for a new invitation.",true);return false;}
        if(localIdentity()===session.user.id&&result?.status==="unapproved"){lock("unapproved","Device not activated","Use your administrator’s private invitation on this browser.",true);return false;}
        if(!valid())return false;
        return verified(normalise(result),session.user.id);
      }catch(error){
        if(!valid())return false;
        const rejected=[400,401,403,404,409,422,429].includes(Number(error?.status));
        if(!rejected&&(navigator.onLine===false||transportFailure(error))){
          try{return offlineFallback();}catch{}
        }
        // Never interpret a server rejection, malformed response or unexpected
        // auth error as an offline grant.
        lock("error","Access not verified","The device could not verify approval. Check access online. Your local draft has been retained.",true);return false;
      }finally{if(token===epoch)flight=null;}
    })();
    return flight;
  }
  async function loadContacts(ids){
    if(!online()||!Array.isArray(ids)||ids.length>32||ids.some(id=>!uuid(id)))throw Error("Report contacts unavailable");
    if(!await check()||!online())throw Error("Access not verified online");
    clearContacts(false);
    const b=home(),uid=identity,requested=new Set(ids),token=++contactEpoch;
    const eligible=new Set(data.turnoutDemoMembers.filter(m=>m.brigadeId===b&&m.isOfficer).map(m=>m.id));
    if(ids.some(id=>!eligible.has(id)))throw Error("Officer selection changed");
    let result;
    try{result=unwrap(await bounded(db.rpc("turnout_report_contacts",{p_officer_ids:[...requested]})));}
    catch(error){
      if(token===contactEpoch){
        if(transportFailure(error)){epoch++;flight=null;offlineFallback();}
        else if([401,403].includes(Number(error?.status)))lock("error","Access not verified","Report contact access was denied. Check device approval.",true);
      }
      throw error;
    }
    if(localIdentity()===uid&&(result?.status==="revoked"||result?.status==="unapproved")){
      lock(result.status,result.status==="revoked"?"Access revoked":"Device not activated","Contact your administrator.",true);throw Error("Access changed");
    }
    if(!online()||home()!==b||identity!==uid||token!==contactEpoch||document.visibilityState==="hidden")throw Error("Access changed");
    if(result?.status!=="active"||result.brigade_id!==b||!Array.isArray(result.officers))throw Error("Invalid contacts response");
    const person=p=>p&&uuid(p.id)?{id:p.id,firstName:str(p.first_name),lastName:str(p.last_name),mobile:str(p.mobile)}:null;
    const recipient=person(result.recipient),officers=result.officers.filter(p=>requested.has(p.id)&&eligible.has(p.id)&&p.id!==recipient?.id).map(person).filter(Boolean);
    contactData={key:contactKey(ids),value:{recipient,officers},at:now()};
    contactTimer=setTimeout(()=>clearContacts(),ONLINE_AGE);
    emit("turnoutContactsUpdated");
    return contactData.value;
  }
  window.TurnoutDirectory=Object.freeze({handles:k=>KEYS.includes(k),read,active,online,home,check,contacts,loadContacts,phone,clearContacts});
  function start(){
    $("deviceRetry").onclick=check;$("refreshDirectory").onclick=check;
    $("discardLegacyDraft").onclick=()=>{
      if(!confirm("Discard the previous local incident draft and its responder selections? Saved turnouts will not be deleted."))return;
      try{localStorage.removeItem("turnoutDemoIncident");localStorage.removeItem("turnoutDemoResponse");location.reload();}
      catch{$("deviceDetail").textContent="Unable to clear the draft. No access granted.";}
    };
    // The first check is online if possible. Never silently use the local
    // snapshot merely because it exists while an online verification is due.
    window.addEventListener("offline",()=>{
      epoch++;flight=null;
      if(document.visibilityState==="hidden"){clearContacts(false);return;}
      try{offlineFallback();}catch{lock("error","Internet required","Connect to verify approval.",true);}
    });
    window.addEventListener("online",()=>{
      lock("checking","Checking access","Internet restored. Verifying device approval…");check();
    });
    window.addEventListener("storage",e=>{
      if(e.key===STORAGE||e.key===null){
        if(identity&&identity===localIdentity())return;
        // Token refresh for the same user is normal; a change of identity is not.
        const cached=getCache();
        if(!cached)purgeCache();
        lock("checking","Checking access","Device session changed.");check();
      }else if(e.key===REVOKED&&knownRevoked()){
        lock("revoked","Access revoked","Your administrator has withdrawn this device’s access. Contact them for a new invitation.",true);
      }else if(e.key===CACHE&&e.newValue===null){
        lock("error","Access not verified","The offline directory was removed. Check access online.",true);
        if(navigator.onLine!==false)check();
      }
    });
    document.addEventListener("visibilitychange",()=>{
      if(document.visibilityState==="hidden")lock("checking","Checking access","Access will be checked when you return.");
      else check();
    });
    window.addEventListener("pageshow",e=>{if(e.persisted){lock("checking","Checking access","Verifying access on return.");check();}});
    setInterval(()=>{if(document.visibilityState!=="hidden"){
      if(contactData&&now()-contactData.at>=ONLINE_AGE)clearContacts();
      if(!active()&&mode==="offline"){lock("expired","Offline access expired","Connect to verify device approval. Your local draft is retained.",true);}
      check();
    }},20000);
    check();
  }
  document.addEventListener("DOMContentLoaded",start,{once:true});
})();
