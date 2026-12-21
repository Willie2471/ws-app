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

## Time Clock
Menu > **Time Clock** opens it as a full page (`tools/time-clock.html`); tapping the big time on Home opens the same page in a pop-up. The Service Autopilot wall clock is framed inside it (drawn 800px wide, cropped to the logo and keypad so SA's black bar is hidden, scaled to fit, no scrolling). Staff punch with their employee PIN.
**Set up (admin):** Profile > Time clock: paste the wall clock link, set the two reminder times, tick who gets reminded, save.
The link is stored in Firestore `config/timeclock`, not in this repo.
**Reminders:** `WS-TimeClock.gs` (a fourth file in the push-relay project; run `setupTimeClock` once) checks every 5 minutes and, only on days with dispatched jobs (the Daily Dispatch report and completed jobs; Pending Dispatch alone does not count), sends a push at each time. Tapping it opens the app's Time Clock page. The app cannot see SA punches, so it reminds even if they already punched.
**To drop reminders later:** switch off Punch reminders in Profile > Time clock.

## Work Calendar
Menu > **Work Calendar**: month, week and day views of every job. Jobs come from Service Autopilot's emailed reports (Daily Dispatch and Pending Dispatch). Overdue, moved and not-dispatched jobs are flagged.
**Roles:** `admin`, `office` and `lead` see prices and can **Add a job** (and edit or cancel jobs added in the app, which are marked "Added in app"). Plain `staff` can view only.
**How it works:** the "WS Dispatch Calendar Sync" Apps Script reads both Gmail labels every 15 minutes into the "WS Master Job List" Google Sheet (tabs Jobs and Changes). `WS-Calendar.gs` (a third file in the push-relay project) publishes that sheet to Firestore `config/calendar` (jobs) and `config/calendarMoney` (prices, office roles only). Jobs added in the app live in the `calendarJobs` collection.
After merging, publish the updated `firestore.rules` (collection `calendarJobs`, document `calendarMoney`).

## Completed jobs on the Work Calendar (v1.11.0)
SA's **Completed Report** (emailed about 9 PM, Gmail label `NEED TO SEE/Completed Jobs`) is read by `WS-Calendar.gs` every 15 minutes.
Each visit is saved on a new **Completed** tab of the master sheet, matched to the calendar job (date + client + address) and shown as **Completed** with the real start/end, time clocked and a per-job efficiency chip.
Stages on every SA job: **Pending dispatch** (future), **Dispatched**, **Completed**, **Not completed** (a past day we hold a report for, job not on it), plus the existing Overdue / Moved tags.
Days before the first report show **Dispatched**, not Completed: run the Completed Report in SA for those dates and email it to the same label to backfill.
SA lists a 2-man job on two rows; they are merged into one visit. The calendar keeps 31 days (was 7).
**Setup:** paste the new `WS-Calendar.gs` over the old one in the push-relay project, run `testCalendar` once, approve the permissions. Needs the Drive API (v3) service (the Lineup script already uses it).

## Yesterday's efficiency on Home (`efficiency.js`)
Efficiency = budgeted hours / the whole working day: 1 hour before the first job's clock-in to 1 hour after the last job's clock-out, so the driving between jobs counts (`WS-Calendar.gs` sets the 1 hour as `CMP_PAD_HOURS`).
Home shows the newest finished day's percentage, green at or above `GOAL` (80, a starting point), red below. The first time someone opens Home on a new day, a pop-up goes with it: confetti and clapping hands for a win, encouragement and suggestions for a miss. After that, the percentage only. It starts over the next day.
The calendar's per-job "pace" chip is separate: budgeted hours / clocked time for that one stop.
Preview: `home.html?effdemo=win` or `?effdemo=miss`. Data: Firestore `config/efficiency`.

## WS Lawn Wiz chat (Home)
The search bar is gone. A round Lawn Wiz button at the bottom right opens the same chat sheet as before (same Apps Script answer service, same sign-in check).

## Payroll hours (`WS-Payroll.gs`, relay file #5)
- SA's Completed Report now has an "Assigned Resources" line (a group line like "William, Willie" above the jobs it covers). `WS-Calendar.gs` reads it (new `Resources` column on the Completed tab) and `payAdd_` adds one row per person per day with completed jobs to the **Payroll** tab (Date, Name, 8 hours). The script only adds rows from reports it has not read; edit or delete rows freely, and add Dec 7-10 by hand (no crew on those reports).
- Pay periods: two weeks Mon-Sun from Dec 7, 2026 (Dec 7-20, Dec 21 - Jan 3, ...). `payTick` runs daily at 5 AM and, the Monday after a period ends, makes the PDF (Drive folder "WS Payroll Records"), logs it on the **Payroll Periods** tab, and opens a Support Ticket (Schedule / Payroll, assigned to Sandra) through Firestore plus a ticket-feed note, which is what triggers the usual alert.
- Setup: add the file, run `setupPayroll` once. `payPreview` shows the current period's PDF; `payRunFor('2026-12-07')` redoes a finished period.

## Crew page (v1.21.0, admin-only while testing)
Menu > **Crew** (`tools/crew.html`). Shows today's jobs from the Work Calendar (`config/calendar`, i.e. the SA emailed reports) plus jobs added in the app. One shared list for the whole crew.
Each job card has **Start**, **Finish** and **Skip** (with a reason), plus a notes box. Start/finish times and notes are saved in Firestore `visits/{date}_{job hash}` and stamped with who tapped. Works offline and saves when the signal returns.
**Set up:** publish the updated `firestore.rules` (new `visits` collection). The tool is `adminOnly: true` in `config.js`; set it to `false` to show it to the crew once tested.
**Next:** SA's Job Completed event marks the matching visit done; the office dispatch board assigns crew and order; efficiency reads these times instead of SA's Completed Report.

## Day Close (v1.22.0, admin-only while testing)
Menu > **Day Close** (`tools/dayclose.html`). The office view of what the crew recorded on the Crew page, for any past day (‹ ›). Sections: Done in the field (complete these in SA), Skipped (do not complete, with reason), Started-not-finished, and Nothing recorded (scheduled but the crew never tapped Start or Skip). Each done job has an **In SA** checkbox (saved on the visit as `saDone`) so Sandra can tick them off as she completes them. **Copy checklist for Sandra** puts a ready text list on the clipboard for the day-close ticket. No new Firestore rules needed (uses `visits`).

## Dispatch board (v1.23.0, admin-only while testing)
Menu > **Dispatch** (`tools/dispatch.html`). Pick a day (‹ › works for future days too). Each job from the Work Calendar gets crew chips (tap a person to assign or remove) and ↑ ↓ to set the stop order. "Assign everyone not yet assigned to" does a whole day in two taps. Saved in Firestore `dispatch/{date}_{job hash}` (same job id as Crew and Day Close): `crew` (names), `crewIds` (user ids), `order`.
The **Crew** page now sorts by dispatch order, shows "Crew: names" on each job, and has **My jobs / All jobs** buttons (defaults to My jobs when you have been assigned something).
**Set up:** publish the updated `firestore.rules` (new `dispatch` collection: everyone signed in reads, admin and office write).
**Still to do:** payroll should read the crew from `dispatch` instead of SA's Assigned Resources; a "not assigned to anyone today" check for the PIN time clock.

## Jobs completed in SA (v1.24.0)
SA's **Job Completed** events (logged by the WS SA receiver into the "WS-SA Events Log" sheet) are copied into Firestore `saDone/{SA JobID}` every 5 minutes by `WS-SAEvents.gs` (add it as a file in the **WS Push Relay** Apps Script project, run `setupSAEvents` once; `saResync()` redoes everything). **Day Close** matches each event to a job by client + address + service (each event used once): matched jobs show "Completed in SA" and drop off Sandra's list, a job that SA says is done but the crew skipped or never recorded gets a red **Check this one** line (and a CHECK block in the copied checklist), and SA completions with no matching job are listed at the bottom.
**Set up:** publish the updated `firestore.rules` (new `saDone` block, read-only for staff).

## Crew Clock (v1.25.0, admin-only while testing)
Menu > **Crew Clock** (`tools/pinclock.html`). Our own PIN clock, running alongside the SA wall clock (which stays for payroll until this is proven). First use: create a 4-digit PIN (stored only as a salted PBKDF2 hash in `pins/{uid}`, readable by that person alone; 5 wrong tries lock the keypad for 5 minutes on that phone; the admin can **Reset PIN** for someone). Clock in / out asks for the PIN and saves a punch in `punches` with the tap time (works offline).
**Gate:** at clock-in the app checks today's Dispatch. Assigned = normal punch. Not assigned = the punch is still recorded but flagged "Needs approval" and shows to admin/office to **Approve** or **Void**. If no dispatch is set for the day, or it can't be checked offline, nothing is blocked (no dispatch = unflagged; offline = flagged for approval).
**Set up:** publish the updated `firestore.rules` (`pins`, `punches`).
**Later:** Day Close shows hours per person from punches; payroll reads punches + dispatch crew; flip `adminOnly` to false when ready.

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
