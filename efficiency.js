/* Yesterday's efficiency on the Home page.
 *
 * Sources: the crew app (visits + dispatch budgets) and Firestore config/efficiency, written by WS-Calendar.gs from Service Autopilot's
 * Completed Report (emailed ~9 PM). See mergeDays for which one each day uses; practice "Mock" visits never count.
 * Efficiency = budgeted hours / the whole working day: first clock-in to last clock-out (real punches, Firestore config/punchDays from
 * the relay), or, for a day without a complete set of punches, 1 hour before the first job starts to 1 hour after the last one ends. (The calendar's per-job chip is a separate, per-stop pace.)
 * Home shows the percentage for the most recent day before today that has completed jobs, in green when the goal was hit
 * and red when it was not. The first time a person opens Home on a new day, a one-time pop-up goes with it: a team
 * celebration (confetti and clapping hands) when the goal was hit, or encouragement and suggestions when it was not.
 * The rest of that day Home shows the percentage only. The next morning it starts over with the new day.
 *
 * To preview without data:  home.html?effdemo=win   or   home.html?effdemo=miss
 */
export const GOAL = 80;       // percent. The goal is "hit" when the rounded percentage is at or above this. (A starting point: adjust after a few weeks.)
const TZ = 'America/New_York';
const MAX_AGE_DAYS = 6;       // an older day than this is not shown (the reports have stopped coming)

/* ---------- pure helpers (also used by the tests) ---------- */
export const todayET = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: TZ });
const dayNo = iso => Math.floor(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5);

export function pickDay(days, today) {
  const ok = (Array.isArray(days) ? days : []).filter(d => d && d.date < today && d.jobs > 0 && d.clocked > 0).sort((a, b) => a.date < b.date ? 1 : -1)[0];
  return ok && dayNo(today) - dayNo(ok.date) <= MAX_AGE_DAYS ? ok : null;
}
export function dayRate(d) {
  const den = d.shift > 0 ? d.shift : d.clocked + 2;
  return den > 0 ? d.budget / den : 0;
}
export function dayPct(d) { return Math.round(dayRate(d) * 100); }

export function stats(d) {
  const vs = (d.v || []).map(v => ({ client: v[0], budget: v[1], clocked: v[2], rate: v[2] > 0 ? v[1] / v[2] : 0 }));
  const real = vs.filter(v => v.clocked >= 5 / 60);      // ignore stops under 5 minutes (a clock glitch, not a real time)
  const best = real.slice().sort((a, b) => b.rate - a.rate)[0] || null;
  const slow = real.filter(v => v.rate < 0.9).sort((a, b) => a.rate - b.rate).slice(0, 2);
  const r1 = x => Math.round(x * 10) / 10, m = h => Math.round(h * 60);
  return {
    pct: dayPct(d), jobs: d.jobs, onPace: vs.filter(v => v.rate >= 1).length, total: vs.length,
    budget: r1(d.budget), day: r1(d.shift > 0 ? d.shift : d.clocked + 2), onSite: r1(d.clocked),
    best: best && { client: best.client, used: m(best.clocked), budget: m(best.budget) },
    slow: slow.map(v => ({ client: v.client, used: m(v.clocked), budget: m(v.budget) }))
  };
}

const TIPS = [
  'Stage the trailer and fuel the night before, so the first stop starts the minute the clock does.',
  'Work the route in order and keep the crew moving: one person mows while the other trims and blows, then swap.',
  'Do a quick walk-through first. Picking up sticks and toys before you start saves stopping mid-lawn.',
  'Keep the same crew on the same properties. They learn every gate and slope, and the time per stop drops.',
  'Keep blades sharp and the mower deck clean. A dull blade slows every pass.',
  'Plan the route so each drive is short: group stops by street and avoid doubling back.',
  'If a property regularly runs over, tell the office. The budget may just be set too low.'
];

