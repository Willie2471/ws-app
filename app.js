import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail,
  updateProfile, updatePassword, reauthenticateWithCredential, EmailAuthProvider }
  from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, updateDoc, onSnapshot, arrayUnion, arrayRemove, serverTimestamp, collection, query, where, getDocs }
  from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getMessaging, getToken, deleteToken, onMessage, isSupported }
  from "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js";
import { HOME_PAGE, TOOLS, USERNAME_EMAILS } from "./config.js";
import { todaysTip } from "./tip.js";
const firebaseConfig = window.FIREBASE_CONFIG;   // from firebase-config.js (same file Staff Hub uses)
const VAPID_KEY = firebaseConfig.vapidKey;

const VERSION = "1.59.1";
const $ = id => document.getElementById(id);
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let me = null;          // { uid, name, role, avatar, ... } from Firestore users/{uid}
let unsubMe = null;
let swReg = null;
let trainAssign = [], trainDone = {}, trainUnsubs = [];   // mandatory training (assigned by the admin)

/* ---------- helpers ---------- */
function toast(t) { const e = $("toast"); e.textContent = t; e.classList.add("show"); setTimeout(() => e.classList.remove("show"), 2600); }
function say(id, text, kind) { const e = $(id); e.textContent = text || ""; e.className = "msg" + (kind ? " " + kind : ""); }
function nice(err) {
  const c = (err && err.code) || "";
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(c)) return "Wrong username or password.";
  if (c.includes("too-many-requests")) return "Too many tries. Wait a minute and try again.";
  if (c.includes("weak-password")) return "Password must be at least 6 characters.";
  if (c.includes("network")) return "No connection. Check your signal and try again.";
  if (c.includes("requires-recent-login")) return "Please sign in again, then retry.";
  return (err && err.message) || "Something went wrong.";
}
const toEmail = v => { v = v.trim(); if (v.includes("@")) return v; const e = USERNAME_EMAILS[v.toLowerCase()]; return e && !e.startsWith("PASTE") ? e : v; };
const initial = n => (n || "?").trim().charAt(0).toUpperCase();
export const isAdmin = () => me && me.role === "admin";

/* ---------- service worker (installable app + background push) ---------- */
async function registerSW() {
  if (!("serviceWorker" in navigator)) return null;
  try { swReg = await navigator.serviceWorker.register("sw.js", { scope: "./" }); await navigator.serviceWorker.ready; }
  catch (e) { console.warn("SW failed", e); }
  return swReg;
}

/* ---------- login ---------- */
$("loginForm").addEventListener("submit", async e => {
  e.preventDefault(); say("loginMsg", ""); $("loginBtn").disabled = true;
  try { await signInWithEmailAndPassword(auth, toEmail($("lu").value), $("lp").value); }
  catch (err) { say("loginMsg", nice(err), "err"); }
  $("loginBtn").disabled = false;
});
$("forgotBtn").addEventListener("click", async () => {
  const v = $("lu").value.trim();
  if (!v.includes("@")) return say("loginMsg", "Type your email above first (usernames can't get reset emails — ask Willie).", "err");
  try { await sendPasswordResetEmail(auth, v); say("loginMsg", "Reset link sent. Check your email.", "ok"); }
  catch (err) { say("loginMsg", nice(err), "err"); }
});

/* ---------- auth state ---------- */
onAuthStateChanged(auth, async user => {
  if (unsubMe) { unsubMe(); unsubMe = null; }
  trainUnsubs.forEach(u => u()); trainUnsubs = []; trainAssign = []; trainDone = {};
  permUnsub(); permUnsub = () => {}; perms = {};
  clockUnsub(); clockUnsub = () => {}; clockCfg = {}; clockFilled = false;
  tipUnsub(); tipUnsub = () => {}; tipAcks = {}; tipWaiters = []; $("tipGate").hidden = true;
  if (!user) { me = null; $("app").hidden = true; $("login").hidden = false; setFrame($("homeFrame"), "about:blank"); return; }
  const ref = doc(db, "users", user.uid);
  // First sign-in: create the profile doc as STAFF. Rules block self-assigned roles;
  // Willie promotes himself to admin once in the Firebase console (see README).
  try {
    const s = await getDoc(ref);
    if (!s.exists()) await setDoc(ref, { name: user.displayName || (user.email || "Staff").split("@")[0], email: user.email || "", role: "pending", createdAt: serverTimestamp() });
    // New accounts wait for Willie to approve them (Profile > people); until then the rules refuse everything.
    const d = s.exists() ? s : await getDoc(ref);
    if ((d.data() || {}).role === "pending") { await signOut(auth); setTimeout(() => say("loginMsg", "Your account is waiting for Willie to approve it.", "err"), 50); return; }
  } catch (e) { console.warn(e); }
  unsubMe = onSnapshot(ref, snap => {
      me = { uid: user.uid, ...(snap.data() || { role: "staff", name: user.displayName || "" }) }; render();
    },
    err => {
      // A locked account is refused by the rules, so even its own profile can't be read: sign out and say why.
      if (err && err.code === "permission-denied") { signOut(auth).then(() => setTimeout(() => say("loginMsg", "Your access has been paused. Please contact Willie.", "err"), 50)); return; }
      toast("Can't load your profile: " + nice(err));
    });
  watchTraining(user.uid);
  watchPerms();
  watchTipAcks(user.uid);
  watchClock();
  $("login").hidden = true; $("app").hidden = false;
  registerSW().then(() => restorePush(user.uid));
  startRoute();
});

