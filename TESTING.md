# CAL-13 — v1.0.0 initial-release candidate

## Verified
- `npm run build`, `npm run check` and 96 automated tests pass (87 existing and 9 new focused CAL-13 regressions).
- New tests cover preview focus return, stale asynchronous catalog reads, correct reporting after a committed restore/import, malformed UTF-8, reminder cancellation/reconciliation and lock-time revision checks, widget rollover/same-millisecond update, ICS validation, month grid accessibility and modifier-key handling.
- No data schema changes, new runtime dependencies, sample data, or vendor changes. Existing local Calendar data and independently opted-in preferences remain intact.

## Required native acceptance before treating 1.0.0 as fully verified
The native browser executable was not available in the implementation environment. The separate `npm run test:browser` gate is provided but has not been executed here. GitHub Actions runs it on the candidate. It uses a random loopback origin and fresh Chromium profile: first-use dialogs, Month keyboard navigation, Week/Day, drag a single recurring occurrence, simultaneous tabs and stale edits, Agenda/Search, private counts and recovery opt-in/revocation, real JSON download, explicit ICS preview/cancel/import, restore, 320/390 px layouts, offline reload, native IndexedDB and viewer handshake. To run locally, see README.md.

Additionally check on your own devices with synthetic records: touch scheduling and resizing, 200% zoom, keyboard-only operation and focus in every editor, screen reader announcements/reading order, forced colours, reduced motion, mobile safe areas; browser/OS notification permissions and delivery while open; sample ICS interoperability with the target calendar; embed from the real same-origin MySpace registry and verify widgets/recovery status. Export a private backup before updating your live instance. Do not use personal data for public test fixtures or CI.

---

# CAL-10/11/12 verification

## Automated
- Build/check and all 87 automated tests pass, including all CAL-9 regressions. Reminder tests cover stable IDs, defaults/add/remove, recurrence override/cancellation projection, device-zone 09:00, exact timed instants, grace, deduplication across simulated concurrent tabs, malformed preferences and in-app alert dismissal. Notification click handler only focuses/opens the Calendar scope.
- ICS tests cover civil exclusive ends, UTC/floating/known IANA timezones, positive durations, text escaping, UTF-8 line folding, alarms, RRULE/EXDATE/RECURRENCE-ID roundtrip, malformed/unsupported formats, duplicate import, stale preview and quota rollback. Backup-controller DOM double exercises preview/cancel/confirm import, both export requests, recovery and full JSON restore via repository transaction double.
- The manifest and viewer tests verify declared agenda widget hints and route allowlist/session/origin validation. Widget and recovery contract tests verify defaults off, private/redacted counts, hidden calendars, precise report shape, export timestamps, serial opt-out and absence of private data. The supplied MySpace INF-7 reader is checked separately against actual Calendar-produced report.
- Native browser, operating-system system notifications, actual external calendar interoperability and live MySpace registration have not been exercised. Chromium executable unavailable. Test using disposable profiles and synthetic records only.

## CAL-10 browser acceptance
1. In Settings set default reminder to 15 minutes; create an event and verify the reminder default. Add another custom offset, remove it, save/reopen, then edit a repeating occurrence or entire series and verify intended scope. Move/resize an event and confirm reminders persist.
2. Create a timed event starting shortly, with reminder offset due within a minute. Keep Calendar visible; verify alert panel, event-open and dismiss. Open two same-origin tabs; verify at most one claimed alert. Pause reminders; verify no alert. Confirm all-day anchor is 09:00 local and hidden calendars still remind. Test denied permission and missing Web Locks/storage; status must be accurate.
3. Opt into system notifications only from the Settings switch, allow or deny the browser prompt. Verify generic body and click focuses/opens Calendar, not another app. With Calendar open on desktop and mobile/embedded, test background throttling, return within five minutes, and a longer suspension; no claim of closed-app delivery. Revoke permission in browser and verify in-app alerts still work when visible.