export function pitch(d, goal = GOAL, seed = 0) {
  const s = stats(d), hit = s.pct >= goal, gap = goal - s.pct, lines = [];
  const dayLine = s.budget + ' h of budgeted work in a ' + s.day + ' h day (' + s.onSite + ' h on site; the rest is driving, breaks and setup).';
  if (hit) {
    lines.push(dayLine);
    if (s.onPace * 2 >= s.total) lines.push(s.onPace + ' of ' + s.total + ' stops came in at or under budget.');
    if (s.best && s.best.budget > 0 && s.best.used < s.best.budget) lines.push('Top stop: ' + s.best.client + ' \u2014 ' + s.best.used + ' min on a ' + s.best.budget + ' min budget.');
    return { hit, pct: s.pct, title: 'Team win!', sub: (s.pct > goal ? 'Yesterday finished ' + (s.pct - goal) + ' point' + (s.pct - goal === 1 ? '' : 's') + ' above the ' + goal + '% goal.' : 'Yesterday hit the ' + goal + '% goal right on the mark.') + ' Great work, everybody.', lines, btn: 'Keep it rolling' };
  }
  lines.push(dayLine);
  if (s.slow.length) lines.push('Slowest ' + (s.slow.length > 1 ? 'stops' : 'stop') + ': ' + s.slow.map(v => v.client + ' (' + v.used + ' min on a ' + v.budget + ' min budget)').join('; ') + '. What slowed it down? Tell the office so we can fix the budget or the plan.');
  lines.push(TIPS[seed % TIPS.length]); if (lines.length < 4) lines.push(TIPS[(seed + 3) % TIPS.length]);
  return {
    hit, pct: s.pct,
    title: gap <= 8 ? 'So close!' : 'A fresh start today',
    sub: (gap <= 8 ? 'Yesterday was just ' + gap + ' point' + (gap === 1 ? '' : 's') + ' short of the ' + goal + '% goal.' : 'Yesterday came in at ' + s.pct + '%, and the goal is ' + goal + '%.') + ' You can get it today.',
    lines, btn: "Let's do it"
  };
}

/* ---------- where each day's numbers come from ----------
 * Two sources: the crew app (visits = Start/Finish stamps, dispatch = budget hours) and SA's Completed Report (config/efficiency).
 * - Practice visits never count: the same "Mock, ..." / "Arreola, Willie" test customers the relay skips for notices.
 * - A day uses the crew app when it has at least as many finished jobs as SA's report for that day. If SA's report lists more jobs
 *   than the app recorded (the crew only used the app for some stops), SA's fuller day wins, so a partial day is never scored alone.
 * - A day only one source has uses that source. Each day carries `src` ('app' or 'sa') so the summary can say where it came from. */
export const isPractice = client => /^Mock, /.test(String(client || '')) || String(client || '') === 'Arreola, Willie';
const r2 = n => Math.round(n * 100) / 100;
const hhmmET = iso => new Date(iso).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
export function mergeDays(saDays, vis, dsp, punchDays, today) {
  const by = {};
  Object.keys(vis || {}).forEach(id => {
    const v = vis[id]; if (!v.startAt || !v.endAt || v.status === 'skipped' || v.date >= today || isPractice(v.client)) return;
    const hrs = (Date.parse(v.endAt) - Date.parse(v.startAt)) / 36e5; if (!(hrs > 0)) return;
    const men = (v.crewNames || []).length || 1, b = dsp && dsp[id] && typeof dsp[id].budgetHrs === 'number' ? dsp[id].budgetHrs : (+v.hours || 0);
    const d = by[v.date] || (by[v.date] = { date: v.date, src: 'app', jobs: 0, budget: 0, clocked: 0, first: '', last: '', v: [] });
    d.jobs++; d.budget += b; d.clocked += hrs * men;
    const s0 = hhmmET(v.startAt), e0 = hhmmET(v.endAt);
    if (!d.first || s0 < d.first) d.first = s0; if (e0 > d.last) d.last = e0;
    d.v.push([v.client, r2(b), r2(hrs * men), men]);
  });
  const h = x => { const p = x.split(':'); return +p[0] + p[1] / 60; };
  const sa = (Array.isArray(saDays) ? saDays : []).map(d => Object.assign({ src: 'sa' }, d));
  const app = Object.keys(by).map(k => { const d = by[k], span = h(d.last) - h(d.first); d.budget = r2(d.budget); d.clocked = r2(d.clocked); d.shift = r2((span > 0 ? span : d.clocked) + 2); return d; });
  const chosen = app.filter(d => { const x = sa.find(y => y.date === d.date); return !x || d.jobs >= x.jobs; });
  const usedApp = {}; chosen.forEach(d => { usedApp[d.date] = 1; });
  const days = sa.filter(d => !usedApp[d.date]).concat(chosen).sort((x, y) => x.date < y.date ? -1 : 1);
  // The working day comes from the real clock punches (relay: config/punchDays) when that day has a complete set.
  // Without them the day is job times plus 1 hour at each end.
  days.forEach(d => {
    const p = punchDays && punchDays[d.date]; if (!p || !p.first || !p.last) return;
    const span = h(p.last) - h(p.first);
    if (span >= 0.5 && span >= (d.clocked || 0) / Math.max(1, ...(d.v || []).map(x => x[3] || 1))) { d.shift = r2(span); d.shiftSrc = 'clock'; d.cin = p.first; d.cout = p.last; }
  });
  return days;
}

