/* Yesterday's efficiency on the Home page.
 *
 * Source: Firestore config/efficiency, written by WS-Calendar.gs from Service Autopilot's Completed Report (emailed ~9 PM).
 * Home shows the percentage for the most recent day before today that has completed jobs, in green when the goal was hit
 * and red when it was not. The first time a person opens Home on a new day, a one-time pop-up goes with it: a team
 * celebration (confetti and clapping hands) when the goal was hit, or encouragement and suggestions when it was not.
 * The rest of that day Home shows the percentage only. The next morning it starts over with the new day.
 *
 * To preview without data:  home.html?effdemo=win   or   home.html?effdemo=miss
 */
export const GOAL = 110;      // percent. The goal is "hit" when the rounded percentage is at or above this.
export const BASIS = 'clock'; // 'clock' = budgeted hours / clocked on-site time (the formula in SA's Completed Report "Efficiency Rate")
                              // 'man'   = budgeted hours / man-hours (clocked x men; what the old "Yesterdays Efficiency Rate" PDF used)
const TZ = 'America/New_York';
const MAX_AGE_DAYS = 6;       // an older day than this is not shown (the reports have stopped coming)

/* ---------- pure helpers (also used by the tests) ---------- */
export const todayET = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: TZ });
const dayNo = iso => Math.floor(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5);

export function pickDay(days, today) {
  const ok = (Array.isArray(days) ? days : []).filter(d => d && d.date < today && d.jobs > 0 && d.clocked > 0).sort((a, b) => a.date < b.date ? 1 : -1)[0];
  return ok && dayNo(today) - dayNo(ok.date) <= MAX_AGE_DAYS ? ok : null;
}
export function dayRate(d, basis = BASIS) {
  const den = basis === 'man' ? (d.billable || d.clocked) : d.clocked;
  return den > 0 ? d.budget / den : 0;
}
export function dayPct(d, basis = BASIS) { return Math.round(dayRate(d, basis) * 100); }
const vRate = (v, basis) => { const den = basis === 'man' ? v[2] * (v[3] || 1) : v[2]; return den > 0 ? v[1] / den : 0; };

export function stats(d, basis = BASIS) {
  const vs = (d.v || []).map(v => ({ client: v[0], budget: v[1], clocked: v[2], men: v[3] || 1, rate: vRate(v, basis) }));
  const mult = v => basis === 'man' ? v.men : 1;
  const real = vs.filter(v => v.clocked >= 5 / 60);      // ignore stops under 5 minutes (a clock glitch, not a real time)
  const best = real.slice().sort((a, b) => b.rate - a.rate)[0] || null;
  const slow = real.filter(v => v.rate < 0.9).sort((a, b) => a.rate - b.rate).slice(0, 2);
  return {
    pct: dayPct(d, basis), jobs: d.jobs, onPace: vs.filter(v => v.rate >= 1).length, total: vs.length,
    saved: Math.round((d.budget - (basis === 'man' ? (d.billable || d.clocked) : d.clocked)) * 10) / 10,
    best: best && { client: best.client, rate: Math.round(best.rate * 100), used: Math.round(best.clocked * mult(best) * 60), budget: Math.round(best.budget * 60) },
    slow: slow.map(v => ({ client: v.client, rate: Math.round(v.rate * 100), used: Math.round(v.clocked * mult(v) * 60), budget: Math.round(v.budget * 60) }))
  };
}
const unit = basis => basis === 'man' ? 'man-min' : 'min';

const TIPS = [
  'Stage the trailer and fuel the night before, so the first stop starts the minute the clock does.',
  'Work the route in order and keep the crew moving: one person mows while the other trims and blows, then swap.',
  'Do a quick walk-through first. Picking up sticks and toys before you start saves stopping mid-lawn.',
  'Keep the same crew on the same properties. They learn every gate and slope, and the time per stop drops.',
  'Keep blades sharp and the mower deck clean. A dull blade slows every pass.',
  'If a property regularly runs over, tell the office. The budget may just be set too low.'
];

