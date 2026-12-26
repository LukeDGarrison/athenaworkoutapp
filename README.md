# Athena

A simple workout, food, and cardio tracker I built for myself after getting tired of paying a subscription for one. It runs in the browser, works offline, and installs to the iPhone home screen like a normal app. No account, no backend, no tracking. Your data stays on your device. The only thing that goes out is a barcode or brand search, when you ask for one.

It's an `index.html`, a `demeter/` folder for the food side, a manifest, and a service worker. No build step, and one bundled library, the barcode reader.

## Features

**Workouts and plans**
- Build workouts and group them into plans (like Push/Pull/Legs). A workout can live in more than one plan
- Collapse and reorder plans
- Set a default note per exercise for setup or tempo cues
- Body diagram (front and back) showing which muscles a workout or plan trains

**Logging**
- Weight (lbs), reps, and RIR for every set, plus warm-up sets and timed cardio
- Last session's numbers shown as you train. Check off a set to fill in whatever you left blank
- Progression suggestions based on your target reps and last session. Tap Use to fill them in
- New records marked as you check off sets
- Finish summary before anything is saved, with the option to keep training or discard
- Switch, add, remove, or reorder exercises mid-session
- One note per session and one per exercise, saved to history
- Rest timer with adjustable presets, optional rest time per exercise, and a three-ding sound that plays over your music
- Adjustable default sets per exercise

**Exercise library**
- 106 starter exercises (see [Getting started](#getting-started)), plus your own
- Multiple muscle tags per exercise (bench press is chest and shoulders, a pushdown is just triceps)
- Listed by what you did most recently, with exercises you haven't done after that, A to Z
- Search by name or muscle group, and filter by muscle or equipment
- Tap an exercise name (here or mid-workout) for its records, trend, past sessions, rest time, and weight step

**Progress**
- Personal records per exercise (best weight, estimated 1RM, best single-set volume, reps for unweighted exercises, and longest time for cardio), searchable
- Estimated 1RM trend over time
- Month calendar with workout and weigh-in days
- Weekly working sets per muscle group
- Finished workouts, workouts per week (4 week average), and working sets and volume over the last 7 days
- Bodyweight tracking
- Session history with workout length, which you can edit or delete

**Suggestions**

These need a target like `8-12` or `5` in the routine, plus at least one finished session.
- Every set hit the top of the range: add weight (5 lb by default, adjustable per exercise)
- In the range: same weight, one more rep
- Average reps under the range two sessions in a row: about 10% lighter
- Set an exercise's weight step to 0 to turn them off

**Food** (Today tab)
- Type `2 eggs, 1 cup rice, 6 oz chicken`, check the matches, and log them all at once
- Search 13,000+ USDA foods offline, with 368 everyday ones under plain names
- Scan a barcode with the camera, a photo, or by typing the number. The first time, you check it against the label. After that it works offline
- No signal? Keep the scan and look it up later, or copy the label right then
- Search brands online from the same search box
- One-tap repeats, quick-add calories, your own foods from a label, and recipes from a pasted ingredient list
- `?` means a food doesn't list that nutrient. `+` after a total means at least that much

**Cardio and weight goals**
- Finished workouts show up on Today by themselves, with estimated calories. Log other cardio by hand
- Set a goal weight with a pace or a date. Pick your calories and it works out the cardio, or pick your cardio and it works out the calories
- Calories only count what a workout adds to a normal day, so they run lower than a treadmill or watch shows
- If Finish was tapped hours late, lifting time is estimated from your sets and marked so you can fix it
- Calorie burn is an estimate. If your weight isn't moving as planned after 3 or 4 weeks, adjust

## Getting started

It's static files, so any static host works (Cloudflare Pages, Netlify, GitHub Pages).

1. Put `index.html`, `manifest.json`, `sw.js`, and the `demeter` folder in the same folder and host them over HTTPS.
2. Open the site in Safari on your iPhone.
3. Tap Share, then Add to Home Screen.
4. Open the app from your home screen. A fresh install has an empty library, so to load the starter exercises, save `builtin-exercises.json` to your phone and import it from Settings.

To try it locally, run `python3 -m http.server` in the folder and open `http://localhost:8000`. Opening `index.html` directly also works, but without offline mode.

## Your data

Everything is stored in the browser on the device: workouts in `localStorage`, food and cardio in IndexedDB. It doesn't sync between devices, and clearing Safari's site data will wipe it.

**Back it up.** Use Export in Settings to save a JSON file, and Import to restore it. The app reminds you if it's been two weeks.

- Import **replaces** everything on the device with the file's contents, after asking you to confirm. That includes the starter file, so import it before you log anything.
- The backup includes your exercise library, workouts, plans, sessions, bodyweight entries, food log, foods and recipes, cardio, weight goal, and settings.
- Backups from before food was added still work. They replace your workouts and leave your food log alone.
- If saved data ever can't be read, the app keeps the original and lets you export it instead of overwriting it.
- The optional USDA key is left out of backups, so you'd paste it in again on a new phone.
- It's plain JSON, so it's easy to read, diff, or script against.

## Data format

The backup is one JSON object. The main pieces:

| Key | What it holds |
|---|---|
| `exercises` | The exercise library: `id`, `name`, `muscles`, `equipment`, `custom`, `rest` (seconds, 0 for default), `step` (pounds) |
| `workouts` | Workout templates, each with a list of exercises and set counts |
| `plans` | Named groups of workout IDs |
| `sessions` | Logged workouts, each with its exercises, sets, notes, and finish time (`endedAt`) |
| `bodyweight` | Weigh-in entries |
| `demeter` | Food log, foods and recipes, cardio, weight goal, and scans waiting to be looked up |

Logged exercises point at the library through `exId`. Records and history are grouped by that ID, with a name match as a fallback. If you edit a backup by hand, keep each `exId` pointing at a real library `id`.

## Known limitations

- No background alerts. The rest timer sound only plays while the app is open. A web app on iOS can't reliably alert you from the background without a push server, and I wanted this to stay fully offline.
- Silent mode mutes the rest timer sound. That's the cost of not pausing your music.
- No sync. Moving between devices is a manual export and import.
- Barcode and brand numbers are typed in by volunteers, and some are wrong. That's why the app asks you to check the label.
- Pounds only (maybe kilos later).

## Tech

Vanilla HTML, CSS, and JavaScript. Workout state lives in one object saved to `localStorage`, and the UI re-renders from it. Old backups are migrated automatically on load. Food data comes from USDA FoodData Central, which is public domain. Barcodes and brands come from [Open Food Facts](https://world.openfoodfacts.org) (Open Database License), plus USDA's branded foods if you add a free key. Barcodes are read on the phone by [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (MIT). Exercise calories use the ACSM formulas and the 2024 Compendium of Physical Activities.

## License

Personal project. Use it however you like.