/* ---------- router (phone-style: Home is the root; back always returns Home) ---------- */
const phoneMQ = window.matchMedia("(max-width:819.98px)");
const frameSrc = new WeakMap();
function setFrame(el, url) {
  if (frameSrc.get(el) === url) return;
  frameSrc.set(el, url);
  // every page we open carries the app version, so a new release never reuses an old copy of Home or a tool
  const full = /^(about:|https?:)/.test(url) ? url : url + (url.includes("?") ? "&" : "?") + "_v=" + VERSION;
  try { el.contentWindow.location.replace(full); } catch { el.src = full; }
}
const pages = { home: "pHome", tool: "pTool", profile: "pProfile" };   // "training/<id>" reuses the tool page
let depth = 0;                                   // how many screens deep we are from Home
function go(route) {
  let [name, arg] = route.split("/");
  if ($("tipGate").dataset.mode === "read") $("tipGate").hidden = true;
  const lock = lockedTraining();                 // someone has a "must finish first" training: nothing else opens until it is passed
  if (lock && !(name === "training" && arg === lock.id) && name !== "profile" && !(name === "tool" && arg === "time-clock")) { name = "training"; arg = lock.id; }
  if (name === "training" && !openTraining(arg)) name = "home";
  if (!pages[name] && name !== "training") name = "home";
  if (name === "tool" && !openTool(arg)) name = "home";
  const r = name === "tool" ? "tool/" + arg : name === "training" ? "training/" + arg : name;
  const pageKey = name === "training" ? "tool" : name;
  for (const [k, id] of Object.entries(pages)) $(id).hidden = k !== pageKey;
  $("app").dataset.page = pageKey;
  updateTrainBar(name === "training" ? arg : "");
  showIntro(name === "training" ? arg : "");
  if (name === "home") { depth = 0; ensureHome(); }
  else { let n = history.state && history.state.n; if (n == null) n = depth + 1; depth = n; }
  if (pageKey !== "tool") setFrame($("toolFrame"), "about:blank");
  markNav(r); closeNav();
  history.replaceState({ n: depth }, "", "#" + r);
}
function nav(route) { history.pushState({ n: depth + 1 }, "", "#" + route); go(route); }
function goHome() {
  const onClock = location.hash === "#tool/time-clock";
  dropClockFrame(); if (depth > 0) history.go(-depth); else go("home");
  // The framed SA clock can leave history steps behind that absorb the jump: make sure we really land on Home.
  if (onClock) setTimeout(() => { if ($("app").dataset.page !== "home") go("home"); }, 350);
}
// Avatar: on Home it opens Profile; on every other screen it goes back to Home (as the old SuiteDash avatar did).
$("avatarBtn").addEventListener("click", () => { if ($("app").dataset.page === "home") nav("profile"); else goHome(); });
// Switching between screens from the side menu replaces the current one, so Back / the avatar always return Home in one step.
function navTo(route) { if ($("app").dataset.page === "home") return nav(route); dropClockFrame(); history.replaceState({ n: depth }, "", "#" + route); go(route); }
window.addEventListener("hashchange", () => { if (auth.currentUser) go(location.hash.slice(1) || "home"); });
function startRoute() {                          // first screen after sign-in; deep links still have Home underneath
  const first = location.hash.slice(1) || (new URLSearchParams(location.search).get("channel") || new URLSearchParams(location.search).get("ticket") ? "tool/staff-hub" : "home");
  history.replaceState({ n: 0 }, "", "#home"); depth = 0;
  if (first === "home") go("home");
  else nav(first);                                    // alert taps open ./?channel=field
}

function ensureHome() {
  if (!me) return;                       // render() calls this again once the profile has loaded
  const q = new URLSearchParams({ noavatar: "1", name: (me.name || "").split(" ")[0], role: me.role === "admin" ? "admin" : "staff", apps: visibleTools().map(t => t.id).join(",") });
  setFrame($("homeFrame"), HOME_PAGE + "?" + q);
}

