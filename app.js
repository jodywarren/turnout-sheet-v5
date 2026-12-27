const tabs = document.querySelectorAll("nav button");
const pages = document.querySelectorAll("main > section");
const C = window.TurnoutCore;
function showPage(pageName) {
  if (!document.getElementById("send").hidden && window.TurnoutSaveNotes && !window.TurnoutSaveNotes()) { document.getElementById("sendStatus").textContent="Unable to save your notes. Copy them before leaving."; return; }
  const e = C.read("turnoutDemoIncident"), r = C.read("turnoutDemoResponse");
  let issues = [];
  if (pageName !== "event") {
    if (window.TurnoutEvent?.busy()) { pageName = "event"; issues = ["Wait until the screenshot or photos finish saving."]; }
    else if ((issues = C.eventIssues(e)).length) pageName = "event";
    else if (pageName === "send" && (issues = C.sendIssues(e,r)).length) pageName = "responders";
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
    if(pageName === "event") document.getElementById("eventForm").hidden = false;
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
  const incident = document.getElementById("incidentHeader");
  incident.textContent = e?.id ? [C.title(e),e.address,C.when(e)].filter(Boolean).join(" · ") : "";
  incident.hidden = !incident.textContent;
  const o = C.officer(e,r);
  const h = document.getElementById("oicHeader");
  h.textContent = e?.id ? (o ? "OIC: "+o.name+" "+(o.phone || "(mobile not recorded)") : "OIC: Not selected") : "";
  h.hidden = !h.textContent;
}
["turnoutEventUpdated","turnoutResponseUpdated","membersUpdated","brigadesUpdated","homeBrigadeUpdated"].forEach(ev=>window.addEventListener(ev,refreshHeader));
window.addEventListener("brigadesUpdated",()=>{refreshHome();window.dispatchEvent(new Event("homeBrigadeUpdated"));});
setTheme(localStorage.getItem("turnoutTheme") === "dark");
refreshHome();
refreshHeader();
showPage("event");
