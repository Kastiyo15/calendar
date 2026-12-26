# Calendar — CAL-2
Calendar is a new, standalone MySpace application. This release establishes its application identity, responsive shell and theme. It deliberately does not implement real event storage, calendars, recurrence or date navigation yet.

## Run and deploy
- Extract this archive, then upload the **contents of the calendar folder** (including hidden .github files) into a new GitHub repository named `calendar`. Do not overwrite MySpace, Dashboard Core or the template.
- For local testing, from the parent of the calendar folder run `python -m http.server 8000`, then open `http://localhost:8000/calendar/`. Use HTTP(S), not file://. Node 22+ is required for build/tests only. There are no runtime dependencies to install.
- Run `npm run check` and `npm test`. A GitHub Actions check workflow is included.
- Enable GitHub Pages from the intended branch/root only after checking TESTING.md. For MySpace registration use the deployed **same-origin** Calendar directory URL (e.g. https://YOUR-USERNAME.github.io/calendar/), ID `calendar`. Use Settings → General → Registered apps in MySpace when ready and select Calendar in the tile settings. Actual MySpace registration and widget publication belong to CAL-12; no changes to MySpace are included here.
- The local test parent is at `/calendar/tests/browser/`. It validates a same-origin frame handshake. The test directory can be excluded from a production hosting build.

## Theme
Edit **theme.json**; it is the source of truth for Slate & Ember. The default preset has the six approved colours, derived supporting semantic tokens, and a distinct status/focus palette. Event/calendar colours are not derived from the app theme; their storage and palette will be defined separately in later batches.

Run `npm run build` after any theme or runtime changes. It generates css/identity.css, app manifest accent, theme meta colour, PWA manifest, calendar icons, app config and the release-specific service worker. Commit the generated files with the source. Alternative presets use the same roles and may be added to theme.json, then set as its default. Future runtime theme switching can use the generated data-theme selectors; a picker or theme editor is not included. Fonts use the existing system UI stack with Inter if installed locally; nothing is fetched externally.

## Architecture
- Original Dashboard App Template (INF-5), with **Dashboard Core 1.0.0** vendored byte-for-byte from the attached release.
- `app.json`: public v1 manifest. ID calendar, embedded/viewer/offline capabilities enabled; widgets false and empty.
- `js/app.js`: shell state, accessible navigation, view switching, display-only UK date labels and offline status.
- `js/viewer.js`: template viewer handshake, unchanged. Accepts supported exact-origin parent init, responds with the same app/session, applies embedded safe-area class.
- `js/preferences.js`: small UI preferences via Core's local store and Web Locks. Only `myspace.app.calendar.preferences.v1` is used. Read/coordination errors never overwrite unreadable storage; the sidebar still changes for this tab only and displays a warning.
- `myspace-app-calendar`: reserved IndexedDB database identity for CAL-3. No database or dummy records are created in CAL-2.
- `css/app.css`: desktop/mobile layouts, motion and Core semantic token overrides. The current calendar grid and agenda are explicitly structural previews, not populated schedules.
- `tools/build.mjs`, `tools/theme.mjs`, `tools/sw-runtime.js`: build, theme generation and scoped offline shell. Runtime uses the template's complete cache installation and narrow public-asset allowlist. No private data or sibling app requests are cached.

## Release workflow
`npm run build` → `npm run check` → `npm test` → browser checks → commit. Keep pinned Core unchanged. To adopt a successful service-worker update, close all old Calendar tabs/embedded viewers and reopen. Do not clear origin-wide browser data. No backend, external services, auth, cloud sync, sample user data, or widget summaries.

## Next stage
CAL-3: real event/calendar record schemas and IndexedDB stores, validation, migration/recovery design, civil-time and time-zone foundations. CAL-4 implements actual Month view, mini-calendar and date navigation. CAL-5 adds the event editor and calendar management. No future batches have been implemented.
