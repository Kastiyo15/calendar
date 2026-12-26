# Calendar — CAL-4
Calendar is a new, standalone MySpace application. This release retains the approved shell and CAL-3 data foundations, and implements the first live scheduling view: Month. Navigate months, select dates, view the synchronized mini-calendar and selected-day agenda, and display stored non-recurring events. Event creation/editing and calendar management are deliberately deferred to CAL-5; the app does not seed sample data.

## Run and deploy
- Extract this archive, then upload the **contents of the calendar folder** (including hidden .github files) into a new GitHub repository named `calendar`. Do not overwrite MySpace, Dashboard Core or the template.
- For local testing, from the parent of the calendar folder run `python -m http.server 8000`, then open `http://localhost:8000/calendar/`. Use HTTP(S), not file://. Node 22+ is required for build/tests only. There are no runtime dependencies to install.
- Run `npm run check` and `npm test`. A GitHub Actions check workflow is included.
- Enable GitHub Pages from the intended branch/root only after checking TESTING.md. For MySpace registration use the deployed **same-origin** Calendar directory URL (e.g. https://YOUR-USERNAME.github.io/calendar/), ID `calendar`. Use Settings → General → Registered apps in MySpace when ready and select Calendar in the tile settings. Actual MySpace registration and widget publication belong to CAL-12; no changes to MySpace are included here.
- The local test parent is at `/calendar/tests/browser/`. It validates a same-origin frame handshake. Native IndexedDB checks are at `/calendar/tests/browser/storage.html` and run only against a temporary isolated test database. A visual event-layout fixture is available at `/calendar/tests/browser/month-preview.html`; it uses temporary in-memory synthetic events only. The test directory can be excluded from a production hosting build.

## Theme
Edit **theme.json**; it is the source of truth for Slate & Ember. The default preset has the six approved colours, derived supporting semantic tokens, and a distinct status/focus palette. Event/calendar colours are not derived from the app theme; their storage and palette will be defined separately in later batches.

Run `npm run build` after any theme or runtime changes. It generates css/identity.css, app manifest accent, theme meta colour, PWA manifest, calendar icons, app config and the release-specific service worker. Commit the generated files with the source. Alternative presets use the same roles and may be added to theme.json, then set as its default. Future runtime theme switching can use the generated data-theme selectors; a picker or theme editor is not included. Fonts use the existing system UI stack with Inter if installed locally; nothing is fetched externally.

## Architecture
- Original Dashboard App Template (INF-5), with **Dashboard Core 1.0.0** vendored byte-for-byte from the attached release.
- `app.json`: public v1 manifest. ID calendar, embedded/viewer/offline capabilities enabled; widgets false and empty.
- `js/app.js`: shell state, accessible navigation, view switching, calendar repository and offline status.
- `js/calendar/`: pure month selection/grid/projection and the live month controller. Date queries read existing IndexedDB indexes transactionally; no database version change.
- `js/viewer.js`: template viewer handshake, unchanged. Accepts supported exact-origin parent init, responds with the same app/session, applies embedded safe-area class.
- `js/preferences.js`: small UI preferences via Core's local store and Web Locks. Only `myspace.app.calendar.preferences.v1` is used. Read/coordination errors never overwrite unreadable storage; the sidebar still changes for this tab only and displays a warning.
- `myspace-app-calendar`: IndexedDB v1, with separate calendars, events, exceptions, metadata and recovery stores. No dummy records are created.
- `js/data/`: validated data model, civil/date/time-zone helpers and transactional repository. See [DATA_MODEL.md](DATA_MODEL.md) for schema and API details.
- `css/app.css`: desktop/mobile layouts, motion and Core semantic token overrides. The Month grid and selected-day agenda display real stored non-recurring events. Week/Day, the dedicated Agenda view, and Search remain structural previews.
- `tools/build.mjs`, `tools/theme.mjs`, `tools/sw-runtime.js`: build, theme generation and scoped offline shell. Runtime uses the template's complete cache installation and narrow public-asset allowlist. No private data or sibling app requests are cached.

## Release workflow
`npm run build` → `npm run check` → `npm test` → browser checks → commit. Keep pinned Core unchanged. To adopt a successful service-worker update, close all old Calendar tabs/embedded viewers and reopen. Do not clear origin-wide browser data. No backend, external services, auth, cloud sync, sample user data, or widget summaries. CAL-3 includes internal backup preview/restore and recovery primitives; user-facing backup controls are deferred to CAL-11.

## Next stage
CAL-5: event CRUD, reusable event editor and calendar management (including visibility controls). CAL-6: actual Week/Day grids. Recurrence expansion and notification delivery remain deferred. No later batches have been implemented.