/* ---------- mandatory training ---------- */
const pendingTraining = () => me ? trainAssign.filter(a => !trainDone[me.uid + "_" + a.id]) : [];
const lockedTraining = () => (!isAdmin() && pendingTraining().find(a => a.block)) || null;
function watchTraining(uid) {
  trainUnsubs.forEach(u => u()); trainUnsubs = [];
  trainUnsubs.push(onSnapshot(query(collection(db, "training"), where("uids", "array-contains", uid)), snap => {
    trainAssign = snap.docs.map(d => ({ id: d.id, ...d.data() })); trainChanged();
  }, () => {}));
  trainUnsubs.push(onSnapshot(query(collection(db, "trainingDone"), where("uid", "==", uid)), snap => {
    trainDone = {}; snap.forEach(d => { trainDone[d.id] = 1; }); trainChanged();
  }, () => {}));
}
function trainChanged() {
  if (!me || $("app").hidden) return;
  const h = location.hash.slice(1);
  if (h.startsWith("training/")) { const a = trainAssign.find(x => x.id === h.slice(9)); if (!a || trainDone[me.uid + "_" + a.id]) { toast("Training complete ✓"); const nx = lockedTraining(); if (nx) go("training/" + nx.id); else goHome(); return; } }
  if (lockedTraining()) go(h || "home");          // a new "must finish first" training appeared
}
function openTraining(id) {
  const a = trainAssign.find(x => x.id === id);
  if (!a || (me && trainDone[me.uid + "_" + a.id])) return false;
  if (!/^https:\/\/help\.wslawncareservicesllc\.com\//.test(a.url || "")) return false;
  setFrame($("toolFrame"), a.url); return true;
}
async function finishTraining(a, pct) {
  if (!me || !a || trainDone[me.uid + "_" + a.id]) return;
  try {
    await setDoc(doc(db, "trainingDone", me.uid + "_" + a.id), { uid: me.uid, name: me.name || "", assignId: a.id, title: a.title, guideKey: a.guideKey || "", pct: pct || 0, at: serverTimestamp() });
  } catch (e) { toast("Could not save your training. Check your signal and try again."); }
}
// "I finished" button, only for trainings that have no quiz
function updateTrainBar(id) {
  const a = id && trainAssign.find(x => x.id === id), bar = $("trainBar");
  bar.hidden = !(a && !a.guideKey);
  if (!bar.hidden) bar.dataset.id = id;
}
$("trainFin").addEventListener("click", () => finishTraining(trainAssign.find(x => x.id === $("trainBar").dataset.id)));
// The quiz in the Knowledge Base tells the app when someone passes.
window.addEventListener("message", e => {
  if (e.origin !== "https://help.wslawncareservicesllc.com") return;
  const m = e.data; if (!m || !me) return;
  if (m.type === "ws-guide") {                    // admin opening a guide adds it to the Training page's list automatically
    if (isAdmin() && m.url && /^https:\/\/help\.wslawncareservicesllc\.com\/[^?#]+$/.test(m.url) && m.title) {
      const id = m.url.split("/").pop().replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 60);
      setDoc(doc(db, "config", "trainingGuides"), { [id]: { title: String(m.title).slice(0, 80), url: m.url } }, { merge: true }).catch(() => {});
    }
    return;
  }
  if (m.type !== "ws-quiz" || !m.passed) return;
  trainAssign.filter(a => a.guideKey && a.guideKey === m.key && !trainDone[me.uid + "_" + a.id]).forEach(a => finishTraining(a, m.pct));
});
// Home asks the app for pending-training details through the Firestore listeners it runs itself; nothing to do here.


// Welcome screen shown once per session before a "must finish first" training
function showIntro(id) {
  const a = id && trainAssign.find(x => x.id === id), box = $("trainIntro");
  let seen = false; try { seen = !!sessionStorage.getItem("ws_intro_" + id); } catch {}
  box.hidden = !(a && a.block && !seen);
  if (!box.hidden) {
    $("tiHi").textContent = "Hi " + ((me && me.name || "").split(" ")[0] || "there") + ",";
    $("tiTitle").textContent = a.title;
  }
}
$("tiGo").addEventListener("click", () => {
  const h = location.hash.slice(1); if (h.startsWith("training/")) { try { sessionStorage.setItem("ws_intro_" + h.slice(9), "1"); } catch {} }
  $("trainIntro").hidden = true;
});

/* ---------- daily safety tip (Monday to Saturday): asked for at the Time Clock, before anyone can punch in ---------- */
// Everyone, admin included. The rest of the app is never held up. Reading and acknowledging it early (Home shield
// button or the side menu) means the Time Clock doesn't ask again that day.
let tipAcks = {}, tipUnsub = () => {}, tipWaiters = [];
const localAcks = () => { try { return JSON.parse(localStorage.getItem("ws_acks") || "{}"); } catch { return {}; } };
function pendingTip() {
  if (!me) return null;
  const t = todaysTip();
  return t && !tipAcks[t.key] && !localAcks()[t.key] ? t : null;
}
// required = the stop at the Time Clock; otherwise someone chose to read it.
function showTip(required) {
  const t = todaysTip(); if (!t) return;
  const first = (me.name || "").trim().split(" ")[0] || "there", pending = !!pendingTip();
  $("tgHi").textContent = required ? "Whoa there, " + first + "!" : "Safety tip of the day";
  $("tgWhy").hidden = !required;
  $("tgText").textContent = t.text;
  $("tgDone").hidden = pending;
  $("tgOk").hidden = !pending;
  $("tgClose").hidden = required;
  $("tipGate").dataset.key = t.key;
  $("tipGate").dataset.mode = required ? "required" : "read";
  $("tipGate").hidden = false;
  closeNav();
  (pending ? $("tgOk") : $("tgClose")).focus();
}
function tipCleared() {
  const waiting = tipWaiters; tipWaiters = [];
  waiting.forEach(go => { try { go(); } catch {} });
}
// The Time Clock page calls this and only loads the clock once `go` runs.
window.wsClockTip = go => {
  tipWaiters.push(go);
  (function ask() {
    if (!tipWaiters.includes(go)) return;                 // left the clock in the meantime
    if (!me) return setTimeout(ask, 200);                 // opened from a reminder: the profile is still loading
    if (!pendingTip()) return tipCleared();
    showTip(true);
  })();
};
window.wsClockTipCancel = go => {                         // the clock was closed (Back) before acknowledging
  tipWaiters = tipWaiters.filter(f => f !== go);
  if (!tipWaiters.length && $("tipGate").dataset.mode === "required") $("tipGate").hidden = true;
};
window.wsSafetyTip = () => { if (!me) return; if (!todaysTip()) return toast("No safety tip today. Enjoy your day off."); showTip(false); };
function watchTipAcks(uid) {
  tipUnsub = onSnapshot(query(collection(db, "acks"), where("uid", "==", uid)), snap => {
    tipAcks = {}; snap.forEach(d => { tipAcks[d.data().key] = 1; });
    // acknowledged on another device
    if (me && !pendingTip()) { if ($("tipGate").dataset.mode === "required") $("tipGate").hidden = true; tipCleared(); }
  }, () => {});
}
$("tgOk").addEventListener("click", () => {
  const key = $("tipGate").dataset.key;
  tipAcks[key] = 1;
  try { localStorage.setItem("ws_acks", JSON.stringify({ ...localAcks(), [key]: Date.now() })); } catch {}
  $("tipGate").hidden = true;
  tipCleared();
  setDoc(doc(db, "acks", me.uid + "_" + key), { uid: me.uid, name: me.name || "Staff", key, kind: "tip", at: serverTimestamp() }).catch(() => {});
});
$("tgClose").addEventListener("click", () => { $("tipGate").hidden = true; });
// The app can stay open overnight: a Time Clock left on screen is reloaded on the new day, so the new tip comes first.
let tipDay = (todaysTip() || {}).key || "";
function tipNewDay() {
  const k = (todaysTip() || {}).key || "";
  if (k === tipDay) return;
  tipDay = k; $("tipGate").hidden = true; tipWaiters = [];
  if (me && location.hash === "#tool/time-clock") { setFrame($("toolFrame"), "about:blank"); setTimeout(() => openTool("time-clock"), 100); }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) tipNewDay(); });
setInterval(tipNewDay, 60 * 1000);

/* ---------- roles and app access ----------
   Willie (admin) picks each person's role and which apps each role can open (Profile > Roles & access).
   Admins always see everything; the admin-only apps stay admin-only. With nothing saved, every role sees what it did before. */
const ROLES = [["admin", "Admin"], ["office", "Office"], ["lead", "Crew lead"], ["staff", "Field crew"]];
let perms = {};   // config/permissions: { apps: { office: [tool ids], lead: [...], staff: [...] } }
const roleHas = (role, id) => { if (role === "admin") return true; const a = perms.apps && perms.apps[role]; return Array.isArray(a) ? a.includes(id) : true; };
// alwaysOn: every signed-in person (Crew, Crew Clock). officeOnly: admin and the Office role (Dispatch, Day Close). Neither depends on the role grid.
function toolOk(t) {
  if (isAdmin()) return true;
  if (t.adminOnly) return false;
  if (t.alwaysOn) return true;
  if (t.officeOnly) return !!me && me.role === "office";
  return roleHas(me ? me.role : "staff", t.id);
}
function visibleTools() { return TOOLS.filter(toolOk); }
function openTool(id) {
  const t = visibleTools().find(x => x.id === id);
  if (!t) return false;
  let src = t.native || t.url;
  if (t.id === "staff-hub" && t.native) { const ch = pendingChannel || new URLSearchParams(location.search).get("channel"), tk = pendingTicket || new URLSearchParams(location.search).get("ticket"); pendingChannel = ""; pendingTicket = ""; if (tk) src += "?ticket=" + encodeURIComponent(tk); else if (ch) src += "?channel=" + encodeURIComponent(ch); }
  if (!src || src.startsWith("PASTE")) { toast(t.name + " isn't set up yet."); return false; }
  // Maintenance shows Cloud Settings to the admin only.
  if (t.id === "maintenance" && t.native && isAdmin()) src += (src.includes("?") ? "&" : "?") + "role=admin";
  // On phones the avatar floats over the top-right corner; tools that know the "noavatar" flag leave room for it.
  if (phoneMQ.matches && t.native) src += (src.includes("?") ? "&" : "?") + "noavatar=1";
  setFrame($("toolFrame"), src); return true;
}

