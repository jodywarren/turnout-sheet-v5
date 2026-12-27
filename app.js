const tabs = document.querySelectorAll("nav button");
const pages = document.querySelectorAll("main > section");
const C = window.TurnoutCore;
function showPage(pageName) {
  if (!document.getElementById("send").hidden && window.TurnoutSaveNotes && !window.TurnoutSaveNotes()) { document.getElementById("sendStatus").textContent="Unable to save your notes. Copy them before leaving."; return; }
  const e = C.read("turnoutDemoIncident"), r = C.read("turnoutDemoResponse");
  let issues = [];
  if (pageName !== "event") {
    if(window.TurnoutEvent?.busy()){pageName="event";issues=["Wait until the screenshot finishes saving."];}
    else if(!e?.id){pageName="event";issues=["Start an event first."];}
  }
  pages.forEach(page => page.hidden = page.id !== pageName);
  tabs.forEach(tab => {
    const active = tab.dataset.page === pageName;
    tab.classList.toggle("active",active);
    tab.setAttribute("aria-current",active ? "page" : "false");
  });
  window.scrollTo(0,0);
  window.dispatchEvent(new CustomEvent("turnoutPageChanged",{detail:pageName}));
  if (issues.length) {
    if(pageName === "event" && e?.id) refreshHeader();
    document.getElementById(pageName === "event" ? "eventStatus" : "responderStatus").textContent = issues.join(" ");
  }
}
tabs.forEach(tab => tab.addEventListener("click",()=>showPage(tab.dataset.page)));
const themeButton = document.getElementById("themeButton");
function setTheme(dark) {
  document.body.classList.toggle("dark",dark);
  themeButton.textContent = dark ? "Light mode" : "Dark mode";
  localStorage.setItem("turnoutTheme",dark ? "dark" : "light");
}
themeButton.addEventListener("click",()=>setTheme(!document.body.classList.contains("dark")));
const setup = document.getElementById("setup");
const admin = document.getElementById("administration");
const home = document.getElementById("homeBrigade");
function refreshHome() {
  home.replaceChildren(new Option("Select your brigade",""));
  C.list("turnoutDemoBrigades").sort((a,b)=>a.name.localeCompare(b.name)).forEach(b=>home.add(new Option(b.name,C.id(b))));
  home.value = C.homeId();
}
home.addEventListener("change",()=>{
  localStorage.setItem("turnoutHomeBrigade",JSON.stringify(home.value));
  window.dispatchEvent(new Event("homeBrigadeUpdated"));
  document.getElementById("homeStatus").textContent = "Brigade saved on this device.";
});
document.getElementById("setupButton").addEventListener("click",()=>{if(window.TurnoutSaveNotes&&!window.TurnoutSaveNotes())return;refreshHome();setup.showModal();});
document.getElementById("closeSetup").addEventListener("click",()=>setup.close());
document.getElementById("openAdministration").addEventListener("click",()=>{setup.close();admin.showModal();});
document.getElementById("closeAdministration").addEventListener("click",()=>{admin.close();refreshHome();setup.showModal();});
function refreshHeader() {
  const e = C.read("turnoutDemoIncident"), r = C.read("turnoutDemoResponse");
  const eventReady=C.eventIssues(e).length===0;
  const respondersReady=C.responseIssues(e,r).length===0;
  const ready={event:eventReady,responders:respondersReady,send:eventReady&&respondersReady};
  for(const tab of tabs){
    const done=ready[tab.dataset.page];
    tab.classList.toggle("tab-complete",done);tab.classList.toggle("tab-attention",!done);
    const label=({event:"Event",responders:"Responders",send:"Send"})[tab.dataset.page];
    tab.textContent=label+(done?" ✓":"");tab.setAttribute("aria-label",label+(done?", complete":", needs attention"));
  }
  const incident = document.getElementById("incidentHeader");
  const shown = Boolean(e?.id || !document.getElementById("eventForm").hidden);
  incident.hidden = !shown;
  const input=document.getElementById("controlName"), locked=e?.controlLocked===true&&Boolean(e?.controlName);
  if(document.activeElement!==input&&input.value!==(e?.controlName||""))input.value=e?.controlName||"";
  incident.classList.toggle("confirmed",locked);
  document.getElementById("controlLabel").hidden=locked;
  input.hidden=locked;input.readOnly=locked;
  document.getElementById("confirmControl").hidden=locked;
  document.getElementById("unlockControl").hidden=!locked;
  const display=document.getElementById("controlDisplay");
  display.hidden=!locked;display.textContent=locked?C.controlLabel(e.controlName):"";
  const o = C.officer(e,r);
  const h = document.getElementById("oicHeader"), name=document.getElementById("oicName"), phone=document.getElementById("oicPhone");
  name.textContent = o ? "OIC: "+o.name : "OIC: Not selected";
  phone.hidden = !o?.phone;
  phone.textContent = o?.phone || "";
  if(o?.phone) phone.href = "tel:"+o.phone.replace(/[^+0-9]/g,""); else phone.removeAttribute("href");
  h.hidden = !shown;
  h.classList.toggle("confirmed",Boolean(o));
}
["turnoutManualOpened","turnoutEventUpdated","turnoutResponseUpdated","membersUpdated","brigadesUpdated","homeBrigadeUpdated","stationsUpdated","appliancesUpdated"].forEach(ev=>window.addEventListener(ev,refreshHeader));
window.addEventListener("brigadesUpdated",()=>{refreshHome();window.dispatchEvent(new Event("homeBrigadeUpdated"));});
setTheme(localStorage.getItem("turnoutTheme") === "dark");
refreshHome();
refreshHeader();
showPage("event");
