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
2. **Shell:** switch Month/Week/Day and verify the active pill moves, view heading updates, and buttons are keyboard-focusable. Calendar, Agenda, Search and Settings navigate reliably. Date navigation, new event and event search intentionally disabled; preview contains no actual event records.
3. **Sidebar:** collapse/expand via the header or Settings, refresh, confirm preference persists. Open a second tab and confirm sidebar changes there; inspect Application → Local Storage for only Calendar's namespaced preference. Toggle with storage unavailable, confirm session-only behavior and warning; no delete or overwrite of malformed preference data.
4. **Responsive:** desktop (1440×900 and 1024×768), mobile (390×844 and 320×568), and landscape. Confirm no horizontal overflow, visible touch nav, readable panels, mobile agenda beneath the preview, hidden desktop sidebar, and no overlap with safe-area insets. Keyboard Tab navigation, visible focus and reduced-motion settings.
5. **Viewer:** visit http://localhost:8000/calendar/tests/browser/. Expect PASS for valid init. Click Reload frame (invalid init), expect PASS (no ready). Verify embedded safe area, then reopen/reload valid frame. When MySpace is available on same origin, register Calendar in a disposable profile and verify the hub viewer handshake.
6. **Offline:** wait for Offline shell ready in sidebar/Settings; DevTools → Application → Service Workers confirms Calendar's exact /calendar/ scope. Disable network, reload /calendar/, switch views and settings, reload again; reconnect. Verify no other app caches affected. On a new build, close old tabs then reopen and confirm coherent shell.
7. **PWA:** verify name/icon, manifest scope, installation if browser supports it. No push notifications or actual event data in this batch.

No MySpace, Core or template repository was modified; no deployment was performed.