/* ---------- mini time tracker in the side menu ----------
   The tracker keeps its state in this phone's storage (ws_time_tracker_v2). Pause, Resume and Stop are done by the real
   tracker, so time is logged and synced exactly as in Brainstorm: the open Brainstorm page is used if there is one,
   otherwise a hidden copy is opened for a few seconds and then closed. */
const TT_KEY = "ws_time_tracker_v2", TT_PAUSE = "ws_mini_paused";
let ttBusy = false, ttHost = null, ttHostTimer = 0;
function ttState() { try { return JSON.parse(localStorage.getItem(TT_KEY) || "null") || {}; } catch { return {}; } }
function ttPaused() { try { const p = JSON.parse(localStorage.getItem(TT_PAUSE) || "null"); return p && p.pid && Date.now() - p.ts < 12 * 3600000 ? p : null; } catch { return null; } }
function ttName(st, pid) { const p = (st.projects || []).find(x => x.id === pid); return p ? String(p.name || "Timer").trim() : ""; }
const hms = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 3600) + ":" + String(Math.floor(s / 60) % 60).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0"); };
function ttPaint() {
  const box = $("navTimer"); if (!box) return;
  if (!me) { box.hidden = true; return; }
  const st = ttState(), run = st.activeProjectId && st.activeStart ? st : null, pz = run ? null : ttPaused();
  if (run && localStorage.getItem(TT_PAUSE)) localStorage.removeItem(TT_PAUSE);   // started something else meanwhile
  box.hidden = !(run || pz);
  if (box.hidden) return;
  box.classList.toggle("paused", !run);
  $("ntName").textContent = (run ? "" : "Paused: ") + (run ? ttName(st, st.activeProjectId) : pz.name);
  $("ntTime").textContent = run ? hms(Date.now() - st.activeStart) : "paused";
  $("ntPause").textContent = run ? "⏸" : "▶";
  $("ntPause").setAttribute("aria-label", run ? "Pause timer" : "Resume timer");
  $("ntPause").disabled = $("ntStop").disabled = ttBusy;
  $("ntStop").style.display = "";
}
// The tracker's API lives inside Brainstorm's tracker frame: find it in the open page, or in a hidden copy.
function ttApi() {
  const dig = w => { try { return w.document.getElementById("ttFrame").contentWindow.WSTT || null; } catch { return null; } };
  const tf = $("toolFrame");
  try { if (tf.contentWindow.location.pathname.endsWith("/brainstorm.html")) { const a = dig(tf.contentWindow); if (a) return Promise.resolve(a); } } catch { /* ignore */ }
  clearTimeout(ttHostTimer);
  if (!ttHost) {
    ttHost = document.createElement("iframe"); ttHost.title = "Time tracker"; ttHost.setAttribute("aria-hidden", "true"); ttHost.tabIndex = -1;
    ttHost.style.cssText = "position:fixed;left:-9999px;top:0;width:900px;height:700px;border:0;visibility:hidden";
    ttHost.src = "tools/brainstorm.html?_v=" + VERSION + "&bg=1";
    document.body.appendChild(ttHost);
  }
  return new Promise((res, rej) => {
    let n = 0;
    const t = setInterval(() => {
      const a = dig(ttHost.contentWindow || {}), ready = a && (() => { try { return !!ttHost.contentWindow.document.getElementById("ttFrame").contentWindow.WSTT_HOST; } catch { return false; } })();
      if (ready) { clearInterval(t); res(a); } else if (++n > 80) { clearInterval(t); rej(new Error("slow")); }
    }, 150);
  });
}
function ttHostLater() {   // let the sync finish, then close the hidden copy
  clearTimeout(ttHostTimer);
  ttHostTimer = setTimeout(() => { if (ttHost) { ttHost.remove(); ttHost = null; } }, 7000);
}
async function ttDo(kind) {
  if (ttBusy) return;
  ttBusy = true; ttPaint();
  const st = ttState(), pid = st.activeProjectId, pz = ttPaused();
  try {
    const api = kind === "discard" ? null : await ttApi();
    if (kind === "pause") {
      const name = ttName(st, pid), entryId = st.activeEntryId || "";
      api.stop(); localStorage.setItem(TT_PAUSE, JSON.stringify({ pid, entryId, name, ts: Date.now() }));
    } else if (kind === "stop") { api.stop(); localStorage.removeItem(TT_PAUSE); }
    else if (kind === "discard") localStorage.removeItem(TT_PAUSE);
    else if (kind === "resume" && pz) {
      if (api.resume(pz.pid, pz.entryId || undefined)) localStorage.removeItem(TT_PAUSE);
      else { localStorage.removeItem(TT_PAUSE); toast("That time block is used up. Open Brainstorm, Time Tracker to extend it."); }
    }
    ttHostLater();
  } catch { toast("Couldn't reach the time tracker. Open Brainstorm, Time Tracker."); if (ttHost) { ttHost.remove(); ttHost = null; } }
  ttBusy = false; ttPaint();
}
// Keep this phone's side-menu timer in step with the other devices. The shared board holds the one running timer
// ("ttrun:active"). If another device started, switched or stopped it, open the tracker in the background so it
// pulls the change in, which also updates the saved timer this menu reads. (The open Brainstorm page does this itself.)
const TT_SYNC_URL = "https://script.google.com/macros/s/AKfycbwuYLQdo2fXqCcoVCAg5eMkpBsWbmrE6sls7Uo1ajXQ4rBxF6TQo997wLG8W49XqELi/exec";
let ttRemoteBusy = false, ttRemoteAt = 0;
async function ttCheckRemote() {
  const key = getKey();
  if (!key || !me || ttBusy || ttRemoteBusy || document.hidden) return;
  try { if ($("toolFrame").contentWindow.location.pathname.endsWith("/brainstorm.html")) return; } catch { /* ignore */ }
  ttRemoteBusy = true;
  try {
    const r = await fetch(TT_SYNC_URL + "?key=" + encodeURIComponent(key) + "&t=" + Date.now() + "&action=load");
    const j = await r.json();
    const it = (j.items || []).find(x => x.id === "ttrun:active");
    const remote = it && !it.del && it.data && +it.data.start > 0 ? it.data : null;
    const st = ttState(), local = st.activeProjectId && st.activeStart ? st : null;
    const fresh = local && Date.now() - local.activeStart < 45000;   // just started here: its push may still be on the way
    let differs = false;
    if (remote) differs = !local ? !ttPaused() : (!fresh && (local.activeProjectId !== remote.pid || local.activeStart !== +remote.start));
    else differs = !!local && !fresh;                                   // stopped on another device
    if (differs && Date.now() - ttRemoteAt > 60000) { ttRemoteAt = Date.now(); await ttApi(); ttHostLater(); }
  } catch { /* offline, or the tracker was slow: try again next time */ }
  ttRemoteBusy = false;
  ttPaint();
}
setInterval(ttCheckRemote, 20000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) ttCheckRemote(); });
setTimeout(ttCheckRemote, 4000);
$("ntPause").addEventListener("click", () => ttDo(ttState().activeProjectId ? "pause" : "resume"));
$("ntStop").addEventListener("click", () => { if (ttState().activeProjectId || ttPaused()) ttDo(ttState().activeProjectId ? "stop" : "discard"); });
setInterval(ttPaint, 1000);
window.addEventListener("storage", ttPaint);

