import config from "./firebase-config.js";
const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, "0");
const key = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const date = k => { const [y,m,d] = k.split("-").map(Number); return new Date(y,m-1,d); };
const add = (k,n) => { const d = date(k); d.setDate(d.getDate()+n); return key(d); };
const diff = (a,b) => Math.round((date(b)-date(a))/864e5);
const today = () => key(new Date());
const nice = k => date(k).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"});
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const avg = a => Math.round(a.reduce((x,y)=>x+y,0)/a.length);
const SYMPTOMS = ["Cramps","Headache","Back pain","Bloating","Fatigue","Nausea","Acne","Tender breasts","Cravings","Discharge"];

let store = "cyclemark_local", data = read(store), draft = new Set(data.periodDays);
let view = new Date(); view.setDate(1);
let detailMode = false, active, cloud = null;

function clean(x) {
  return { periodDays: Object.values(x?.periodDays || {}).filter(k => /^\d{4}-\d\d-\d\d$/.test(k)).sort(),
    dayDetails: x?.dayDetails || {}, updatedAt: x?.updatedAt || 0 };
}
function read(s) { try { return clean(JSON.parse(localStorage.getItem(s))); } catch { return clean(); } }
function cache() { try { localStorage.setItem(store, JSON.stringify(data)); } catch { alert("This browser could not save. Download a backup."); } }
function commit() {
  data.updatedAt = Date.now(); cache(); render();
  cloud?.().catch(() => alert("Saved on this device, but cloud sync failed."));
}

function analyse() {
  const groups = [];
  for (const k of data.periodDays) {
    const g = groups.at(-1);
    if (g && diff(g.at(-1), k) <= 2) g.push(k); else groups.push([k]);
  }
  const cycles = groups.slice(1).map((g,i) => diff(groups[i][0], g[0]));
  const usual = cycles.filter(n => n >= 21 && n <= 45).slice(-6);
  const len = usual.length ? avg(usual) : 28;
  const dur = groups.length ? avg(groups.slice(-6).map(g => diff(g[0], g.at(-1)) + 1)) : 5;
  const last = groups.at(-1)?.[0];
  const next = last && add(last, len);
  const pred = new Set(), fert = new Set();
  if (next) {
    for (let i = 0; i < dur; i++) pred.add(add(next, i));
    if (usual.length) for (let i = -5; i <= 1; i++) fert.add(add(next, i - 14));
  }
  return { groups, cycles, usual, len, dur, last, next, pred, fert };
}

function render() {
  const a = analyse(), t = today(), saved = new Set(data.periodDays);
  if (!a.last) { $("headline").textContent = "No period logged yet"; $("sub").textContent = "Tap the days of your last period, then Save."; }
  else {
    const left = diff(t, a.next);
    $("headline").textContent = saved.has(t) ? `Period day ${diff(a.groups.at(-1)[0], t) + 1}`
      : left > 0 ? `Next period in ${left} day${left > 1 ? "s" : ""}` : left === 0 ? "Period expected today" : `${-left} day${left < -1 ? "s" : ""} late`;
    $("sub").textContent = `Cycle day ${diff(a.last, t) + 1}. Expected ${nice(a.next)}` +
      (a.usual.length ? ` (usual range ${Math.min(...a.usual)}–${Math.max(...a.usual)} days).` : " (assuming 28 days until you log more).");
  }
  const y = view.getFullYear(), m = view.getMonth();
  $("month").textContent = view.toLocaleDateString("en-US",{month:"long",year:"numeric"});
  let html = "<span></span>".repeat(view.getDay());
  for (let d = 1; d <= new Date(y,m+1,0).getDate(); d++) {
    const k = key(new Date(y,m,d)), c = [];
    if (saved.has(k)) c.push("period"); else if (a.pred.has(k)) c.push("pred"); else if (a.fert.has(k)) c.push("fert");
    if (k === t) c.push("today");
    if (saved.has(k) !== draft.has(k)) c.push("draft");
    html += `<button class="${c.join(" ")}" data-k="${k}" aria-label="${nice(k)} ${c.join(" ")}">${d}<i>${saved.has(k) ? "✕" : data.dayDetails[k] ? "•" : ""}</i></button>`;
  }
  $("days").innerHTML = html;
  const n = new Set([...saved,...draft].filter(k => saved.has(k) !== draft.has(k))).size;
  $("bar").hidden = !n; $("count").textContent = `${n} unsaved`;
  history();
  report(a);
}

