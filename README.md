<p align="center"><img src="assets/logo.svg" alt="Topluluk Takip logo" width="96"></p>

# Topluluk Takip ("Community Tracker")

A task, event and meeting tracker for a university student society's executive board. It runs **entirely in the
browser**: no server, no build step, no framework. Data lives in `localStorage`; when sync is configured it is also
mirrored to a private Firestore project so the whole board sees the same data on every device.

> **Private by design.** This repository contains code only — no names, no contacts, no sponsor or expense data.
> The deployed page requires a sign-in, and Firestore security rules allow access only to a hand-written list of
> board member accounts. A visitor can read the source but cannot reach any data.

> **Language:** The interface is in Turkish, since that is the society's working language.

> **License:** All rights reserved — see [LICENSE](LICENSE). The source is public for viewing only; it may not be
> copied, modified or redistributed.

## What it does

- **Tasks** — assignee, due date, status, free-form note, and soft dependencies ("this one waits for that one").
- **Events** — a detail page per event with progress, a countdown, and per-phase completion. Each event carries:
  - **Tasks**, optionally seeded from a template (workshop, large conference) dated backwards from the event day;
  - **Sponsors** and **Speakers** with a customisable pipeline, follow-up dates and owners. Reaching a positive
    status offers a checklist of follow-up tasks, asked once per record;
  - **Expenses** — quantity × unit price + VAT, who paid, with net / VAT / gross totals;
  - **Links & notes** — Drive folders, forms, posters.
- **Meetings** — type, date, optional time, attendance, agenda, decisions, and action items that become real tasks.
- **Calendar** — a month grid with events, meetings and task deadlines, plus a day panel.
- **Directory** — people and companies collected automatically from sponsor and speaker records, searchable, with
  clickable e-mail and phone.
- **Summary** — a KPI strip, overdue and upcoming work grouped by date, per-person workload, and what needs a follow-up.
- **Archive** — finished events are archived out of the lists without losing their records.
- **Quick add** (`N`), **global search** (`/` or `Ctrl+K`) and keyboard shortcuts for every tab.
- **Everything is configurable from inside the app** — event types, statuses, phases, sponsorship tiers, meeting
  types and the follow-up task templates all live in Settings, not in the code.

## Running it

Open `index.html`. That is the whole setup; it works offline and from the file system.

Sync is optional and off until `js/firebase-config.js` is filled in. Until then the app keeps everything in
`localStorage` and never shows a login screen.

## Tests

```
npm install
npm test
```

Unit tests run the real `index.html` in jsdom and drive the app the way a person would.

## Structure

```
index.html            shell: sidebar, views, dialogs
css/style.css         design system (single file)
js/store.js           data layer — the only file that knows where data is kept
js/app.js             summary, tasks, calendar, rendering and shared helpers
js/events.js          events, sponsors, speakers, expenses, record dialog
js/meetings.js        meetings, agenda, decisions, action items
js/lists.js           Settings > Lists (everything the user can customise)
js/quick.js           quick add, global search, keyboard shortcuts
js/extra.js           directory
js/sync.js            optional team sync (Firebase Auth + Firestore)
firebase/             Firestore security rules
tests/                node:test + jsdom
```
