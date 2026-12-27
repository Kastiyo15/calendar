# Calendar data contract v1 (CAL-3)

This document describes the new internal application data API, not the public MySpace widget or event-sharing contracts. Calendar remains local-first and independent. No user data is seeded.

## Storage structure

Database: `myspace-app-calendar`. Physical IndexedDB version: 1. Record/backup schema: 1. These versions are independent of app release 1.0.0; the public manifest contract remains v1.

| Store | Key | Purpose and indices |
| --- | --- | --- |
| calendars | UUID v4 | Calendar names, colours, description and optional external identifier |
| events | UUID v4 | Calendar-owned events; indexed by calendarId, all-day start/end dates and timed start/end UTC instants |
| exceptions | UUID v4 | Cancel or override a series occurrence; indices seriesId and unique [seriesId, occurrenceKey] |
| meta | state | Schema version and monotonic local commit revision |
| recovery | latest | At most one previous snapshot from a confirmed replacement |

Each record has `schemaVersion`, `revision`, `createdAt`, `updatedAt`. IDs are immutable lowercase UUIDs, generated through crypto.randomUUID. UI preferences stay in the existing namespaced Core local store, not in the record database. Calendar colours are independent of theme tokens. There is no dependency on sibling-app storage, backend, network or credentials.

Initial v1 creation is a single versionchange transaction. CAL-2 held only UI preferences, so there is no historical record database to migrate. Later schema migrations must be explicit, validate and snapshot old data before modifying it, and preserve IDs. Unknown physical layouts, unsupported versions, malformed records or metadata fail closed; they are not silently replaced. Old connections close on versionchange. Never clear a whole browser origin.

## Record shapes

Drafts have the fields below. Builders fill explicit optional defaults; storage adds metadata on commit. Exact allowlists reject unexpected fields and credentials.

- **Calendar:** id, name, color (six-digit hex), description, external (null or source/sourceId, optional calendarSourceId).
- **Event:** id, calendarId, title, description, location, timing, recurrence, reminders, external. Each calendar reference must exist.
- **Exception:** id, seriesId, occurrenceKey, kind (cancel/override), override (null for cancellation, or full occurrence title, description, location, timing, reminders). The series must be recurring; original occurrence identity cannot change. Moving an occurrence changes the override timing, not its key. This is separate from the master series.
- **Reminder:** id, minutesBefore (0–525600), with independent UUID. CAL-10 adds foreground delivery and opt-in system notifications; record schema unchanged.

Text lengths and list sizes are bounded by model.js. Calendars with events and series with exceptions cannot be deleted by an ordinary remove operation. Recurrence/timing edits of a series with exceptions are refused until CAL-8 defines explicit series-edit policies. Reference checks and unique occurrence indices run in the same write transaction.

## Dates, zones and recurrence

- Gregorian civil dates: YYYY-MM-DD, years 0001–9999. One-day all-day event `startDate=2026-12-26`, `endDateExclusive=2026-12-27`. No UTC conversion is applied to these dates. All date formatting uses explicit UTC for the civil value, so the date stays stable in different device zones. Multi-day boundaries use the same half-open convention.
- Timed events: IANA timeZone, canonical local start/end (YYYY-MM-DDTHH:mm:ss), canonical UTC instants (YYYY-MM-DDTHH:mm:ss.sssZ), plus start/end disambiguation choices (reject/earlier/later). End instant must be greater than start instant, including folds. No offsets are guessed from browser-local time.
- On write/import, local time and UTC instant must match a round trip through Intl. On read, stored instants and wall times are retained even if the installed IANA data has changed; a later edit/import may require explicit time-zone review. UTC instants support sorting independently of event zone. All-day events never have an instant or time-zone field.
- Local civil-time utility rejects nonexistent transition times and requires an explicit choice for ambiguous repeated times. For recurring appointments later, advance original local dates, then resolve in the event zone. The test demonstrates a 09:00 London appointment remains at 09:00 across a DST boundary even though elapsed UTC time is 23 hours.