export function pitch(d, basis = BASIS, goal = GOAL, seed = 0) {
  const s = stats(d, basis), hit = s.pct >= goal, gap = goal - s.pct, u = unit(basis), lines = [];
  if (hit) {
    if (s.onPace * 2 >= s.total) lines.push(s.onPace + ' of ' + s.total + ' stops came in at or under budget.');
    if (s.best && s.best.rate > 100) lines.push('Top stop: ' + s.best.client + ' \u2014 ' + s.best.used + ' ' + u + ' on a ' + s.best.budget + ' ' + u + ' budget.');
    if (s.saved > 0) lines.push('That saved about ' + s.saved + ' ' + (basis === 'man' ? 'man-hours' : 'hours') + ' against budget.');
    return { hit, pct: s.pct, title: 'Team win!', sub: (s.pct > goal ? 'Yesterday finished ' + (s.pct - goal) + ' point' + (s.pct - goal === 1 ? '' : 's') + ' above the ' + goal + '% goal.' : 'Yesterday hit the ' + goal + '% goal right on the mark.') + ' Great work, everybody.', lines, btn: 'Keep it rolling' };
  }
  if (s.slow.length) lines.push('Slowest ' + (s.slow.length > 1 ? 'stops' : 'stop') + ': ' + s.slow.map(v => v.client + ' (' + v.used + ' ' + u + ' on a ' + v.budget + ' ' + u + ' budget)').join('; ') + '. What slowed it down? Tell the office so we can fix the budget or the plan.');
  const a = seed % TIPS.length, b = (seed + 3) % TIPS.length;
  lines.push(TIPS[a]); if (lines.length < 3) lines.push(TIPS[b]);
  return {
    hit, pct: s.pct,
    title: gap <= 10 ? 'So close!' : 'A fresh start today',
    sub: (gap <= 10 ? 'Yesterday was just ' + gap + ' point' + (gap === 1 ? '' : 's') + ' short of the ' + goal + '% goal.' : 'Yesterday came in at ' + s.pct + '%, and the goal is ' + goal + '%.') + ' You can get it today.',
    lines, btn: "Let's do it"
  };
}

/* ---------- Home page UI (browser only) ---------- */
const CSS = `
.eff{display:flex;align-items:baseline;gap:8px;margin-top:8px;font-size:16px;color:var(--muted,#5F6F65)}
.eff b{font-size:20px;font-weight:700;letter-spacing:-.01em}.eff b.ok{color:#178A3C}.eff b.lo{color:#C62828}
.eff-ov{position:fixed;inset:0;z-index:90;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(20,32,26,.62);animation:effIn .25s ease-out}
.eff-ov canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.eff-card{position:relative;width:100%;max-width:380px;max-height:92vh;max-height:92dvh;overflow-y:auto;background:#fff;border-radius:24px;padding:26px 22px 22px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.35);animation:effPop .45s cubic-bezier(.2,1.4,.4,1)}
.eff-card.win{border-top:8px solid #21A348}.eff-card.miss{border-top:8px solid #E08A00}
.eff-hands{font-size:64px;line-height:1;display:inline-block;animation:effClap .55s ease-in-out 5}
.eff-card.miss .eff-hands{animation:none}
.eff-card h2{margin:6px 0 0;font-size:26px;color:#14702F}.eff-card.miss h2{color:#14201A}
.eff-big{font-size:64px;font-weight:800;letter-spacing:-.03em;line-height:1.05;margin-top:4px}.eff-big.ok{color:#178A3C}.eff-big.lo{color:#C62828}
.eff-card p{margin:6px 0 0;font-size:16px;line-height:1.35;color:#3C4A41}
.eff-card ul{list-style:none;margin:14px 0 0;padding:0;text-align:left}
.eff-card li{display:flex;gap:10px;padding:9px 12px;margin-top:8px;background:#F3F6F1;border-radius:12px;font-size:15px;line-height:1.35;color:#14201A}
.eff-card li::before{content:'';flex:none;width:8px;height:8px;margin-top:7px;border-radius:50%;background:#21A348}
.eff-card.miss li::before{background:#E08A00}
.eff-btn{margin-top:18px;width:100%;height:52px;border:0;border-radius:999px;background:#21A348;color:#fff;font:inherit;font-size:17px;font-weight:700;cursor:pointer}
.eff-fl{position:absolute;bottom:-40px;font-size:30px;pointer-events:none;animation:effUp 3.2s ease-out forwards}
@keyframes effIn{from{opacity:0}to{opacity:1}}
@keyframes effPop{from{transform:scale(.8);opacity:0}to{transform:none;opacity:1}}
@keyframes effClap{0%,100%{transform:scale(1) rotate(0)}30%{transform:scale(1.28) rotate(-10deg)}60%{transform:scale(1.28) rotate(10deg)}}
@keyframes effUp{0%{transform:translateY(0) rotate(0);opacity:0}12%{opacity:1}100%{transform:translateY(-105vh) rotate(25deg);opacity:0}}
@media (prefers-reduced-motion:reduce){.eff-hands,.eff-card,.eff-ov{animation:none!important}.eff-fl{display:none}}
`;