let permUnsub = () => {};
function watchPerms() {
  permUnsub = onSnapshot(doc(db, "config", "permissions"), s => { perms = s.data() || {}; if (me) { buildNav(); roleUI(); ensureHome(); } }, () => {});
}
let rolesLoaded = false;
async function roleUI() {
  const card = $("roleCard"); card.hidden = !isAdmin(); if (!isAdmin()) return;
  const apps = TOOLS.filter(t => !t.adminOnly && !t.alwaysOn && !t.officeOnly), cols = ROLES.slice(1);
  $("roleGrid").innerHTML = "<tr><th>App</th>" + cols.map(c => `<th>${c[1]}</th>`).join("") + "</tr>" +
    apps.map(t => `<tr><td>${t.icon} ${t.name}</td>` + cols.map(c => `<td><input type="checkbox" data-role="${c[0]}" data-app="${t.id}" aria-label="${t.name} for ${c[1]}"${roleHas(c[0], t.id) ? " checked" : ""}></td>`).join("") + "</tr>").join("");
  if (rolesLoaded) return;
  rolesLoaded = true;
  try {
    const snap = await getDocs(collection(db, "users")), rows = [];
    snap.forEach(d => rows.push({ id: d.id, ...d.data() }));
    rows.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    $("roleUsers").innerHTML = rows.map(u => `<div class="ru"><span>${esc(u.name || "(no name)")}<small>${esc(u.email || "")}</small></span><select data-uid="${u.id}"${u.id === me.uid ? ' disabled title="You cannot change your own role"' : ""}>` +
      ROLES.concat([["pending", "Waiting (no access)"]]).map(r => `<option value="${r[0]}"${(u.role || "staff") === r[0] ? " selected" : ""}>${r[1]}</option>`).join("") + "</select>" +
      (u.id === me.uid ? "" : `<button type="button" class="lockbtn${u.disabled ? " on" : ""}" data-lock="${u.id}" data-on="${u.disabled ? "1" : "0"}" data-n="${esc(u.name || "this person")}">${u.disabled ? "Unlock" : "Lock"}</button>`) + "</div>").join("");
  } catch (e) { rolesLoaded = false; say("roleMsg", "Can't load people: " + nice(e), "err"); }
}
const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// Lock = pause someone's whole account (lost or stolen phone, someone who left). Firestore rules then refuse everything they try, at once.
$("roleUsers").addEventListener("click", async e => {
  const b = e.target.closest("button[data-lock]"); if (!b) return;
  const lock = b.dataset.on !== "1";
  if (lock && !confirm("Lock " + b.dataset.n + "? They are signed out of the app and can't see or save anything until you unlock them.")) return;
  try { await updateDoc(doc(db, "users", b.dataset.lock), { disabled: lock }); say("roleMsg", (lock ? "Locked " : "Unlocked ") + b.dataset.n + ".", "ok"); rolesLoaded = false; roleUI(); }
  catch (err) { say("roleMsg", "Couldn't change that: " + nice(err), "err"); }
});
$("roleUsers").addEventListener("change", async e => {
  const sel = e.target.closest("select[data-uid]"); if (!sel) return;
  try { await updateDoc(doc(db, "users", sel.dataset.uid), { role: sel.value }); say("roleMsg", "Saved.", "ok"); }
  catch (err) { say("roleMsg", "Couldn't change that role: " + nice(err), "err"); roleUI(); }
});
$("roleGrid").addEventListener("change", async e => {
  if (!e.target.matches("input[data-app]")) return;
  const next = {};
  ROLES.slice(1).forEach(r => { next[r[0]] = [...document.querySelectorAll(`#roleGrid input[data-role="${r[0]}"]:checked`)].map(i => i.dataset.app); });
  // Apps that are not in the list at all (admin-only ones) stay out; the quick add tool is not in the grid's rows if hidden, but is.
  try { await setDoc(doc(db, "config", "permissions"), { apps: next }, { merge: true }); say("roleMsg", "Saved. Changes show up the next time each person opens the app.", "ok"); }
  catch (err) { say("roleMsg", "Couldn't save: " + nice(err), "err"); }
});