## CAL-11 browser acceptance
4. Export one calendar ICS containing timed, all-day, recurring, cancellation and moved-override events plus custom reminders. Import in a fresh disposable profile, inspect preview/counts/warnings, cancel and confirm no writes, then confirm new calendar. Verify dates, title, repeat pattern, alarm settings and no overwritten existing records. Re-import same UID (refused); test a file with unsupported RDATE/custom zone or invalid JSON, stale preview and quota. Test external IANA-aware calendar reading a sample exported ICS; custom VTIMEZONE/closed-world full RFC coverage is not claimed.
5. Download JSON containing multiple calendars and exception records. Verify download manually; restore in fresh test profile, retaining a different test dataset as recovery. Confirm previous data not replaced until explicit button press; cancel preview; restore and use recovery preview to swap back. Confirm existing sidebar/visibility/notification/widget settings are not replaced. Never upload the personal file to a public repo. Verify latest recovery metadata is accurate.

## CAL-12 browser acceptance
6. Register deployed Calendar canonical same-origin base under MySpace Settings → General using the existing INF-3 registry. Add Calendar tile, open embedded and standalone, verify safe area, navigation and matching manifest. Use local viewer harness for valid/invalid init and optional route navigation.
7. With both Calendar sharing switches off, verify owned shared keys absent and hub shows unavailable. Enable Agenda widget, enable private display in MySpace and select agenda; verify today's, tomorrow's and seven-day counts, hiding calendar excludes it, editing or restoring updates counts and view. No titles/notes/locations/exact times in storage; test second tab, disable removing snapshot, 15-minute expiry and return-to-foreground refresh. Keep other app keys unchanged.
8. Independently enable backup & sync sharing; MySpace Settings → Backup reports local only and recovery availability. Export ICS/JSON, verify export request time (not actual download proof), import/restore changes recovery available, disable removes report. Check no user data, token or credentials in report, no Gist publication. Test all new settings at 320px/390px, keyboard, reduced motion, offline with updated shell and no origin-wide clearing.

---

# CAL-9 verification

## Automated
- Drag model tests cover inclusive civil spans/exclusive ends, 15-minute endpoint snapping, midnight rollover, minimum duration, unchanged timing, seconds retained by Month, stored vs display zone, DST elapsed duration, ambiguous/skipped wall times and type conversion refusal.
- Repository double verifies normal commits preserve metadata, no-op, stale record refusal, individual recurring override updates, stale exception refusal and atomic quota failure. Controller double covers mouse threshold, touch grips, preview-before-write, invalid target cleanup, delayed Escape click suppression, pointer cancellation and edge velocity. The app-level Week test uses mocked schedule rectangles to exercise the real hit-test, shadow, commit and repaint path.
- Build/check and all 77 automated tests pass. Native browser rendering and native pointer/touch behavior have not been verified because the Chromium executable is unavailable; use the following acceptance checks in a disposable profile.

## Browser acceptance
1. Month: drag a timed event across visible dates, including trailing days of another month; check displayed wall time and duration. Drag a multi-day all-day bar and resize at its two true endpoints; verify minimum one-day and clipped continuation edges.
2. Week/Day: move a timed block to another time/day, resize from each true edge, drag over overlapping events, verify 15-minute snap, min duration, midnight bounds, shadow and preview without a write until drop. Scroll while dragging near viewport edges. All-day bars move only in the all-day row, not into timed slots.
3. Check regular click opens the editor. Escape, invalid drop, pointer cancellation and switching views mid-drag leave the event untouched and do not accidentally open the editor. Try a competing-tab edit and verify the newer record survives; repeat offline once service worker update is active.
4. Repeat in mobile width with real touch: scroll/tap on event body, use visible grips and handles, drag from Month selected-date agenda onto a date, and use the editor for compact timeline blocks. Check 320px/390px, short and multi-day events, and keyboard-only editor fallback. Check reduced motion.
5. In Europe/London, reject a destination in the March skipped hour or an ambiguous October repeated endpoint; use the editor for explicit fold selection. Move a timed event stored in another zone and verify elapsed duration. Drag/resize an individual occurrence; verify original key becomes an override, other occurrences/master stay unchanged, and another drag updates the existing override.
6. Verify hidden calendars, persistence after reload, no production storage clearing or migration, and that the prior CAL-7/8 regression checks below still hold.

