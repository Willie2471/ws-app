# WS Staff App: setup

Hosted at https://app.wslawncareservicesllc.com · Firebase project `ws-staff-hub` (the same one Staff Hub uses)

Built from your repos as of Nov 30: `firebase-config.js`, `firestore.rules` and `sw.js` are Staff Hub's own files, so your
existing accounts, admin role and push relay carry straight over. `home.html` is your Smartphone-style start page converted for this app.

## 1. Firebase (two minutes, nothing new to create)
1. **Authentication → Settings → Authorized domains → Add** `app.wslawncareservicesllc.com`. Logins fail until you do.
2. Rules: nothing to do. `firestore.rules` here is identical to the rules Staff Hub already uses.
   Don't paste anything over them.
3. People and roles already exist (Willie is `admin` in `users/{uid}`). Nobody can promote themselves.

## 2. GitHub Pages + DNS
- New repo (e.g. `ws-app`). Upload everything in this folder to the repo root. Settings → Pages → `main` / root,
  custom domain `app.wslawncareservicesllc.com` (CNAME file included), tick Enforce HTTPS.
- DNS: CNAME record `app` → `willie2471.github.io`.
- Unlike your other repos, this one needs all the files, not just `index.html`.

## 3. Fill in two things
- `config.js` → `USERNAME_EMAILS`: each person's real sign-in email, so they can type just `willie` / `william` / `sandra`.
  (Typing the full email always works.)
- `config.js` → `TOOLS`: I assumed each tool lives at `https://willie2471.github.io/<repo-name>/`. Correct any that don't.
  Brainstorm Room has no address yet (`PASTE_URL`); the repo only holds an empty file.
- `icons/`: green "WS" placeholders. Replace with your SuiteDash favicon using the same names
  (`favicon.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`).

## 4. Install and push
Android Chrome → open the address → ⋮ → **Install app**. Then Profile → **Push notifications** on.
Tokens are saved to `users/{uid}.tokens`, exactly where Staff Hub saves them, so the relay finds them with no change.
Alerts from the old Staff Hub install stop working once people move over (their tokens belong to the old address).
Have each person turn push on in the new app.

## 5. Moving the tools in (one at a time)
Until a tool is moved, it opens from its current address inside the app. Caveat: Chrome can block the Firebase sign-in
inside a frame from another site, so a tool still at its old address may ask for a second login. Tools that only call Apps Script are unaffected.