function report(a) {
  $("statsGrid").textContent = `Average cycle: ${a.usual.length ? a.len + " days" : "not enough data"}. Average period: ${a.groups.length ? a.dur + " days" : "—"}. Periods logged: ${a.groups.length}.`;
  const c = a.cycles.slice(-8), w = 320 / Math.max(c.length, 1), max = Math.max(45, ...c);
  $("chart").innerHTML = c.length ? `<svg viewBox="0 0 320 130" role="img" aria-label="Recent cycle lengths">${c.map((n,i) =>
    `<rect x="${i*w+6}" y="${115-n/max*100}" width="${w-12}" height="${n/max*100}" rx="4"/><text x="${i*w+w/2}" y="128" text-anchor="middle">${n}d</text>`).join("")}</svg>` : "Log two periods to see this.";
  const tally = {};
  Object.values(data.dayDetails).forEach(d => (d.tags || []).forEach(s => tally[s] = (tally[s]||0) + 1));
  $("symptoms").textContent = "Most common symptoms: " + (Object.entries(tally).sort((x,y)=>y[1]-x[1]).slice(0,4).map(([s,n])=>`${s} (${n})`).join(", ") || "none yet");
  $("rows").innerHTML = a.groups.map((g,i) => {
    const n = a.cycles[i-1];
    const s = !n ? "First log" : n < 21 ? "Short" : n >= 60 ? "Very long or missed log" : n > 35 ? "Long" : "Typical";
    return `<tr><td>${nice(g[0])}</td><td>${diff(g[0],g.at(-1))+1}</td><td>${n || "—"}</td><td>${esc(g.map(k => line(data.dayDetails[k] || {})).filter(Boolean).join("; ")) || "—"}</td><td><span class="badge ${s === "Typical" || !n ? "ok" : "warn"}">${s}</span></td></tr>`;
  }).reverse().join("") || `<tr><td colspan="5">Nothing saved yet.</td></tr>`;
  $("notes").innerHTML = Object.keys(data.dayDetails).sort().reverse().map(k =>
    `<p><b>${nice(k)}</b>: ${esc(line(data.dayDetails[k]))}</p>`).join("") || "<p class='muted'>No notes yet.</p>";
}
const line = d => [d.flow, d.mood, d.pain > 0 && `pain ${d.pain}/10`, ...(d.tags||[]), d.symptoms, d.note].filter(Boolean).join(", ");

function openDay(k) {
  active = k; const d = data.dayDetails[k] || {};
  $("dlgTitle").textContent = nice(k);
  $("flow").value = d.flow || ""; $("mood").value = d.mood || "";
  $("pain").value = d.pain || 0; $("painVal").textContent = d.pain || 0;
  $("note").value = [d.symptoms, d.note].filter(Boolean).join(". ");
  $("chips").innerHTML = SYMPTOMS.map(s => `<button type="button" class="${d.tags?.includes(s) ? "on" : ""}">${s}</button>`).join("");
  $("dlg").returnValue = ""; $("dlg").showModal();
}
$("chips").onclick = e => e.target.matches("button") && e.target.classList.toggle("on");
$("pain").oninput = e => $("painVal").textContent = e.target.value;
$("dlg").onclose = () => {
  if ($("dlg").returnValue !== "ok") return;
  const d = { flow: $("flow").value, mood: $("mood").value, pain: +$("pain").value, note: $("note").value.trim(),
    tags: [...$("chips").querySelectorAll(".on")].map(b => b.textContent) };
  if (line(d)) data.dayDetails[active] = d; else delete data.dayDetails[active];
  commit();
};