function confetti(cv) {
  const ctx = cv.getContext('2d'); let w = cv.width = cv.offsetWidth, h = cv.height = cv.offsetHeight, run = true, t0 = performance.now();
  const col = ['#21A348', '#7CD08F', '#F2B84B', '#FFFFFF', '#14702F', '#F26B5B'];
  const ps = Array.from({ length: 150 }, () => ({ x: Math.random() * w, y: -20 - Math.random() * h * 0.6, s: 5 + Math.random() * 7, vy: 2 + Math.random() * 3.2, vx: -1.2 + Math.random() * 2.4, r: Math.random() * 6, vr: -.2 + Math.random() * .4, c: col[(Math.random() * col.length) | 0] }));
  (function tick(now) {
    if (!run) return;
    ctx.clearRect(0, 0, w, h);
    const fade = Math.max(0, Math.min(1, (6000 - (now - t0)) / 1500));
    ctx.globalAlpha = fade;
    ps.forEach(p => { p.x += p.vx; p.y += p.vy; p.r += p.vr; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); });
    if (fade > 0) requestAnimationFrame(tick); else ctx.clearRect(0, 0, w, h);
  })(t0);
  return () => { run = false; };
}

function overlay(p) {
  const el = document.createElement('div');
  el.className = 'eff-ov'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'effTtl');
  const card = document.createElement('div'); card.className = 'eff-card ' + (p.hit ? 'win' : 'miss');
  const hands = document.createElement('div'); hands.className = 'eff-hands'; hands.textContent = p.hit ? '👏' : '💪';
  const h = document.createElement('h2'); h.id = 'effTtl'; h.textContent = p.title;
  const big = document.createElement('div'); big.className = 'eff-big ' + (p.hit ? 'ok' : 'lo'); big.textContent = p.pct + '%';
  const sub = document.createElement('p'); sub.textContent = p.sub;
  const ul = document.createElement('ul'); p.lines.forEach(t => { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'eff-btn'; btn.textContent = p.btn;
  [hands, h, big, sub, ul, btn].forEach(n => card.appendChild(n));
  let stop = null;
  if (p.hit && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const cv = document.createElement('canvas'); el.appendChild(cv);
    for (let i = 0; i < 14; i++) { const f = document.createElement('span'); f.className = 'eff-fl'; f.textContent = '👏'; f.style.left = (4 + Math.random() * 90) + '%'; f.style.animationDelay = (Math.random() * 2.2) + 's'; f.style.fontSize = (22 + Math.random() * 26) + 'px'; el.appendChild(f); }
    requestAnimationFrame(() => { stop = confetti(cv); });
  }
  el.appendChild(card);
  const close = () => { if (stop) stop(); el.remove(); document.removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Escape') close(); };
  btn.addEventListener('click', close);
  el.addEventListener('pointerdown', e => { if (e.target === el) close(); });
  document.addEventListener('keydown', key);
  document.body.appendChild(el); btn.focus({ preventScroll: true });
}

function label(d, today) {
  return dayNo(today) - dayNo(d.date) === 1 ? "Yesterday's efficiency" : new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }) + "'s efficiency";
}

