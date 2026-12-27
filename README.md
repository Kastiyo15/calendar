# Calendar — CAL-9
Calendar is a new, standalone MySpace application. This release retains the approved shell and CAL-3 data foundations, and builds on the live Month scheduling view. Navigate months, select dates, view the synchronized mini-calendar and selected-day agenda, and display stored non-recurring events. CAL-5 adds event creation, editing and deletion, category calendars with independent colours, and persisted visibility. CAL-6 adds the functional Week and Day hourly schedules. CAL-7/8 add the Agenda and Search views, recurrence expansion, annual presets and editing scopes. CAL-9 adds direct scheduling with drag-to-move and resize. The app does not seed sample data.

## Run and deploy
- Extract this archive, then upload the **contents of the calendar folder** (including hidden .github files) into a new GitHub repository named `calendar`. Do not overwrite MySpace, Dashboard Core or the template.
- For local testing, from the parent of the calendar folder run `python -m http.server 8000`, then open `http://localhost:8000/calendar/`. Use HTTP(S), not file://. Node 22+ is required for build/tests only. There are no runtime dependencies to install.
- Run `npm run check` and `npm test`. A GitHub Actions check workflow is included.
- Enable GitHub Pages from the intended branch/root only after checking TESTING.md. For MySpace registration use the deployed **same-origin** Calendar directory URL (e.g. https://YOUR-USERNAME.github.io/calendar/), ID `calendar`. Use Settings → General → Registered apps in MySpace when ready and select Calendar in the tile settings. Actual MySpace registration and widget publication belong to CAL-12; no changes to MySpace are included here.
- The local test parent is at `/calendar/tests/browser/`. It validates a same-origin frame handshake. Native IndexedDB checks are at `/calendar/tests/browser/storage.html` and run only against a temporary isolated test database. A visual Month/Week/Day event-layout fixture is available at `/calendar/tests/browser/month-preview.html`; it uses temporary in-memory synthetic events only. The test directory can be excluded from a production hosting build.

## Theme
Edit **theme.json**; it is the source of truth for Slate & Ember. The default preset has the six approved colours, derived supporting semantic tokens, and a distinct status/focus palette. Event/calendar colours are not derived from the app theme; choose a preset or custom colour in the calendar editor.

Run `npm run build` after any theme or runtime changes. It generates css/identity.css, app manifest accent, theme meta colour, PWA manifest, calendar icons, app config and the release-specific service worker. Commit the generated files with the source. Alternative presets use the same roles and may be added to theme.json, then set as its default. Future runtime theme switching can use the generated data-theme selectors; a picker or theme editor is not included. Fonts use the existing system UI stack with Inter if installed locally; nothing is fetched externally.

## Architecture
- Original Dashboard App Template (INF-5), with **Dashboard Core 1.0.0** vendored byte-for-byte from the attached release.
- `app.json`: public v1 manifest. ID calendar, embedded/viewer/offline capabilities enabled; widgets false and empty.
- `js/app.js`: shell state, accessible navigation, view switching, calendar repository and offline status.
- `js/calendar/`: pure month selection/grid/projection, the live calendar controller, 24-hour schedule model/renderer, reusable native-dialog event/calendar editors and independently persisted visibility. Date queries read existing IndexedDB indexes transactionally; no database version change.
- `js/viewer.js`: template viewer handshake, unchanged. Accepts supported exact-origin parent init, responds with the same app/session, applies embedded safe-area class.
- `js/preferences.js`: small UI preferences via Core's local store and Web Locks. Sidebar preferences use `myspace.app.calendar.preferences.v1`; visibility uses `myspace.app.calendar.visibility.v1`. Read/coordination errors never overwrite unreadable storage; the sidebar still changes for this tab only and displays a warning.
- `myspace-app-calendar`: IndexedDB v1, with separate calendars, events, exceptions, metadata and recovery stores. No dummy records are created.
- `js/data/`: validated data model, civil/date/time-zone helpers and transactional repository. See [DATA_MODEL.md](DATA_MODEL.md) for schema and API details.
- `css/app.css`: desktop/mobile layouts, motion and Core semantic token overrides. Month, Week, Day, Agenda and Search display stored events and expanded recurring occurrences.
- `tools/build.mjs`, `tools/theme.mjs`, `tools/sw-runtime.js`: build, theme generation and scoped offline shell. Runtime uses the template's complete cache installation and narrow public-asset allowlist. No private data or sibling app requests are cached.

## Event and calendar management
- New event uses the selected date. With no calendars, create a calendar first; then the event editor opens. Calendar creation is intentional, not automatic seeding.
- Edit events by clicking the month chip or selected-day agenda row; edit calendars and toggle visibility in the sidebar or Settings (also available on mobile).
- All-day event end dates are inclusive in the editor and exclusive in storage. Timed events are entered in their explicit time zone. DST gaps are rejected and ambiguous times require a choice.
- Deletion and discarding unsaved changes require confirmation. A calendar containing events cannot be deleted; move or delete its events first. Stale edits are rejected, and no changes are committed if validation or storage fails.
- Visibility is presentation only; hidden records are not removed or modified. When preference storage or coordination fails, changes remain local to the tab. Other tabs refresh after committed changes via a content-free BroadcastChannel signal, with focus refresh as fallback.
- Existing external metadata and reminder fields are preserved by ordinary and series editing; a new split series gets its own identifier and no duplicated external identifier.

## Week and Day scheduling
- Switch views without losing the selected date. The toolbar moves by month, week or day; Today and the mini-calendar keep the active view.
- Week starts Monday; both schedules use the device time zone and a 24-hour time axis. Week uses horizontal scrolling on narrower displays, keeping the hour gutter, headers and all-day area aligned.
- Click an empty half-hour slot to open a prefilled one-hour event (including next-day rollover); click the all-day row for a date-only event. Existing event blocks open the reusable editor. Use arrow keys within the timed-slot grid, and Tab/Enter for event and date controls.
- All-day spans have their own lanes. Timed events are split at civil midnight and clock transitions; overlapping events share width. Very short events get a minimum visible extent when space permits. Heavy overlaps are capped at three timed lanes in Week and five in Day, with an explicit count linking to the selected-day agenda. All events remain accessible there.
- A current-time line updates every minute on the current date. Initial view scrolls near current time (today) or 09:00, without resetting the scroll position during ordinary data refresh. DST gap slots are unavailable; a repeated hour uses the existing editor's explicit occurrence choice.
- Move timed blocks with the body (mouse) or move grip and resize at the actual start/end edges. See CAL-9 below.

## Agenda and Search (CAL-7)
- Agenda uses independently navigable 7-, 30- or 60-day ranges from today, with text, calendar, and event-type filters. Search has explicit From/To inclusive dates (up to 366 days), defaulting to 90 days before today through 275 days after today. All matching occurrences appear once per date-range result, ordered by date and time, and are paginated in batches of 50.
- Search matches title, location, notes and calendar name, ignoring case and accents. Both lists respect calendar visibility unless Include hidden calendars is selected. Clicking a date opens it in Calendar; clicking an event opens the shared editor. Saves in the lists preserve the active route and refresh results.
- Long windows are read in bounded, revision-consistent chunks; a changing revision fails explicitly rather than mixing snapshots. Results are capped at 20,000 per range and 5,000 per chunk.

## Recurrence (CAL-8)
- Daily, weekly (optional weekdays), monthly (day of month, ordinal weekday or last matching weekday) and yearly, custom intervals, never/count/inclusive end date. Birthday, anniversary and annual holiday options prefill a yearly all-day event. These are user-managed fixed-date presets, not a regional holiday catalogue or feed.
- The first event is retained as the first occurrence. Missing dates (such as 31 February and non-leap-year 29 February) are skipped. Timed occurrences preserve local wall time; nonexistent endpoints are skipped, and future folds use earlier unless the series explicitly chooses later. Each actual emitted occurrence consumes the count.
- Each instance has a stable series ID plus original civil/local start key. Move/edit just one occurrence, cancel just one occurrence, edit or delete the entire series, or split/edit/delete this and following occurrences. Earlier events and exceptions stay intact. On split the chosen override is replaced by the new series, and any incompatible later exceptions block the split. Series-wide timing/rule changes are deliberately blocked if exceptions exist; details and calendar changes remain supported. Individual exceptions inherit the calendar from their series.
- Series operations are transaction- and revision-checked. Recurrence computation uses the schema-v1 RRULE fields locally, including existing advanced rule combinations; unsupported external ICS constructs and regional holiday subscriptions remain outside this release. The editor preserves an existing advanced rule unless the user selects a standard replacement.
- There is no database version upgrade. The bounded recurrence master/exception scan is cached per committed revision because the existing v1 database has no recurrence index. Extremely large recurrence expansions are rejected explicitly, including more than 10,000 historical timed resolutions in a single expansion; no silent truncation. An invalid existing occurrence link is refused rather than dropped.

## Release workflow
`npm run build` → `npm run check` → `npm test` → browser checks → commit. Keep pinned Core unchanged. To adopt a successful service-worker update, close all old Calendar tabs/embedded viewers and reopen. Do not clear origin-wide browser data. No backend, external services, auth, cloud sync, sample user data, or widget summaries. CAL-3 includes internal backup preview/restore and recovery primitives; user-facing backup controls are deferred to CAL-11.

## Direct scheduling (CAL-9)
- Drag a Month event to another date to move it; timed events retain their display-zone wall-clock start, including seconds, and elapsed duration. In Week/Day drag timed blocks to another time or visible day; the destination endpoint snaps to 15 minutes. Drag actual top/bottom edges to adjust start/end (minimum 15 minutes). All-day bars move or resize by whole days using their left/right edges, with a minimum of one day.
- Drag previews, highlighted destinations and timeline shadows are temporary; only a changed, valid drop writes. Auto-scroll near schedule edges or the page edge in Month. Escape, pointer cancellation, hiding the view or changing calendar data cancels the gesture. Invalid dates/times, all-day/timed conversion, and ambiguous clock-fold or skipped clock-gap destinations are rejected. Use the editor for explicit fold choices, type conversion, or precise times.
- On touch, use the visible grip to move, and the edge handles to resize. Ordinary touches on event bodies still allow scrolling and editing. On compact/mobile Month, use the selected-date agenda row's grip and drop onto a date. Very short or compact timeline blocks may require the editor for resizing or moving. Keyboard users can still open the editor to change date/time and duration.
- Dragging a repeating event changes **only that occurrence**, leaving the series and other occurrences intact. Use the editor for whole-series/following changes. Revision checks prevent silent overwrites of concurrently edited events and exceptions; storage failures do not persist a partial change.

## Next stage
CAL-10: reminders and notification preferences. No later batches have been implemented.
