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
    const p = people(r).find(p => p.memberId && p.memberId === r.oicMemberId);
    return p ? {...p, phone: String(members.find(m => m.id === p.memberId)?.phone || "").trim()} : null;
  };
  function primaryRole(area, brigadeId) {
    const a = String(area || "").trim().toUpperCase();
    const b = list("turnoutDemoBrigades").find(b => id(b) === brigadeId);
    if (!b || !/^[A-Z]{4}\d{1,2}$/.test(a)) return "";
    const aliases = [b.code, ...list("turnoutDemoStations").filter(s => s.brigadeId === brigadeId).map(s => s.pager)].filter(Boolean).map(x => x.toUpperCase());
    return aliases.some(x => a === x || (a.startsWith(x) && /^\d{1,2}$/.test(a.slice(x.length)))) ? "Primary" : "Support";
  }
  function eventIssues(e) {
    const issues = [];
    if (!e?.id || !(e.number || e.address)) issues.push("Enter an event number or address.");
    if (!["Primary","Support"].includes(e?.role)) issues.push("Select Primary or Support.");
    if (e?.time && !validTime(e.time)) issues.push("Enter a valid time, e.g. 15:27.");
    return issues;
  }
  function sendIssues(e,r) {
    const issues = eventIssues(e);
    if (!homeId() || r?.brigadeId !== homeId()) issues.push("Select your brigade in Setup.");
    if (!e?.id || r?.draftId !== e.id) return [...issues,"Add responders and select the OIC."];
    if (!officer(e,r)) issues.push("Select OIC beside a responding member.");
    for (const t of r.trucks || []) {
      if (!["Code 1","Code 3"].includes(t.code)) issues.push(t.name + ": select Code 1 or Code 3.");
      if ((t.crew || []).filter(p => p.driver === true).length !== 1) issues.push(t.name + ": select one driver.");
    }
    return issues;
  }
  window.TurnoutCore = {read,list,id,homeId,validTime,when,title,people,officer,primaryRole,eventIssues,sendIssues};
})();