The implementation uses the browser's IANA/Intl data, without an external library or runtime requests. We evaluated dependency options, but none were available locally; CAL-3 does not expand recurrence or parse ICS. Offset candidate discovery samples modern transition regimes hourly in a five-day window and checks round trips, including half-hour transitions and skipped civil days. Exotic historical sub-hour transition regimes are not exhaustively guaranteed. Consider a pinned Temporal or dedicated date/recurrence library when implementing CAL-8/11.

Recurrence uses structured fields: frequency daily/weekly/monthly/yearly, interval, weekStart, byDay (weekday or ordinal weekday), byMonthDay, byMonth, bySetPos, end (never/count/until). Until is inclusive: civil date for all-day, UTC instant for timed. CAL-8 expands this subset into occurrence keys anchored to the series' original civil date or local datetime; DTSTART remains the first occurrence. Missing civil dates and nonexistent local endpoints are skipped; future folds prefer the earlier exact instant unless a later choice is stored. COUNT covers emitted occurrences, including DTSTART. Recurrence-compatible storage existed since CAL-3; CAL-8 validates exact membership, applies cancellations and moved overrides, and supports atomic series splitting. CAL-11 imports/exports this supported RRULE/EXDATE subset and individual RECURRENCE-ID overrides; unsupported RFC 5545 recurrence features are refused.

Default display conventions: en-GB, Monday week start, 24-hour time. Date helpers accept a locale and week-start override; current Settings values are informational until the preference controls are built.

## Repository API

Import from `js/data/storage.js`; model builders from `js/data/model.js`; civil/time-zone helpers from `js/data/dates.js`.

```js
const repo = await openCalendarRepository();
const draft = makeCalendar({name: 'Personal', color: '#6E91D2'});
const calendar = await repo.save('calendars', draft);
const timing = allDayTiming('2027-01-01', '2027-01-02');
const eventDraft = makeEvent({calendarId: calendar.id, title: 'New event', timing});
const event = await repo.save('events', eventDraft);
const updated = await repo.save('events', {...eventDraft, title: 'Renamed'}, {
  expectedRevision: event.revision
});
const page = await repo.page('events', {limit: 100});
if (page.nextAfter) {
  await repo.page('events', {
    afterId: page.nextAfter, expectedRevision: page.revision, limit: 100
  });
}
await repo.remove('events', updated.id, {expectedRevision: updated.revision});
repo.close();
```

Use a fresh draft for create (expectedRevision null). Edits require the record revision originally read, not a wall-clock timestamp; preserve the draft ID. Record writes are individually transactionally committed, referential integrity is checked, and stale writes are refused with a code. Pagination is bounded and revision-bound; restart if the data changes. Page ordering is by primary key, not chronological. CAL-4 adds `queryDateWindow({startDate,endDateExclusive,startInstant,endInstant})`, which uses existing start/end indexes, a half-open overlap filter, and an atomic readonly transaction for calendar metadata and matching events. The UI projects timed events into the device display zone and clips them to visible dates. The UTC query bounds include two-day padding; spans are bounded to 62 civil/66 UTC days, the smaller index scan is capped at 50,000 candidates, and a query refuses more than 5,000 matching events rather than truncating. The Month view refreshes on focus/visibility and ignores stale responses; CAL-5 adds live editing, a content-free committed-change broadcast and `listCalendars()`, a bounded readonly transaction returning `{records,revision}`. Editors use revision-checked writes and preserve metadata not exposed in the form. CAL-5 through CAL-8 change no physical or logical database version. CAL-6 Week/Day project the selected week/day from the same full-week month-grid query; their 24-hour wall-clock axis splits timed records at civil midnight and constant-offset period boundaries. Repeated intervals may share wall-clock positions but retain the exact original UTC instants; skipped intervals are marked unavailable. Visual lanes and slot drafts are presentation only; the repository and revision-checked event editor remain authoritative. Calendar visibility is a separate, local UI preference.

### Backup and recovery foundations

`exportBackup()` returns the Core v1 envelope containing only schema-validated calendar/event/exception records. `previewRestore(raw)` performs strict validation, app/schema checks and captures the local revision; no write happens. `restore(preview)` must only be invoked after explicit UI confirmation by its caller (CAL-11). It takes one transaction, refuses stale previews and corrupt recovery, saves the current snapshot, replaces records, and allocates a fresh revision for every restored record. The previous state is retained in the recovery store. `previewRecovery()` returns a revision-bound restore preview. CAL-11 provides the explicit UI preview and confirmation; CAL-12 provides independent opted-in INF-7 metadata publication.

