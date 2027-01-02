/* Turnout Sheet AU administration. No secrets or admin sessions are stored locally. */
(() => {
  "use strict";
  const URL = "https://utpdbwwdqxucljybswct.supabase.co";
  const KEY = "sb_publishable_dNOlNmUn_eaOCbGHIdfm8Q_TWFJDvFf";
  const $ = id => document.getElementById(id);
  const security = window.TurnoutCaptcha?.create($("securityCheck")) || {
    show:()=>{$("securityCheck").hidden=false;}, hide:()=>{$("securityCheck").hidden=true;},
    take:()=>null, reset:()=>{}
  };
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const byName = (a,b) => String(a).localeCompare(String(b),"en-AU",{sensitivity:"base"});
  const cap = s => String(s || "").trim().replace(/(^|[\s'’\-])\p{L}/gu, c => c.toUpperCase());
  const name = m => m ? [m.first_name,m.last_name].filter(Boolean).join(" ") : "Member unavailable";
  const mobile = value => {
    const n = String(value || "").trim().replace(/[\s()-]/g,"");
    if (!n) return "";
    if (/^04\d{8}$/.test(n)) return "+61"+n.slice(1);
    if (/^614\d{8}$/.test(n)) return "+"+n;
    if (/^\+614\d{8}$/.test(n)) return n;
    throw new Error("Enter an Australian mobile number, such as 04XX XXX XXX.");
  };
  const displayMobile = n => /^\+614\d{8}$/.test(n || "") ? ("0"+n.slice(3)).replace(/^(\d{4})(\d{3})(\d{3})$/,"$1 $2 $3") : n || "";
  const tableNames = ["brigades","stations","appliances","members","member_contacts","brigade_contributors","brigade_recipients"];
  const blank = () => Object.fromEntries(tableNames.map(t => [t,[]]));
  let db = null, verified = false, busy = false, data = blank(), tab = "brigades", editor = null, pendingFactor = null, factors = [], idle = null, expiry = null, generation = 0, ready = false;
  let devices = [], devicesReady = false, devicesError = false, inviteLink = "";
  let adminRole = null, adminBrigade = null;
  const isSystemAdmin = () => adminRole === "system_admin";
  const canCreate = t => isSystemAdmin() || !["brigades","contributors"].includes(t);
  const canRemove = t => isSystemAdmin() || t !== "brigades";

  function notice(message="", error=false) {
    const box = $("notice"); box.hidden = !message; box.textContent = message; box.classList.toggle("error",error);
  }
  const errorText = e => String(e?.message || "An unexpected error occurred.").slice(0,400);
  function unwrap({data,error}) { if (error) throw error; return data; }
  function panel(which) {
    for (const id of ["loginPanel","mfaPanel","workspace"]) $(id).hidden = id !== which;
    $("signOut").hidden = which === "loginPanel";
    if (which === "loginPanel") security.show(); else security.hide();
  }
  function setBusy(value) {
    busy = value;
    document.querySelectorAll("button").forEach(b => b.disabled = value);
  }
  function resetIdle() {
    clearTimeout(idle);
    if (db) idle = setTimeout(() => logout("Signed out after 15 minutes of inactivity."), 15*60*1000);
  }
  function scheduleExpiry(s) {
    clearTimeout(expiry);
    const ms = Number(s?.expires_at)*1000-Date.now();
    if (Number.isFinite(ms)) expiry = setTimeout(() => logout("Session expired. Sign in again."), Math.max(0,ms));
  }
  function scrub() {
    verified = false; ready = false; data = blank(); editor = null; pendingFactor = null; factors = [];
    adminRole = null; adminBrigade = null; $("adminScope").textContent = "";
    devices = []; devicesReady = false; devicesError = false; tab = "brigades"; clearInvite();
    $("recordList").replaceChildren(); $("stats").replaceChildren(); $("editorFields").replaceChildren();
    $("filterBrigade").replaceChildren(new Option("All brigades","")); $("search").value = "";
    $("factorSelect").replaceChildren(); $("mfaQR").removeAttribute("src"); $("mfaSecret").textContent = "";
    $("qrPanel").hidden = true; $("verifyPanel").hidden = true; $("enrollPanel").hidden = true;
    $("startEnroll").hidden = false; $("password").value = ""; $("otp").value = ""; $("editorError").textContent = "";
    if ($("editor").open) $("editor").close();
    clearTimeout(idle); clearTimeout(expiry);
  }
  async function logout(message="Signed out.", error=false) {
    const previous = db; db = null; ++generation;
    scrub(); panel("loginPanel"); setBusy(false); notice(message,error);
    if (previous) try { await previous.auth.signOut({scope:"local"}); } catch { /* This tab keeps no persisted credentials. */ }
  }
  async function action(fn, onError=null) {
    if (busy) return;
    const epoch = generation;
    setBusy(true); notice();
    try { await fn(epoch); }
    catch(e) { if (epoch === generation) { if (onError) onError(errorText(e)); else notice(errorText(e),true); } }
    finally { if (epoch === generation) { setBusy(false); resetIdle(); } }
  }
  function assertCurrent(epoch) {
    if (epoch !== generation || !db) throw new Error("Session closed. Sign in again.");
  }
  function makeClient() {
    if (!window.supabase?.createClient) throw new Error("Unable to load the Supabase connection. Check your internet connection and refresh.");
    return window.supabase.createClient(URL,KEY,{
      auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:"turnout-admin-session"},
      global:{fetch:(url,options)=>fetch(url,{...options,cache:"no-store"})}
    });
  }
  // The database determines eligibility, MFA state and brigade scope.
  // Never grant access from an email address or a client-side account ID.
  async function readAdminAccess(epoch) {
    const access=unwrap(await db.rpc("turnout_admin_access")); assertCurrent(epoch);
    if (!access || !["denied","mfa_required","active"].includes(access.status)) {
      throw new Error("Administrator access could not be verified.");
    }
    if (access.status==="active" &&
        !(access.role==="system_admin" ||
          (access.role==="brigade_admin" && typeof access.brigade_id==="string" && access.brigade_id))) {
      throw new Error("Administrator role could not be verified.");
    }
    return access;
  }
  async function verifyScope(epoch) {
    let access;
    try { access=await readAdminAccess(epoch); }
    catch(e) { if(epoch===generation)await logout("Unable to verify administrator access. Sign in again.",true);return false; }
    if(access.status!=="active" || access.role!==adminRole ||
       (adminRole==="brigade_admin" && access.brigade_id!==adminBrigade)) {
      await logout("Administrator access has changed. Sign in again.",true);
      return false;
    }
    return true;
  }
  async function loadFactors(epoch) {
    const all = unwrap(await db.auth.mfa.listFactors()); assertCurrent(epoch);
    factors = (all.all || all.totp || []).filter(f=>f.factor_type==="totp" && f.status==="verified");
    // Some SDK versions return a verified TOTP list separately.
    if (!factors.length) factors=(all.totp||[]).filter(f=>f.status==="verified");
    $("factorSelect").replaceChildren();
    for (const f of factors) $("factorSelect").add(new Option(f.friendly_name || "Authenticator",f.id));
    $("factorLabel").hidden = $("factorSelect").hidden = factors.length < 2;
    $("verifyPanel").hidden = !factors.length;
    $("enrollPanel").hidden = !!factors.length;
    $("startEnroll").hidden = false;
    panel("mfaPanel");
  }
  $("loginForm").addEventListener("submit",event=>{
    event.preventDefault();
    if (busy) return;
    const captchaToken=security.take();
    if (!captchaToken) { notice("Complete the security check before signing in.",true); return; }
    action(async epoch=>{
      const password=$("password").value;
      $("password").value="";
      let result;
      try {
        db=makeClient();
        result=unwrap(await db.auth.signInWithPassword({email:$("email").value.trim(),password,options:{captchaToken}}));
      }
      catch(e) { db=null; security.reset(); throw e; }
      assertCurrent(epoch);
      if (!result.user || result.user.is_anonymous) {
        await logout("This account is not authorised to administer Turnout Sheet.",true); return;
      }
      let access;
      try { access=await readAdminAccess(epoch); }
      catch(e) { if(epoch===generation) await logout(errorText(e),true); return; }
      if(access.status==="denied") {
        await logout("This account is not authorised to administer Turnout Sheet.",true); return;
      }
      scheduleExpiry(result.session);
      panel("mfaPanel");
      const assurance=unwrap(await db.auth.mfa.getAuthenticatorAssuranceLevel()); assertCurrent(epoch);
      if(assurance.currentLevel==="aal2") await enterDirectory(epoch);
      else await loadFactors(epoch);
    });
  });
  $("startEnroll").addEventListener("click",()=>{
    action(async epoch=>{
      const current=unwrap(await db.auth.mfa.listFactors()); assertCurrent(epoch);
      if ((current.totp||[]).some(f=>f.status==="verified")) { await loadFactors(epoch); return; }
      // Only remove abandoned, unverified factors previously created by this page.
      for(const f of current.all||[]) if(f.status==="unverified"&&f.factor_type==="totp"&&String(f.friendly_name||"").startsWith("Turnout Sheet Admin ")) {
        unwrap(await db.auth.mfa.unenroll({factorId:f.id})); assertCurrent(epoch);
      }
      const result=unwrap(await db.auth.mfa.enroll({factorType:"totp",friendlyName:"Turnout Sheet Admin "+Date.now().toString(36)})); assertCurrent(epoch);
      const qr=String(result.totp?.qr_code||"");
      if(!qr||!result.id) throw new Error("Authenticator setup returned incomplete information. Try again.");
      pendingFactor=result.id;
      $("mfaQR").src=qr.startsWith("data:image/svg+xml")?qr:qr.trim().startsWith("<svg")?"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(qr):"";
      $("mfaSecret").textContent=result.totp.secret||"";
      $("qrPanel").hidden=false; $("startEnroll").hidden=true; $("verifyPanel").hidden=false; $("otp").focus();
    });
  });
  $("verifyForm").addEventListener("submit",event=>{
    event.preventDefault();
    action(async epoch=>{
      const code=$("otp").value.trim(); $("otp").value="";
      const factorId=pendingFactor||$("factorSelect").value;
      if(!factorId||!/^\d{6}$/.test(code))throw new Error("Enter the six-digit authenticator code.");
      const challenge=unwrap(await db.auth.mfa.challenge({factorId})); assertCurrent(epoch);
      unwrap(await db.auth.mfa.verify({factorId,challengeId:challenge.id,code})); assertCurrent(epoch);
      $("mfaQR").removeAttribute("src"); $("mfaSecret").textContent=""; $("qrPanel").hidden=true; pendingFactor=null;
      await enterDirectory(epoch);
    });
  });
  async function enterDirectory(epoch) {
    const user=unwrap(await db.auth.getUser()).user; assertCurrent(epoch);
    const aal=unwrap(await db.auth.mfa.getAuthenticatorAssuranceLevel()); assertCurrent(epoch);
    if(!user || user.is_anonymous || aal.currentLevel!=="aal2")throw new Error("Administrator verification is incomplete.");
    let access;
    try { access=await readAdminAccess(epoch); }
    catch(e) { if(epoch===generation) await logout(errorText(e),true); return; }
    if(access.status!=="active"){
      await logout("Administrator verification or authorisation is incomplete.",true); return;
    }
    const session=unwrap(await db.auth.getSession()).session; assertCurrent(epoch);
    scheduleExpiry(session);
    adminRole=access.role; adminBrigade=access.role==="brigade_admin"?access.brigade_id:null;
    $("adminScope").textContent=isSystemAdmin()?"System Administrator · All brigades":"Brigade Administrator";
    verified=true; panel("workspace"); await refreshDirectory(epoch);
  }
  function requireVerified() {
    if(!verified||!db)throw new Error("Sign in with your authenticator first.");
  }
  async function fetchRows(table,columns,orders,epoch) {
    const rows=[], size=300;
    for (let from=0; ; from+=size) {
      assertCurrent(epoch);
      let q=db.from(table).select(columns);
      for(const col of orders)q=q.order(col,{ascending:true});
      const result=unwrap(await q.range(from,from+size-1)); assertCurrent(epoch);
      if(!Array.isArray(result))throw new Error("Unexpected database result.");
      rows.push(...result);
      if(result.length<size) return rows;
      if(rows.length>=30000)throw new Error("Directory limit reached. Narrower database queries are required.");
    }
  }
  async function refreshDirectory(epoch) {
    requireVerified(); ready=false;
    const previousFilter=$("filterBrigade").value;
    data=blank(); devices=[]; devicesReady=false; devicesError=false;
    $("stats").replaceChildren(); $("recordList").replaceChildren(el("p","Loading directory…","empty")); $("addRecord").hidden=true;
    $("filterBrigade").replaceChildren(new Option("Loading…",""));
    if(!await verifyScope(epoch))return; assertCurrent(epoch);
    const requests=[
      ["brigades","id,name,pager_code",["id"]],
      ["stations","id,brigade_id,name,address,pager_code",["id"]],
      ["appliances","id,station_id,name",["id"]],
      ["members","id,brigade_id,first_name,last_name,is_officer",["id"]],
      ["member_contacts","member_id,mobile",["member_id"]],
      ["brigade_contributors","brigade_id,member_id",["brigade_id","member_id"]],
      ["brigade_recipients","brigade_id,member_id",["brigade_id"]]
    ];
    try {
      const results=await Promise.all(requests.map(([t,c,o])=>fetchRows(t,c,o,epoch))); assertCurrent(epoch);
      data=Object.fromEntries(requests.map(([t],i)=>[t,results[i]]));
      if(!isSystemAdmin() && (data.brigades.length!==1 || data.brigades[0].id!==adminBrigade ||
          data.stations.some(r=>r.brigade_id!==adminBrigade) ||
          data.appliances.some(r=>!data.stations.some(s=>s.id===r.station_id)) ||
          data.members.some(r=>r.brigade_id!==adminBrigade) ||
          data.member_contacts.some(r=>!data.members.some(m=>m.id===r.member_id)) ||
          data.brigade_contributors.some(r=>r.brigade_id!==adminBrigade) ||
          data.brigade_recipients.some(r=>r.brigade_id!==adminBrigade))) {
        await logout("Unexpected directory scope. Access closed; contact the system administrator.",true); return;
      }
      if(!isSystemAdmin())$("adminScope").textContent="Brigade Administrator · "+data.brigades[0].name;
      $("filterBrigade").replaceChildren(new Option("All brigades",""),...data.brigades.map(b=>new Option(b.name,b.id)));
      $("filterBrigade").value=previousFilter;
      ready=true; render();
    } catch(e) {
      if(epoch===generation){data=blank();$("stats").replaceChildren();$("filterBrigade").replaceChildren(new Option("All brigades",""));$("recordList").replaceChildren(el("p","Directory could not be loaded. Press Refresh to retry.","empty"));$("addRecord").hidden=true;}
      throw e;
    }
  }
  const brigade = id=>data.brigades.find(b=>b.id===id);
  const station = id=>data.stations.find(s=>s.id===id);
  const member = id=>data.members.find(m=>m.id===id);
  const contact = id=>data.member_contacts.find(m=>m.member_id===id)?.mobile||"";
  const brigadeName = id=>brigade(id)?.name||"Brigade unavailable";
  const memberTitle = m=>name(m)+" · "+brigadeName(m.brigade_id);
  const suppliers = {
    brigades:"Brigades",stations:"Stations",appliances:"Appliances",members:"Members",contributors:"Contributing members",recipients:"Report recipients",devices:"Device approvals"
  };
  const singular = {brigades:"brigade",stations:"station",appliances:"appliance",members:"member",contributors:"contributor",recipients:"recipient",devices:"invitation"};
  const help={
    brigades:"Register each brigade and its pager abbreviation.",
    stations:"Register stations and their road addresses, including satellite stations.",
    appliances:"Register appliances against their station.",
    members:"Add or edit members. Mobile numbers are held separately in the private directory.",
    contributors:"Give a brigade access to selected members of neighbouring brigades.",
    recipients:"Set the nominated Captain or administrator who receives each brigade's reports.",
    devices:"Create a single-use, 24-hour invitation or revoke access. Use fictional records for pilot testing."
  };
  function rowFor(t,r) {
    if(t==="brigades")return {row:r,title:r.name,sub:r.pager_code,info:data.members.filter(m=>m.brigade_id===r.id).length+" members",scope:r.id};
    if(t==="stations")return {row:r,title:r.name,sub:r.address,info:brigadeName(r.brigade_id)+(r.pager_code?" · "+r.pager_code:""),scope:r.brigade_id};
    if(t==="appliances"){const s=station(r.station_id);return {row:r,title:r.name,sub:s?.name||"Station unavailable",info:brigadeName(s?.brigade_id),scope:s?.brigade_id};}
    if(t==="members")return {row:r,title:name(r),sub:brigadeName(r.brigade_id)+(r.is_officer?" · Officer":""),info:displayMobile(contact(r.id))||"No mobile",scope:r.brigade_id};
    if(t==="contributors"){const m=member(r.member_id);return {row:r,title:name(m),sub:"From "+brigadeName(m?.brigade_id),info:"Available to "+brigadeName(r.brigade_id),scope:r.brigade_id};}
    const m=member(r.member_id);
    return {row:r,title:brigadeName(r.brigade_id),sub:name(m),info:displayMobile(contact(r.member_id))||"No mobile",scope:r.brigade_id};
  }
  const tableFor = t=>t==="contributors"?"brigade_contributors":t==="recipients"?"brigade_recipients":t;
  function control(label,fn,cls="secondary") { const b=el("button",label,cls); b.type="button"; b.addEventListener("click",fn); return b; }
  function render() {
    if(!verified||!ready)return;
    const selected=$("filterBrigade").value;
    $("filterBrigade").replaceChildren(...(isSystemAdmin()?[new Option("All brigades","")]:[]),...data.brigades.slice().sort((a,b)=>byName(a.name,b.name)).map(b=>new Option(b.name,b.id)));
    $("filterBrigade").value=isSystemAdmin()?(data.brigades.some(b=>b.id===selected)?selected:""):adminBrigade;
    const stats=$("stats"); stats.replaceChildren();
    for(const t of ["brigades","stations","appliances","members"]){
      const box=el("div",undefined,"stat"); box.append(el("strong",String(data[t].length)),el("span",suppliers[t])); stats.append(box);
    }
    for(const b of $("tabs").querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.dataset.tab===tab));
    $("sectionTitle").textContent=suppliers[tab]; $("sectionHelp").textContent=!isSystemAdmin()&&tab==="contributors"?"View or remove contributor links. Contact the system administrator to request a new cross-brigade link.":!isSystemAdmin()&&tab==="brigades"?"Manage your assigned brigade details.":help[tab];
    $("addRecord").textContent=tab==="devices"?"Create invitation":tab==="recipients"?"Set recipient":"Add "+singular[tab]; $("addRecord").hidden=!canCreate(tab);
    renderRows();
  }
  function renderRows() {
    if(!verified||!ready)return;
    if(tab==="devices"){renderDeviceRows();return;}
    const search=$("search").value.trim().toLowerCase(), filter=$("filterBrigade").value, root=$("recordList");
    let list=data[tableFor(tab)].map(r=>rowFor(tab,r)).filter(r=>(!filter||r.scope===filter)&&(!search||[r.title,r.sub,r.info].join(" ").toLowerCase().includes(search))).sort((a,b)=>byName(a.title,b.title)||byName(a.sub,b.sub));
    root.replaceChildren();
    if(!list.length){root.append(el("p",data[tableFor(tab)].length?"No matching records.":"No "+suppliers[tab].toLowerCase()+" registered yet.","empty"));return;}
    const t=tab;
    for(const r of list) {
      const row=el("article",undefined,"record"), identity=el("div"), actions=el("div",undefined,"record-actions");
      identity.append(el("strong",r.title),el("small",r.sub)); const info=el("div",r.info,"record-info");
      if(t!=="contributors")actions.append(control("Edit",()=>openEditor(t,r.row)));
      if(canRemove(t))actions.append(control("Remove",()=>removeRecord(t,r.row,r.title),"danger"));
      row.append(identity,info,actions);root.append(row);
    }
  }
  const fmtDate = value => {
    const d=new Date(value);return value&&Number.isFinite(d.getTime())?d.toLocaleString("en-AU",{dateStyle:"medium",timeStyle:"short",hour12:false}):"";
  };
  async function refreshDevices(epoch) {
    requireVerified();devicesReady=false;devicesError=false;devices=[];
    if(tab==="devices")renderDeviceRows();
    try{
      if(!await verifyScope(epoch))return; assertCurrent(epoch);
      const result=unwrap(await db.rpc("manage_turnout_devices",{p_action:"list"}));assertCurrent(epoch);
      if(!Array.isArray(result))throw new Error("Unexpected device list.");
      if(!isSystemAdmin()&&result.some(d=>d.brigade_id!==adminBrigade)){
        await logout("Unexpected device scope. Access closed; contact the system administrator.",true);return;
      }
      devices=result;devicesReady=true;if(tab==="devices")renderDeviceRows();
    }catch(e){
      if(epoch===generation){devices=[];devicesReady=false;devicesError=true;if(tab==="devices")renderDeviceRows();}
      throw e;
    }
  }
  function renderDeviceRows() {
    if(tab!=="devices"||!verified||!ready)return;
    const root=$("recordList");root.replaceChildren();$("addRecord").hidden=!devicesReady;
    if(!devicesReady){root.append(el("p",devicesError?"Device approvals could not load. Press Refresh to retry.":"Loading device approvals…","empty"));return;}
    const search=$("search").value.trim().toLowerCase(),filter=$("filterBrigade").value;
    const rows=devices.filter(d=>(!filter||d.brigade_id===filter)&&[d.device_label,brigadeName(d.brigade_id),d.status].join(" ").toLowerCase().includes(search));
    if(!rows.length){root.append(el("p",devices.length?"No matching devices.":"No device approvals yet.","empty"));return;}
    for(const d of rows){
      const status=String(d.status||"").toLowerCase();
      const row=el("article",undefined,"record"),identity=el("div"),info=el("div",undefined,"record-info"),actions=el("div",undefined,"record-actions");
      identity.append(el("strong",d.device_label),el("small",brigadeName(d.brigade_id)));
      const states={pending:"Pending activation",active:"Active",expired:"Expired",revoked:"Revoked",inactive:"Inactive"};
      info.append(el("span",states[status]||"Unknown","device-status "+(states[status]?status:"")),el("small",status==="pending"?"Expires "+fmtDate(d.invite_expires_at):status==="revoked"?"Revoked "+fmtDate(d.revoked_at):status==="active"?"Activated "+fmtDate(d.activated_at):"Created "+fmtDate(d.created_at),"device-caption"));
      if(status==="pending"||status==="active")actions.append(control("Revoke",()=>revokeDevice(d),"danger"));
      row.append(identity,info,actions);root.append(row);
    }
  }
  function revokeDevice(d) {
    if(busy||!verified||!devicesReady)return;
    if(!confirm("Revoke "+d.device_label+"? The invitation or future online access will be disabled."))return;
    action(async epoch=>{
      const result=unwrap(await db.rpc("manage_turnout_devices",{p_action:"revoke",p_id:d.id}));assertCurrent(epoch);
      if(!result?.revoked)throw new Error("The approval was not revoked.");
      try{await refreshDevices(epoch);assertCurrent(epoch);notice("Device approval revoked.");}
      catch(e){if(epoch===generation)notice("Approval revoked, but the list could not refresh. Press Refresh.",true);}
    });
  }
  function wipeInvite(){
    inviteLink="";$("inviteCode").value="";$("inviteSummary").textContent="";$("inviteCopyResult").textContent="";
    const qr=$("inviteQR");qr.width=1;qr.height=1;qr.hidden=true;
  }
  function clearInvite(){
    wipeInvite();
    if($("inviteDialog").open)$("inviteDialog").close();
  }
  function showInvite(result,brigadeId,label){
    $("inviteSummary").textContent=label+" · "+brigadeName(brigadeId)+" · Expires "+fmtDate(result.expires_at);
    $("inviteCode").value=result.invite_code;$("inviteCopyResult").textContent="";
    const url=new window.URL("./device-test.html",window.location.href);
    url.hash="invite="+result.invite_code;inviteLink=url.href;
    const qr=$("inviteQR");
    try{window.TurnoutInviteQR(qr,inviteLink);qr.hidden=false;}
    catch(e){qr.hidden=true;$("inviteCopyResult").textContent="QR could not be drawn. Use Copy activation link or the manual code.";}
    $("inviteDialog").showModal();
  }
  $("closeInvite").addEventListener("click",clearInvite);
  $("inviteDialog").addEventListener("cancel",event=>{event.preventDefault();clearInvite();});
  $("inviteDialog").addEventListener("close",wipeInvite);
  $("copyInvite").addEventListener("click",async ()=>{
    if(!verified||!db||!$("inviteCode").value)return;
    try{await navigator.clipboard.writeText($("inviteCode").value);if($("inviteDialog").open)$("inviteCopyResult").textContent="Copied. Keep this code private.";}
    catch(e){if($("inviteDialog").open){$("inviteCode").select();$("inviteCopyResult").textContent="Copy the selected code manually.";}}
  });
  $("copyInviteLink").addEventListener("click",async ()=>{
    if(!verified||!db||!inviteLink)return;
    try{await navigator.clipboard.writeText(inviteLink);if($("inviteDialog").open)$("inviteCopyResult").textContent="Activation link copied. Keep it private.";}
    catch(e){if($("inviteDialog").open)$("inviteCopyResult").textContent="Unable to copy the link. Scan the QR code or copy the manual code.";}
  });
  $("tabs").addEventListener("click",event=>{
    const b=event.target.closest("button[data-tab]");if(!b||busy||!ready)return;
    tab=b.dataset.tab; $("search").value="";render();
    if(tab==="devices")action(async epoch=>refreshDevices(epoch));
  });
  $("search").addEventListener("input",renderRows); $("filterBrigade").addEventListener("change",renderRows);
  $("refresh").addEventListener("click",()=>action(async epoch=>{if(tab==="devices")await refreshDevices(epoch);else await refreshDirectory(epoch);assertCurrent(epoch);notice("Directory refreshed.");}));
  $("signOut").addEventListener("click",()=>logout());
  $("addRecord").addEventListener("click",()=>openEditor(tab,null));
  function editorMessage(msg) { $("editorError").hidden=!msg; $("editorError").textContent=msg; }
  function closeEditor() { if(busy)return; $("editor").close(); editor=null; $("editorFields").replaceChildren(); editorMessage(""); }
  $("closeEditor").addEventListener("click",closeEditor); $("cancelEditor").addEventListener("click",closeEditor);
  $("editor").addEventListener("cancel",event=>{event.preventDefault();closeEditor();});
  const sortedBrigades=()=>data.brigades.slice().sort((a,b)=>byName(a.name,b.name)).map(b=>[b.id,b.name]);
  const sortedMembers=()=>data.members.slice().sort((a,b)=>byName(name(a),name(b)));
  function field(id,label,value="",options={}) {
    const node=el(options.choices?"select":"input");node.id="edit-"+id;node.name=id;node.required=options.required!==false;
    const labelNode=el("label",label);labelNode.htmlFor=node.id;
    if(options.choices){
      node.add(new Option("Select "+label.toLowerCase(),"")); for(const [v,l] of options.choices)node.add(new Option(l,v));node.value=value??"";
    }else{node.type=options.type||"text";node.value=value??"";node.autocomplete="off";node.maxLength=options.maxLength||160;if(options.autoCap){node.autocapitalize="words";node.addEventListener("blur",()=>node.value=cap(node.value));}if(options.upper){node.autocapitalize="characters";node.addEventListener("input",()=>node.value=node.value.toUpperCase());}if(options.pattern)node.pattern=options.pattern;if(options.type==="tel")node.inputMode="tel";if(options.placeholder)node.placeholder=options.placeholder;}
    $("editorFields").append(labelNode,node);
    if(options.hint)$("editorFields").append(el("p",options.hint,"hint"));
    editor.fields[id]=node;return node;
  }
  function checkField(id,label,value) {
    const labelNode=el("label",undefined,"check-label"),node=el("input");node.type="checkbox";node.id="edit-"+id;node.checked=!!value;labelNode.append(node,document.createTextNode(label));$("editorFields").append(labelNode);editor.fields[id]=node;
  }
  function openEditor(t,r) {
    if(busy||!verified||!ready)return;
    if(!r&&!canCreate(t)){notice("Contact the system administrator for this operation.",true);return;}
    if(t!=="brigades"&&!data.brigades.length){notice("Register a brigade first.",true);return;}
    if(t==="appliances"&&!data.stations.length){notice("Register a station first.",true);return;}
    if(["contributors","recipients"].includes(t)&&!data.members.length){notice("Register members first.",true);return;}
    if(t==="devices"&&!devicesReady){notice("Refresh the device list first.",true);return;}
    if(t==="recipients"&&!data.members.some(m=>contact(m.id))){notice("Add a mobile number to the intended recipient first.",true);return;}
    editor={t,r,fields:{}}; $("editorFields").replaceChildren(); editorMessage("");
    $("editorTitle").textContent=t==="devices"?"Create device invitation":t==="recipients"?"Set report recipient":(r?"Edit ":"Add ")+singular[t];
    const selected=$("filterBrigade").value||"";
    $("saveRecord").textContent=t==="devices"?"Create invitation":"Save";
    if(t==="devices"){
      field("brigade_id","Brigade",selected,{choices:sortedBrigades()});
      field("device_label","Device label","",{maxLength:80,placeholder:"e.g. Captain test phone",hint:"Use a label you will recognise. No personal details required."});
    }
    if(t==="brigades"){field("name","Brigade name",r?.name,{autoCap:true});field("pager_code","Pager abbreviation",r?.pager_code,{upper:true,pattern:"[A-Z0-9]{2,12}",maxLength:12,placeholder:"e.g. CONN"});}
    if(t==="stations"){field("brigade_id","Brigade",r?.brigade_id||selected,{choices:sortedBrigades()});field("name","Station name",r?.name,{autoCap:true});field("address","Road address",r?.address,{maxLength:240});field("pager_code","Station pager abbreviation",r?.pager_code,{upper:true,pattern:"[A-Z0-9]{2,12}",maxLength:12,required:false,placeholder:"e.g. MTDU"});}
    if(t==="appliances"){field("station_id","Station",r?.station_id,{choices:data.stations.slice().sort((a,b)=>byName(a.name,b.name)).map(s=>[s.id,s.name+" · "+brigadeName(s.brigade_id)])});field("name","Appliance name",r?.name,{autoCap:true,placeholder:"e.g. CONN Tanker 1"});}
    if(t==="members"){
      field("brigade_id","Brigade",r?.brigade_id||selected,{choices:sortedBrigades()});
      field("first_name","First name",r?.first_name,{autoCap:true});
      field("last_name","Surname",r?.last_name,{autoCap:true});
      field("mobile","Mobile number",r?displayMobile(contact(r.id)):"",{type:"tel",required:false,maxLength:24,placeholder:"04XX XXX XXX",hint:"Used for OIC and report SMS contact. Leave blank if not registered."});
      checkField("is_officer","Officer (eligible report recipient)",r?.is_officer);
    }
    if(t==="contributors"){
      const home=field("brigade_id","Receiving brigade",selected,{choices:sortedBrigades()});
      const person=field("member_id","Contributing member","",{choices:[]});
      function populate(){person.replaceChildren(new Option("Select contributing member",""),...sortedMembers().filter(m=>m.brigade_id!==home.value&&!data.brigade_contributors.some(c=>c.brigade_id===home.value&&c.member_id===m.id)).map(m=>new Option(memberTitle(m),m.id)));person.value="";}
      home.addEventListener("change",populate);populate();
    }
    if(t==="recipients"){
      const assigned=field("brigade_id","Brigade",r?.brigade_id||selected,{choices:sortedBrigades()});
      if(r)assigned.disabled=true;
      field("member_id","Report recipient",r?.member_id,{choices:sortedMembers().filter(m=>contact(m.id)).map(m=>[m.id,memberTitle(m)+" · "+displayMobile(contact(m.id))])});
    }
    $("editor").showModal();Object.values(editor.fields).find(n=>!n.disabled)?.focus();
  }
  $("editorForm").addEventListener("submit",event=>{
    event.preventDefault();if(!editor)return;
    const snapshot=editor;
    action(async epoch=>{
      editorMessage(""); requireVerified();
      const {t,r,fields}=snapshot;
      if(!r&&!canCreate(t))throw new Error("Contact the system administrator for this operation.");
      const v=k=>String(fields[k]?.value||"").trim();
      const required=k=>{ const value=v(k);if(!value)throw new Error("Complete all required fields.");return value; };
      let payload,table=tableFor(t);
      if(t==="devices"){
        const brigadeId=required("brigade_id"), label=required("device_label");
        const result=unwrap(await db.rpc("manage_turnout_devices",{p_action:"create",p_brigade_id:brigadeId,p_device_label:label}));assertCurrent(epoch);
        if(!/^[a-f0-9]{64}$/.test(result?.invite_code||"")||!result.id)throw new Error("Invitation creation returned incomplete information. Refresh before trying again.");
        $("editor").close();editor=null;$("editorFields").replaceChildren();
        showInvite(result,brigadeId,label);
        try{await refreshDevices(epoch);assertCurrent(epoch);notice("Invitation created.");}
        catch(e){if(epoch===generation)notice("Invitation created, but the list could not refresh. Press Refresh after closing the invitation.",true);}
        return;
      }
      if(t==="members"){
        const params={p_member_id:r?.id||null,p_brigade_id:required("brigade_id"),p_first_name:cap(required("first_name")),p_last_name:cap(required("last_name")),p_is_officer:fields.is_officer.checked,p_mobile:mobile(v("mobile"))||null};
        if(r&&data.brigade_recipients.some(x=>x.member_id===r.id)&&!params.p_mobile)throw new Error("This member is a nominated report recipient. Change their recipient assignment before removing their mobile number.");
        if(r&&params.p_brigade_id!==r.brigade_id&&!confirm("Move "+name(r)+" to another brigade? Existing contributor and recipient assignments will remain until you review them."))return;
        const saved=unwrap(await db.rpc("save_turnout_member",params));assertCurrent(epoch);if(!saved)throw new Error("The member was not saved.");
      }else{
        if(t==="brigades")payload={name:cap(required("name")),pager_code:required("pager_code").toUpperCase()};
        if(t==="stations")payload={brigade_id:required("brigade_id"),name:cap(required("name")),address:required("address"),pager_code:v("pager_code").toUpperCase()||null};
        if(t==="appliances")payload={station_id:required("station_id"),name:cap(required("name"))};
        if(t==="contributors"){
          payload={brigade_id:required("brigade_id"),member_id:required("member_id")};
          if(member(payload.member_id)?.brigade_id===payload.brigade_id)throw Error("Choose a member from a different brigade.");
        }
        if(t==="recipients"){
          payload={brigade_id:required("brigade_id"),member_id:required("member_id")};
          if(!contact(payload.member_id))throw Error("The recipient must have a registered mobile number.");
          const existing=data.brigade_recipients.find(x=>x.brigade_id===payload.brigade_id);
          if(existing&&existing.member_id!==payload.member_id&&!confirm("Replace the report recipient for "+brigadeName(payload.brigade_id)+"?"))return;
        }
        // Select the returned row so a denied or stale write cannot look successful.
        let q;
        if(t==="recipients")q=db.from(table).upsert(payload,{onConflict:"brigade_id"}).select("brigade_id").single();
        else if(t==="contributors")q=db.from(table).insert(payload).select("member_id").single();
        else if(r)q=db.from(table).update(payload).eq("id",r.id).select("id").single();
        else q=db.from(table).insert(payload).select("id").single();
        unwrap(await q);assertCurrent(epoch);
      }
      // Close only after the database confirms the write.
      $("editor").close();editor=null;$("editorFields").replaceChildren();
      try{await refreshDirectory(epoch);assertCurrent(epoch);notice("Saved successfully.");}
      catch(e){if(epoch===generation)notice("The record was saved, but the refreshed directory could not be loaded. Press Refresh. "+errorText(e),true);}
    },msg=>editorMessage(msg));
  });
  function removeRecord(t,r,title) {
    if(busy||!verified||!ready)return;
    if(!canRemove(t)){notice("Contact the system administrator for this operation.",true);return;}
    if(t==="brigades"&&(data.stations.some(x=>x.brigade_id===r.id)||data.members.some(x=>x.brigade_id===r.id)||data.brigade_contributors.some(x=>x.brigade_id===r.id)||data.brigade_recipients.some(x=>x.brigade_id===r.id))){notice("Remove this brigade's stations, members, contributor assignments and recipient first.",true);return;}
    if(t==="stations"&&data.appliances.some(x=>x.station_id===r.id)){notice("Remove or move this station's appliances first.",true);return;}
    if(t==="members"&&data.brigade_recipients.some(x=>x.member_id===r.id)){notice("Change this member's report recipient assignment first.",true);return;}
    const detail=t==="members"?" Their contact number and contributor assignments will also be removed.":"";
    if(!confirm("Remove "+title+"?"+detail))return;
    action(async epoch=>{
      requireVerified();let q=db.from(tableFor(t)).delete();
      if(t==="contributors")q=q.eq("brigade_id",r.brigade_id).eq("member_id",r.member_id).select("member_id");
      else if(t==="recipients")q=q.eq("brigade_id",r.brigade_id).select("brigade_id");
      else q=q.eq("id",r.id).select("id");
      const removed=unwrap(await q);assertCurrent(epoch);
      if(!removed?.length)throw new Error("Nothing was removed. Refresh and try again.");
      try{await refreshDirectory(epoch);assertCurrent(epoch);notice("Record removed.");}
      catch(e){if(epoch===generation)notice("Record removed, but refresh failed. Press Refresh. "+errorText(e),true);}
    });
  }
  for(const type of ["pointerdown","keydown"])document.addEventListener(type,()=>{if(db)resetIdle();},{passive:true});
  window.addEventListener("pagehide",()=>{db=null;++generation;scrub();panel("loginPanel");security.hide();});
  window.addEventListener("pageshow",event=>{if(event.persisted)window.location.reload();});
  security.show();
  // The server policies, not this front-end check, authorise every database operation.
  if(!window.supabase?.createClient){notice("The online database connection could not be loaded. Refresh the page when you have internet access.",true);$("loginForm").querySelector('button[type="submit"]').disabled=true;}
})();