---

# CAL-7/8 verification

## Automated
- `npm run check && npm test`: 71 tests passed, including all CAL-2–6 regressions. New tests cover Agenda/Search range chunking, deduplication, search normalization, visibility and event-type filters, event routing and editor focus, daily/weekly/monthly/yearly patterns, count/until, BYDAY/BYMONTHDAY/BYSETPOS, leap-day handling, DST preservation/gaps/folds, cancellations, moved overrides, revision conflicts, split rollback and incompatible future exception refusal.
- DOM + IndexedDB doubles exercise actual annual template creation, occurrence editing and cancellation, scope switching, entire-series edit/delete, following-scope split, and live list filtering. Existing storage tests now validate exact exception membership.
- Native browser rendering is still pending: Chromium's launcher is present but its binary is unavailable. Use a temporary browser profile; the CAL-6 fixture also includes a repeating event that began before the displayed month. No production data was changed.

## Browser acceptance
1. Open Agenda; verify 7/30/60-day date ranges, previous/next and Today, search by title/location/notes, filter by calendar and event type, toggle Include hidden calendars, reset, and open a date or event. Create/update/delete an event from Agenda and confirm the route does not jump away.
2. Search with a chosen past/future range including recurring and multi-day events. Test no results and invalid/reversed or >366-day ranges, reset, and Load more with >50 events. Compare to Month/Week/Day visibility. Confirm hidden calendars are excluded unless explicitly included; no duplicate result for a multi-day event spanning query chunks.
3. Create daily with interval/count, weekly on selected weekdays, monthly on day 31 or ordinal weekday, yearly from the birthday, anniversary or annual holiday preset. Confirm the first event, future repeated instances, count/end date and skip behavior. A leap-day birthday should reappear only in leap years.
4. In a London-zone disposable profile, create a weekly 09:00 timed series crossing March/October DST and a 01:30 series that encounters a gap/fold. Confirm local time remains consistent, gaps are skipped and repeated time uses the documented policy. All-day dates remain civil.
5. Move one occurrence to another date/month, change its title, cancel another, and confirm originals are suppressed and other occurrences unchanged across all views. Open the same occurrence in two tabs and check the stale edit is rejected. Use This and following to edit a later occurrence; inspect earlier series, remaining count and compatible exceptions. Verify incompatible exceptions block split without data changes and series delete requires explicit confirmation.
6. Check narrow/mobile widths for the list toolbars, result rows, filters, recurrence editor and weekday controls, plus keyboard focus, close/discard confirmations, reduced motion and offline existing-data updates. Test the updated service worker and storage on a disposable profile; no personal data or origin-wide storage clearing.

---

# CAL-6 verification

## Automated
- Run `npm run check && npm test`. New tests cover view-specific navigation, headings, week/year rollover, wall-clock periods in London and Lord Howe, Kathmandu offset, Samoa skipped day, cross-zone and midnight clipping, spring/fall event splitting, connected overlap clusters, overflow, all-day spans, slot defaults and keyboard/focus/controller behavior.
- The existing first-calendar and CRUD integration test now exercises a 23:30 timed slot and midnight rollover through the calendar creation handoff. An app-level DOM/IDB double verifies a Day slot creates a real stored event, the Week block opens for editing and the active view survives both commits. All 60 automated tests pass.
- Native browser rendering was not verified: the available Chromium launcher points to a missing browser binary. The synthetic Month/Week/Day fixture at `/calendar/tests/browser/month-preview.html` is read-only and never opens IndexedDB. Use it and the real app in a disposable browser profile for acceptance.

