// Owner-approval lock. Real protection comes from database.rules.json.
import config from "./firebase-config.js";
const el = (tag, text, parent, css) => { const e = document.createElement(tag); e.textContent = text; if (css) e.style.cssText = css; parent?.append(e); return e; };
const gate = el("div", "", document.body, "position:fixed;inset:0;z-index:60;display:grid;place-content:center;gap:12px;padding:24px;text-align:center;background:#FFF0F7;color:#4A1D36");
function lock(message, button, action) {
  gate.replaceChildren(); gate.style.display = "grid";
  el("div", "\u2665\uFE0E", gate, "font-size:54px;color:#DB2777");
  el("p", message, gate, "max-width:320px;margin:auto;overflow-wrap:anywhere");
  if (button) el("button", button, gate).onclick = action;
}
const open = () => gate.style.display = "none";
const saved = () => { try { return localStorage.getItem("cm_ok"); } catch { return null; } };
const remember = uid => { try { uid ? localStorage.setItem("cm_ok", uid) : localStorage.removeItem("cm_ok"); } catch {} };

async function start() {
  if (config.apiKey.startsWith("YOUR_")) return lock("Firebase setup is needed: add your config to firebase-config.js.");
  lock("Checking…");
  const base = "https://www.gstatic.com/firebasejs/10.12.2/firebase-";
  const [A, U, D] = await Promise.all(["app","auth","database"].map(n => import(base + n + ".js")));
  const app = A.getApps().length ? A.getApp() : A.initializeApp(config);
  const auth = U.getAuth(app), db = D.getDatabase(app);
  let stops = [], panel;
  U.onAuthStateChanged(auth, user => {
    stops.forEach(s => s()); stops = []; panel?.remove();
    if (!user) return lock("Please sign in to use CycleMark.", "Sign in with Google",
      () => U.signInWithPopup(auth, new U.GoogleAuthProvider()).catch(e => alert("Sign-in failed: " + e.code)));
    if (saved() === user.uid) open(); else lock("Checking approval…");
    let admin, approved, waited = false;
    const update = () => {
      if (admin === undefined || approved === undefined) return;
      if (admin || approved) { remember(user.uid); if (waited) return location.reload(); open(); }
      else {
        waited = true; remember(null);
        D.set(D.ref(db, "requests/" + user.uid), { name: (user.displayName || "User").slice(0,100), email: (user.email || "").slice(0,100) }).catch(() => {});
        lock(`Waiting for owner approval.\n${user.email}\nID: ${user.uid}`, "Sign out", () => U.signOut(auth));
        gate.querySelector("p").style.whiteSpace = "pre-line";
      }
    };
    const watch = (path, fn) => stops.push(D.onValue(D.ref(db, path), s => { fn(s.val() === true); update(); }, () => lock("Could not check approval. Check the database rules.", "Sign out", () => U.signOut(auth))));
    watch("approved/" + user.uid, v => approved = v);
    watch("admins/" + user.uid, v => { if (v && !admin) ownerPanel(); admin = v; });

    function ownerPanel() {
      panel = el("div", "", document.getElementById("tools"));
      el("h3", "Owner: user approval", panel);
      const list = el("div", "", panel);
      let requests = {}, ok = {};
      const draw = () => {
        list.replaceChildren();
        for (const [uid, r] of Object.entries(requests)) {
          if (uid === user.uid) continue;
          const row = el("p", `${r.name} (${r.email}) — ${ok[uid] ? "Approved" : "Not approved"} `, list);
          el("button", ok[uid] ? "Block" : "Approve", row).onclick = () =>
            D.set(D.ref(db, "approved/" + uid), !ok[uid]).catch(() => alert("Could not save."));
        }
        if (!list.children.length) el("p", "No requests yet.", list);
      };
      stops.push(D.onValue(D.ref(db, "requests"), s => { requests = s.val() || {}; draw(); }));
      stops.push(D.onValue(D.ref(db, "approved"), s => { ok = s.val() || {}; draw(); }));
    }
  });
}
start().catch(() => saved() ? open() : lock("Please connect to the internet and try again.", "Retry", () => location.reload()));
