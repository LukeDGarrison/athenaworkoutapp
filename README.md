# Lift

A simple workout tracker I built for myself after getting tired of paying a subscription for one. It runs in the browser, works offline, and installs to the iPhone home screen like a normal app. No account, no backend, no tracking. Your data stays on your device.

It's a single `index.html` plus a manifest and a service worker. No build step, no dependencies.

## Features

**Workouts and plans**
- Build workouts and group them into plans (like Push/Pull/Legs). A workout can live in more than one plan
- Collapse and reorder plans
- Set a default note per exercise for setup or tempo cues
- Body diagram (front and back) showing which muscles a workout or plan trains

**Logging**
- Weight (lbs), reps, and RIR for every set, plus warm-up sets and timed cardio
- Last session's numbers shown as you train. Check off an empty set to fill them in
- Switch, add, remove, or reorder exercises mid-session
- One note per session and one per exercise, saved to history
- Rest timer with adjustable presets and a three-ding sound
- Adjustable default sets per exercise

**Exercise library**
- 106 starter exercises (see [Getting started](#getting-started)), plus your own
- Multiple muscle tags per exercise (bench press is chest and shoulders, a pushdown is just triceps)
- Search by name or muscle group, and filter by muscle or equipment

**Progress**
- Personal records per exercise (best weight, estimated 1RM, and best single-set volume), searchable
- Estimated 1RM trend over time
- Month calendar with workout and weigh-in days
- Weekly working sets per muscle group
- Finished workouts, workouts per week (4 week average), and working sets and volume over the last 7 days
- Bodyweight tracking
- Session history you can edit or delete

## Getting started

It's static files, so any static host works (Cloudflare Pages, Netlify, GitHub Pages).

1. Put `index.html`, `manifest.json`, and `sw.js` in the same folder and host them over HTTPS.
2. Open the site in Safari on your iPhone.
3. Tap Share, then Add to Home Screen.
4. Open the app from your home screen. A fresh install has an empty library, so to load the starter exercises, save `builtin-exercises.json` to your phone and import it from Settings.

To try it locally, run `python3 -m http.server` in the folder and open `http://localhost:8000`. Opening `index.html` directly also works, but without offline mode.

## Your data

Everything is stored in the browser's `localStorage` on the device. It doesn't sync between devices, and clearing Safari's site data will wipe it.

**Back it up.** Use Export in Settings to save a JSON file, and Import to restore it.

- Import **replaces** everything on the device with the file's contents, after asking you to confirm. That includes the starter file, so import it before you log anything.
- The backup includes your exercise library, workouts, plans, sessions, bodyweight entries, and settings.
- It's plain JSON, so it's easy to read, diff, or script against.

## Data format

The backup is one JSON object. The main pieces:

| Key | What it holds |
|---|---|
| `exercises` | The exercise library: `id`, `name`, `muscles`, `equipment`, `custom` |
| `workouts` | Workout templates, each with a list of exercises and set counts |
| `plans` | Named groups of workout IDs |
| `sessions` | Logged workouts, each with its exercises, sets, and notes |
| `bodyweight` | Weigh-in entries |

Logged exercises point at the library through `exId`. Records and history are grouped by that ID, with a name match as a fallback. If you edit a backup by hand, keep each `exId` pointing at a real library `id`.

## Known limitations

- No background alerts. The rest timer sound only plays while the app is open. A web app on iOS can't reliably alert you from the background without a push server, and I wanted this to stay fully offline.
- No sync. Moving between devices is a manual export and import.
- Pounds only (maybe kilos later).

## Tech

Vanilla HTML, CSS, and JavaScript in a single file. State lives in one object saved to `localStorage`, and the UI re-renders from it. Old backups are migrated automatically on load.

## License

Personal project. Use it however you like.