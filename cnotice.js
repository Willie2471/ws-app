// Customer notices the crew or the office can send from a visit (shared by Crew and Dispatch).
// The page writes visits/{id}.cn.{kind} = {status:"ready"} and cnPending = true. The relay (WS-CustomerNotices.gs) sends the
// email within about 5 minutes and marks it sent. Test mode sends only to the test email. Email only for now.
// photo: "req" = the sender must add a photo, "opt" = optional, absent = none. date: needs a date.
export const NOTICES = [
  { k: "rain", label: "Rain delay / wet turf", skip: true },
  { k: "pet", label: "Pet waste", skip: true, photo: "req" },
  { k: "cold", label: "Cold weather", skip: true },
  { k: "notneeded", label: "Mowing not needed", skip: true },
  { k: "resched", label: "Need to reschedule", skip: true },
  { k: "notHome", label: "Customer not home / gate locked", skip: true, photo: "opt" },
  { k: "ready", label: "Items in the yard", skip: true, photo: "opt" },
  { k: "dogs", label: "Dog or animal in the yard", skip: true },
  { k: "storm", label: "Storm / severe weather closure", skip: true },
  { k: "late", label: "Running late", skip: false },
  { k: "wx", label: "Weather watch (may reschedule)", skip: false },
  { k: "today", label: "Added to today's lineup", skip: false },
  { k: "tall", label: "Grass taller than normal", skip: false, photo: "opt" },
  { k: "resDate", label: "New service date confirmed", skip: false, date: true }
];
// One list for Skip: the reason that is recorded, and the customer email it sends by default (n = notice kind, null = no email).
export const SKIP_REASONS = [
  { label: "Rain delay / wet turf", n: "rain" }, { label: "Pet waste", n: "pet" }, { label: "Cold weather", n: "cold" },
  { label: "Mowing not needed", n: "notneeded" }, { label: "Customer not home / gate locked", n: "notHome" },
  { label: "Items in the yard", n: "ready" }, { label: "Dog or animal in the yard", n: "dogs" },
  { label: "Ran out of time", n: "resched" }, { label: "Equipment problem", n: "resched" },
  { label: "Storm / severe weather", n: "storm" }, { label: "Need to reschedule (other reason)", n: "resched" },
  { label: "Customer asked to skip", n: null }, { label: "Other", n: null }
];
export const noticeOf = k => NOTICES.find(n => n.k === k);
// Fields to merge into the visit record to request a notice. prev = the visit's current record (or {}).
// extra = {photo: url, date: "YYYY-MM-DD"} (both optional).
const PHOTO_AT = {};   // photo address -> the moment it was taken (set at upload), so history can show "viewed 20 min after the photo"
export function noticePatch(prev, kind, by, extra) {
  const cn = { ...((prev && prev.cn) || {}) }, x = extra || {};
  cn[kind] = { status: "ready", requestedAt: new Date().toISOString(), requestedBy: by || "", ...(x.photo ? { photo: x.photo, photoAt: PHOTO_AT[x.photo] || new Date().toISOString() } : {}), ...(x.date ? { date: x.date } : {}) };
  return { cn, cnPending: true };
}
export const noticeSent = (v, kind) => { const c = v && v.cn && v.cn[kind]; return !!c && ["ready", "sent", "tested"].includes(c.status); };
// Short status lines for a visit: "Rain delay / wet turf: email sent 10:42 AM"
export function noticeLines(v, fmtTime) {
  const cn = (v && v.cn) || {};
  return Object.keys(cn).map(k => {
    const n = noticeOf(k), c = cn[k]; if (!n || !c) return "";
    const st = c.status === "ready" ? "sending…" : c.status === "nocontact" ? "no email on file" : (c.status === "tested" ? "test email sent" : "email sent") + (c.sentAt && fmtTime ? " " + fmtTime(c.sentAt) : "");
    return n.label + ": " + st;
  }).filter(Boolean);
}

// Photo for a notice (taken by the crew or office). Shrinks to 1200 px, stamps date/time and the logo, uploads through the same worker as visit photos.
const PHOTO_WORKER = "https://wsphotoupload.will-671.workers.dev/";
export function uploadNoticePhoto(file, client) {
  return new Promise((res, rej) => {
    const rd = new FileReader();
    rd.onerror = rej;
    rd.onload = ev => {
      const img = new Image(); img.onerror = rej;
      img.onload = () => {
        const M = 1200; let w = img.width, h = img.height;
        if (w > M || h > M) { if (w > h) { h = Math.round(h * M / w); w = M; } else { w = Math.round(w * M / h); h = M; } }
        const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); g.drawImage(img, 0, 0, w, h);
        const d = new Date(), t = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }) + "  " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
        const fs = Math.max(14, Math.round(w / 46)); g.font = "bold " + fs + "px Arial, sans-serif"; g.textBaseline = "middle";
        const label = t + "  \u00B7  WS Lawn Care Services", pad = Math.round(fs * .5), bw = Math.min(w, g.measureText(label).width + pad * 2);
        g.fillStyle = "rgba(0,0,0,.55)"; g.fillRect(0, h - fs - pad * 2, bw, fs + pad * 2); g.fillStyle = "#fff"; g.fillText(label, pad, h - (fs + pad * 2) / 2);
        const send = async () => {
          try {
            const data = c.toDataURL("image/jpeg", .78).replace(/^data:image\/jpeg;base64,/, "");
            const name = (client || "Customer") + " - " + d.toLocaleString("en-US", { timeZone: "America/New_York", month: "2-digit", day: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit" }).replace(/\//g, "-").replace(",", " -") + " - Notice photo.jpg";
            const r = await fetch(PHOTO_WORKER, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ photo: data, filename: name }) });
            const out = await r.json(); if (!out.url) throw new Error("no url"); PHOTO_AT[out.url] = d.toISOString(); res(out.url);
          } catch (e) { rej(e); }
        };
        const wm = new Image(); wm.onload = () => { const sz = Math.round(Math.min(w, h) * .16), mg = Math.round(Math.min(w, h) * .025); g.drawImage(wm, w - sz - mg, h - sz - mg, sz, sz); send(); };
        wm.onerror = send; wm.src = new URL("tools/watermark.png", import.meta.url).href;
      };
      img.src = ev.target.result;
    };
    rd.readAsDataURL(file);
  });
}