/* ---------- alert banner for a push that arrives while the app is open ---------- */
let pbTimer = 0, pbUrl = "./";
function pushBanner(m) {
  // Staff Hub shows its own notices, so no second one on top of it.
  if (/staff-hub/.test(location.hash) && String(m.tag || "").startsWith("c-")) return;
  $("pbTitle").textContent = m.title || "WS"; $("pbBody").textContent = m.body || ""; pbUrl = m.url || "./";
  $("pushBan").hidden = false; try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch { /* ignore */ }
  clearTimeout(pbTimer); pbTimer = setTimeout(() => { $("pushBan").hidden = true; }, 15000);
}
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", e => { if (e.data && e.data.type === "ws-push") pushBanner(e.data); });
$("pbX").addEventListener("click", () => { $("pushBan").hidden = true; });
$("pbOpen").addEventListener("click", () => {
  $("pushBan").hidden = true;
  const ch = new URL(pbUrl, location.href).searchParams.get("channel");
  const tk = new URL(pbUrl, location.href).searchParams.get("ticket");
  if (tk) { pendingTicket = tk; frameSrc.delete($("toolFrame")); }
  else if (ch) { pendingChannel = ch; frameSrc.delete($("toolFrame")); }
  const hh = new URL(pbUrl, location.href).hash.replace(/^#/, "");   // a push that names a screen (e.g. #tool/brainstorm) opens that screen
  navTo(tk || ch ? "tool/staff-hub" : (/^(tool\/|home|calendar)/.test(hh) ? hh : "tool/staff-hub"));
});
let pendingChannel = "", pendingTicket = "";
// Quick Post-it note from any page: the Home page opened on its own with only that sheet showing, over the current screen.
let pnFrame = null;
function closePN() { if (pnFrame) { pnFrame.remove(); pnFrame = null; } }
$("navQA").addEventListener("click", () => { closeNav(); navTo("tool/quick-add"); });
$("navPN").addEventListener("click", () => {
  closeNav(); closePN();
  pnFrame = document.createElement("iframe"); pnFrame.id = "pnFrame"; pnFrame.title = "Quick Post-it note"; pnFrame.setAttribute("allowtransparency", "true");
  pnFrame.src = HOME_PAGE + "?sheet=postit&role=admin&noavatar=1&_v=" + VERSION;
  document.body.appendChild(pnFrame);
});
window.addEventListener("message", e => { if (e.origin === location.origin && e.data && e.data.type === "ws-sheet-close") closePN(); });

/* ---------- side menu (collapsible rail on desktop, slide-over drawer on phone) ---------- */
const svg = d => '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
const ICONS = {
  estimator: "M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10zM2 21c0-3 1.9-5.4 5.1-6C9.5 14.5 12 13 13 12",
  mowing: "M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6",
  "staff-hub": "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  maintenance: "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z",
  "quick-add": "M13 2L3 14h9l-1 8 10-12h-9z",
  survey: "M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 2h6v4H9zM8 12h8M8 16h5",
  help: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01",
  brainstorm: "M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.6 1 1.3 1 2.3h6c0-1 .4-1.7 1-2.3A7 7 0 0 0 12 2z",
  calendar: "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01",
  pinclock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2M9 2h6",
  dispatch: "M3 11l19-9-9 19-2-8-8-2z",
  customer: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  dayclose: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11",
  crew: "M1 3h15v13H1zM16 8h4l3 3v5h-7zM5.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  "time-clock": "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2",
  safety: "M12 2l9 4v6c0 5-3.8 8.6-9 10-5.2-1.4-9-5-9-10V6zM9 12l2 2 4-4",
  profile: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"
};
const CHEV_L = "M11 17l-5-5 5-5M18 17l-5-5 5-5", CHEV_R = "M13 17l5-5-5-5M6 17l5-5-5-5";
// Desktop: the menu rests as an icon rail and opens while the mouse is over it. The toggle button keeps it open.
const NAV_PIN = "ws_nav_pinned";
let navTimer = 0;
function buildNav() {
  if (!me) return;
  const items = visibleTools().filter(t => !t.navHide).map(t => ({ route: "tool/" + t.id, label: t.name, icon: ICONS[t.id] || ICONS.help }));
  items.push({ route: "safety", label: "Safety Tip", icon: ICONS.safety });
  items.push({ route: "profile", label: "Profile", icon: ICONS.profile });
  $("navList").innerHTML = items.map(i => `<button class="nitem" type="button" data-route="${i.route}" title="${i.label}">${svg(i.icon)}<span class="nlbl">${i.label}</span></button>`).join("");
  $("navQA").hidden = !visibleTools().some(t => t.id === "quick-add");
  $("navPN").hidden = !(isAdmin() && visibleTools().some(t => t.id === "brainstorm"));
  const first = (me.name || "").trim().split(" ")[0] || "Staff";
  $("navName").textContent = (me.role === "admin" ? "Admin " : "") + first;
  const av = $("navAv"); av.innerHTML = "";
  if (me.avatar) { const i = new Image(); i.src = me.avatar; i.alt = ""; av.appendChild(i); } else av.textContent = initial(me.name);
  markNav(location.hash.slice(1));
  setToggleIcon();
}
function markNav(route) { document.querySelectorAll("#navList .nitem").forEach(b => b.classList.toggle("on", b.dataset.route === route)); }
function setToggleIcon() {
  const b = document.body.classList, open = phoneMQ.matches || !(b.contains("navmini") || b.contains("navpeek"));
  const label = open ? "Collapse menu" : "Keep menu open";
  $("navToggle").innerHTML = svg(open ? CHEV_L : CHEV_R);
  $("navToggle").setAttribute("aria-label", label);
  $("navToggle").title = label;
}
function openNav() { $("nav").classList.add("open"); $("navBack").classList.add("show"); }
function closeNav() { $("nav").classList.remove("open"); $("navBack").classList.remove("show"); }
function navPinned() { const b = document.body.classList; return !b.contains("navmini") && !b.contains("navpeek"); }
function setNav(state) { // "pinned" | "mini" | "peek"
  clearTimeout(navTimer);
  document.body.classList.toggle("navmini", state === "mini");
  document.body.classList.toggle("navpeek", state === "peek");
  setToggleIcon();
}
function peekNav(open, delay) {
  clearTimeout(navTimer);
  if (phoneMQ.matches || navPinned()) return;
  navTimer = setTimeout(() => setNav(open ? "peek" : "mini"), delay);
}
let pinned = false;
try { pinned = localStorage.getItem(NAV_PIN) === "1"; } catch {}
if (!pinned) document.body.classList.add("navmini");
$("nav").addEventListener("pointerenter", e => { if (e.pointerType === "mouse") peekNav(true, 100); });
$("nav").addEventListener("pointerleave", e => { if (e.pointerType === "mouse") peekNav(false, 250); });
$("navToggle").addEventListener("click", () => {
  if (phoneMQ.matches) return closeNav();
  const pin = !navPinned();
  try { localStorage.setItem(NAV_PIN, pin ? "1" : "0"); } catch {}
  setNav(pin ? "pinned" : "mini");
});
$("menuTab").addEventListener("click", openNav);
$("navBack").addEventListener("click", closeNav);
document.addEventListener("keydown", e => { if (e.key === "Escape") closeNav(); });
$("navHome").addEventListener("click", () => { if (!navPinned()) setNav("mini"); goHome(); });
$("navList").addEventListener("click", e => { const b = e.target.closest(".nitem"); if (b) { closeNav(); if (b.dataset.route === "safety") window.wsSafetyTip(); else navTo(b.dataset.route); } });
phoneMQ.addEventListener("change", () => { closeNav(); if (!navPinned()) setNav("mini"); else setToggleIcon(); });

/* ---------- time clock (Service Autopilot wall clock) ----------
   The link is kept in Firestore config/timeclock (signed-in staff read it, only the admin writes it), never in this public code.
   The same document holds the reminder settings that WS-TimeClock.gs in the push relay follows. */
const CLOCK_PREFIX = "https://my.serviceautopilot.com/";
let clockCfg = {}, clockUnsub = () => {}, clockFilled = false;
function watchClock() {
  clockUnsub();
  clockUnsub = onSnapshot(doc(db, "config", "timeclock"), s => { clockCfg = s.data() || {}; clockUI(); }, () => {});
}
window.wsClockUrl = () => { const u = String(clockCfg.url || ""); return u.startsWith(CLOCK_PREFIX) ? u : ""; };   // read by the Time Clock page and Home
window.wsClockMissing = () => toast(isAdmin() ? "Add the time clock link in Profile first." : "The time clock isn't set up yet.");
// The SA page adds its own history steps; remove it before moving through history.
function dropClockFrame() { try { $("toolFrame").contentWindow.wsClockClose?.(); } catch {} }
async function clockUI() {
  $("clockCard").hidden = !isAdmin();
  if (!isAdmin() || clockFilled || clockCfg.url === undefined && $("clockWho").childElementCount) return;
  if (clockCfg.url !== undefined) clockFilled = true;      // fill the form once, so typing isn't overwritten
  $("clockUrl").value = clockCfg.url || "";
  $("clockRemind").checked = clockCfg.remind !== false;
  $("clockIn").value = clockCfg.inTime || "07:30";
  $("clockOut").value = clockCfg.outTime || "17:00";
  try {
    const snap = await getDocs(collection(db, "users"));
    const rows = snap.docs.map(d => {
      const u = d.data(), l = document.createElement("label"), c = document.createElement("input"), t = document.createElement("span");
      l.className = "chk"; c.type = "checkbox"; c.value = d.id;
      c.checked = Array.isArray(clockCfg.uids) ? clockCfg.uids.includes(d.id) : u.role !== "admin";
      t.textContent = (u.name || u.email || "Staff") + ((u.tokens || []).length ? "" : " (push is off)");
      l.append(c, t); return l;
    });
    $("clockWho").replaceChildren(...rows);
  } catch { say("clockMsg", "Couldn't load the staff list. Check your signal.", "err"); }
}
$("clockBtn").addEventListener("click", async () => {
  const url = $("clockUrl").value.trim(), boxes = [...document.querySelectorAll("#clockWho input")];
  const inTime = $("clockIn").value, outTime = $("clockOut").value;
  if (!url.startsWith(CLOCK_PREFIX)) return say("clockMsg", "Paste the wall clock link. It starts with " + CLOCK_PREFIX, "err");
  if (!inTime || !outTime) return say("clockMsg", "Set both reminder times.", "err");
  if (!boxes.length) return say("clockMsg", "The staff list hasn't loaded yet.", "err");
  try {
    clockFilled = true;
    await setDoc(doc(db, "config", "timeclock"), { url, remind: $("clockRemind").checked, inTime, outTime, uids: boxes.filter(b => b.checked).map(b => b.value) });
    say("clockMsg", "Saved.", "ok");
  } catch (e) { say("clockMsg", nice(e), "err"); }
});

/* ---------- profile ---------- */
function render() {
  if (!me) return;
  $("pName").textContent = me.name || "(no name)"; $("pRole").textContent = me.role || "staff";
  $("pEmail").textContent = auth.currentUser.email || ""; $("nameIn").value = me.name || "";
  const av = $("avBig"); av.innerHTML = "";
  if (me.avatar) { const i = new Image(); i.src = me.avatar; i.alt = ""; av.appendChild(i); } else av.textContent = initial(me.name);
  const ab = $("avatarBtn"); ab.innerHTML = "";
  if (me.avatar) { const i = new Image(); i.src = me.avatar; i.alt = ""; ab.appendChild(i); } else ab.textContent = initial(me.name);
  buildNav(); keyUI(); clockUI(); syncPushUI(); if (!$("pHome").hidden) ensureHome(); $("ver").textContent = "WS Staff v" + VERSION;
}
$("nameBtn").addEventListener("click", async () => {
  const n = $("nameIn").value.trim(); if (!n) return say("nameMsg", "Enter a name.", "err");
  try { await updateProfile(auth.currentUser, { displayName: n }); await updateDoc(doc(db, "users", me.uid), { name: n }); say("nameMsg", "Saved.", "ok"); }
  catch (e) { say("nameMsg", nice(e), "err"); }
});
$("avBtn").addEventListener("click", () => $("avFile").click());
$("avFile").addEventListener("change", async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try { const url = await shrink(f, 160); await updateDoc(doc(db, "users", me.uid), { avatar: url }); say("avMsg", "Avatar updated.", "ok"); }
  catch (err) { say("avMsg", nice(err), "err"); }
});
// Square-crop to 160px JPEG data URL (~8 KB) so no paid Firebase Storage is needed.
function shrink(file, px) {
  return new Promise((res, rej) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(img.width, img.height), c = document.createElement("canvas"); c.width = c.height = px;
      c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, px, px);
      URL.revokeObjectURL(u); res(c.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => rej(new Error("That file isn't a readable image.")); img.src = u;
  });
}
/* Brainstorm sync key: lives only in this phone's storage (same address, so Home and Brainstorm read it too). Never in the code. */
const KEY_STORE = "ws_sync_key";
const getKey = () => { try { return localStorage.getItem(KEY_STORE) || ""; } catch { return ""; } };
function keyUI() {
  $("keyCard").hidden = !isAdmin();
  $("keyHint").textContent = getKey() ? "A key is saved on this phone." : "No key on this phone yet. Brainstorm and the Home timer badge need it.";
}
function reloadHome() { frameSrc.delete($("homeFrame")); setFrame($("homeFrame"), "about:blank"); frameSrc.delete($("homeFrame")); ensureHome(); }
$("keyBtn").addEventListener("click", () => {
  const k = $("keyIn").value.trim(); if (!k) return say("keyMsg", "Paste the key first.", "err");
  try { localStorage.setItem(KEY_STORE, k); } catch { return say("keyMsg", "This browser wouldn't save it.", "err"); }
  $("keyIn").value = ""; say("keyMsg", "Saved on this phone.", "ok"); keyUI(); reloadHome();
});
$("keyClear").addEventListener("click", () => { try { localStorage.removeItem(KEY_STORE); } catch {} say("keyMsg", "Removed from this phone.", "ok"); keyUI(); reloadHome(); });
$("pwBtn").addEventListener("click", async () => {
  const o = $("pwOld").value, n = $("pwNew").value; if (!o || n.length < 6) return say("pwMsg", "Enter your current password and a new one (6+ characters).", "err");
  try {
    await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, o));
    await updatePassword(auth.currentUser, n); $("pwOld").value = $("pwNew").value = ""; say("pwMsg", "Password updated.", "ok");
  } catch (e) { say("pwMsg", nice(e), "err"); }
});
$("outBtn").addEventListener("click", async () => { try { await disablePush(); } catch {} await signOut(auth); location.hash = ""; });