async function start() {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const anchor = document.querySelector('.weather'); if (!anchor) return;
  const pill = document.createElement('div'); pill.className = 'eff'; pill.hidden = true;
  const lb = document.createElement('span'), pc = document.createElement('b'); pill.appendChild(lb); pill.appendChild(pc);
  anchor.parentNode.insertBefore(pill, anchor.nextSibling);

  let day = null, uid = '', shown = false;
  const paint = () => {
    const today = todayET(); day = pickDay(paint.days, today);
    pill.hidden = !day; if (!day) return;
    const p = dayPct(day); lb.textContent = label(day, today);
    pc.textContent = p + '%'; pc.className = p >= GOAL ? 'ok' : 'lo';
    pill.setAttribute('aria-label', lb.textContent + ' ' + p + ' percent. Goal ' + GOAL + ' percent.');
  };
  paint.days = [];
  // The pop-up: once per person per report day (kept on this phone). Only when the page opens or comes back to the front, never mid-screen.
  const maybeShow = demo => {
    if (!day || shown) return;
    const key = 'ws_eff_seen_' + (uid || 'x');
    try { if (!demo && localStorage.getItem(key) === day.date) return; } catch (e) {}
    shown = true;
    try { if (!demo) localStorage.setItem(key, day.date); } catch (e) {}
    overlay(pitch(day, BASIS, GOAL, dayNo(day.date)));
  };

  const demo = new URLSearchParams(location.search).get('effdemo');
  if (demo === 'win' || demo === 'miss') {
    const y = new Date(Date.now() - 864e5).toLocaleDateString('en-CA', { timeZone: TZ });
    paint.days = [demo === 'win'
      ? { date: y, jobs: 6, budget: 6.5, clocked: 5.4, billable: 10.8, v: [['Cogar, Lisa', 0.5, 0.23, 2], ['Charles, James', 0.5, 0.45, 2], ['Hoffmann, Michael', 1, 0.7, 2], ['Napper, Glenn', 0.5, 0.62, 1], ['Lydon, Maureen', 0.5, 0.4, 1], ['Schwartz, Lewis', 3.5, 3, 2]] }
      : { date: y, jobs: 5, budget: 5, clocked: 5.6, billable: 11.2, v: [['Meland, Greg', 0.75, 1.07, 2], ['Zoller, Walter', 0.5, 0.9, 2], ['Stone, Ralph', 0.5, 0.38, 1], ['Napper, Glenn', 1.25, 1.25, 2], ['Lydon, Maureen', 2, 1.99, 2]] }];
    paint(); maybeShow(true); return;
  }

  const cfg = window.FIREBASE_CONFIG;
  if (!cfg || !cfg.apiKey || String(cfg.apiKey).indexOf('PASTE') === 0) return;
  const V = 'https://www.gstatic.com/firebasejs/10.14.1/';
  const A = await import(V + 'firebase-app.js'), AU = await import(V + 'firebase-auth.js'), F = await import(V + 'firebase-firestore.js');
  const app = A.getApps && A.getApps().length ? A.getApp() : A.initializeApp(cfg);
  const auth = AU.getAuth(app), db = F.getFirestore(app);
  let unsub = null;
  AU.onAuthStateChanged(auth, u => {
    if (unsub) { unsub(); unsub = null; }
    if (!u) { uid = ''; return; }
    uid = u.uid;
    unsub = F.onSnapshot(F.doc(db, 'config', 'efficiency'), s => {
      try { const j = s.exists() ? JSON.parse(s.data().json || '[]') : []; paint.days = Array.isArray(j) ? j : []; } catch (e) { paint.days = []; }
      paint(); maybeShow(false);
    }, () => {});
  });
  setInterval(paint, 5 * 60 * 1000);      // the date rolls over at midnight: the pill moves to the newest finished day
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { paint(); shown = false; maybeShow(false); } });
}

if (typeof document !== 'undefined') { try { start().catch(() => {}); } catch (e) { /* the efficiency card is optional: never break Home */ } }