The current snapshot/backup cap is 20 MiB with at most 1,000 calendars, 50,000 events, and 50,000 exceptions. Ordinary writes are separate records; if a dataset exceeds the export limit, export/restore is refused rather than truncated. Preserve recovery/export before increasing these bounds. A tzdata mismatch can be exported losslessly but a strict import is refused for review, not silently shifted.

Error codes include invalid-record, missing-calendar, conflict, referenced, series-has-exceptions, unreadable-data, unsupported-version, blocked, quota and storage-unavailable. A save resolves only after transaction completion. Local storage success does not imply remote sync.


## CAL-7/8 repository and display contracts
- `queryDateWindow` returns ordinary overlapping events, the cached recurring masters, calendar metadata, and exceptions from one revision-consistent readonly transaction. There is no new physical index or migration. The recurrence cache is invalidated by any commit revision; source records remain authoritative.
- `readEventRange` queries 62-day chunks of a maximum 366-day range, deduplicates stable projected IDs and refuses mixed revisions. Month/Week/Day and the lists use the same expansion and projection. Occurrences have a virtual view ID (`seriesId|occurrenceKey`), never a stored duplicate event record.
- `getSeriesContext(seriesId,key)` returns the master, validated occurrence, matching exception and data revision. `saveOccurrence` requires both master revision and matching exception revision (or null for creation). Overrides contain exactly title, description, location, timing and reminders; calendar is inherited. Cancellation stores an explicit exception at the original key.
- `changeSeries` requires the captured data and master revisions, supports delete-series/delete-following/split, truncates the prefix with an inclusive end or reduced count, creates the new series and moves matching later exceptions atomically. Selected overrides are subsumed by the newly edited start; incompatible future exception keys block the transaction. Generic master updates remain revision checked, and timing/repeat changes with existing exceptions are refused. Whole-series delete removes all associated exceptions in the same transaction.
- Exact occurrence membership is now required on exception saves and backup validation. Already stored invalid links fail visibly instead of being repaired or discarded. Schema version and physical database remain 1; no sample records or destructive migration.
- Work and output are bounded; a pathological long, count-limited timed series may exceed the 10,000 historical resolution limit. The UI reports range/calculation errors rather than showing incomplete data. The date engine caches sampled IANA offsets across nearby days without changing resolution policy.

## CAL-9 direct scheduling
- Projected records carry the stored event/master revision, plus the existing exception revision or null for a virtual occurrence. These are transient view tokens, not new persisted fields.
- `proposeDrag` is a pure calculation. All-day changes use civil-date deltas and an exclusive end; Month timed moves preserve the display-zone wall start and elapsed duration, while Week/Day endpoint changes snap to 15 minutes. Stored time zone is retained and UTC instants are authoritative; a new ambiguous or skipped snapped wall endpoint is refused. Exact unchanged endpoints retain their original fold choice; duration-preserving derived endpoints are converted back into the event zone with the exact fold choice where needed.
- `commitEventTiming` re-reads and compares the captured record/series/exception timing and revision, preserves all other fields, and calls the existing revision-checked repository transaction. Occurrence edits store or replace an override at its stable original key. No-op/cancelled gestures perform no write, no implicit all-day/timed conversion, and no new database/store/schema version. UI refresh/broadcast occurs after the transaction commits.