/* ---------- push on/off ----------
   Same storage Staff Hub uses, so your push relay needs no change: each phone's token goes in users/{uid}.tokens. */
async function pushOK() { try { return (await isSupported()) && "Notification" in window && "serviceWorker" in navigator; } catch { return false; } }
async function syncPushUI() {
  const t = $("pushToggle"); if (!me) return;
  if (!(await pushOK())) { t.disabled = true; t.checked = false; $("pushHint").textContent = "Push isn't supported in this browser. Open the app in Chrome on Android."; return; }
  const mine = localStorage.getItem("wsTok");
  t.checked = Notification.permission === "granted" && !!mine && (me.tokens || []).includes(mine);
  if (Notification.permission === "denied") { t.disabled = true; $("pushHint").textContent = "Notifications are blocked. Allow them in Android Settings → Apps → WS Staff → Notifications."; }
}
// Push is a one-time setup: the choice is remembered on this device for each person. Signing out still stops
// alerts to the device (so nobody gets them while signed out); signing back in switches them on again.
const wantKey = uid => "wsPushOn_" + uid;
const wants = uid => { try { return localStorage.getItem(wantKey(uid)) === "1"; } catch { return false; } };
const remember = (uid, on) => { try { on ? localStorage.setItem(wantKey(uid), "1") : localStorage.removeItem(wantKey(uid)); } catch {} };
async function saveToken(uid) {
  const reg = swReg || await registerSW();
  const token = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
  if (!token) throw new Error("Couldn't get a push token.");
  localStorage.setItem("wsTok", token);
  await updateDoc(doc(db, "users", uid), { tokens: arrayUnion(token) });
}
async function restorePush(uid) {
  say("pushMsg", "");
  try {
    if ((await pushOK()) && Notification.permission === "granted") {
      // phones that had push on before this was remembered still hold their token
      const tok = localStorage.getItem("wsTok");
      if (!wants(uid) && tok && ((await getDoc(doc(db, "users", uid))).data()?.tokens || []).includes(tok)) remember(uid, true);
      if (wants(uid) && auth.currentUser?.uid === uid) await saveToken(uid);
    }
  } catch (e) { console.warn("push restore failed", e); }
  syncPushUI();
}
async function enablePush() {
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Notification permission was not granted.");
  await saveToken(me.uid);
  remember(me.uid, true);
}
async function disablePush() {
  const tok = localStorage.getItem("wsTok");
  if (me && tok) await updateDoc(doc(db, "users", me.uid), { tokens: arrayRemove(tok) });
  if (tok) { try { await deleteToken(getMessaging(app)); } catch {} localStorage.removeItem("wsTok"); }
}
$("pushToggle").addEventListener("change", async e => {
  say("pushMsg", "");
  try { if (e.target.checked) { await enablePush(); say("pushMsg", "Push is on for this phone.", "ok"); } else { remember(me.uid, false); await disablePush(); say("pushMsg", "Push is off for this phone.", "ok"); } }
  catch (err) { e.target.checked = !e.target.checked; say("pushMsg", nice(err), "err"); }
});
// Alerts that arrive with the app open come from the service worker (see pushBanner); Firebase's own page handler never fires with it.

