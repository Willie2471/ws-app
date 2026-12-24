// Customer notices the crew or the office can send from a visit (shared by Crew and Dispatch).
// The page writes visits/{id}.cn.{kind} = {status:"ready"} and cnPending = true. The relay (WS-CustomerNotices.gs) sends the
// email within about 5 minutes and marks it sent. Test mode sends only to the test email. Email only for now.
export const NOTICES = [
  { k: "rain", label: "Rain delay / wet turf", skip: true },
  { k: "pet", label: "Pet waste", skip: true },
  { k: "cold", label: "Cold weather", skip: true },
  { k: "notneeded", label: "Mowing not needed", skip: true },
  { k: "resched", label: "Need to reschedule", skip: true },
  { k: "late", label: "Running late", skip: false },
  { k: "wx", label: "Weather watch (may reschedule)", skip: false },
  { k: "today", label: "Added to today's lineup", skip: false }
];
export const noticeOf = k => NOTICES.find(n => n.k === k);
// Fields to merge into the visit record to request a notice. prev = the visit's current record (or {}).
export function noticePatch(prev, kind, by) {
  const cn = { ...((prev && prev.cn) || {}) };
  cn[kind] = { status: "ready", requestedAt: new Date().toISOString(), requestedBy: by || "" };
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