To move a tool: copy it to `tools/<id>.html`, set `native: "tools/<id>.html"` in `config.js`, then:
- Remove its SuiteDash links (`{{Avatar}}` back links to `.../view/178951`, `.../view/178124`); the bottom nav replaces them.
- Remove any `?name=` / first-name role checks; read `users/{uid}.role` from Firebase instead.
- Remove any service-worker registration of its own (the app's root `sw.js` handles install and push).
- Google Apps Script backends (maintenance, estimators, time tracker) keep working unchanged.

**Done: Staff Hub** (`tools/staff-hub.html`). It shares the app login and push, and alert taps like `./?channel=field` open the right channel.
Once it works for everyone, the old `willie2471.github.io/ws-staff-hub/` copy can be retired.

**Done: Quick Add** (`tools/quick-add.html`). Same Firebase login; its offline mode now comes from the app's `sw.js`, which saves pages
after each visit and uses the saved copy when there's no signal (open each tool once while online).

**Done: WS Maintenance** (`tools/maintenance.html`, unchanged copy of the dashboard; same Apps Script backend). The old `quick.html` in that repo is a
retired duplicate of Quick Add and was not moved.

**Done: WS Field Survey** (`tools/survey.html` + `tools/watermark.png`). Its saved-on-this-phone jobs and shared key start empty at the new address:
save open jobs to Drive in the old app first, then use "Open from Drive" here; re-enter the shared key in ⚙ Settings only if your script uses one.
Its estimator address now defaults to the in-app Landscape Estimator.

**Done: Landscape Estimator** (`tools/estimator.html`; SuiteDash avatar/back link removed). It keeps only settings on the phone (Apps Script URL, shared key, PM emails),
so nothing needs saving first; re-enter the shared key in its settings only if your script uses one. Its Change Order and Pamphlet links still open their own pages.

**Done: Mowing Estimator** (`tools/mowing.html`, unchanged copy). It styles itself from the Tailwind CDN, so it needs signal on first load (as before).

**Done: Brainstorm Room** (`tools/brainstorm.html`, admin only; includes the Time Tracker tab; SuiteDash avatar link removed). Its board and any running timer
are saved per address, so they start empty here: stop a running timer in the old copy first. Its "Activity Dashboard" tab now opens in-house (`tools/activity-dashboard.html`, same time data as the Time Tracker, same Apps Script sheet), so nothing links back to SuiteDash. The Apps Script sync key is no longer in the code: Willie saves it on his phone in Profile → Brainstorm sync key (admin only), and Home and Brainstorm read it from there. Without it, Brainstorm stays local and the Home timer badge stays off.

All six tools plus Brainstorm Room are moved in. Knowledge Base stays a framed link to the Trails help site. Remaining clean-up: retiring the old SuiteDash pages and old github.io copies.

## Today's Lineup (daily dispatch report)
The Home dock's calendar button (where Google Maps was) opens **Today's Lineup**, also in the side menu. It shows the jobs from the
Service Autopilot "Daily Dispatch Report" email, grouped by appointment window, each with client name, service address (tap to navigate), service,
job type and budgeted hours. **Roles:** set a person's `role` in Firebase console (Firestore > users > their document) to `office` (Sandra) or `lead` (William);
admins, office and lead see job prices and totals and can post **changes**; plain `staff` do not. Changes (added, schedule change, cancelled, note; added and schedule changes need the promised arrival time) that appear
at the top for everyone and can alert the crew through the Field chat.
How it works: `WS-Lineup.gs` (a second file in the push-relay Apps Script project) checks Gmail every 10 minutes for the newest report under
the label NEED TO SEE/Daily Dispatch Report, reads the Excel attachment, and writes it to Firestore `config/lineup`; the app reads it live.
Setup steps are at the top of that file. Prices are stored in a separate document (`config/lineupMoney`) that the rules only let office roles read.
After changing roles, publish the updated `firestore.rules` (Firebase console > Firestore > Rules). If today's report hasn't arrived, the page says it is showing an earlier day.

## Navigation
Home is the root screen (full page, no menu). Every other screen is a bare page with only a collapsible side menu:
- Desktop: a left menu that collapses to an icon rail (« / »; remembered per browser).
- Phone: tap the green tab on the left edge to slide the menu in; tap outside or « to close.
- The avatar opens Profile on Home, and goes back to Home on every other screen (as in the old SuiteDash). The menu's
  name row also goes Home, and Profile is the last menu item. Switching tools from the menu keeps Home one step back.
- To add a tool: add it to `TOOLS` in `config.js` and an icon in `ICONS` in `app.js`.

## 6. Home page notes
`home.html` receives `?name=` and `?role=` from the app, so tiles and the greeting follow the real Firebase role.
Its Staff Hub unread badges and Text quick-chat use the same Firebase sign-in as the app (same address now).
Maintenance-overdue and time-tracking badges still call their existing Apps Script URLs.

## Safety tip of the day + manager announcements (Home)
- **Safety tip**: one tip a day (same for everyone, rotates through the list in `home.html`), shown under the buttons. It has a quiet amber dot (no pulsing) until acknowledged.
- **Announcements**: any Brainstorm note carrying the "announcements" label. The push relay copies them into Firestore `config/announcements` every minute. A single "Announcements" button next to the clock pulses red while something is unread. This is the only pulsing item on Home.
- Both have "I have read and acknowledged". It is saved per person in `acks/{uid}_{key}`; acknowledged announcements disappear for that person. Admin sees "Read by ..." in the announcements list.
- To retire an announcement for everyone, delete the note or change its label. Editing the text re-posts it to everyone.
- Needs: publish the updated `firestore.rules` and paste the updated `WS-Push-Relay.gs` into the relay script (no new setup step).

## Mandatory training
- **Assign:** admin menu > Training. Pick the guide, paste its Knowledge Base link, tick the staff, and choose whether they must finish before using the app.
- **Staff see:** a red "Training required" banner on Home (above the safety tip). "Must finish first" assignments replace the whole app with the training until it is done.
- **Completion:** passing the quiz in the Knowledge Base (the quiz script in Trails posts a message to the app) checks it off. Trainings with no quiz show an "I finished" button instead.
- **Setup:** publish `firestore.rules` (collections `training`, `trainingDone`) and paste the updated quiz script into Trails custom code.
- **New guides:** make the guide in Trails as usual. Open it once in the Knowledge Base inside this app (as admin) and it appears in the Training page's guide list with its link filled in. Editing the video or steps in Trails updates what staff see right away, because the app opens the live guide. Guides with a quiz need a block in the Trails quiz script.

## Time Clock (our own, v1.61.0)
Tap the big time on Home (pop-up) or the clock bar in Crew; it is not in the side menu. Page: `tools/pinclock.html` (tool id `pinclock`; the old `#tool/time-clock` link still opens it). It replaced the Service Autopilot wall clock, so punches no longer reach SA timesheets.
First use: create a 4-digit PIN (stored only as a salted PBKDF2 hash in `pins/{uid}`, readable by that person alone; 5 wrong tries lock the keypad for 5 minutes on that phone; the admin can **Reset PIN**). Clock in / out asks for the PIN and saves a punch in `punches` with the tap time (works offline).
**Safety tip:** tapping **Clock in** first asks for today's safety tip ("Whoa there..."). The keypad appears only after **I have read and acknowledged**. Clocking out never asks. Reading the tip early (shield on Home, menu > Safety Tip) skips the stop that day. No tip on Sundays, Thanksgiving, Christmas.
**Gate:** at clock-in the app checks today's Dispatch. Assigned = normal punch. Not assigned = recorded but flagged "Needs approval" for admin/office to **Approve** or **Void**. No dispatch set for the day = unflagged; offline = flagged.
**Payroll:** `WS-PayrollClock.gs` pays clocked hours (nearest quarter hour) from these punches; no punch or a punch left open falls back to the usual 8 hours.
**Reminders:** Profile > Time clock (admin): on/off, two times, who. `WS-TimeClock.gs` (relay; run `setupTimeClock` once) sends them only on days with dispatched jobs, skips people who already punched in, and the clock-out reminder goes only to people on the clock. Tapping one opens Time Clock. Settings live in Firestore `config/timeclock`; an old `url` field there is no longer used.
**Set up:** publish `firestore.rules` (`pins`, `punches`, `acks`).

## Home efficiency (pill and daily pop-up)
`efficiency.js` on Home. Day efficiency = budgeted hours / working day. The working day is the first clock-in to the last clock-out of that day's crew (real Time Clock punches). A day without a complete set of punches (someone never clocked out, or none) uses 1 h before the first job starts to 1 h after the last one finishes. Goal 80%.
**Sources (mapped in `mergeDays`):** the crew app (`visits` Start/Finish, `dispatch.budgetHrs`) and SA's Completed Report (`config/efficiency`, written by `WS-Calendar.gs`). A day uses the crew app when it has at least as many finished jobs as SA's report; if SA lists more, SA's fuller day is used so a partly recorded day is never scored alone. Test customers ("Mock, ..." and "Arreola, Willie") never count. The summary sheet says which source a day came from.
**Clock punches:** staff cannot read each other's punches, so `WS-Calendar.gs` (relay) summarizes them every 15 minutes into `config/punchDays` (crew = whoever Dispatch assigned that day; voided and unapproved-flagged punches ignored). Home reads that doc.
Preview: `home.html?effdemo=win` or `?effdemo=miss`. Only Home reads this data.

## Payroll from dispatch + Crew Clock (v1.26.0; relay file `WS-PayrollClock.gs`)
Add `WS-PayrollClock.gs` to the **WS Push Relay** Apps Script project (no setup to run) and apply the two-line change to `payAdd_` in `WS-Payroll.gs` (both are in this repo). For each new Completed Report, the Payroll tab now uses the app when it has data for that day: **crew** = the Dispatch board's crew (plus anyone with an approved or unflagged punch), instead of SA's default "Assigned Resources"; **hours** = clocked in/out time rounded to the nearest quarter hour, or the usual 8 if there are no punches or one is left open (Source says "clock incomplete"). Voided punches and flagged punches that were never approved are ignored. A day with no dispatch in the app behaves exactly as before. Source column values: `Report <date>`, `Dispatch`, `Dispatch + Clock`, `Report <date> + Clock`, `... (clock incomplete)`. Names come from Staff Hub profile names, so they must match how people appear on payroll.
**Day Close** now has a **Crew Clock** block per day: each person's punches and hours, "still clocked in", and punches waiting for approval.

## Access, lock and visit rules (v1.27.0)

- **Everyone sees Crew and Crew Clock.** Dispatch and Day Close are for the Office role (and admin) only. Set a person's role to `office` in Profile > people or in the Firebase console (users > role).
- **Lock a lost phone.** Admin: Profile > people > Lock. Sets `users/{uid}.disabled = true`. The person is signed out on the spot and every Firestore rule refuses them (`isLocked()`). Unlock turns it back on. Push alerts may still reach a locked phone until the relay skips disabled users.
- **Who can edit a visit.** On a job that Dispatch has crew for, only that crew (and admin / office / lead) can start, finish, skip, undo or clear it. A job with no dispatch, or nobody assigned, stays open to everyone signed in.

## New accounts need approval (v1.28.0)

Email sign-up is switched off in Firebase (Authentication > Settings > User actions). As a second layer, a first sign-in now creates the profile with role `pending`, signs the person out with "waiting for Willie to approve", and the rules refuse everything until an admin changes the role in Profile > people (Waiting → Field crew / Office / …). Existing people are unaffected. To add a new hire: Authentication > Users > Add user, they sign in once, then approve them.

## Visit report: text and email after the crew finishes (Crew page + relay file WS-CompletedNotify.gs)

Crew page: while a job is running, the crew fills in the **Visit report for the customer** (grass type, cut height, mowing direction, weed control, hedges, perimeter, pet waste, customer notes, up to 8 before and after photos). Photos are shrunk on the phone and uploaded through the existing Cloudflare photo worker (the same one the old field form used). After **Finish**, **Send report to customer** sets `visits/{id}.rep.status = "ready"`. The report is stored in the visit record as `rep`; the "Note for the office" box is separate and never goes to the customer.

Relay (every 5 minutes, `reportTick`): finds visits with `rep.status == "ready"`, looks up the customer's email/phone in the WS Master Job List, sends the visit-report EMAIL itself (MailApp, old crew-form layout, photos attached) and POSTs one small JSON to an EveryChat "Webhook Received" automation, which sends the TEXT (`{trigger.payload.firstName}`, `.address`, `.date`, `.photoLine` merge tags). Then it sets `rep.status` to `sent` (or `tested` / `nocontact`).
- Off by default. Script properties: `EVERYCHAT_WEBHOOK` (secret, never in the repo), `NOTIFY_MODE` = `off` / `test` (everything goes to `NOTIFY_TEST_PHONE` / `NOTIFY_TEST_EMAIL`, even for unmatched customers) / `live`.
- Each visit sends once (Firestore `notifyLog/v-{visitId}`). Unmatched customers are marked `nocontact` on the visit, never guessed.
- EveryChat automation must have a Send Text step only (no Send Email step) and "Prevent duplicate enrollments" OFF.
- If the email goes out but the text fails, the retry sends only the text.
- `testCompletedNotify` sends one sample report to the test phone/email only.