## CAL-10–12 additive contracts (database v1 unchanged)
- Reminder projection carries the existing reminder records through virtual occurrence expansion. The scheduler queries bounded chunks covering the longest supported lead time; it filters out records with no reminders before expansion, checks a revision-consistent cache and computes all-day starts at 09:00 in the display zone. It uses a five-minute grace window and private `myspace.app.calendar.reminders.v1` preferences plus a bounded `myspace.app.calendar.reminder-delivery.v1` ledger. Claim keys consist of stable view event ID, reminder ID and trigger instant, with expired entries pruned; no title or notes are persisted in the ledger. Preference changes and delivery claims serialize under the same Core app lock. Delivery is best-effort while open, not guaranteed background push.
- `parseICS` returns fresh calendar/event/exception drafts, with source=ics and external sourceId=UID on masters, stable original keys for exceptions, and explicit warnings. The preview captures the repository revision. `importCalendar(preview)` validates incoming drafts, linked exceptions, duplicate UID and combined snapshot limits; it atomically adds the new calendar and its records, captures the previous snapshot, and advances metadata. Every existing record retains its revision. Restores remain the prior atomic replace/recovery operation. Preferences, reminder claims and sharing state are intentionally absent from backups.
- ICS is a bounded, offline subset, not a complete RFC 5545 engine. Named TZIDs use valid browser IANA zones; floating times use the chosen display zone; skipped local times fail; ambiguous local ICS times choose first with warning. Export uses UTC for one-off timed events (optional Calendar zone hint), named TZID for recurring events, refuses a recurring later-fold choice, and folds UTF-8 lines at 75 octets. All-day VALARM timing maps the app's 09:00 anchor to the date-only event's midnight-relative ICS trigger. Back up with JSON for exact model fidelity. See README for supported/rejected semantics.
- CAL-12 local widget consent key `myspace.app.calendar.agenda-sharing.v1`, value yes, defaults missing/off. Core v1 private widget key `myspace.shared.widget.v1.calendar.agenda`, shape validated by pinned Core. Serial publish/remove locks use calendar/agenda-widget. Counts exclude hidden calendars. Expiry 15 minutes; data stays browser-local.
- INF-7 independent consent `myspace.app.calendar.recovery-sharing.v1` (yes or missing), private export request time `myspace.app.calendar.last-export-request.v1`, report `myspace.shared.recovery.v1.calendar`. Exact report fields: contractVersion=1, appId=calendar, reportedAt canonical UTC milliseconds, sync=local/attention/unknown, recovery=available/none/unknown/error, exportRequestedAt canonical UTC milliseconds or null. Lock `myspace-recovery-v1-calendar` matches the supplied INF-7 contract. Device-local metadata only, no uploaded backups or sync.

## CAL-14/15/17 local enhancements

- No IndexedDB or backup schema migration. Year view uses existing projected occurrence IDs, revision-consistent bounded reads and overlap semantics; monthly summary counts each occurrence overlapping that month once, including a spanning event in each month it occupies. A date indicator counts occurrences intersecting the civil day.
- `myspace.app.calendar.display.v1`: versioned small preference envelope with defaultView (month/week/day/year), weekendShading, monthTimes, compactMonth and swipeNavigation. Separate from the original sidebar preference. Explicit Web Lock read/modify/write; unreadable data is not overwritten.
- `myspace.app.calendar.event-templates.v1`: versioned private, bounded array (12 templates, 128 KiB encoded). Template UUID, title, location, description, allDay, relative inclusive end-date offset (0–365 days), start/end wall time and up to 20 unique reminder offsets. No original record/calendar ID, absolute date, recurrence, zone, credentials or references. Template data is device-local and not included in the existing records-only backup. The separate store supports explicit user save/remove and coordinated writes. Apply creates a draft, never an event commit.
- `myspace.app.calendar.agenda-detail.v1`: optional yes consent for additional aggregate stat; effective only with existing agenda widget consent. Turning off detail removes the prior detailed snapshot and republishes basic counts when coordination is available. Revoking agenda sharing clears both consents and removes the shared snapshot. No schema, widget ID, manifest, viewer-message or Core changes.


## CAL-16 read-only source

No new database stores, schema changes or record migrations. Calendar stores its display opt-in `myspace.app.calendar.feed.money-map.v1` (yes or absent), independently of Money Map's publisher consent. The base projection reads the validated bounded snapshot at `myspace.shared.events.v1.money-map` is read. Projections have stable IDs `feed:money-map:YYYY-MM-DD`, a separate source calendar and an explicit readOnly flag; never persist them or route them into edit, drag, export, backup, local reminders or agenda widget data. See PHASE-2-INTEGRATIONS.md.

Calendar v1.2.1 adds `myspace.app.calendar.feed.money-map.colour.v1` (validated #RRGGBB) independently of feed consent. The optional companion `myspace.shared.events.v1.money-map.details` is read only by the read-only payment panel, never persisted into Calendar data or an event projection. See PHASE-2-INTEGRATIONS.md.
