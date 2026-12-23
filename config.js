// ===== WS Staff App settings =====
// Firebase keys live in firebase-config.js (the same file Staff Hub already uses, unchanged).

// The home screen (your phone-style start page, converted for this app).
export const HOME_PAGE = "home.html";

// Optional: let people type a short username instead of their email on the login screen.
// Fill in each person's real sign-in email (the one in Firebase Authentication > Users).
export const USERNAME_EMAILS = {
  willie:  "will@wslawncareservicesllc.com",
  william: "william@wslawncareservicesllc.com",
  sandra:  "sandra@wslawncareservicesllc.com"
};

// The tools. `url` is where each one lives today. When you move a tool into this repo,
// copy it to tools/<id>.html and set native: "tools/<id>.html" (it then shares this app's login).
// Home-screen tiles link to "/#tool/<id>", so keep these ids.
// ASSUMED: the github.io addresses below follow the repo names; correct any that differ.
export const TOOLS = [
  { id: "time-clock",  name: "Time Clock",          icon: "⏰", url: "", native: "tools/time-clock.html", adminOnly: false },
  { id: "estimator",   name: "Landscape Estimator", icon: "🌿", url: "https://willie2471.github.io/estimator/", native: "tools/estimator.html", adminOnly: false },
  { id: "mowing",      name: "Mowing Estimator",    icon: "🚜", url: "https://willie2471.github.io/Staff-Frontend-Mowing-Estimator/", native: "tools/mowing.html", adminOnly: false },
  { id: "staff-hub",   name: "Staff Hub",           icon: "💬", url: "https://willie2471.github.io/ws-staff-hub/", native: "tools/staff-hub.html", adminOnly: false },
  { id: "maintenance", name: "Maintenance",         icon: "🔧", url: "https://willie2471.github.io/Maintenance-Dashboard/", native: "tools/maintenance.html", adminOnly: false },
  { id: "quick-add",   name: "Quick Add",           icon: "⚡", url: "https://willie2471.github.io/Quick-Add/", native: "tools/quick-add.html", adminOnly: false, navHide: true },
  { id: "survey",      name: "Field Survey",        icon: "📋", url: "https://willie2471.github.io/Survey/", native: "tools/survey.html", adminOnly: false },
  { id: "calendar",    name: "Work Calendar",     icon: "🗓️", url: "", native: "tools/calendar.html", adminOnly: false },
  { id: "crew",        name: "Crew",                icon: "🚚", url: "", native: "tools/crew.html", adminOnly: false, alwaysOn: true },
  { id: "pinclock",    name: "Crew Clock",          icon: "⏱️", url: "", native: "tools/pinclock.html", adminOnly: false, alwaysOn: true, navHide: true },
  { id: "dispatch",    name: "Dispatch",            icon: "🧭", url: "", native: "tools/dispatch.html", adminOnly: false, officeOnly: true },
  { id: "leads",       name: "Leads",               icon: "📥", url: "", native: "tools/leads.html", adminOnly: false, officeOnly: true },
  { id: "dayclose",    name: "Day Close",           icon: "✅", url: "", native: "tools/dayclose.html", adminOnly: false, officeOnly: true, navHide: true },
  { id: "customer",    name: "Customer History",    icon: "👤", url: "", native: "tools/customer.html", adminOnly: false, officeOnly: true, navHide: true },
  { id: "checkin",     name: "Monthly Check-in",    icon: "🤝", url: "", native: "tools/checkin.html", adminOnly: false },
  { id: "pulse",       name: "WS Pulse",            icon: "📈", url: "", native: "tools/pulse.html", adminOnly: true },
  { id: "health",      name: "App Health",          icon: "🩺", url: "", native: "tools/health.html", adminOnly: true },
  // Not part of the six, but linked from the start page today:
  { id: "help",        name: "Knowledge Base",      icon: "❓", url: "https://help.wslawncareservicesllc.com/", native: null, adminOnly: false },
  { id: "training",    name: "Training",            icon: "🎓", url: "", native: "tools/training.html", adminOnly: true },
  { id: "brainstorm",  name: "Brainstorm Room",     icon: "💡", url: "PASTE_URL", native: "tools/brainstorm.html", adminOnly: true }
];
