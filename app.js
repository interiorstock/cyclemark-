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

// Messages and questions shown inside the app, so the browser's "site says" boxes never appear.
let toastTimer;
function toast(text) {
  let t = document.getElementById("toast");
  if (!t) {
    t = document.createElement("div"); t.id = "toast"; t.setAttribute("role", "status");
    t.style.cssText = "position:fixed;left:16px;right:16px;bottom:90px;z-index:100;max-width:420px;margin:auto;padding:12px 16px;border-radius:16px;background:#DB2777;color:#fff;text-align:center;font-weight:700";
    document.body.append(t);
  }
  t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 4000);
}
window.alert = toast;
function ask(question) {
  return new Promise(done => {
    const d = document.createElement("dialog"), p = document.createElement("p"), row = document.createElement("div");
    p.textContent = question; row.className = "row"; row.style.justifyContent = "flex-end";
    for (const [label, value] of [["No", false], ["Yes", true]]) {
      const b = document.createElement("button"); b.textContent = label; if (value) b.className = "main";
      b.onclick = () => { d.close(); d.remove(); done(value); }; row.append(b);
    }
    d.oncancel = () => { d.remove(); done(false); };
    d.append(p, row); document.body.append(d); d.showModal();
  });
}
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

// Cycle lengths from periods that started in the last 6 months.
function recentCycles(groups) {
  const from = add(today(), -183), s = groups.map(g => g[0]).filter(k => k >= from);
  return s.slice(1).map((k,i) => diff(s[i], k)).filter(n => n >= 21 && n <= 45);
}
const NO_GUESS = "এই মাসে অনুমান করা যাচ্ছে না";
const typical = n => n >= 24 && n <= 32;
const DEFAULTS = { dob: "", days: 5, from: "10:00", to: "22:00", times: 1, fert: true };
const prefs = () => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem("cm_prefs_" + store)) }; } catch { return { ...DEFAULTS }; } };
const setPrefs = p => { try { localStorage.setItem("cm_prefs_" + store, JSON.stringify({ ...prefs(), ...p })); } catch { alert("Could not save settings."); } };
function age() {
  const b = prefs().dob; if (!b) return null;
  return Number(today().slice(0,4)) - Number(b.slice(0,4)) - (today().slice(5) < b.slice(5) ? 1 : 0);
}
// Labels only for ages 18-37; otherwise just the number of days.
function status(n) {
  if (!n) return "First log";
  const y = age();
  if (y === null || y < 18 || y > 37) return `${n} days`;
  return n < 20 ? "Very short" : n <= 22 ? "Short" : n <= 27 ? "Normal" : n <= 32 ? "Regular" : n <= 35 ? "Normal" : n <= 42 ? "Long" : "Very long";
}
// Looks at the last 3 gaps: each must be 23-35 days and they may differ by 7 days at most.
function blockReason(cycles) {
  const last = cycles.slice(-3);
  if (!last.length) return "";
  if (Math.max(...last) - Math.min(...last) > 7) return `গত ৩ মাসে পিরিয়ডের ব্যবধান ৭ দিনের বেশি ওঠানামা করেছে (${last.join(", ")} দিন)`;
  if (last.some(n => n < 23 || n > 35)) return `গত ৩ মাসের কোনো ব্যবধান ২৩–৩৫ দিনের বাইরে (${last.join(", ")} দিন)`;
  return "";
}
const warning = document.createElement("p");
warning.style.cssText = "color:#DB2777;font-weight:800;text-align:center;margin:0 0 8px";
warning.textContent = "এই মাসে fertile period কবে হবে অনুমান করা যাচ্ছে না";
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
    if (recentCycles(groups).length >= 3) for (let i = -5; i <= 1; i++) fert.add(add(last, avg(recentCycles(groups)) + i - 14));
  }
  const reason = blockReason(cycles), blocked = !!reason;
  if (blocked) { pred.clear(); fert.clear(); }
  return { reason, blocked, groups, cycles, usual, len, dur, last, next, pred, fert };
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
  if (a.blocked) {
    if (!saved.has(t)) $("headline").textContent = NO_GUESS;
    $("sub").textContent = `Cycle day ${diff(a.last, t) + 1}. পরবর্তী পিরিয়ড: ${NO_GUESS}।`;
  }
  warning.hidden = !a.blocked;
  warning.textContent = `এবার অনুমান দেওয়া সম্ভব নয়, কারণ ${a.reason}।`;
  fillPrefs();
  const y = view.getFullYear(), m = view.getMonth();
  $("month").textContent = view.toLocaleDateString("en-US",{month:"long",year:"numeric"});
  let html = "<span></span>".repeat(view.getDay());
  for (let d = 1; d <= new Date(y,m+1,0).getDate(); d++) {
    const k = key(new Date(y,m,d)), c = [];
    if (saved.has(k)) c.push("period"); else if (a.pred.has(k)) c.push("pred"); else if (a.fert.has(k) && prefs().fert) c.push("fert");
    if (k === t) c.push("today");
    if (saved.has(k) !== draft.has(k)) c.push("draft");
    html += `<button class="${c.join(" ")}" data-k="${k}" aria-label="${nice(k)} ${c.join(" ")}">${d}<i>${saved.has(k) ? "<b>\u2665\uFE0E</b>" : ""}${data.dayDetails[k] ? "<span>\u{1F535}</span>" : ""}</i></button>`;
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
  Object.values(data.dayDetails).forEach(d => (d.tags || []).filter(s => !s.includes(": ")).forEach(s => tally[s] = (tally[s]||0) + 1));
  $("symptoms").textContent = "Most common symptoms: " + (Object.entries(tally).sort((x,y)=>y[1]-x[1]).slice(0,4).map(([s,n])=>`${s} (${n})`).join(", ") || "none yet");
  $("rows").innerHTML = a.groups.map((g,i) => {
    const n = a.cycles[i-1];
    const s = status(n);
    return `<tr><td>${nice(g[0])}</td><td>${diff(g[0],g.at(-1))+1}</td><td>${n || "—"}</td><td>${esc(g.map(k => line(data.dayDetails[k] || {})).filter(Boolean).join("; ")) || "—"}</td><td><span class="badge ${["Short","Very short","Long","Very long"].includes(s) ? "warn" : "ok"}">${s}</span></td></tr>`;
  }).reverse().concat(a.blocked ? `<tr><td colspan="5" style="color:#DB2777;font-weight:700">পরবর্তী পিরিয়ড: ${NO_GUESS}</td></tr>` : []).join("") || `<tr><td colspan="5">Nothing saved yet.</td></tr>`;
  $("notes").innerHTML = Object.keys(data.dayDetails).sort().reverse().map(k =>
    `<p><b>${nice(k)}</b>: ${esc(line(data.dayDetails[k]))}</p>`).join("") || "<p class='muted'>No notes yet.</p>";
}
const line = d => [d.flow, d.mood, d.pain > 0 && `pain ${d.pain}/10`, ...(d.tags||[]), d.symptoms, d.note].filter(Boolean).join(", ");