## Browser acceptance (disposable profile)
1. Switch Month → Week → Day on a selected day, navigate backward/forward, across months/year, select mini-calendar dates, and click Today. Confirm the period heading and selected-day agenda match, and Today retains the view. Verify date navigation and event editor saves preserve the active view.
2. In the fixture, compare the all-day span, overlapping afternoon events and cross-midnight event. Test 1440×900, 1024×768, 390×844 and 320×568. Week should scroll horizontally within its own surface; the shared hour gutter and day/all-day header must stay aligned vertically and horizontally. Day should fill the available width. Check text truncation, event clipping and no page-wide horizontal overflow.
3. In the real app, click an empty 09:30 and 23:30 slot (including a fresh-profile calendar creation handoff), and click an all-day cell. Save, edit and delete events, verify both grids and the agenda reflect committed changes; hide/show a calendar.
4. Create simultaneous and successive short events, including more than three overlapping events in Week and more than five in Day; verify the explicit +more control opens the complete selected-day agenda, and no hidden event is lost.
5. Set the disposable browser's display zone to Europe/London. On 29 March 2026 the missing 01:00 hour should be marked and its slots disabled; on 25 October 2026 the repeated 01:00 hour is marked and the editor requires the occurrence choice. A spanning event splits at the transition; exact midnight ends remain exclusive. Check a current-day line updates after a minute without scroll jumps.
6. Tab to the timed grid and move through slots with arrows; verify Enter opens the correct date/time, Escape/Close returns focus, and event/overflow buttons are keyboard accessible. Check offline after the updated shell is active and repeat cal-5 storage tests. No production data should be used or cleared.

---

# CAL-5 verification

## Automated
- Run `npm run check && npm test`. The editor model covers inclusive civil end dates, timed roundtrips, DST folds/gaps, validation and visible calendar preference.
- DOM and IndexedDB doubles exercise first-calendar creation and the event-editor handoff, real repository CRUD, stale edits, discard/delete confirmation and refusal to delete a referenced calendar. Visibility persistence and malformed storage refusal are covered; the month controller verifies hidden events disappear from indicators and agenda, and accessibility focus remains on the checkbox.
- Native browser rendering and real browser IndexedDB/visibility sync still require acceptance testing; the automated doubles do not prove native layout, focus trapping or storage behavior.

## CAL-5 browser acceptance (disposable profile)
1. Open a fresh Calendar. New event should prompt for a calendar first; create Personal, select a colour, then save an event for the selected day. Reload and verify the event and calendar survive.
2. Create a timed and a multi-day all-day event. Confirm the chosen inclusive last day displays correctly, midnight ends do not leak onto the next day, and changing the date/zone refreshes the month. Verify a London spring-forward gap is rejected and the autumn fold requires a choice (25 October 2026, 01:30).
3. Open an event from the desktop chip and agenda row; edit its title, calendar and time. Check Cancel/Close/Escape with unsaved changes, confirmation cancellation, and actual deletion.
4. Add another calendar via the sidebar or Settings. Change colour/name, hide it, confirm its events disappear from both grids and agenda, reload and show it again. Verify Settings controls work on mobile; a calendar with events cannot be deleted.
5. Open two Calendar tabs. Edit the same event independently, save one, then save the stale editor in the other: the latter must stay open with an error. Changes should appear after a commit broadcast or focus refresh. Check preference changes across tabs.
6. Test desktop and narrow mobile widths, keyboard focus, modal scrolling, safe areas and reduced motion. Offline, after shell activation, create/edit/delete a disposable event and reload. None of these tests should use or clear production data.

---

# CAL-4 verification

