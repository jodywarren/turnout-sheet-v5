/* Isolated online device activation pilot. Directory data is never persisted. */
(() => {
  "use strict";
  const URL = "https://utpdbwwdqxucljybswct.supabase.co";
  const KEY = "sb_publishable_dNOlNmUn_eaOCbGHIdfm8Q_TWFJDvFf";
  const STORAGE = "turnout-device-pilot-session";
  const purgeMainCache=()=>{try{localStorage.removeItem("turnoutDirectoryOfflineV1");}catch{}};
  const markMainRevoked=expectedUid=>{
    try{
      const session=JSON.parse(localStorage.getItem(STORAGE)||"null");
      if(expectedUid&&session?.user?.id!==expectedUid)return;
      if(session?.user?.is_anonymous===true&&session.user.id)localStorage.setItem("turnoutDirectoryRevokedV1",session.user.id);
    }catch{}
    purgeMainCache();
  };
  const $ = id => document.getElementById(id);
  const security = window.TurnoutCaptcha?.create($("securityCheck")) || {
    show:()=>{$("securityCheck").hidden=false;}, hide:()=>{$("securityCheck").hidden=true;},
    take:()=>null, reset:()=>{}
  };
  const validCode = code => /^[a-f0-9]{64}$/.test(code);
  let db = null, busy = false, hasSession = false, state = "", generation = 0;
  const unwrap = ({data,error}) => {if(error)throw error;return data;};
  const clear = () => {
    $("directory").hidden=true;
    for(const id of ["stations","appliances","members"])$(id).replaceChildren();
    $("brigadeTitle").textContent="";$("checkedAt").textContent="";
  };
  const notice = message => {
    $("notice").textContent=message||"";$("notice").hidden=!message;
  };
  function setState(kind,title,detail) {
    state=kind;clear();$("stateTitle").textContent=title;$("stateDetail").textContent=detail;
    $("stateTitle").parentElement.dataset.state=kind;
    $("activatePanel").hidden=!(kind==="unapproved"||kind==="invalid");
    $("forget").hidden=!hasSession;
    if (!$("activatePanel").hidden && !hasSession && document.visibilityState==="visible") security.show();
    else security.hide();
  }
  function showResult(result,uid) {
    if(result?.status==="revoked"){
      markMainRevoked(uid);
      $("invite").value="";setState("revoked","Access revoked","Your administrator has withdrawn this device's access. Contact them for a new invitation.");return;
    }
    if(result?.status==="unapproved"){
      purgeMainCache();
      setState("unapproved","Not activated","This browser has not been approved by an administrator.");return;
    }
    if(result?.status!=="active"||!result.brigade?.id||
       !Array.isArray(result.stations)||!Array.isArray(result.appliances)||!Array.isArray(result.members))throw new Error("Unexpected access response");
    setState("active","Device approved","Access verified online for "+result.brigade.name+".");
    $("brigadeTitle").textContent=result.brigade.name+" · "+result.brigade.pager_code;
    function list(id,items,format,empty){
      const root=$(id);for(const item of items){const li=document.createElement("li");li.textContent=format(item);root.append(li);}
      if(!items.length){const li=document.createElement("li");li.className="muted";li.textContent=empty;root.append(li);}
    }
    list("stations",result.stations,s=>s.name+(s.pager_code?" ("+s.pager_code+")":""),"No stations registered");
    list("appliances",result.appliances,a=>a.name,"No appliances registered");
    list("members",result.members,m=>m.first_name+" "+m.last_name+" · "+m.brigade_name+(m.is_officer?" · Officer":""),"No members registered");
    $("checkedAt").textContent="Verified "+new Date().toLocaleTimeString("en-AU",{hour:"2-digit",minute:"2-digit"});
    $("directory").hidden=document.visibilityState!=="visible";
  }
  // An invitation fragment is removed from the address immediately and kept
  // only in the form. No automatic activation, no token in query parameters.
  function readFragment(){
    const hash=location.hash;
    if(!hash)return;
    let value=new URLSearchParams(hash.slice(1)).get("invite")||"";
    history.replaceState(null,"",location.pathname+location.search);
    value=value.trim().toLowerCase();
    if(validCode(value))$("invite").value=value;
    else if(hash.startsWith("#invite"))notice("The invitation link is not valid.");
  }
  function setBusy(value){
    busy=value;for(const id of ["activate","refresh","forget"])$(id).disabled=value||!db;
  }
  async function action(fn){
    if(busy||!db)return;
    const epoch=++generation;setBusy(true);notice();
    try{await fn(epoch);}
    finally{if(epoch===generation)setBusy(false);}
  }
  function current(epoch){return epoch===generation&&document.visibilityState==="visible";}
  async function getSession(){
    const session=unwrap(await db.auth.getSession()).session;
    hasSession=!!session;
    if(!session||!session.user?.is_anonymous)purgeMainCache();
    if(session&&!session.user?.is_anonymous)throw new Error("Unexpected account. Forget this test device and use a new invitation.");
    return session;
  }
  async function check(epoch) {
    clear();setState("checking","Checking access","Contacting the brigade directory.");
    try{
      const session=await getSession();if(!current(epoch))return;
      if(!session){setState("unapproved","Not activated","Scan a private invitation QR code or enter its code.");return;}
      const result=unwrap(await db.rpc("turnout_device_pilot",{}));
      if(result?.status==="revoked")markMainRevoked(session.user.id);else if(result?.status==="unapproved")purgeMainCache();
      if(!current(epoch))return;showResult(result,session.user.id);
    }catch(e){
      if(current(epoch)){setState("error","Access not verified","Connect to the internet and press Check access.");notice("The device could not verify its approval. No directory information is displayed.");}
    }
  }
  $("activateForm").addEventListener("submit",event=>{
    event.preventDefault();
    const code=$("invite").value.trim().toLowerCase();
    if(!validCode(code)){notice("Enter the 64-character invitation code.");return;}
    action(async epoch=>{
      let session;
      try{
        session=await getSession();if(!current(epoch))return;
        let captchaToken=null;
        if(!session){
          captchaToken=security.take();
          if(!captchaToken){
            setState("unapproved","Not activated","Complete the security check, then activate your device.");
            notice("Complete the security check before activating.");return;
          }
        }
        clear();setState("checking","Activating device","Checking the invitation with the administrator's database.");
        if(!session){
          const data=unwrap(await db.auth.signInAnonymously({options:{captchaToken}}));
          session=data.session;hasSession=!!session;if(!current(epoch))return;
          if(!session?.user?.is_anonymous)throw new Error("Device session was not created");
        }
      }catch(e){
        if(current(epoch)){setState("invalid","Device sign-in unavailable","The test device could not establish a session.");notice("Check internet access, complete a new security check and ask your administrator whether device sign-ins are enabled.");}
        return;
      }
      try{
        const result=unwrap(await db.rpc("turnout_device_pilot",{p_invite:code}));if(!current(epoch))return;
        if(result?.status==="active")$("invite").value="";
        showResult(result,session.user.id);
      }catch(e){
        if(!current(epoch))return;
        // Check status again in case activation succeeded but its response was lost.
        try{
          const result=unwrap(await db.rpc("turnout_device_pilot",{}));if(!current(epoch))return;
          if(result?.status==="active"||result?.status==="revoked"){$("invite").value="";showResult(result,session.user.id);return;}
        }catch{}
        if(current(epoch)){setState("invalid","Invitation not accepted","It may be expired, already used, revoked, or unavailable.");notice("Ask the administrator for a fresh invitation, or check your connection and try again.");}
      }
    });
  });
  $("refresh").addEventListener("click",()=>action(check));
  $("forget").addEventListener("click",()=>{
    if(!confirm("Forget this test device? You will need a fresh invitation to activate again."))return;
    action(async epoch=>{
      clear();$("invite").value="";purgeMainCache();
      try{await db.auth.signOut({scope:"local"});const session=unwrap(await db.auth.getSession()).session;hasSession=!!session;if(!current(epoch))return;if(session)throw new Error("Session still present");setState("unapproved","Device forgotten","A fresh invitation is required.");}
      catch(e){if(current(epoch)){setState("error","Could not forget device","Check your connection and try again.");}}
    });
  });
  // Remove displayed directory when leaving the page. Recheck on returning.
  document.addEventListener("visibilitychange",()=>{
    if(document.visibilityState!=="visible"){clear();security.hide();++generation;setBusy(false);return;}
    if(db)action(check);
  });
  window.addEventListener("pagehide",()=>{clear();security.hide();$("invite").value="";++generation;setBusy(false);});
  window.addEventListener("pageshow",event=>{if(event.persisted&&db)action(check);});
  window.addEventListener("offline",()=>{++generation;setBusy(false);setState("error","Access not verified","Internet access is required.");});
  window.addEventListener("online",()=>{if(db&&document.visibilityState==="visible")action(check);});
  window.addEventListener("hashchange",()=>{readFragment();if(db&&document.visibilityState==="visible")action(check);});
  try{
    readFragment();
    if(!window.supabase?.createClient)throw new Error("Connection library did not load");
    // Test storage before creating an anonymous user. No local directory cache.
    localStorage.setItem(STORAGE+"-probe","1");localStorage.removeItem(STORAGE+"-probe");
    db=window.supabase.createClient(URL,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,storageKey:STORAGE},global:{fetch:(url,options)=>fetch(url,{...options,cache:"no-store"})}});
    action(check);
    setInterval(()=>{if(document.visibilityState==="visible"&&hasSession&&(state==="active"||state==="revoked"))action(check);},30000);
  }catch(e){
    setState("error","Device test unavailable","Use a browser that permits local storage and open the page online.");setBusy(false);
  }
})();