document.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => {
  document.querySelectorAll("[data-tab]").forEach(x => { x.classList.toggle("on", x === b); $(x.dataset.tab).hidden = x !== b; });
});
$("days").onclick = e => {
  const k = e.target.closest("button")?.dataset.k; if (!k) return;
  if (detailMode) return openDay(k);
  if (k > today()) return alert("You can't mark a future day as a period.");
  draft.has(k) ? draft.delete(k) : draft.add(k); render();
};
for (const [id,v] of [["modeMark",false],["modeDetail",true]]) $(id).onclick = () => {
  detailMode = v; $("modeMark").classList.toggle("on",!v); $("modeDetail").classList.toggle("on",v);
};
$("prev").onclick = () => { view.setMonth(view.getMonth()-1); render(); };
$("next").onclick = () => { view.setMonth(view.getMonth()+1); render(); };
$("save").onclick = () => { data.periodDays = [...draft].sort(); commit(); };
$("discard").onclick = () => { draft = new Set(data.periodDays); render(); };
$("startBtn").onclick = () => { draft.add(today()); data.periodDays = [...new Set([...data.periodDays, today()])].sort(); commit(); };
$("logBtn").onclick = () => openDay(today());

// Months: every month from the first record up to now. Past months become history by themselves.
const thisMonth = () => today().slice(0,7);
const chosen = new Set();
function allMonths() {
  const first = [...data.periodDays, ...Object.keys(data.dayDetails)].sort()[0]?.slice(0,7) || thisMonth();
  const out = [];
  for (let d = date(thisMonth() + "-01"); key(d).slice(0,7) >= first; d.setMonth(d.getMonth() - 1)) out.push(key(d).slice(0,7));
  return out;
}
const monthName = m => date(m + "-01").toLocaleDateString("en-US",{month:"long",year:"numeric"});
const inMonth = m => data.periodDays.filter(k => k.startsWith(m));
function history() {
  $("monthList").innerHTML = allMonths().map(m => `<label><input type="checkbox" value="${m}" ${chosen.has(m) ? "checked" : ""}><span><b>${monthName(m)}</b><br><small>${m === thisMonth() ? "Current" : "History"}, ${inMonth(m).length} period days</small></span></label>`).join("");
  if ($("selected").innerHTML) showSelected();
}
function showSelected() {
  const list = [...chosen].sort().reverse();
  if (!list.length) return $("selected").innerHTML = "";
  const total = list.reduce((s,m) => s + inMonth(m).length, 0);
  $("selected").innerHTML = `<h2>CycleMark report</h2><p>${list.length} month(s), ${total} period day(s). Created ${nice(today())}.</p>` + list.map(m => {
    const first = date(m + "-01"), count = new Date(first.getFullYear(), first.getMonth()+1, 0).getDate();
    let cells = ["S","M","T","W","T","F","S"].map(x => `<span><b>${x}</b></span>`).join("") + "<span></span>".repeat(first.getDay());
    for (let d = 1; d <= count; d++) cells += `<span class="${data.periodDays.includes(`${m}-${pad(d)}`) ? "p" : ""}">${d}</span>`;
    const notes = Object.keys(data.dayDetails).filter(k => k.startsWith(m)).sort().map(k => `<li>${nice(k)}: ${esc(line(data.dayDetails[k]))}</li>`).join("");
    const days = inMonth(m).map(k => +k.slice(8)).join(", ");
    return `<div class="month-card"><h3>${monthName(m)}</h3><div class="mini">${cells}</div><p>Period dates: ${days || "none logged"}</p><ul>${notes}</ul></div>`;
  }).join("");
}
$("monthList").onchange = e => { e.target.checked ? chosen.add(e.target.value) : chosen.delete(e.target.value); if ($("selected").innerHTML) showSelected(); };
document.querySelectorAll("[data-last]").forEach(b => b.onclick = () => {
  chosen.clear(); allMonths().slice(0, +b.dataset.last).forEach(m => chosen.add(m)); history();
});
const ready = () => chosen.size || (alert("Select at least one month."), false);
$("viewBtn").onclick = () => { if (ready()) { showSelected(); $("selected").scrollIntoView(); } };
$("pdfBtn").onclick = () => { if (ready()) { showSelected(); print(); } };