/* ---------- new version reminder ----------
   Looks at the live app.js now and then. When the version there is newer than the one running, a light banner
   offers a refresh. It shows once each time the app is opened, until the app is updated, and waits until nothing else
   (sign-in, safety tip, training) is on screen so it never sits on top of another notice. */
const verNum = v => String(v).split(".").map(n => parseInt(n, 10) || 0);
const verNewer = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
let verPending = null, verLast = 0, verTimer = 0, verAnnounced = false;
function verBusy() {
  return !me || !$("tipGate").hidden || !$("trainIntro").hidden || !$("trainBar").hidden;
}
function verShow() {
  if (!verPending) return;
  if (verBusy()) { clearTimeout(verTimer); verTimer = setTimeout(verShow, 4000); return; }
  if (verAnnounced) { verPending = null; return; }
  verAnnounced = true;   // once per time the app is opened; it comes back the next time until the app is updated
  $("updVer").textContent = "v" + verPending;
  $("updBar").hidden = false;
  clearTimeout(verTimer);   // stays up until they tap Update (or the x)
  verPending = null;
}
async function verCheck() {
  if (document.visibilityState !== "visible" || (Date.now() - verLast < 60 * 1000)) return;
  verLast = Date.now();
  try {
    const r = await fetch("app.js?v=" + Date.now(), { cache: "no-store" });
    if (!r.ok) return;
    const m = (await r.text()).match(/const VERSION = "([\d.]+)"/);
    if (m && verNewer(m[1], VERSION)) { verKnown = true; verPending = m[1]; verShow(); }
  } catch {}
}
// Fresh start: forget saved copies so the shell, Home, Profile and every tool come from the new release.
async function applyUpdate() {
  try { if ("caches" in window) await Promise.all((await caches.keys()).map(k => caches.delete(k))); } catch {}
  // Re-download the core files straight from the server (bypassing the phone's own saved copies) so the reload below can't reuse old ones.
  try {
    const core = ["./", "index.html", "app.js", "config.js", "firebase-config.js", "ws-auth.js", "home.html", "efficiency.js", "ticket-notice.js", "tip.js", "cnotice.js", "holiday.js", "sw.js", "manifest.webmanifest"];
    await Promise.race([Promise.all(core.map(u => fetch(u, { cache: "reload" }).catch(() => {}))), new Promise(r => setTimeout(r, 6000))]);
  } catch {}
  try { const reg = await navigator.serviceWorker.getRegistration(); if (reg) await reg.update(); } catch {}
  location.reload();
}
// A newer version is known and the app was just brought back from the background: if the person is on Home with
// nothing else open, refresh quietly so every page is current without anyone having to remember to.
let verKnown = false;
function verAutoApply() {
  if (!verKnown || document.visibilityState !== "visible" || verBusy()) return;
  if ($("app").dataset.page !== "home" || document.querySelector(".modal:not([hidden]), #profModal:not([hidden])")) return;
  applyUpdate();
}
// Home reports when something there needs attention; the avatar pulses until it is dealt with.
window.addEventListener("message", e => {
  if (e.origin !== location.origin || !e.data || e.data.type !== "ws-notices") return;
  const on = (+e.data.n || 0) > 0;
  $("avatarBtn").classList.toggle("pulse", on); $("navAv").classList.toggle("pulse", on);
});
$("updGo").addEventListener("click", applyUpdate);
$("updX").addEventListener("click", () => { $("updBar").hidden = true; });
setTimeout(verCheck, 8000);
setInterval(verCheck, 10 * 60 * 1000);
let verHiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { verHiddenAt = Date.now(); return; }
  const away = Date.now() - verHiddenAt > 30000;
  verCheck().then(() => { if (verKnown && away) verAutoApply(); });   // came back after being away
});