## Completed automated tests
- 46 tests (all previous CAL-2/CAL-3 regressions plus date-window/Month model, navigation controller and contrast checks).
- Real civil month grid: 4/5/6 week months, Monday-start weeks, leap days, adjacent-month dates, preferred day clamping and year rollover. Keyboard arrows, Home/End and Page Up/Down. Today recalculates the current date and month. Mini-calendar, selected-day agenda and main grid stay synchronized.
- Timed event projection across display zones and exact-midnight exclusive boundaries; all-day dates remain date-only; DST folds labelled explicitly. Multi-day lane packing across week boundaries and per-day overflow counts. Recurring masters are not represented as confirmed occurrences until CAL-8.
- Indexed date-window overlap queries use existing indexes without an IndexedDB migration. Tests use a transaction double. The controller ignores stale query results, preserves selection, signals storage errors and refreshes on foreground/focus; tests use a DOM double. Event colours remain independent of theme; normal text contrast checked on the tinted event bars and muted adjacent dates.
- No real browser executable was available in the implementation environment; native browser rendering, actual IndexedDB behavior and PWA reload remain manual checks.

## Browser checks (pending)
1. Apply this changes-only patch to the approved CAL-3 repository, serve/launch normally, and verify Settings → About → Calendar storage is ready. No sample records are created.
2. Navigate previous/next across months (including February), click Today, click any date or adjacent-month date, and check main/mini-calendar headers and selected-day panel. Collapse/expand sidebar. Switch Week/Day to their existing previews and return to Month. New event is still intentionally disabled.
3. Use Tab to focus the main grid, then Arrow keys, Home/End and Page Up/Down. Focus should remain on the selected date and selected-day panel should update; check visible focus and reduced-motion.
4. Open `/calendar/tests/browser/month-preview.html` for the isolated in-memory visual fixture (December 2026). It never opens the record database. Select 15 December for overlapping events and overflow count; check spanning bars 4–8 Dec and 23 Dec–3 Jan, overnight event, and a different event time zone. Check 1440×900, 1024×768, 390×844 and 320×568; desktop bars should become mobile dots with all event titles in selected-day list. No unintended horizontal overflow or overlapping labels.
5. Run `/calendar/tests/browser/storage.html` to verify native IndexedDB date-window lookup and prior CAL-3 persistence/restore checks in a temporary test database.
6. Confirm standalone and embedded viewer, offline readiness, offline reload and navigation after the new worker activates. When replacing an old build, close old app tabs/viewers and reopen. No deployment performed.

---

# CAL-3 verification

## CAL-3 automated test results

- 31 tests passed, including all CAL-2 regressions, 7 civil date/time-zone tests, 5 record-schema tests and 8 repository tests using an IndexedDB transaction double.
- Date cases: leap years (including centuries), month clamping, Monday-start weeks, invalid ranges, time-zone-invariant all-day dates, UK spring gap/autumn fold, wall-clock recurrence across DST, Kathmandu quarter-hour offset, Lord Howe half-hour DST and Samoa skipped day.
- Record checks: exact field allowlists, independent UUIDs/colours, positive timed and civil intervals, recurrence rule shape, references, occurrence key uniqueness and reminder validation.
- Repository checks: blank v1 DB, individual records, reopen persistence in the double, metadata revision, competing writers, revision-bound pagination, stale previews, quota/abort rollback, unsupported layouts/schema, recovery snapshot and invalid imports. No production data touched.
- Build/check passes, including all three new local data modules in the precached shell. Core is byte-identical. UI DOM-double verifies unavailable storage is reported independently from offline readiness.

## Native browser storage test (pending)

The environment still has no working local browser executable. Automated data-layer tests use a transaction double, not a native IDB engine. Visit `http://localhost:8000/calendar/tests/browser/storage.html` in a disposable profile, click Run storage tests and check the PASS messages. It creates a fresh random test-only database, tests persistence after close/reopen, stale writes across two connections, DST, backup preview/restore and recovery, then closes/removes only that generated database. It does not use the real Calendar or sibling-app stores.