// Jump to the new month automatically when the date changes.
let seen = today();
const goNow = () => { view = new Date(); view.setDate(1); render(); };
const tick = () => { if (today() !== seen) { seen = today(); goNow(); } };
setInterval(tick, 60000);
document.addEventListener("visibilitychange", () => document.hidden || tick());
$("nowBtn").onclick = goNow;

function download(name, text, type) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text],{type})); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$("backup").onclick = () => download("cyclemark-backup.json", JSON.stringify(data), "application/json");
$("restoreBtn").onclick = () => $("file").click();
$("file").onchange = async e => {
  try {
    const x = JSON.parse(await e.target.files[0].text());
    if (!x.periodDays && !x.dayDetails) throw 0;
    if (confirm("Replace current data with this backup?")) { data = clean(x); draft = new Set(data.periodDays); commit(); }
  } catch { alert("That is not a CycleMark backup file."); }
  e.target.value = "";
};
$("csv").onclick = () => {
  const q = s => `"${String(s).replace(/^[=+\-@]/,"'$&").replace(/"/g,'""')}"`;
  const all = [...new Set([...data.periodDays, ...Object.keys(data.dayDetails)])].sort();
  download("cyclemark.csv", "\ufeffdate,period,details\n" + all.map(k => [k, data.periodDays.includes(k) ? "yes" : "", q(line(data.dayDetails[k] || {}))].join(",")).join("\n"), "text/csv");
};
$("ics").onclick = () => {
  const { next } = analyse(); if (!next) return alert("Log a period first.");
  const day = add(next,-2).replaceAll("-","");
  download("reminder.ics", ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//CycleMark//EN","BEGIN:VEVENT",`UID:${day}@cyclemark`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g,"")}`,`DTSTART;VALUE=DATE:${day}`,"SUMMARY:Reminder","BEGIN:VALARM","TRIGGER:PT9H","ACTION:DISPLAY","DESCRIPTION:Reminder","END:VALARM","END:VEVENT","END:VCALENDAR"].join("\r\n"), "text/calendar");
};
$("wipe").onclick = () => {
  if (!confirm("Delete all period data and notes? This cannot be undone.")) return;
  data = clean(); draft = new Set(); commit();
};

async function sync() {
  if (config.apiKey.startsWith("YOUR_")) { $("login").hidden = true; $("account").textContent = "Data is stored on this device only."; return; }
  const base = "https://www.gstatic.com/firebasejs/10.12.2/firebase-";
  const [A, U, D] = await Promise.all(["app","auth","database"].map(n => import(base + n + ".js")));
  const app = A.initializeApp(config), auth = U.getAuth(app), db = D.getDatabase(app);
  let stop;
  $("login").onclick = () => U.signInWithPopup(auth, new U.GoogleAuthProvider()).catch(e => alert("Sign-in failed: " + e.code));
  $("logout").onclick = async () => {
    try { localStorage.removeItem(store); } catch {}
    await U.signOut(auth);
  };
  U.onAuthStateChanged(auth, user => {
    stop?.(); cloud = null;
    const local = read("cyclemark_local");
    store = user ? "cyclemark_" + user.uid : "cyclemark_local";
    data = read(store); draft = new Set(data.periodDays);
    $("login").hidden = !!user; $("logout").hidden = !user;
    $("account").textContent = user ? `Syncing as ${user.email}` : "Data is stored on this device only.";
    render();
    if (!user) return;
    const r = D.ref(db, "users/" + user.uid);
    let first = true;
    stop = D.onValue(r, snap => {
      const remote = clean(snap.val());
      cloud = () => D.set(r, data);
      if (first && !snap.exists() && !data.updatedAt && local.updatedAt && confirm("Copy the data on this device to your account?")) { data = local; draft = new Set(data.periodDays); commit(); }
      else if (snap.exists() && remote.updatedAt >= data.updatedAt) { data = remote; draft = new Set(data.periodDays); cache(); render(); }
      else if (data.updatedAt > remote.updatedAt) cloud().catch(() => {});
      first = false;
    }, () => alert("Cloud read failed. Check your database rules."));
  });
}
render();
sync().catch(() => $("account").textContent = "Offline: sync is unavailable right now.");
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
