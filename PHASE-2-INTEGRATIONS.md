# Phase 2 follow-on approvals — CAL-16 and CAL-18

Status: **proposal, not an approved or active protocol**. Calendar remains independently deployable on GitHub Pages. These designs do not change the pinned Dashboard Core or the current manifests. No sibling private stores, real user data or remote services were accessed.

## CAL-16 · Read-only native app feeds

**Recommended initial scope:** Money Map generic bill-due markers (no payee, amount, account or balance), Stubs explicitly scheduled watch dates (generic by default; title only if separately approved). Add other producers only when a genuine scheduling feature exists. Do not turn historical watch logs or forecast estimates into calendar events automatically.

Proposed same-origin local snapshot contract, separate from widget v1:
- Stable producer allowlist from the MySpace trusted registry; separate opt-in in the owner app and Calendar. Owner publishes only when user enables it. A producer writes only its own key, for example `myspace.shared.events.v1.money-map`. No private store scanning, arbitrary URL discovery, dynamic code or event data in postMessage.
- Versioned envelope: contractVersion, producerAppId, updatedAt (UTC), expiresAt (UTC), coverageStart and coverageEndExclusive (civil), events. Bound UTF-8 payload, date coverage and event count; suggested caps 64 KiB, 90 days and 250 items; if coverage cannot be complete, explicitly report unavailable instead of publishing truncated data. Validate exact field allowlists, date/zone/instant validity, size before parsing, clock skew, identity and duplicates. Schema/limits require approval first.
- Items: stable opaque producer-owned ID (not title/date or private primary key), coarse type, approved generic display label, all-day civil start/end-exclusive or explicit UTC timed start/end. No notes, locations, URLs, reminders, credential fields or sensitive financial values. The two starting producers should use all-day markers only.
- Deduplicate by producer app ID + stable item ID. Republish full authoritative bounded snapshot on change/foreground, serialized with scoped Web Locks; omitted items disappear. Ignore out-of-order snapshots, reject malformed duplicates, expired snapshots and unsupported versions; revoke by deleting owner snapshot. Calendar never copies these events into IndexedDB, ICS backup, local event reminders, widget counts or drag/edit flows. Calendar shows separate labelled read-only source calendars; turning off a feed removes all its display rows immediately.
- Both apps must be same-origin and trusted. Namespaces are not security boundaries. No claims of cross-device sync, delivery after the producer closes or authenticated isolation.

**Approval needed:** confirm source apps, fields/privacy and expiry/coverage/limits, read-only UI and how stale/expired data is handled. Then obtain current full Money Map and Stubs source, build/test producer and consumer together, version the shared contract, and validate native standalone/embedded mode, exact key ownership, stale/replaced/deleted snapshots, malformed input, hidden/revoked sources, rollover, two tabs and legacy apps. Do not enable before tests pass.

## CAL-18 · Background push

Static GitHub Pages and an offline service worker cannot reliably run future alarm timers when Calendar is closed. Existing local reminders stay intact. Browser system notifications while the app is open are not background push.

**Recommended approach, subject to approval:** a separate authenticated minimal reminder-delivery backend using standard Web Push subscriptions and a durable scheduler. The app and existing service worker remain scoped to Calendar. No provider chosen and no infrastructure deployed.

- Opt-in from explicit Settings interaction; check secure context, platform/install support and browser permission. Explain that subscription endpoints and scheduled trigger instants leave this device. Keep private keys/secrets exclusively on the server, not GitHub Pages or public repos. No sharing before opt-in/authentication.
- Send a minimal schedule of opaque reminder IDs, trigger instants and subscription binding. No event titles, descriptions, locations, calendar names or financial information. Use authenticated, rate-limited and bounded API calls; avoid third-party trackers. Keep pending delivery state and short retention only. Define a policy for offline edits and stale schedules; they cannot be guaranteed to reach the server.
- Server deduplicates by subscription + reminder ID + generation, handles reschedules/deletes, expires stale deliveries and invalid subscriptions, and retries only within a defined delivery window. Never claim exact delivery. Local and server paths need coordinated deduplication (including multiple tabs/devices) and clear pending/error status.
- Service worker validates generic message shape and shows generic Calendar reminder notifications only. Notification click stays within the existing app scope. Permission denial leaves in-app reminders usable. Explicit revoke cancels server jobs and unsubscribes; show unsuccessful cancellation accurately, do not claim remote revocation while offline.
- Real-device tests: permission allowed/denied/revoked, installed iOS PWA and supported Android/desktop browsers, app closed, foreground, offline/resume, reschedule/delete, duplicated payload, expired jobs, subscription rotation, backend outage, uninstall and stale subscription. Test with synthetic data only.

**Approval needed:** backend/provider or self-hosted deployment, authentication/storage model, cost/retention, data leaving the device, offline semantics and device test access. Without an approved delivery architecture, do not create push subscriptions, change permissions or pretend to deliver background notifications. The existing service worker's offline cache and generic local notification clicks remain unchanged.