/* ---------- Home page UI (browser only) ---------- */
const CSS = `
.eff{display:flex;align-items:baseline;gap:8px;margin-top:8px;font-size:16px;color:var(--muted,#5F6F65);cursor:pointer;-webkit-tap-highlight-color:transparent}
.eff::after{content:'\u203A';font-size:20px;line-height:1;color:var(--muted,#5F6F65)}
.eff:focus-visible{outline:2px solid #21A348;outline-offset:3px;border-radius:6px}
.eff b{font-size:20px;font-weight:700;letter-spacing:-.01em}.eff b.ok{color:#178A3C}.eff b.lo{color:#C62828}.eff .gl{font-size:14px;color:var(--muted,#5F6F65);white-space:nowrap}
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
.eff-sum .eff-card{text-align:left}
.eff-sum h2{margin:0;font-size:20px;color:#14201A}.eff-sum .dt{margin:2px 0 0;font-size:14px;color:#5F6F65}
.eff-sum .eff-big{text-align:center;margin-top:8px}.eff-sum .gl2{text-align:center;margin:0 0 4px;font-size:15px;font-weight:600}.gl2.ok{color:#178A3C}.gl2.lo{color:#C62828}
.eff-kv{display:grid;grid-template-columns:1fr auto;gap:6px 12px;margin:12px 0 0;padding:12px;background:#F3F6F1;border-radius:12px;font-size:15px}.eff-kv span{color:#3C4A41}.eff-kv b{text-align:right;color:#14201A}
.eff-sum h3{margin:16px 0 0;font-size:14px;text-transform:uppercase;letter-spacing:.05em;color:#5F6F65}
.eff-sum ul{margin:8px 0 0}.eff-sum li{align-items:center;justify-content:space-between;margin-top:6px;padding:8px 12px}.eff-sum li::before{display:none}
.eff-sum li i{flex:none;width:9px;height:9px;border-radius:50%;background:#21A348;margin-right:2px}.eff-sum li i.slow{background:#E08A00}
.eff-sum li span{flex:1;min-width:0}.eff-sum li em{font-style:normal;font-size:13px;color:#5F6F65;white-space:nowrap}
.eff-msg{margin-top:12px;padding:12px;border-radius:12px;background:#EAF6EC;font-size:15px;line-height:1.4;color:#14201A}.eff-msg.miss{background:#FFF3E0}.eff-msg b{display:block;margin-bottom:2px}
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

const t12 = h => { const m = /^(\d{1,2}):(\d{2})/.exec(h || ''); if (!m) return ''; const n = +m[1]; return ((n + 11) % 12 + 1) + ':' + m[2] + ' ' + (n < 12 ? 'AM' : 'PM'); };
// A reference sheet for the day: the number, how it was figured, every stop, and the team message that went with it.
function summary(d, goal, titleText) {
  const s = stats(d), p = pitch(d, goal, dayNo(d.date)), hit = s.pct >= goal;
  const el = document.createElement('div');
  el.className = 'eff-ov eff-sum'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'effSTtl');
  const card = document.createElement('div'); card.className = 'eff-card ' + (hit ? 'win' : 'miss');
  const add = (tag, text, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; n.textContent = text; card.appendChild(n); return n; };
  add('h2', titleText).id = 'effSTtl';
  add('p', new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }), 'dt');
  add('div', s.pct + '%', 'eff-big ' + (hit ? 'ok' : 'lo'));
  add('p', hit ? (s.pct === goal ? 'Right on the ' + goal + '% goal' : (s.pct - goal) + ' point' + (s.pct - goal === 1 ? '' : 's') + ' above the ' + goal + '% goal') : (goal - s.pct) + ' point' + (goal - s.pct === 1 ? '' : 's') + ' below the ' + goal + '% goal', 'gl2 ' + (hit ? 'ok' : 'lo'));
  const kv = document.createElement('div'); kv.className = 'eff-kv';
  const row = (k, v) => { const a = document.createElement('span'), b = document.createElement('b'); a.textContent = k; b.textContent = v; kv.appendChild(a); kv.appendChild(b); };
  row('Budgeted work', s.budget + ' h'); row('Working day', s.day + ' h'); row('On site', s.onSite + ' h');
  if (d.shiftSrc === 'clock') row('Clock-in / clock-out', t12(d.cin) + ' / ' + t12(d.cout));
  if (d.first && d.last) row('First start / last finish', t12(d.first) + ' / ' + t12(d.last));
  if (d.src) row('Numbers from', d.src === 'app' ? 'Crew app (Start / Finish)' : 'Service Autopilot report');
  row('Jobs completed', String(s.jobs)); row('Stops at or under budget', s.onPace + ' of ' + s.total);
  card.appendChild(kv);
  add('p', d.shiftSrc === 'clock' ? 'Efficiency = budgeted hours \u00F7 working day. The day runs from the first clock-in to the last clock-out, so driving and breaks count.' : 'Efficiency = budgeted hours \u00F7 working day. No complete clock punches were found for this day, so the day runs from 1 hour before the first job starts to 1 hour after the last job finishes.', 'dt');
  const stops = (d.v || []).map(v => ({ c: v[0], b: Math.round(v[1] * 60), u: Math.round(v[2] * 60), r: v[2] > 0 ? v[1] / v[2] : 0 })).filter(v => v.u > 0).sort((a, b) => a.r - b.r);
  if (stops.length) {
    add('h3', 'Stops, slowest first');
    const ul = document.createElement('ul');
    stops.forEach(v => { const li = document.createElement('li'), dot = document.createElement('i'), nm = document.createElement('span'), tm = document.createElement('em'); if (v.r < 0.9) dot.className = 'slow'; nm.textContent = v.c; tm.textContent = v.u + ' min \u00B7 budget ' + v.b; li.appendChild(dot); li.appendChild(nm); li.appendChild(tm); ul.appendChild(li); });
    card.appendChild(ul);
  }
  const msg = document.createElement('div'); msg.className = 'eff-msg' + (hit ? '' : ' miss');
  const mh = document.createElement('b'); mh.textContent = p.title; const mt = document.createElement('div'); mt.textContent = p.sub + (p.lines.length > 1 ? ' ' + p.lines.slice(1).join(' ') : '');
  msg.appendChild(mh); msg.appendChild(mt); card.appendChild(msg);
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'eff-btn'; btn.textContent = 'Close'; card.appendChild(btn);
  el.appendChild(card);
  const close = () => { el.remove(); document.removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Escape') close(); };
  btn.addEventListener('click', close); el.addEventListener('pointerdown', e => { if (e.target === el) close(); }); document.addEventListener('keydown', key);
  document.body.appendChild(el); btn.focus({ preventScroll: true });
}

function label(d, today) {
  return dayNo(today) - dayNo(d.date) === 1 ? "Yesterday's efficiency" : new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }) + "'s efficiency";
}

async function start() {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const anchor = document.querySelector('.weather'); if (!anchor) return;
  const pill = document.createElement('div'); pill.className = 'eff'; pill.hidden = true;
  const lb = document.createElement('span'), pc = document.createElement('b'), gl = document.createElement('span'); gl.className = 'gl'; pill.appendChild(lb); pill.appendChild(pc); pill.appendChild(gl);
  pill.setAttribute('role', 'button'); pill.tabIndex = 0; pill.title = 'Tap for the full summary';
  anchor.parentNode.insertBefore(pill, anchor.nextSibling);

  let day = null, uid = '', shown = false;
  const paint = () => {
    const today = todayET(); day = pickDay(paint.days, today);
    pill.hidden = !day; if (!day) return;
    const p = dayPct(day); lb.textContent = label(day, today);
    pc.textContent = p + '%'; pc.className = p >= GOAL ? 'ok' : 'lo'; gl.textContent = '\u00B7 Goal ' + GOAL + '%';
    pill.setAttribute('aria-label', lb.textContent + ' ' + p + ' percent. Goal ' + GOAL + ' percent.');
  };
  paint.days = [];
  const openSum = () => { if (day) summary(day, GOAL, lb.textContent); };
  pill.addEventListener('click', openSum);
  pill.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSum(); } });
  // The pop-up: once per day on this phone. Only when the page opens or comes back to the front, never mid-screen.
  const maybeShow = demo => {
    if (!day || shown) return;
    const key = 'ws_eff_seen_' + (uid || 'x'), tk = todayET();
    try { if (!demo && (localStorage.getItem(key) === tk || localStorage.getItem('ws_eff_seen_x') === tk)) return; } catch (e) {}
    shown = true;
    try { if (!demo) { localStorage.setItem(key, tk); localStorage.setItem('ws_eff_seen_x', tk); } } catch (e) {}
    overlay(pitch(day, GOAL, dayNo(day.date)));
  };

  const demo = new URLSearchParams(location.search).get('effdemo');
  if (demo === 'win' || demo === 'miss') {
    const y = new Date(Date.now() - 864e5).toLocaleDateString('en-CA', { timeZone: TZ });
    paint.days = [demo === 'win'
      ? { date: y, jobs: 6, budget: 6.5, clocked: 5.4, first: '07:00', last: '13:30', shift: 8.5, v: [['Cogar, Lisa', 0.5, 0.23, 2], ['Charles, James', 0.5, 0.45, 2], ['Hoffmann, Michael', 1, 0.7, 2], ['Napper, Glenn', 0.5, 0.62, 1], ['Lydon, Maureen', 0.5, 0.4, 1], ['Schwartz, Lewis', 3.5, 3, 2]] }
      : { date: y, jobs: 5, budget: 5, clocked: 5.6, first: '07:00', last: '13:00', shift: 8, v: [['Meland, Greg', 0.75, 1.07, 2], ['Zoller, Walter', 0.5, 0.9, 2], ['Stone, Ralph', 0.5, 0.38, 1], ['Napper, Glenn', 1.25, 1.25, 2], ['Lydon, Maureen', 2, 1.99, 2]] }];
    paint(); maybeShow(true); return;
  }

  const cfg = window.FIREBASE_CONFIG;
  if (!cfg || !cfg.apiKey || String(cfg.apiKey).indexOf('PASTE') === 0) return;
  const V = 'https://www.gstatic.com/firebasejs/10.14.1/';
  const A = await import(V + 'firebase-app.js'), AU = await import(V + 'firebase-auth.js'), F = await import(V + 'firebase-firestore.js');
  const app = A.getApps && A.getApps().length ? A.getApp() : A.initializeApp(cfg);
  const auth = AU.getAuth(app), db = F.getFirestore(app);
  let unsubs = [], saDays = [], vis = {}, dsp = {}, punchDays = {}, got = { c: 0, v: 0, d: 0, p: 0 };
  // The app's own start/stop stamps and budget hours are the record. Days that have them replace SA's numbers; older days keep SA's.
  const merge = () => {
    if (!(got.c && got.v && got.d && got.p)) return;      // wait for all three sources so the day cannot change under the pop-up
    paint.days = mergeDays(saDays, vis, dsp, punchDays, todayET());
    paint(); maybeShow(false);
  };
  AU.onAuthStateChanged(auth, u => {
    unsubs.forEach(f => f()); unsubs = []; got = { c: 0, v: 0, d: 0, p: 0 };
    if (!u) { uid = ''; return; }
    uid = u.uid;
    const from = new Date(Date.now() - 20 * 864e5).toLocaleDateString('en-CA', { timeZone: TZ });
    unsubs.push(F.onSnapshot(F.doc(db, 'config', 'efficiency'), s => {
      try { const j = s.exists() ? JSON.parse(s.data().json || '[]') : []; saDays = Array.isArray(j) ? j : []; } catch (e) { saDays = []; }
      got.c = 1; merge();
    }, () => {}));
    unsubs.push(F.onSnapshot(F.doc(db, 'config', 'punchDays'), s => {
      try { const j = s.exists() ? JSON.parse(s.data().json || '{}') : {}; punchDays = j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch (e) { punchDays = {}; }
      got.p = 1; merge();
    }, () => { punchDays = {}; got.p = 1; merge(); }));
    unsubs.push(F.onSnapshot(F.query(F.collection(db, 'visits'), F.where('date', '>=', from)), s => { vis = {}; s.docs.forEach(d => { vis[d.id] = d.data(); }); got.v = 1; merge(); }, () => {}));
    unsubs.push(F.onSnapshot(F.query(F.collection(db, 'dispatch'), F.where('date', '>=', from)), s => { dsp = {}; s.docs.forEach(d => { dsp[d.id] = d.data(); }); got.d = 1; merge(); }, () => {}));
  });
  setInterval(paint, 5 * 60 * 1000);      // the date rolls over at midnight: the pill moves to the newest finished day
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { paint(); shown = false; maybeShow(false); } });
}

if (typeof document !== 'undefined') { try { start().catch(() => {}); } catch (e) { /* the efficiency card is optional: never break Home */ } }