Open the normal Calendar app and check Settings → About → Calendar storage shows Ready on this device; Application → IndexedDB should show only the five empty/metadata stores for Calendar. Check that sidebar preferences still persist, no event/calendar sample data appears, and offline reload still works after the new service worker has activated. CAL-2 manual browser checks below remain relevant.

---

# CAL-2 verification

## Completed automated checks
- Build/check generated files are deterministic and aligned; pinned Core directory matches attached dist/dashboard-core-1.0.0 byte for byte.
- App manifest validates using the original Core contract, resolves within an independent Pages subpath, and explicitly has no local widgets. PWA start URL and scope are relative.
- Slate & Ember contrast: normal text, muted text, accents and status foregrounds against the tested surfaces pass 4.5:1; interactive border/focus contrasts pass 3:1. Disabled controls are intentionally de-emphasised. Tests exercise future preset generation without changing component CSS.
- App namespaced preferences: defaults unsaved, writes via Core locks, concurrent writes ordered, malformed/version-newer data untouched, quota and unavailable coordination fail closed.
- Viewer handshake tests: app ID, exact source/origin, protocol and UUID; standalone/insecure transport ignored, no widget messages.
- Scoped SW tests use a service-worker double: install includes local Core/shell, activation removes only prior owned caches, private URLs, other apps, authenticated requests and non-GET requests are untouched.
- Source shell and references checked, no demo checklist data/adapter. Shell controller navigation, pressed/current state, sidebar persistence and offline status are exercised with a DOM double.
- Local HTTP subpath smoke check: all 25 precached shell assets plus app root and 3 browser-test endpoints returned nonempty HTTP 200 responses.

Run `npm run check` and `npm test` to repeat the automated suite (Node 22+). Tests do not use or modify personal app data.

## Browser acceptance — pending
A browser executable was unavailable in the implementation environment. Browser layout, native CSP, service-worker and iframe behavior are not claimed as verified. Please use a disposable browser profile, not your production MySpace storage, to perform these checks:

1. **Standalone/subpath:** serve the folder's parent with `python -m http.server 8000` and visit http://localhost:8000/calendar/. Confirm Calendar branding and no console errors/failed resources, no checklist or data entry. Confirm title, icon and theme.
2. **Shell:** switch Month/Week/Day and verify the active pill moves, view heading updates, and buttons are keyboard-focusable. Calendar, Agenda, Search and Settings navigate reliably. Historical CAL-2 check: date navigation was intentionally disabled then; CAL-4 now enables genuine month navigation. Event search was disabled until CAL-7; New event is enabled from CAL-5 when storage is available; production contains no sample records.
3. **Sidebar:** collapse/expand via the header or Settings, refresh, confirm preference persists. Open a second tab and confirm sidebar changes there; inspect Application → Local Storage for only Calendar's namespaced preference. Toggle with storage unavailable, confirm session-only behavior and warning; no delete or overwrite of malformed preference data.
4. **Responsive:** desktop (1440×900 and 1024×768), mobile (390×844 and 320×568), and landscape. Confirm no horizontal overflow, visible touch nav, readable panels, mobile agenda beneath the preview, hidden desktop sidebar, and no overlap with safe-area insets. Keyboard Tab navigation, visible focus and reduced-motion settings.
5. **Viewer:** visit http://localhost:8000/calendar/tests/browser/. Expect PASS for valid init. Click Reload frame (invalid init), expect PASS (no ready). Verify embedded safe area, then reopen/reload valid frame. When MySpace is available on same origin, register Calendar in a disposable profile and verify the hub viewer handshake.
6. **Offline:** wait for Offline shell ready in sidebar/Settings; DevTools → Application → Service Workers confirms Calendar's exact /calendar/ scope. Disable network, reload /calendar/, switch views and settings, reload again; reconnect. Verify no other app caches affected. On a new build, close old tabs then reopen and confirm coherent shell.
7. **PWA:** verify name/icon, manifest scope, installation if browser supports it. No push notifications or actual event data in this batch.

