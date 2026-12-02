import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail,
  updateProfile, updatePassword, reauthenticateWithCredential, EmailAuthProvider }
  from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, updateDoc, onSnapshot, arrayUnion, arrayRemove, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getMessaging, getToken, deleteToken, onMessage, isSupported }
  from "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js";
import { HOME_PAGE, TOOLS, USERNAME_EMAILS } from "./config.js";
const firebaseConfig = window.FIREBASE_CONFIG;   // from firebase-config.js (same file Staff Hub uses)
const VAPID_KEY = firebaseConfig.vapidKey;

const VERSION = "1.2.0";
const $ = id => document.getElementById(id);
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let me = null;          // { uid, name, role, avatar, ... } from Firestore users/{uid}
let unsubMe = null;
let swReg = null;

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
  if (!user) { me = null; $("app").hidden = true; $("login").hidden = false; setFrame($("homeFrame"), "about:blank"); return; }
  const ref = doc(db, "users", user.uid);
  // First sign-in: create the profile doc as STAFF. Rules block self-assigned roles;
  // Willie promotes himself to admin once in the Firebase console (see README).
  try {
    const s = await getDoc(ref);
    if (!s.exists()) await setDoc(ref, { name: user.displayName || (user.email || "Staff").split("@")[0], email: user.email || "", role: "staff", createdAt: serverTimestamp() });
  } catch (e) { console.warn(e); }
  unsubMe = onSnapshot(ref, snap => { me = { uid: user.uid, ...(snap.data() || { role: "staff", name: user.displayName || "" }) }; render(); },
    err => { toast("Can't load your profile: " + nice(err)); });
  $("login").hidden = true; $("app").hidden = false;
  registerSW().then(syncPushUI);
  startRoute();
});

/* ---------- router (phone-style: Home is the root; back always returns Home) ---------- */
const frameSrc = new WeakMap();
function setFrame(el, url) {
  if (frameSrc.get(el) === url) return;
  frameSrc.set(el, url);
  try { el.contentWindow.location.replace(url); } catch { el.src = url; }
}
const pages = { home: "pHome", tool: "pTool", profile: "pProfile" };
let depth = 0;                                   // how many screens deep we are from Home
function go(route) {
  let [name, arg] = route.split("/");
  if (!pages[name]) name = "home";
  if (name === "tool" && !openTool(arg)) name = "home";
  const r = name === "tool" ? "tool/" + arg : name;
  for (const [k, id] of Object.entries(pages)) $(id).hidden = k !== name;
  $("app").dataset.page = name;
  document.querySelector('meta[name="theme-color"]').content = name === "home" ? "#F3F6F1" : "#21A348";   // phone status bar: blends into Home, green over the green bar
  if (name === "home") { depth = 0; ensureHome(); }
  else { let n = history.state && history.state.n; if (n == null) n = depth + 1; depth = n; }
  if (name !== "tool") setFrame($("toolFrame"), "about:blank");
  history.replaceState({ n: depth }, "", "#" + r);
}
function nav(route) { history.pushState({ n: depth + 1 }, "", "#" + route); go(route); }
function goHome() { if (depth > 0) history.go(-depth); else go("home"); }
document.querySelectorAll(".back").forEach(b => b.addEventListener("click", goHome));
$("avatarBtn").addEventListener("click", () => { if ($("app").dataset.page !== "profile") nav("profile"); });
window.addEventListener("hashchange", () => { if (auth.currentUser) go(location.hash.slice(1) || "home"); });
function startRoute() {                          // first screen after sign-in; deep links still have Home underneath
  const first = location.hash.slice(1) || (new URLSearchParams(location.search).get("channel") ? "tool/staff-hub" : "home");
  history.replaceState({ n: 0 }, "", "#home"); depth = 0;
  if (first === "home") go("home"); else nav(first);   // alert taps open ./?channel=field
}

function ensureHome() {
  if (!me) return;                       // render() calls this again once the profile has loaded
  const q = new URLSearchParams({ noavatar: "1", name: (me.name || "").split(" ")[0], role: me.role === "admin" ? "admin" : "staff" });
  setFrame($("homeFrame"), HOME_PAGE + "?" + q);
}
function visibleTools() { return TOOLS.filter(t => !t.adminOnly || isAdmin()); }
function openTool(id) {
  const t = visibleTools().find(x => x.id === id);
  if (!t) return false;
  let src = t.native || t.url;
  if (t.id === "staff-hub" && t.native) { const ch = new URLSearchParams(location.search).get("channel"); if (ch) src += "?channel=" + encodeURIComponent(ch); }
  if (!src || src.startsWith("PASTE")) { toast(t.name + " isn't set up yet."); return false; }
  $("toolTitle").textContent = t.name; setFrame($("toolFrame"), src); return true;
}

/* ---------- profile ---------- */
function render() {
  if (!me) return;
  $("pName").textContent = me.name || "(no name)"; $("pRole").textContent = me.role || "staff";
  $("pEmail").textContent = auth.currentUser.email || ""; $("nameIn").value = me.name || "";
  const av = $("avBig"); av.innerHTML = "";
  if (me.avatar) { const i = new Image(); i.src = me.avatar; i.alt = ""; av.appendChild(i); } else av.textContent = initial(me.name);
  const ab = $("avatarBtn"); ab.innerHTML = "";
  if (me.avatar) { const i = new Image(); i.src = me.avatar; i.alt = ""; ab.appendChild(i); } else ab.textContent = initial(me.name);
  keyUI(); syncPushUI(); if (!$("pHome").hidden) ensureHome(); $("ver").textContent = "WS Staff v" + VERSION;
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
async function enablePush() {
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Notification permission was not granted.");
  const reg = swReg || await registerSW();
  const token = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
  if (!token) throw new Error("Couldn't get a push token.");
  await updateDoc(doc(db, "users", me.uid), { tokens: arrayUnion(token) });
  localStorage.setItem("wsTok", token);
}
async function disablePush() {
  const tok = localStorage.getItem("wsTok");
  if (me && tok) await updateDoc(doc(db, "users", me.uid), { tokens: arrayRemove(tok) });
  if (tok) { try { await deleteToken(getMessaging(app)); } catch {} localStorage.removeItem("wsTok"); }
}
$("pushToggle").addEventListener("change", async e => {
  say("pushMsg", "");
  try { if (e.target.checked) { await enablePush(); say("pushMsg", "Push is on for this phone.", "ok"); } else { await disablePush(); say("pushMsg", "Push is off for this phone.", "ok"); } }
  catch (err) { e.target.checked = !e.target.checked; say("pushMsg", nice(err), "err"); }
});
pushOK().then(ok => { if (ok) onMessage(getMessaging(app), p => { const d = p.data || p.notification || {}; toast((d.title || "WS") + (d.body ? ": " + d.body : "")); }); });