// Flow in four 6-hour parts of the day, saved with the day's tags so cloud rules stay the same.
const TIMES = ["Morning (6AM–12PM)","Afternoon (12–6PM)","Evening (6PM–12AM)","Night (12–6AM)"];
const timeBox = document.createElement("div");
timeBox.innerHTML = "<b>Flow by time</b>" + TIMES.map((t,i) => `<label for="slot${i}">${t}</label><select id="slot${i}"><option value="">Not set</option><option>Spotting</option><option>Light</option><option>Medium</option><option>Heavy</option></select>`).join("");
$("flow").after(timeBox);
function openDay(k) {
  active = k; const d = data.dayDetails[k] || {};
  $("dlgTitle").textContent = nice(k);
  $("flow").value = d.flow || "";
  TIMES.forEach((t,i) => $("slot"+i).value = d.tags?.find(x => x.startsWith(t + ": "))?.slice(t.length + 2) || ""); $("mood").value = d.mood || "";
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
  TIMES.forEach((t,i) => { if ($("slot"+i).value) d.tags.push(`${t}: ${$("slot"+i).value}`); });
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
// Tracking lines for one month: each run of consecutive days is one period.
function tracking(m) {
  const { groups } = analyse(), out = [];
  const gap = i => diff(groups[i-1][0], groups[i][0]);
  groups.forEach((g,i) => {
    if (!g.some(k => k.startsWith(m))) return;
    out.push(`Period: ${nice(g[0])} to ${nice(g.at(-1))} (${diff(g[0], g.at(-1)) + 1} days)`);
    if (!i) return out.push("Gap: first record");
    const change = i > 1 ? gap(i) - gap(i-1) : null;
    out.push(`Gap from last period start: ${gap(i)} days` +
      (change === null ? "" : change === 0 ? " (same as before)" : ` (${Math.abs(change)} days ${change > 0 ? "longer" : "shorter"} than before)`));
  });
  if (!out.length) out.push("No period logged this month.");
  Object.keys(data.dayDetails).filter(k => k.startsWith(m)).sort().forEach(k => out.push(`${nice(k)}: ${line(data.dayDetails[k])}`));
  return out;
}
const picked = () => [...chosen].sort().reverse();
const monthInfo = m => { const f = date(m + "-01"); return [f.getDay(), new Date(f.getFullYear(), f.getMonth()+1, 0).getDate()]; };
function showSelected() {
  if (!chosen.size) return $("selected").innerHTML = "";
  $("selected").innerHTML = "<h2>CycleMark report</h2>" + picked().map(m => {
    const [start, count] = monthInfo(m);
    let cells = ["S","M","T","W","T","F","S"].map(x => `<span><b>${x}</b></span>`).join("") + "<span></span>".repeat(start);
    for (let d = 1; d <= count; d++) cells += `<span class="${data.periodDays.includes(`${m}-${pad(d)}`) ? "p" : ""}">${d}</span>`;
    return `<div class="month-card"><h3>${monthName(m)}</h3><div class="report-row"><div class="mini">${cells}</div><div>${tracking(m).map(t => `<p style="margin:0 0 6px">${esc(t)}</p>`).join("")}</div></div></div>`;
  }).join("");
}
// PDF: pages are drawn on a canvas (so Bengali notes work) and packed into a PDF file.
function makePDF() {
  const W = 1240, H = 1754, pages = [];
  let c, x, y;
  const text = (t, px, py, size = 24, color = "#4A1D36", bold = "") => { x.fillStyle = color; x.font = `${bold} ${size}px sans-serif`; x.fillText(t, px, py); };
  const newPage = () => {
    c = document.createElement("canvas"); c.width = W; c.height = H; x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0,0,W,H); pages.push(c);
    text("CycleMark report", 60, 80, 40, "#BE185D", "bold"); y = 150;
  };
  const wrap = (t, max) => {
    x.font = "24px sans-serif";
    const out = [""];
    for (const w of t.split(/\s+/)) {
      const next = (out.at(-1) + " " + w).trim();
      if (x.measureText(next).width > max && out.at(-1)) out.push(w); else out[out.length-1] = next;
    }
    return out;
  };
  newPage();
  for (const m of picked()) {
    if (y + 540 > H) newPage();
    text(monthName(m), 60, y, 32, "#BE185D", "bold");
    const [start, count] = monthInfo(m);
    "SMTWTFS".split("").forEach((d,i) => text(d, 80 + i*74, y+50, 22, "#94627C", "bold"));
    for (let d = 1; d <= count; d++) {
      const n = start + d - 1, px = 60 + (n%7)*74, py = y + 68 + Math.floor(n/7)*70;
      const on = data.periodDays.includes(`${m}-${pad(d)}`);
      x.fillStyle = on ? "#FBCFE8" : "#FFF5F9"; x.fillRect(px, py, 68, 64);
      text(d, px+8, py+26, 22);
      if (on) text("\u2665\uFE0E", px+22, py+56, 30, "#DB2777");
      if (data.dayDetails[`${m}-${pad(d)}`]) { x.fillStyle = "#2563EB"; x.beginPath(); x.arc(px+56, py+14, 6, 0, 7); x.fill(); }
    }
    let ty = y + 50;
    const top = y, page = pages.length;
    for (const t of tracking(m)) {
      for (const l of wrap(t, 570)) {
        if (ty > H - 60) { newPage(); ty = y; }
        text(l, 610, ty); ty += 34;
      }
      ty += 10;
    }
    y = pages.length === page ? Math.max(top + 540, ty + 40) : ty + 40;
  }
  const enc = s => new TextEncoder().encode(s), parts = [], offs = [];
  let size = 0, id = 0;
  const push = b => { parts.push(b); size += b.length; };
  const obj = (dict, stream) => {
    offs[id] = size; push(enc(`${++id} 0 obj\n${dict}\n`));
    if (stream) { push(enc("stream\n")); push(stream); push(enc("\nendstream\n")); }
    push(enc("endobj\n"));
  };
  push(enc("%PDF-1.4\n"));
  obj("<</Type/Catalog/Pages 2 0 R>>");
  obj(`<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_,i) => `${3+i*3} 0 R`).join(" ")}]>>`);
  pages.forEach((p,i) => {
    const n = 3 + i*3, draw = enc("q 595 0 0 842 0 0 cm /I Do Q");
    const jpg = Uint8Array.from(atob(p.toDataURL("image/jpeg", 0.9).split(",")[1]), ch => ch.charCodeAt(0));
    obj(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents ${n+1} 0 R/Resources<</XObject<</I ${n+2} 0 R>>>>>>`);
    obj(`<</Length ${draw.length}>>`, draw);
    obj(`<</Type/XObject/Subtype/Image/Width ${W}/Height ${H}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>`, jpg);
  });
  const xref = size;
  push(enc(`xref\n0 ${id+1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10,"0") + " 00000 n \n").join("") +
    `trailer\n<</Size ${id+1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`));
  return new File(parts, "cyclemark-report.pdf", { type: "application/pdf" });
}
$("monthList").onchange = e => { e.target.checked ? chosen.add(e.target.value) : chosen.delete(e.target.value); if ($("selected").innerHTML) showSelected(); };
document.querySelectorAll("[data-last]").forEach(b => b.onclick = () => {
  chosen.clear(); allMonths().slice(0, +b.dataset.last).forEach(m => chosen.add(m)); history();
});
const ready = () => chosen.size || (alert("Select at least one month."), false);
$("viewBtn").onclick = () => { if (ready()) { showSelected(); $("selected").scrollIntoView(); } };
const savePDF = f => download(f.name, f, f.type);
$("pdfBtn").onclick = () => { if (ready()) savePDF(makePDF()); };
$("shareBtn").onclick = async () => {
  if (!ready()) return;
  const file = makePDF();
  if (!navigator.canShare?.({ files: [file] })) { savePDF(file); return alert("Sharing is not supported here, so the PDF was downloaded."); }
  try { await navigator.share({ files: [file], title: "CycleMark report" }); }
  catch (e) { if (e.name !== "AbortError") savePDF(file); }
};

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
    if (await ask("Replace current data with this backup?")) { data = clean(x); draft = new Set(data.periodDays); commit(); }
  } catch { alert("That is not a CycleMark backup file."); }
  e.target.value = "";
};
$("csv").onclick = () => {
  const q = s => `"${String(s).replace(/^[=+\-@]/,"'$&").replace(/"/g,'""')}"`;
  const all = [...new Set([...data.periodDays, ...Object.keys(data.dayDetails)])].sort();
  download("cyclemark.csv", "\ufeffdate,period,details\n" + all.map(k => [k, data.periodDays.includes(k) ? "yes" : "", q(line(data.dayDetails[k] || {}))].join(",")).join("\n"), "text/csv");
};
// Reminder settings, one-tap fertile switch and notifications.
function picker(id) {
  const opts = a => a.map(v => `<option>${v}</option>`).join("");
  return `<select id="${id}H" aria-label="Hour">${opts(Array.from({length:12},(_,i)=>i+1))}</select> <select id="${id}M" aria-label="Minutes">${opts(Array.from({length:12},(_,i)=>pad(i*5)))}</select> <select id="${id}P" aria-label="AM or PM">${opts(["AM","PM"])}</select>`;
}
function setTime(id, t) {
  const [h,m] = t.split(":").map(Number);
  $(id+"H").value = String(h % 12 || 12); $(id+"M").value = pad(Math.floor(m/5)*5); $(id+"P").value = h < 12 ? "AM" : "PM";
}
const getTime = id => `${pad(Number($(id+"H").value) % 12 + ($(id+"P").value === "PM" ? 12 : 0))}:${$(id+"M").value}`;
const panel = document.createElement("div");
panel.innerHTML = `<h3>Date of birth</h3><input type="date" id="dob">
<h3>Period reminder</h3>
<p>Days before <input type="number" id="rDays" min="1" max="14"></p>
<p>From ${picker("rFrom")}</p>
<p>To ${picker("rTo")}</p>
<p>Times a day <input type="number" id="rTimes" min="1" max="6"></p>
<div class="row"><button id="rSave" class="main">Save settings</button><button id="rTest">Test notification</button></div>`;
$("tools").append(panel);
const fertBtn = document.createElement("button");
$("cal").append(fertBtn);
let filled;
function fillPrefs() {
  const p = prefs();
  fertBtn.textContent = p.fert ? "Fertile days: ON" : "Fertile days: OFF";
  if (filled === store) return;
  filled = store;
  $("dob").value = p.dob; $("rDays").value = p.days; setTime("rFrom", p.from); setTime("rTo", p.to); $("rTimes").value = p.times;
}
fertBtn.onclick = () => { setPrefs({ fert: !prefs().fert }); render(); };
const mins = t => Number(t.slice(0,2)) * 60 + Number(t.slice(3));
const clock = m => `${pad(Math.floor(m/60))}:${pad(m%60)}`;
// Evenly spaced reminder times between "from" and "to".
function slots(p) {
  const a = mins(p.from), b = mins(p.to);
  return Array.from({ length: p.times }, (_,i) => p.times === 1 ? a : Math.round(a + i * (b - a) / (p.times - 1)));
}
const message = left => left <= 0 ? "Your period is expected today." : `Your period is expected in ${left} day${left === 1 ? "" : "s"}.`;
async function notify(left) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification("CycleMark", { body: message(left), icon: "icon-192.png", tag: "cm-reminder", renotify: true });
  return true;
}
$("rSave").onclick = async () => {
  const p = { dob: $("dob").value, days: Number($("rDays").value), from: getTime("rFrom"), to: getTime("rTo"), times: Number($("rTimes").value) };
  if (p.dob > today()) return alert("Check the date of birth.");
  if (!(p.days >= 1 && p.days <= 14 && p.times >= 1 && p.times <= 6)) return alert("Days: 1 to 14. Times a day: 1 to 6.");
  if (p.times > 1 && mins(p.to) <= mins(p.from)) return alert("'To' must be later than 'From'. Check AM and PM.");
  setPrefs(p); render();
  if (typeof Notification !== "undefined" && Notification.permission === "default") await Notification.requestPermission();
  $("rSave").textContent = "Saved \u2713";
  setTimeout(() => $("rSave").textContent = "Save settings", 2000);
};
const testDays = () => { const { next, blocked } = analyse(); const left = next && !blocked ? diff(today(), next) : -1; return left >= 0 ? left : prefs().days; };
$("rTest").onclick = async () => {
  if (typeof Notification !== "undefined" && Notification.permission === "default") await Notification.requestPermission();
  if (!(await notify(testDays()))) alert("Notifications are blocked or not supported. Use the calendar reminder instead.");
};
async function remind() {
  const { next, blocked } = analyse(), p = prefs();
  if (!next || blocked) return;
  const left = diff(today(), next), now = new Date().getHours() * 60 + new Date().getMinutes();
  if (left < 0 || left > p.days) return;
  const due = slots(p).filter(m => m <= now && now - m < 30).at(-1);
  if (due === undefined) return;
  const id = today() + " " + due;
  try {
    if (localStorage.getItem("cm_sent") === id) return;
    if (await notify(left)) localStorage.setItem("cm_sent", id);
  } catch {}
}
setInterval(remind, 60000);
setTimeout(remind, 3000);
$("ics").onclick = () => {
  const { next, blocked } = analyse(), p = prefs();
  if (!next) return alert("Log a period first.");
  if (blocked) return alert(NO_GUESS);
  const events = [];
  for (let i = p.days; i >= 1; i--) {
    const day = add(next, -i);
    if (day < today()) continue;
    for (const m of slots(p)) {
      const at = day.replaceAll("-","") + "T" + clock(m).replace(":","") + "00";
      events.push("BEGIN:VEVENT", `UID:${at}@cyclemark`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g,"")}`, `DTSTART:${at}`, "DURATION:PT5M", `SUMMARY:${message(i)}`,
        "BEGIN:VALARM", "TRIGGER:PT0M", "ACTION:DISPLAY", `DESCRIPTION:${message(i)}`, "END:VALARM", "END:VEVENT");
    }
  }
  if (!events.length) return alert("No upcoming reminder days.");
  download("reminder.ics", ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//CycleMark//EN", ...events, "END:VCALENDAR"].join("\r\n"), "text/calendar");
};
$("wipe").onclick = async () => {
  if (!(await ask("Delete all period data and notes? This cannot be undone."))) return;
  data = clean(); draft = new Set(); try { localStorage.removeItem("cm_prefs_" + store); } catch {} filled = null; commit();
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
      if (first && !snap.exists() && !data.updatedAt && local.updatedAt) ask("Copy the data on this device to your account?").then(yes => { if (yes) { data = local; draft = new Set(data.periodDays); commit(); } });
      else if (snap.exists() && remote.updatedAt >= data.updatedAt) { data = remote; draft = new Set(data.periodDays); cache(); render(); }
      else if (data.updatedAt > remote.updatedAt) cloud().catch(() => {});
      first = false;
    }, () => console.warn("Cloud read not allowed yet"));
  });
}
$("cal").prepend(warning);
render();
sync().catch(() => $("account").textContent = "Offline: sync is unavailable right now.");
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