No MySpace, Core or template repository was modified; no deployment was performed.

## CAL-14/15/17 acceptance

Build/check and 105 Node tests, including `tests/cal141517.test.js`, cover bounded annual reads, leap navigation, recurring cancellations, spanning events, hidden-calendar counts, year/day drill-down, preferences, template relative timing/ID ownership, gesture thresholds and v1 widget consent/revocation. Existing Chromium launcher was present but its real executable was missing in this environment; the updated browser gate was not run here.

1. Year: on desktop, 390 px and 320 px, open Year, navigate both directions, click February 29 on a leap year, select a month heading, hide/show a populated calendar. Verify all 12 cards, month counts and dots, keyboard date/year navigation, no horizontal overflow, and a responsive month drill-down.
2. Settings: change each display option, reopen and test preferences in two tabs. Confirm no changes to event records, Month layout or schedule scrolling when options are disabled.
3. Touch hardware: in Month and Year swipe left/right from dates; tap selects normally, deliberate vertical scroll never changes the period, pinch/slow/diagonal gestures cancel, event grip still moves only the intended event. Verify touch on iOS Safari and Android Chrome before approving CAL-15; the automated gesture fixtures do not simulate native scrolling.
4. Templates: save a synthetic draft from New event, cancel without saving the event, reopen, apply on a different date (including cross-midnight and DST dates), review and commit if wanted. Confirm separate draft/event save, fresh reminder IDs, no copied recurrence, deletion confirmation, and persistence across reload. Test invalid/quota storage and a concurrent tab.
5. Agenda: confirm existing counts remain exactly as before when extra detail is disabled. Enable the optional third stat, test with a multi-day and recurring event, hide a calendar, opt out and check the old detailed snapshot is no longer available. Validate the real MySpace tile in both modes and revoke sharing entirely. Never access another app's private store.


## CAL-16 / CAL-17 follow-up

- Calendar build/check and 109 Node tests passed; Money Map build/check, 48 self-checks and 8 Node tests passed. Both use synthetic fixtures only.
- Cross-repository test ran the actual Money Map payment calculation and publisher against Calendar's consumer in shared in-memory storage: separate opt-ins, stable projection, committed schedule change, no private names, owner revocation. Contract files are byte-identical.
- Cross-repository test ran the prior MySpace INF-3 core adapter, registry and summary handoff, unchanged by its INF-7 patch, against Calendar's actual agenda publisher: private tile consent, two legacy stats, three optional stats, instant detail opt-out without requiring an intermediate missing read, and complete revocation. The summary renderer was stubbed, so this demonstrates protocol compatibility, not the native tile layout.
- Native acceptance (disposable profile, both updated repos under the same local HTTP(S) origin): separately enable both switches; create multiple synthetic positive due payments on the same day and inspect the single generic marker in Month/Week/Day/Year/Agenda/Search. Change/delete payments, open a second tab, revoke each switch, test on date rollover and after expiry; check account switching, sample data, and absence from event exports, backups and widget counts. Test the MySpace iframe and tile layout on desktop/mobile. Browser executable was unavailable here; native tests remain pending. CAL-18 remains deferred and no background push is advertised.

## CAL-16 feedback (v1.2.1)

Calendar 113 Node tests and Money Map 48 self-checks + 10 Node tests passed. New tests exercise date-only compatibility, separate detail consent, exact envelope/expiry/size rules, same-day edits, owner revocation, colour picker/presets/reset/cross-tab preference, click routing across views, exact amounts, live panel clearing, and no editor/drag/DB writes. Native browser gate includes a synthetic payment-day click, colour change, detail revocation, mobile selected-day click and independent widget/record checks. Chromium executable is still unavailable here; native acceptance is pending. Update both apps and close old tabs before using the new options.
