'use strict';

// Food, cardio, and weight goals. Runs inside Athena's page and borrows its helpers ($, esc, toast, ask, render, ...).
//   fdb  what's saved here (IndexedDB, through store.js)     fv  which food screen is showing
//   db   Athena's saved workouts. Read only, except goal setup can add a weigh-in
// Taps use data-fa and typing uses data-ff, so they never reach Athena's own data-a and data-f handlers.
const Demeter = (() => {
const kc = n => n[0] === null ? '?' : Math.round(n[0]).toLocaleString();
const num = (v, dp = 2) => String(Calc.round(v, dp));
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayDate = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const shift = (k, n) => { const d = dayDate(k); d.setDate(d.getDate() + n); return dayKey(d); };
const dayLabel = k => k === dayKey() ? 'Today' : k === shift(dayKey(), -1) ? 'Yesterday' : dayDate(k).toLocaleDateString(undefined, { weekday:'short', month:'short', day:'numeric' });
const sum = (list, f) => list.reduce((n, x) => n + (f(x) || 0), 0);
const cal = v => Math.round(v).toLocaleString();

let fdb = null, fv = { t:'today', day:dayKey() }, foodsReady = false, broken = false, lastToday = dayKey(), barDay = '';
// ---------- saving ----------
const failed = e => { console.error(e); toast(e && e.name === 'QuotaExceededError' ? 'Not saved: storage is full. Export a backup.' : 'Not saved. Close and reopen Athena, then check your last entry.'); };
const put = (store, ...items) => Store.put(store, ...items).catch(failed);
const del = (store, ...keys) => Store.del(store, ...keys).catch(failed);
const saveSettings = () => put('kv', fdb.settings);
function foodsChanged() { Foods.setMine(fdb.foods); }
function usesChanged() {
  const since = shift(dayKey(), -90), m = new Map();
  for (const e of fdb.entries) if (e.day >= since && e.foodId) m.set(e.foodId, (m.get(e.foodId) || 0) + 1);
  Foods.setUses(m);
}

// ---------- entries ----------
const dayEntries = day => fdb.entries.filter(e => e.day === day);
const isDone = day => !!fdb.days.find(d => d.day === day)?.done;
function defaultMeal() {
  const m = fdb.settings.meals, h = new Date().getHours(), want = h < 4 ? 'Snacks' : h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 22 ? 'Dinner' : 'Snacks';
  return m.includes(want) ? want : m[Math.min(m.length - 1, h < 11 ? 0 : h < 16 ? 1 : 2)];
}
const makeEntry = (food, qty, unit, day, meal) => { const a = Calc.amount(food, qty, unit); return a && Store.cleanEntry({ day, meal, name:food.name, foodId:food.id, qty, unit, grams:a.grams, n:a.n, low:a.low }); };
function addEntries(list, msg) {
  list = list.filter(Boolean); if (!list.length) return;
  const now = Date.now(); list.forEach((e, i) => { e.at = new Date(now + i).toISOString(); });  // keeps them in the order you typed
  fdb.entries.push(...list); put('entries', ...list); usesChanged();
  toast(msg || `Logged ${list.length === 1 ? list[0].name : list.length + ' items'}`, () => { const ids = new Set(list.map(e => e.id)); fdb.entries = fdb.entries.filter(e => !ids.has(e.id)); del('entries', ...ids); usesChanged(); redraw(); });
}
// Logs an old entry again. Uses the food's current numbers if it still exists.
function again(e, day, meal) {
  const f = e.foodId && Foods.get(e.foodId);
  return f && makeEntry(f, e.qty, e.unit, day, meal) || Store.cleanEntry({ ...e, id:'', at:'', day, meal });
}
function recents(meal) {
  const since = shift(dayKey(), -45), m = new Map(), today = Date.now();
  for (const e of fdb.entries) {
    if (e.day < since) continue;
    const k = e.foodId || 'q:' + e.name + e.n[0], r = m.get(k) || { k, score:0 };
    r.e = e; r.score += Math.pow(.93, Math.max(0, (today - dayDate(e.day)) / 864e5)) * (e.meal === meal ? 2 : 1);
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => b.score - a.score).slice(0, 15);
}

// ---------- shared pieces ----------
const macroLine = n => `P ${Calc.show(n[1], 1)} · C ${Calc.show(n[2], 2)} · F ${Calc.show(n[3], 3)}`;
const amountLabel = (qty, unit) => `${num(qty)} ${esc(unit)}`.trim();
const backBtn = () => `<button class="btn sm ghost" data-fa="back">${ICONS.back} Back</button>`;
const nutrientTable = (n, low = []) => Calc.KEYS.map((_, i) => `<div class="nut"><span${i > 3 ? ' class="mute"' : ''}>${Calc.LABELS[i]}</span><b class="num">${n[i] === null ? '<span class="small">unknown</span>' : Calc.show(n[i], i, low) + (Calc.UNITS[i] ? ' ' + Calc.UNITS[i] : '')}</b></div>`).join('');
const mealChips = meal => `<div class="chips">${fdb.settings.meals.map(m => `<button class="chip ${m === meal ? 'on' : ''}" data-fa="meal" data-m="${esc(m)}">${esc(m)}</button>`).join('')}</div>`;
const unitOptions = (food, unit) => Calc.units(food).map(u => `<option value="${esc(u[0])}" ${u[0] === unit ? 'selected' : ''}>${esc(u[0])}${u[1] && !(u[0] in Calc.MASS) ? ` (${num(u[1], u[1] < 10 ? 1 : 0)} g)` : ''}</option>`).join('');
const foodSub = f => { const u = Calc.units(f)[0], a = Calc.amount(f, 1, u[0]); return `${kc(a.n)} cal · ${esc(u[0])}${f.brand ? ' · ' + esc(f.brand) : ''} · ${Foods.sourceLabel(f)}`; };
const foodItem = (f, a = 'food', extra = '') => `<button class="item" data-fa="${a}" data-id="${esc(f.id)}" ${extra}><span class="sp"><b>${esc(f.name)}</b><span class="small" style="display:block">${foodSub(f)}</span></span></button>`;

// Rows of "amount + matched food", used for typed logging and recipes
const rowN = r => r.food && Calc.amount(r.food, r.qty, r.unit);
function rowHtml(r, i) {
  const a = rowN(r);
  return `<div class="exercise">
    <div class="row" style="align-items:flex-start"><div class="sp"><b>${r.food ? esc(r.food.name) : 'No match for "' + esc(r.name) + '"'}</b>
      <div class="small">${r.raw && r.food ? 'You typed: ' + esc(r.raw) : ''}${r.food?.usda && !r.sure ? '<br>' + esc(r.food.usda) : ''}${r.note ? '<br>' + esc(r.note) : ''}</div></div>
      ${r.sure ? '' : '<span class="pill flag">Check this</span>'}<b class="num" id="rk${i}">${a ? kc(a.n) : ''}</b></div>
    <div class="rowamt">${r.food ? `<input type="number" inputmode="decimal" step="any" min="0" data-ff="rowqty" data-i="${i}" value="${num(r.qty, 3)}" aria-label="Amount"><select data-ff="rowunit" data-i="${i}" aria-label="Unit">${unitOptions(r.food, r.unit)}</select>` : ''}
    <button class="btn sm ghost" data-fa="rowalt" data-i="${i}">${r.food ? 'Change' : 'Find a food'}</button><button class="btn sm ghost" data-fa="rowdel" data-i="${i}" aria-label="Remove ${esc(r.name)}">✕</button></div>
    ${fv.alt === i ? `<div style="margin-top:10px"><input data-ff="altq" data-i="${i}" value="${esc(fv.altq ?? r.name)}" placeholder="Search foods" autocomplete="off"><div id="alts">${altHtml(i)}</div></div>` : ''}
  </div>`;
}
const altHtml = i => Foods.search(fv.altq ?? fv.rows[i].name, 8).map(f => foodItem(f, 'rowpick', `data-i="${i}"`)).join('') || '<div class="empty">Nothing found</div>';
const rowsTotal = () => Calc.total(fv.rows.map(rowN).filter(Boolean));
function readRows(text, raw) { fv.alt = null; return Foods.read(text, raw); }

// ---------- calories burned ----------
// Weigh-ins, workouts, and cardio sets come straight from Athena each time, so edits there show up here and nothing is copied.
const help = { isCardio:e => isCardioExercise(e), parseTime:t => parseTime(t) };
const weighIns = () => db.bodyweight.map(b => ({ day:dayKey(new Date(b.date)), lb:Number(b.weight) })).filter(w => !w.day.includes('NaN'));
const trendNow = () => Energy.trend(weighIns());
const lbOn = (tr, day) => (tr.findLast(x => x.day <= day) || tr[0])?.trend || 0;
const tweakOf = id => fdb.tweaks.find(t => t.id === id);
function readSession(s, lb) {
  const r = Energy.fromSession(s, help, tweakOf(s.id)); r.net = Energy.lifting(r.minutes, lb);
  for (const c of r.cardio) c.est = Energy.cardio(c, lb);
  return r;
}
const person = (lb, p = fdb.settings.profile) => p && lb && { ...p, lb, age:new Date().getFullYear() - p.born };
function dayBurn(day, tr) {
  const lb = lbOn(tr, day), who = person(lb), own = fdb.cardio.filter(c => c.day === day).map(c => ({ ...c, est:Energy.cardio(c, lb) }));
  const sessions = db.sessions.filter(s => dayKey(new Date(s.date)) === day).map(s => readSession(s, lb)), theirs = sessions.flatMap(s => s.cardio);
  const base = who ? Energy.baseline(who) : 0, lift = sum(sessions, s => s.net), cardio = sum([...own, ...theirs], c => c.est.net);
  return { lb, own, sessions, base, lift, cardio, total:base ? base + lift + cardio : 0 };
}
// Average lifting burn per day over the last 4 weeks, or since your first workout if that's sooner
function liftAvg(tr) {
  const from = shift(dayKey(), -27), days = db.sessions.map(s => [dayKey(new Date(s.date)), s]).filter(x => x[0] >= from && x[0] <= dayKey());
  if (!days.length) return 0;
  const first = db.sessions.reduce((m, s) => { const k = dayKey(new Date(s.date)); return k < m ? k : m; }, dayKey());
  const span = Math.min(28, Math.max(7, Math.round((dayDate(dayKey()) - dayDate(first)) / 864e5) + 1));
  return sum(days, ([k, s]) => readSession(s, lbOn(tr, k)).net) / span;
}
function goalPlan(tr) {
  const g = fdb.settings.goal, who = person(lbOn(tr, dayKey()));
  return g && who ? Energy.plan({ ...who, liftAvg:liftAvg(tr), eat:g.eat, today:dayKey(), goal:g }) : null;
}
// What to aim for today. A weight goal sets calories and cardio. Without one, it's whatever is in Settings.
function targets(tr) {
  const T = { ...fdb.settings.targets, cardio:0, perMin:0, minutes:0 }, p = T.plan = goalPlan(tr);
  if (p && !p.blocked) Object.assign(T, { kcal:Math.round(p.eat / 10) * 10, cardio:p.cardio, perMin:p.perMin, minutes:Math.ceil(p.minutes - .01) });
  return T;
}

// ---------- today ----------
function vToday() {
  const day = fv.day, list = dayEntries(day), t = Calc.total(list), tr = trendNow(), b = dayBurn(day, tr), T = targets(tr), eaten = t.n[0] || 0, left = T.kcal - eaten, g = fdb.settings.goal;
  const meals = [...new Set([...fdb.settings.meals, ...list.map(e => e.meal)])];
  const bar = (label, i, target) => `<div><div class="small">${label}</div><b class="num">${Calc.show(t.n[i] ?? 0, i, list.length ? t.low : [])}</b><span class="small num">${target ? ' / ' + target : ''} g</span>${target ? `<div class="progress"><i style="width:${Math.min(100, (t.n[i] || 0) / target * 100)}%"></i></div>` : ''}</div>`;
  return `<div class="page-header"><button class="btn sm ghost" data-fa="day" data-d="-1" aria-label="Previous day">${ICONS.back}</button><button class="day sp" data-fa="today" style="text-align:center"><h1>${dayLabel(day)}</h1></button><button class="btn sm ghost" data-fa="day" data-d="1" aria-label="Next day" ${day >= shift(dayKey(), 1) ? 'disabled' : ''}>${ICONS.next}</button></div>
  ${fdb.skipped ? `<div class="card" style="border-color:var(--warm-border)"><h2>${fdb.skipped} saved item${fdb.skipped === 1 ? '' : 's'} couldn't be read</h2><p class="mute">Nothing was deleted, but ${fdb.skipped === 1 ? 'it isn\'t' : 'they aren\'t'} shown or included in backups.</p></div>` : ''}
  <div class="card">
    ${T.kcal ? `<div class="row"><div class="sp"><div class="big">${cal(Math.abs(left))}</div><div class="mute">calories ${left < 0 ? 'over' : 'left'}</div></div><div style="text-align:right"><b class="num" style="font-size:18px">${cal(eaten)}</b><div class="small num">of ${T.kcal.toLocaleString()} eaten</div></div></div>
      <div class="progress ${left < 0 ? 'over' : ''}"><i style="width:${Math.min(100, eaten / T.kcal * 100)}%"></i></div>`
    : `<div class="big">${cal(eaten)}</div><div class="mute">calories eaten</div>`}
    <div class="macros">${bar('Protein', 1, T.protein)}${bar('Carbs', 2, T.carbs)}${bar('Fat', 3, T.fat)}</div>
    ${list.length ? `<details id="allnut" style="margin-top:8px" ${openIds.has('allnut') ? 'open' : ''}><summary class="dsum">All nutrients</summary>${nutrientTable(t.n, t.low)}${t.low.length ? '<div class="small" style="margin-top:8px">+ means at least this much. Some foods don\'t list that nutrient.</div>' : ''}</details>` : ''}
  </div>
  ${g ? T.plan?.blocked ? `<div class="card" style="border-color:var(--warm-border)"><h2>Your weight goal needs a look</h2><p class="mute">${esc(T.plan.blocked)}</p><button class="btn sm" data-fa="goal">Open goal</button></div>` : !T.plan ? `<div class="card"><h2>Log your weight</h2><p class="mute">Your goal needs a weigh-in to work from.</p><button class="btn sm" data-fa="goal">Open goal</button></div>` : ''
    : `<div class="card"><h2>Have a weight goal?</h2><p class="mute">Get a daily calorie and cardio target based on your weight, your workouts, and how fast you want to get there.</p><button class="btn sm" data-fa="goal">Set a goal</button></div>`}
  <div class="row" style="margin-bottom:12px"><button class="btn sp" style="padding:13px 16px" data-fa="add">${ICONS.plus} Food</button><button class="btn" style="padding:12px 16px" data-fa="scan" aria-label="Scan a barcode">${SCANICON}</button><button class="btn alt sp" style="padding:13px 16px" data-fa="cardio">${ICONS.plus} Cardio</button></div>
  ${scansCard(day)}
  ${moveCard(b, T)}
  ${meals.map(m => mealCard(m, list.filter(e => e.meal === m), day)).join('')}
  ${b.total ? burnCard(b, eaten, list.length, day) : ''}
  ${list.length ? `<div class="card"><div class="row"><div class="sp"><h2>${isDone(day) ? 'Day complete' : 'Logged everything?'}</h2><div class="small">Marking full days will help work out your real calorie burn later.</div></div><button class="btn sm ${isDone(day) ? '' : 'ghost'}" data-fa="done" aria-pressed="${isDone(day)}">${isDone(day) ? '✓ Complete' : 'Mark complete'}</button></div></div>` : ''}
  ${list.length && day !== dayKey() ? `<button class="btn ghost block" data-fa="copyday">Copy this whole day to today</button>` : ''}`;
}
function mealCard(m, list, day) {
  const t = Calc.total(list), y = list.length ? [] : dayEntries(shift(day, -1)).filter(e => e.meal === m);
  return `<div class="card"><div class="row"><h2 class="sp">${esc(m)}</h2>${list.length ? `<b class="num">${kc(t.n)}</b>` : ''}<button class="btn sm alt" data-fa="add" data-m="${esc(m)}" aria-label="Add to ${esc(m)}">+</button></div>
    ${list.length ? `<div class="small num" style="margin:2px 0 8px">${macroLine(t.n)}</div>` : ''}
    ${list.map(e => `<button class="item" data-fa="entry" data-id="${e.id}"><span class="sp"><b>${esc(e.name)}</b><span class="small" style="display:block">${e.unit ? amountLabel(e.qty, e.unit) : 'Quick add'}</span></span><span class="num">${kc(e.n)}</span></button>`).join('')}
    ${y.length ? `<button class="btn sm ghost" style="margin-top:10px" data-fa="copymeal" data-m="${esc(m)}" data-from="${shift(day, -1)}" data-to="${day}">Same as ${day === dayKey() ? 'yesterday' : 'the day before'} (${kc(Calc.total(y).n)} cal)</button>` : ''}
    ${list.length && day !== dayKey() ? `<button class="btn sm ghost" style="margin-top:8px" data-fa="copymeal" data-m="${esc(m)}" data-from="${day}" data-to="${dayKey()}">Copy to today</button>` : ''}</div>`;
}
// Cardio and lifting for the day, with what's left of the cardio target
const actLabel = c => { const t = Energy.type(c.type); return [t.name, c.mph && !c.miles ? num(c.mph, 1) + ' mph' : '', c.incline ? num(c.incline, 1) + '% incline' : '', c.watts ? c.watts + ' W' : '', c.effort ? c.effort.toLowerCase() : ''].filter(Boolean).join(', '); };
const guessNote = (c, est) => est.sure ? '' : c.type === 'walk' || c.type === 'run' ? `guessing ${num(est.mph, 1)} mph` : `guessing ${(c.effort || Energy.defaultEffort(Energy.type(c.type))).toLowerCase()} effort`;
function moveCard(b, T) {
  const left = Math.max(0, T.cardio - b.cardio), mins = T.perMin ? Math.ceil(left / T.perMin - .01) : 0, kcalOf = v => b.lb ? cal(v) : '?';
  const row = (attrs, name, sub, v, flag) => `<button class="item" ${attrs}><span class="sp"><b>${esc(name)}</b><span class="small" style="display:block">${sub}</span></span>${flag ? `<span class="pill flag">${flag}</span>` : ''}<span class="num">${kcalOf(v)}</span></button>`;
  const rows = [...b.own.map(c => row(`data-fa="editcardio" data-id="${c.id}"`, Energy.type(c.type).name, [num(c.minutes, 0) + ' min', c.miles ? num(c.miles) + ' mi' : '', actLabel(c).split(', ').slice(1).join(', '), guessNote(c, c.est)].filter(Boolean).join(' · '), c.est.net)),
    ...b.sessions.flatMap(s => [
      ...s.cardio.map(c => row(`data-fa="sescardio" data-id="${esc(s.id)}" data-k="${esc(c.key)}"`, c.name, [c.minutes ? num(c.minutes, 0) + ' min' : 'no time logged', 'from ' + esc(s.name), guessNote(c, c.est)].filter(Boolean).join(' · '), c.est.net)),
      ...(s.sets ? [row(`data-fa="seslift" data-id="${esc(s.id)}"`, s.name, `Lifting · ${num(s.minutes, 0)} min${s.why === 'yours' ? ', set by you' : ''}`, s.net, s.why === 'long' || s.why === 'none' ? 'Check time' : '')] : [])])];
  return `<div class="card"><div class="row"><h2 class="sp">Cardio & workouts</h2>${rows.length ? `<b class="num">${kcalOf(b.cardio + b.lift)}</b>` : ''}</div>
    ${T.cardio >= 1 ? `<div class="row" style="margin-top:8px"><div class="sp"><b class="num" style="font-size:20px">${mins ? mins + ' min' : 'Done'}</b> <span class="mute">${mins ? 'of cardio left' : 'with cardio for the day'}</span></div><span class="small num">${T.minutes} min goal</span></div><div class="progress"><i style="width:${Math.min(100, b.cardio / T.cardio * 100)}%"></i></div><div class="small" style="margin-bottom:${rows.length ? 10 : 0}px">Based on ${esc(actLabel(fdb.settings.goal.act).replace(/^./, x => x.toLowerCase()))}</div>` : rows.length ? '<div style="height:8px"></div>' : ''}
    ${rows.join('') || (T.cardio >= 1 ? '' : '<div class="small" style="margin-top:4px">Workouts you finish show up here on their own.</div>')}
    ${!b.lb && rows.length ? '<div class="small" style="margin-top:8px">Log your weight on the Progress tab to see calories.</div>' : ''}</div>`;
}
function burnCard(b, eaten, logged, day) {
  const net = eaten - b.total, line = (l, v) => `<div class="nut"><span class="mute">${l}</span><b class="num">${v}</b></div>`;
  return `<details class="card" id="burn"><summary><span class="sp"><h2>Burned about ${cal(b.total)}</h2><span class="small">${!logged ? 'Tap to see how it adds up' : `${cal(Math.abs(net))} ${net < 0 ? 'under' : 'over'} what you burn${day === dayKey() ? ' so far' : ''}`}</span></span></summary>
    <div>${line('Normal day', cal(b.base))}${line('Lifting', cal(b.lift))}${line('Cardio', cal(b.cardio))}${line('Total', cal(b.total))}<div class="small" style="margin-top:8px">Workouts only count what they add on top of a normal day, so these run lower than a treadmill or watch shows.</div></div></details>`;
}

// ---------- cardio ----------
const NUMF = 'type="number" inputmode="decimal" step="any" min="0"';
const ACTF = { miles:'Distance, miles', mph:'Speed, mph', incline:'Incline, %', watts:'Average watts' };
function actFields(c, skip) {
  const t = Energy.type(c.type), fields = t.fields.filter(f => f !== skip);
  return `<label for="ctype">Activity</label><select id="ctype" data-ff="ctype">${Energy.TYPES.map(x => `<option value="${x.id}" ${x.id === t.id ? 'selected' : ''}>${x.name}</option>`).join('')}</select>
    ${t.efforts ? `<label>Effort</label><div class="chips" style="margin-top:0">${t.efforts.map(([e]) => `<button class="chip ${(c.effort || Energy.defaultEffort(t)) === e ? 'on' : ''}" data-fa="effort" data-e="${e}">${e}</button>`).join('')}</div>` : ''}
    ${fields.length ? `<div class="grid2">${fields.map(f => field('c' + f, ACTF[f] + (skip ? '' : ' (optional)'), c[f] || '', `data-ff="cnum" data-k="${f}" ${NUMF}`)).join('')}</div>` : ''}`;
}
function vCardio() {
  const c = fv.c, from = fv.src, lb = lbOn(trendNow(), fv.day), seen = new Set();
  const recent = from || c.id ? [] : fdb.cardio.slice().reverse().filter(x => { const k = [x.type, x.minutes, x.miles, x.mph, x.incline, x.watts, x.effort].join(); return !seen.has(k) && seen.add(k); }).slice(0, 5);
  const already = from || c.id ? [] : dayBurn(fv.day, trendNow()).sessions.flatMap(s => s.cardio);
  return `<div class="page-header">${backBtn()}<h2>${from ? esc(from.name) : c.id ? 'Edit cardio' : fv.day === dayKey() ? 'Add cardio' : 'Add to ' + dayLabel(fv.day)}</h2><span style="width:62px"></span></div>
  ${already.length ? `<div class="small" style="margin-bottom:12px">Already counted from your workout: ${already.map(x => `${esc(x.name)}${x.minutes ? ' ' + num(x.minutes, 0) + ' min' : ''}`).join(', ')}. No need to add ${already.length === 1 ? 'it' : 'them'} again.</div>` : ''}
  <div class="card">${from ? `<div class="mute">${c.minutes ? num(c.minutes, 1) + ' minutes' : 'No time logged'}, from ${esc(from.session)}. Adding speed or incline here makes the calories more accurate. It doesn't change the workout.</div>` : `<div>${field('cmin', 'Minutes', c.minutes || '', `data-ff="cnum" data-k="minutes" ${NUMF}`)}</div>`}
    ${actFields(c)}
    <div id="cest" style="margin-top:14px">${cardioEst(c, lb)}</div>
    <button class="btn block" style="margin-top:14px" data-fa="savecardio">${from || c.id ? 'Save' : 'Log it'}</button></div>
  ${from ? `<button class="btn sm ghost" data-a="opensession" data-id="${esc(from.id)}">See the workout</button>` : c.id ? `<button class="btn sm danger" data-fa="delcardio">Delete</button>` : ''}
  ${recent.length ? `<div class="section-label">Recent. Tap + to log the same again</div>${recent.map(x => `<div class="item"><span class="sp"><b>${Energy.type(x.type).name}</b><span class="small" style="display:block">${[num(x.minutes, 0) + ' min', x.miles ? num(x.miles) + ' mi' : '', actLabel(x).split(', ').slice(1).join(', ')].filter(Boolean).join(' · ')}</span></span><button class="btn sm alt" data-fa="cagain" data-id="${x.id}" aria-label="Log this again">+</button></div>`).join('')}` : ''}`;
}
function cardioEst(c, lb) {
  if (!lb) return '<div class="small">Log your weight on the Progress tab to see calories.</div>';
  const est = Energy.cardio(c, lb), v = Energy.speed(c), fast = c.type === 'walk' ? v > 6 : c.type === 'run' ? v > 14 : v > 35;
  if (!c.minutes) return '<div class="small">Enter the minutes to see calories.</div>';
  return `<b class="num" style="font-size:20px">${cal(est.net)}</b> <span class="mute">calories on top of a normal day</span>
    ${fast ? `<div class="small" style="color:var(--warm)">That works out to ${num(v, 1)} mph. Check the distance and time.</div>` : est.sure ? '' : `<div class="small">I'm ${guessNote(c, est)}.${c.type === 'walk' || c.type === 'run' ? ' Add a speed or distance for a better number.' : ''}</div>`}`;
}
const vLift = () => `<div class="page-header">${backBtn()}<h2>${esc(fv.s.name)}</h2><span style="width:62px"></span></div>
  <div class="card"><p class="mute" style="margin-top:0">${fv.s.why === 'long' ? `This workout ran over 3 hours, which usually means Finish was tapped late. I went with ${num(fv.s.minutes, 0)} minutes based on your ${fv.s.sets} sets.` : fv.s.why === 'none' ? `This workout has no end time, so I went with ${num(fv.s.minutes, 0)} minutes based on your ${fv.s.sets} sets.` : 'Time spent lifting, without the cardio.'} Changing it here doesn't change the workout.</p>
    ${field('lmin', 'Minutes of lifting', num(fv.s.minutes, 0))}<button class="btn block" style="margin-top:14px" data-fa="savelift">Save</button></div>
  <div class="inline-actions"><button class="btn sm ghost" data-a="opensession" data-id="${esc(fv.s.id)}">See the workout</button>${fv.s.why === 'yours' ? '<button class="btn sm ghost" data-fa="resetlift">Go back to the automatic time</button>' : ''}</div>`;
function saveTweak(id, change) {
  const t = Store.cleanTweak({ ...(tweakOf(id) || { id }), ...change }); fdb.tweaks = [...fdb.tweaks.filter(x => x.id !== id), t]; put('kv', t);
}

// ---------- weight goal ----------
const DAYS = [['1.2', 'Mostly sitting'], ['1.35', 'On my feet some'], ['1.5', 'On my feet most of the day'], ['1.7', 'Hard physical work']];
function openGoal() {
  const p = fdb.settings.profile, old = fdb.settings.goal, lb = db.bodyweight.at(-1)?.weight || '';
  const g = old ? { ...old, act:{ ...old.act } } : { weight:'', mode:'pace', pace:1, date:'', flex:'cardio', eat:'', minutes:30, act:{ type:'walk', mph:3.5, incline:5, miles:0, watts:0, effort:'' } };
  go({ t:'goal', day:dayKey(), p:p ? { lb, ft:Math.floor(p.height / 12), in:num(p.height % 12, 1), age:new Date().getFullYear() - p.born, sex:p.sex, factor:String(p.factor) } : { lb, ft:'', in:'', age:'', sex:'', factor:'1.2' }, g, c:g.act, avg:liftAvg(trendNow()) });
}
// Turns the form into planner input, or says what's missing
function goalInput() {
  const { p, g } = fv, n = v => Number(v) || 0, h = n(p.ft) * 12 + n(p.in), lb = n(p.lb), old = fdb.settings.goal;
  if (lb < 50 || lb > 900) return 'Enter your weight.'; if (h < 48 || h > 96 || n(p.in) >= 12) return 'Enter your height.'; if (n(p.age) < 13 || n(p.age) > 110) return 'Enter your age.'; if (!p.sex) return 'Pick a sex. The formula needs it.';
  if (n(g.weight) < 50 || n(g.weight) > 900) return 'Enter your goal weight.';
  if (g.mode === 'pace' && !n(g.pace) && Math.abs(n(g.weight) - lb) >= .5) return 'Enter how fast you want to get there.';
  const goal = { ...g, weight:n(g.weight), pace:n(g.pace), minutes:n(g.minutes), eat:n(g.eat), start:old && old.weight === n(g.weight) ? old.start : lb };
  return { lb, height:h, age:Math.round(n(p.age)), sex:p.sex, factor:n(p.factor), liftAvg:fv.avg, eat:goal.eat, today:dayKey(), goal };
}
function goalOut() {
  const i = goalInput(); if (typeof i === 'string') return `<div class="mute">${i}</div>`;
  const p = Energy.plan(i); if (p.blocked) return `<div class="mute">${esc(p.blocked)}</div>`;
  const end = p.weeks ? shift(dayKey(), Math.round(p.weeks * 7)) : '';
  return `<div class="row"><div class="sp"><div class="big">${cal(Math.round(p.eat / 10) * 10)}</div><div class="mute">calories a day</div></div><div class="sp"><div class="big">${Math.ceil(p.minutes - .01)}</div><div class="mute">min of cardio a day</div></div></div>
    <p class="mute">You burn about ${cal(p.idle)} a day before cardio${p.idle - p.base >= 1 ? `: ${cal(p.base)} on a normal day, plus ${cal(p.idle - p.base)} from lifting, averaged over your recent workouts` : ''}.${end ? ` At ${num(p.pace, 1)} lb a week, you'd get there in about ${Math.round(p.weeks)} week${Math.round(p.weeks) === 1 ? '' : 's'}, around ${dateLabel(dayDate(end))}.` : ' This keeps you where you are.'}</p>
    ${p.notes.map(n => `<div class="small" style="color:var(--warm);margin-top:6px">${esc(n)}</div>`).join('')}
    <div class="small" style="margin-top:8px">These are estimates. If your weight isn't moving like this after 3 or 4 weeks, adjust from there.</div>`;
}
function vGoal() {
  const { p, g } = fv, f = (o, k, label, attrs = NUMF) => field('g' + o + k, label, fv[o][k], `data-ff="gnum" data-o="${o}" data-k="${k}" ${attrs}`);
  const pick = (k, v, label) => `<button class="chip ${g[k] === v ? 'on' : ''}" data-fa="gset" data-k="${k}" data-v="${v}">${label}</button>`;
  return `<div class="page-header">${backBtn()}<h2>Weight goal</h2><span style="width:62px"></span></div>
  <div class="card"><h2>About you</h2><div class="grid2">${f('p', 'lb', 'Weight now, lb')}${f('p', 'age', 'Age')}${f('p', 'ft', 'Height, feet')}${f('p', 'in', 'Inches')}</div>
    <div class="grid2"><div><label for="gsex">Sex</label><select id="gsex" data-ff="sel" data-o="p" data-k="sex"><option value="">Pick one</option><option value="m" ${p.sex === 'm' ? 'selected' : ''}>Male</option><option value="f" ${p.sex === 'f' ? 'selected' : ''}>Female</option></select></div>
    <div><label for="gday">Day without a workout</label><select id="gday" data-ff="sel" data-o="p" data-k="factor">${DAYS.map(([v, l]) => `<option value="${v}" ${v === p.factor ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div></div>
  <div class="card"><h2>Goal</h2>${f('g', 'weight', 'Goal weight, lb')}
    <div class="chips">${pick('mode', 'pace', 'Set a pace')}${pick('mode', 'date', 'Set a date')}</div>
    ${g.mode === 'date' ? f('g', 'date', 'Reach it by', `type="date" min="${shift(dayKey(), 7)}"`) : f('g', 'pace', 'Pounds a week')}</div>
  <div class="card"><h2>How to get there</h2><div class="chips">${pick('flex', 'cardio', 'I pick calories')}${pick('flex', 'food', 'I pick cardio')}</div>
    ${g.flex === 'cardio' ? f('g', 'eat', 'Calories I want to eat a day') + '<div class="small" style="margin-top:6px">I\'ll work out the cardio. For gaining weight, I\'ll work out the calories.</div>' : f('g', 'minutes', 'Minutes of cardio a day') + '<div class="small" style="margin-top:6px">I\'ll work out the calories.</div>'}
    <h2 style="margin-top:18px">Cardio you'd do</h2>${actFields(g.act, 'miles')}</div>
  <div class="card" id="gout">${goalOut()}</div>
  <button class="btn block" data-fa="savegoal">Save goal</button>
  ${fdb.settings.goal ? '<button class="btn danger block" style="margin-top:8px" data-fa="delgoal">Remove goal</button>' : ''}`;
}
function refresh() {
  if ($('#gout')) $('#gout').innerHTML = goalOut();
  if ($('#cest')) $('#cest').innerHTML = cardioEst(fv.c, lbOn(trendNow(), fv.day));
}
// ---------- add food ----------
function vAdd() {
  return `<div class="page-header">${backBtn()}<h2>${fv.day === dayKey() ? 'Add food' : 'Add to ' + dayLabel(fv.day)}</h2><span style="width:62px"></span></div>
  <div class="row"><input id="q" data-ff="q" value="${esc(fv.q || '')}" placeholder="Search, or type 2 eggs, 1 cup rice" autocomplete="off" autocapitalize="none" enterkeyhint="search" aria-label="Search or type foods"><button class="btn" style="flex:none;padding:12px 14px" data-fa="scan" aria-label="Scan a barcode">${SCANICON}</button></div>
  ${mealChips(fv.meal)}
  <div id="results" style="margin-top:14px">${resultsHtml()}</div>`;
}
function readQuery() {
  const q = (fv.q || '').trim();
  fv.alt = null; fv.altq = undefined; fv.rows = [];
  if (!q) return;
  const rows = Foods.read(q);
  if (rows.length > 1 || rows[0] && rows[0].item.qty !== null) fv.rows = rows;
}
function resultsHtml() {
  const q = (fv.q || '').trim(), rows = fv.rows || [];
  if (!foodsReady) return '<div class="empty">Loading foods...</div>';
  if (!q) {
    const favs = fdb.settings.favs.map(Foods.get).filter(Boolean), rec = recents(fv.meal).filter(r => !fdb.settings.favs.includes(r.k));
    const lastOf = id => fdb.entries.findLast(e => e.foodId === id);
    const line = (e, f) => `<div class="item"><button class="pick" data-fa="${f || e.foodId && Foods.get(e.foodId) ? 'food' : 'again'}" data-id="${esc(f ? f.id : e.foodId)}" data-e="${esc(e?.id || '')}"><b>${esc(f ? f.name : e.name)}</b><span class="small" style="display:block">${e ? `${e.unit ? amountLabel(e.qty, e.unit) + ' · ' : ''}${kc(e.n)} cal` : foodSub(f)}</span></button>${e ? `<button class="btn sm alt" data-fa="again" data-e="${e.id}" aria-label="Log ${esc(e.name)} again">+</button>` : ''}</div>`;
    return `<div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn sm ghost" data-fa="quick">Quick add calories</button><button class="btn sm ghost" data-fa="newfood">New food</button><button class="btn sm ghost" data-fa="newrecipe">New recipe</button></div>
      ${favs.length ? `<div class="section-label">Favorites</div>${favs.map(f => line(lastOf(f.id), f)).join('')}` : ''}
      ${rec.length ? `<div class="section-label">Recent. Tap + to log the same amount</div>${rec.map(r => line(r.e)).join('')}` : favs.length ? '' : '<div class="empty">Foods you log show up here so you can add them again in one tap.</div>'}`;
  }
  let out = '';
  if (rows.length) {
    const bad = rows.some(r => !r.food), t = rowsTotal();
    out += `<div class="card"><div class="row"><h2 class="sp">${rows.length === 1 ? 'Is this right?' : 'Are these right?'}</h2><b class="num"><span id="rowsum">${kc(t.n)}</span> cal</b></div>${rows.map(rowHtml).join('')}<button class="btn block" data-fa="logrows" ${bad ? 'disabled' : ''}>${bad ? 'Fix or remove the missing one first' : rows.length === 1 ? 'Log it' : `Log all ${rows.length}`}</button></div>`;
    if (rows.length > 1) return out + `<button class="btn ghost block" data-fa="rowsrecipe">Save these as a recipe</button>`;
    out += '<div class="section-label">Or pick another</div>';
  }
  const found = Foods.search(rows.length ? rows[0].name : q);
  return out + (found.map(f => foodItem(f, rows.length ? 'rowpick' : 'food', 'data-i="0"')).join('') || '<div class="empty">Nothing found here. Try brands, or add it once and it\'s saved for good.</div>')
    + brandsHtml(q) + `<div class="inline-actions"><button class="btn sm ghost" data-fa="newfood">Add "${esc(q.slice(0, 30))}" as a new food</button></div>`;
}

// ---------- barcodes and brands ----------
const SCANICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 8V5a1 1 0 0 1 1-1h3M17 4h3a1 1 0 0 1 1 1v3M21 16v3a1 1 0 0 1-1 1h-3M7 20H4a1 1 0 0 1-1-1v-3M7.500 8.500v7M11 8.500v7M14 8.500v7M16.800 8.500v7"/></svg>';
const titleRow = t => `<div class="page-header">${backBtn()}<h2>${t}</h2><span style="width:62px"></span></div>`;
function vScan() {
  setTimeout(startScan);  // the video has to be on the page first
  return `${titleRow('Scan a barcode')}
  <div class="scanbox"><video id="cam" playsinline muted autoplay></video><i></i></div>
  <div class="mute" id="scanmsg" role="status" style="text-align:center;margin:10px 0 14px">Starting the camera...</div>
  <div class="row" style="margin-bottom:12px"><label class="btn ghost sp" style="margin:0;color:var(--ink-dim)">Use a photo<input type="file" accept="image/*" capture="environment" data-ff="photo" hidden></label><button class="btn ghost" id="scanlight" data-fa="light" aria-pressed="false" hidden>Light</button></div>
  <div class="card"><label for="bcode" style="margin-top:0">Or type the number under the bars</label><div class="row"><input id="bcode" inputmode="numeric" autocomplete="off" placeholder="0 16000 27528 7"><button class="btn" style="flex:none" data-fa="typed">Look up</button></div></div>`;
}
const scanSays = t => { const m = $('#scanmsg'); if (m) m.textContent = t; };
function startScan() {
  const v = $('#cam'); if (!v || Scanner.on && v.srcObject) return;
  Scanner.start(v, c => { navigator.vibrate?.(40); openCode(c); }).catch(e => {
    if (!v.isConnected) return; console.warn(e);
    scanSays(e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it when iOS asks, or check Settings > Apps > Safari > Camera. A photo or the number works too.' : e.name === 'NotFoundError' ? 'No camera here. Use a photo or type the number.' : e.message.startsWith('The barcode reader') ? 'The barcode reader isn\'t saved on this phone yet. Connect once and try again, or type the number.' : 'The camera didn\'t start. Use a photo or type the number.');
  });
  v.onplaying = () => { scanSays('Fill the box with the barcode and hold still'); const b = $('#scanlight'); if (b) b.hidden = !Scanner.hasLight(); };
}
// Replaces the current screen, so Back skips scanning and lookup
function swapTo(next) { next.from = fv.from; next.host = fv.host; fv = next; draw(false); }
const lastOfFood = id => fdb.entries.findLast(e => e.foodId === id);

// Your own copy opens right away, even offline. Anything new gets looked up, then checked against the label.
async function openCode(c, extra) {
  Scanner.stop(); const { day, meal, scanId } = fv, base = { day:day || dayKey(), meal:meal || defaultMeal(), scanId, code:c, ...extra }, mine = fdb.foods.find(f => f.barcode === c);
  if (mine) { const keep = fv; fv = keep.from || { t:'today', day:dayKey() }; return openFood(Foods.get(mine.id), lastOfFood(mine.id), base); }
  if (Sources.storeLabel(c)) return swapTo({ t:'lookup', state:'store', ...base });
  const here = { t:'lookup', state:'wait', ...base }; swapTo(here);
  let f = null, state = 'none';
  try { f = await Sources.lookup(c, fdb.settings.usdaKey); } catch (e) { state = e.why === 'busy' ? 'busy' : e.why === 'key' ? 'key' : 'offline'; }
  // A search result can know more than the barcode lookup does
  if (base.hit && (!f || f.n[0] === null)) f = base.hit;
  if (fv !== here || view.t !== 'food') { if (fv === here) here.state = f ? 'ready' : state, here.hit = f; return; }  // you moved on while it was looking
  f ? showFound(f) : (here.state = state, draw());
}
function showFound(f) {
  const { day, meal, scanId, code } = fv; f = { ...f, barcode:f.barcode || code || '' };
  swapTo(f.n[0] === null || !f.name ? { t:'editfood', day, meal, scanId, food:f, found:true } : { t:'check', day, meal, scanId, food:f });
}
function vLookup() {
  const s = fv.state, num = `<div class="small num" style="margin-top:6px">Barcode ${Sources.short(fv.code)}</div>`, label = '<button class="btn" data-fa="fromlabel">Enter it from the label</button>', retry = '<button class="btn ghost" data-fa="relook">Try again</button>';
  const card = (h, p, b) => `<div class="card"><h2>${h}</h2><p class="mute">${p}</p>${num}<div class="inline-actions">${b}</div></div>`, later = '<button class="btn alt" data-fa="later">Look it up later</button>';
  return titleRow('Barcode') + (s === 'wait' ? `<div class="card empty" role="status">Looking it up...${num}</div>`
    : s === 'ready' ? card('Found it', esc(fv.hit.name), '<button class="btn" data-fa="showhit">Check the numbers</button>')
    : s === 'store' ? card('That\'s the store\'s own label', 'Codes like this are printed in the store for things like meat, deli, and bakery, so no database has them. Search for the food by name and use the weight on the label.', '<button class="btn" data-fa="add">Search foods</button>')
    : s === 'none' ? card('Nobody has added this one yet', 'Copy the numbers from the label once, and scanning it works from then on, even offline.', label + '<button class="btn ghost" data-fa="scan">Scan again</button>')
    : s === 'busy' ? card('The food database isn\'t answering', 'It\'s probably busy. Try again in a minute, or keep the scan for later.', later + retry + label)
    : s === 'key' ? card('USDA didn\'t accept your key', 'Check it under Food lookup in Settings.', retry + label)
    : card('No connection', 'New products need one the first time. Keep the scan for later, or copy the label now.', later + retry + label));
}
// Label check: what the database says for one serving, next to what's in your hand
function vCheck() {
  const f = fv.food, u = Calc.units(f)[0], a = Calc.amount(f, 1, u[0]), off = Calc.macrosOff(a.n), ml = f.portions.some(p => p[0] === 'ml'), size = u[1] ? ` (${num(u[1], 1)} ${ml ? 'ml' : 'g'})` : '';
  const names = (f.odd || []).map(i => Calc.LABELS[i].toLowerCase());
  return `${titleRow('Check the label')}
  <h1 style="font-size:22px">${esc(f.name)}</h1><div class="small" style="margin:4px 0 14px">${[f.brand && esc(f.brand), Foods.sourceLabel(f), f.barcode && Sources.short(f.barcode)].filter(Boolean).join(' · ')}</div>
  ${off || names.length || u[0] === '100 g' ? `<div class="card" style="border-color:var(--warm-border)">${off ? `<div>These numbers don't add up. The protein, carbs, and fat come to about ${cal(Calc.macroKcal(a.n))} calories, not ${kc(a.n)}.</div>` : ''}${names.length ? `<div>The listed ${names.join(' and ')} couldn't be right, so I left ${names.length === 1 ? 'it' : 'them'} out.</div>` : ''}${u[0] === '100 g' ? '<div>No serving size is listed, so this is for 100 g.</div>' : ''}</div>` : ''}
  <div class="card"><div class="row"><div class="sp"><b>1 ${esc(u[0].replace(/^(?=\d)/, '× '))}</b><span class="small">${u[0] === '100 g' ? '' : size}</span></div></div>
    <div style="margin-top:8px"><div class="nut"><span>Calories</span><b class="num" style="font-size:20px">${kc(a.n)}</b></div>${[1, 2, 3, 4, 5, 7].map(i => `<div class="nut"><span>${Calc.LABELS[i]}</span><b class="num">${a.n[i] === null ? '<span class="small">not listed</span>' : Calc.show(a.n[i], i) + ' ' + Calc.UNITS[i]}</b></div>`).join('')}</div></div>
  <div class="mute" style="margin-bottom:12px">Volunteers type these in, so compare them with the package. You only do this once per food.</div>
  <button class="btn block" data-fa="checkok">It matches</button><button class="btn ghost block" style="margin-top:8px" data-fa="checkfix">Fix the numbers</button>`;
}
function scansCard(day) {
  const l = fdb.scans.filter(s => day === dayKey() || s.day === day); if (!l.length) return '';
  return `<div class="card"><h2>${l.length === 1 ? '1 scan' : l.length + ' scans'} to look up</h2><div class="small" style="margin:4px 0 8px">Not counted in your calories yet.</div>${l.map(s => `<div class="item"><span class="sp"><b class="num">${Sources.short(s.code)}</b><span class="small" style="display:block">${esc(s.meal)}, ${dayLabel(s.day).toLowerCase()}</span></span><button class="btn sm" data-fa="scanopen" data-id="${esc(s.id)}">Look up</button><button class="btn sm ghost" data-fa="scandel" data-id="${esc(s.id)}" aria-label="Remove this scan">✕</button></div>`).join('')}</div>`;
}
function dropScan(id) { const s = fdb.scans.find(x => x.id === id); if (s) { fdb.scans = fdb.scans.filter(x => x !== s); del('kv', s.k); } return s; }

// Online brand results, shown under the built-in ones. Only runs when you tap the button.
function brandsHtml(q) {
  const o = fv.online; if (!o || o.q !== q) return `<div class="inline-actions"><button class="btn sm alt" data-fa="brands">Search brands online</button></div>`;
  if (o.state === 'wait') return '<div class="section-label">Brands</div><div class="empty" role="status">Searching...</div>';
  if (o.state !== 'done') return `<div class="section-label">Brands</div><div class="empty">${o.state === 'offline' ? 'No connection. Brand search needs one.' : 'The food database isn\'t answering right now.'}</div><button class="btn sm ghost" data-fa="brands">Try again</button>`;
  return `<div class="section-label">Brands, from Open Food Facts${fdb.settings.usdaKey ? ' and USDA' : ''}</div>${o.list.badKey ? '<div class="small" style="color:var(--warm);margin-bottom:8px">USDA didn\'t accept your key. Check it in Settings.</div>' : ''}${o.list.map((f, i) => `<button class="item" data-fa="brand" data-i="${i}"><span class="sp"><b>${esc(f.name)}</b><span class="small" style="display:block">${foodSub(f)}</span></span></button>`).join('') || '<div class="empty">No brands matched. Try fewer words, or scan the barcode.</div>'}`;
}
async function searchBrands() {
  const here = fv, q = (fv.q || '').trim(), o = here.online = { q, state:'wait', list:[] }, show = () => { if (fv === here && here.online === o && $('#results') && (here.q || '').trim() === q) $('#results').innerHTML = resultsHtml(); };
  show(); try { o.list = await Sources.search(q, fdb.settings.usdaKey); o.state = 'done'; } catch (e) { o.state = e.why === 'offline' ? 'offline' : 'busy'; } show();
}

// ---------- one food, or one logged entry ----------
function vFood() {
  const f = fv.food, e = fv.entry, a = Calc.amount(f, fv.qty, fv.unit);
  return `<div class="page-header">${backBtn()}${e || !f.id ? '' : `<button class="btn sm ${fdb.settings.favs.includes(f.id) ? 'alt' : 'ghost'}" data-fa="fav">${fdb.settings.favs.includes(f.id) ? '★ Favorite' : '☆ Favorite'}</button>`}</div>
  <h1 style="font-size:22px">${esc(f.name)}</h1><div class="small" style="margin:4px 0 14px">${e ? 'Logged ' + dayLabel(e.day) : esc([f.brand, Foods.sourceLabel(f), f.usda].filter(Boolean).join(' · '))}</div>
  <div class="card"><div class="amt"><input type="number" inputmode="decimal" step="any" min="0" data-ff="qty" value="${num(fv.qty, 3)}" aria-label="Amount">${f.quick ? '<div class="mute" style="align-self:center">of this quick add</div>' : `<select data-ff="unit" aria-label="Unit">${unitOptions(f, fv.unit)}</select>`}</div>
    ${mealChips(fv.meal)}
    <button class="btn block" style="margin-top:14px" data-fa="${e ? 'saveentry' : 'log'}">${e ? 'Save' : fv.day === dayKey() ? 'Log it' : 'Log to ' + dayLabel(fv.day)}</button></div>
  <div class="card" id="nut">${nutrientTable(a ? a.n : Calc.blank(), a?.low)}</div>
  <div class="inline-actions">${e ? `<button class="btn sm danger" data-fa="delentry">Delete</button>` : f.own ? `<button class="btn sm ghost" data-fa="editfood" data-id="${esc(f.id)}">Edit ${f.recipe ? 'recipe' : 'food'}</button><button class="btn sm danger" data-fa="delfood" data-id="${esc(f.id)}">Delete</button>` : `<button class="btn sm ghost" data-fa="ownfood">Numbers look wrong? Make my own version</button>`}</div>`;
}
function openFood(f, last, at = fv) {
  const units = Calc.units(f), ok = last && units.some(u => u[0] === last.unit);
  go({ t:'food', food:f, qty:ok ? last.qty : 1, unit:ok ? last.unit : units[0][0], day:at.day || dayKey(), meal:at.meal || defaultMeal(), scanId:at.scanId });
}
// Rebuilds a food from a logged entry's own numbers, so changing the amount never pulls in later edits to the food
function entryFood(e) {
  const now = e.foodId && Foods.get(e.foodId);
  if (e.grams) return { id:'', name:e.name, g:true, n:Calc.scale(e.n, 100 / e.grams), low:e.low, portions:[...(e.unit in Calc.MASS ? [] : [[e.unit, e.grams / e.qty]]), ...(now && now.g ? now.portions.filter(p => p[0] !== e.unit) : [])] };
  return { id:'', name:e.name, g:false, quick:!e.unit, n:Calc.scale(e.n, 1 / e.qty), low:e.low, portions:[[e.unit || 'serving', 0]] };
}

// ---------- quick add ----------
const field = (id, label, v = '', attrs = 'type="number" inputmode="decimal" step="any" min="0"') => `<div><label for="${id}">${label}</label><input id="${id}" ${attrs} value="${esc(v)}"></div>`;
const vQuick = () => `<div class="page-header">${backBtn()}<h2>Quick add</h2><span style="width:62px"></span></div>
  <div class="card">${field('qname', 'Name (optional)', '', 'placeholder="Tacos at Mike\'s"')}${field('qk', 'Calories')}<div class="macros" style="margin-top:0">${field('qp', 'Protein g')}${field('qc', 'Carbs g')}${field('qf', 'Fat g')}</div>${mealChips(fv.meal)}<button class="btn block" style="margin-top:14px" data-fa="savequick">Log it</button></div>`;

// ---------- my foods ----------
function vFoods() {
  const q = fv.fq || '', list = fdb.foods.filter(f => !q || Foods.key(f.name + ' ' + f.brand).includes(Foods.key(q))).sort((a, b) => a.name.localeCompare(b.name));
  const part = (label, l) => l.length ? `<div class="section-label">${label}</div>${l.map(f => foodItem(f)).join('')}` : '';
  return `<div class="page-header"><h1>Library</h1><div class="row" style="gap:8px"><button class="btn sm ghost" data-fa="newrecipe">+ Recipe</button><button class="btn sm" data-fa="newfood">+ Food</button></div></div>
  ${seg('foods')}
  ${fdb.foods.length > 8 ? `<input data-ff="fq" value="${esc(q)}" placeholder="Search my foods" autocomplete="off">` : ''}
  <div id="myfoods">${part('Recipes', list.filter(f => f.recipe)) + part('Foods', list.filter(f => !f.recipe)) || `<div class="card empty">${fdb.foods.length ? 'Nothing found' : 'Foods and recipes you create live here. Standard foods are already built in, so you only need this for labels, recipes, and restaurant meals.'}</div>`}</div>`;
}
function vEditFood() {
  const f = fv.food, p = f.portions[0] || ['serving', 0], g = f.g ? p[1] : 0, per = f.g ? Calc.scale(f.n, g / 100) : f.n, v = i => per[i] === null || per[i] === undefined ? '' : num(per[i], 2);
  return `<div class="page-header">${backBtn()}<h2>${f.id ? 'Edit food' : 'New food'}</h2><span style="width:62px"></span></div>
  ${f.barcode && !f.id ? `<div class="small" style="margin-bottom:12px">${fv.found && per[0] === null ? 'This one is listed without calories. Fill in what\'s missing from the label. ' : ''}Saved with barcode ${Sources.short(f.barcode)}, so scanning it works from now on.</div>` : ''}
  <div class="card">${field('fname', 'Name', f.name, 'autocomplete="off"')}${field('fbrand', 'Brand or restaurant (optional)', f.brand || '', 'autocomplete="off"')}
    <div class="grid2">${field('fserv', 'Serving, like "bar" or "cup"', p[0], 'autocomplete="off" autocapitalize="none"')}${field('fg', 'Serving weight in grams', g ? num(g, 2) : '')}</div>
    <div class="small" style="margin-top:6px">Copy these from the label. With a weight, you can also log it in grams or ounces.</div></div>
  <div class="card"><h2>In one serving</h2><div class="grid2">${[0, 1, 2, 3].map(i => field('fn' + i, Calc.LABELS[i] + (Calc.UNITS[i] ? ' ' + Calc.UNITS[i] : ''), v(i))).join('')}</div>
    <details><summary class="dsum" style="margin-top:8px">More nutrients</summary><div class="grid2">${Calc.KEYS.slice(4).map((_, i) => field('fn' + (i + 4), Calc.LABELS[i + 4] + ' ' + Calc.UNITS[i + 4], v(i + 4))).join('')}</div></details>
    <div class="small" style="margin-top:8px">Leave anything you don't know blank. Blank means unknown, not zero.</div></div>
  <button class="btn block" data-fa="savefood">Save food</button>`;
}

// ---------- recipes ----------
function vRecipe() {
  const d = fv.draft, rows = fv.rows, bad = rows.some(r => !r.food);
  return `<div class="page-header">${backBtn()}<h2>${d.id ? 'Edit recipe' : 'New recipe'}</h2><span style="width:62px"></span></div>
  <div class="card">${field('rname', 'Name', d.name, 'data-ff="rname" autocomplete="off" placeholder="Turkey chili"')}
    <label for="rtext">${rows.length ? 'Add more ingredients' : 'Ingredients, one per line'}</label><textarea id="rtext" data-ff="rtext" rows="${rows.length ? 2 : 6}" placeholder="1 lb ground turkey&#10;1 can black beans&#10;2 tbsp olive oil">${esc(d.text)}</textarea>
    <button class="btn alt block" style="margin-top:10px" data-fa="readrecipe">${rows.length ? 'Add' : 'Read ingredients'}</button></div>
  ${rows.length ? `<div class="card"><h2>Ingredients</h2><div class="small" style="margin:2px 0 10px">Meat, rice, and pasta are matched raw or dry, since that's how recipes list them.</div>${rows.map(rowHtml).join('')}</div>
  <div class="card"><div class="grid2">${field('rserv', 'Servings it makes', d.servings, 'data-ff="rserv" type="number" inputmode="decimal" step="any" min="0"')}${field('rcook', 'Cooked weight, g (optional)', d.cooked || '', 'data-ff="rcook" type="number" inputmode="decimal" step="any" min="0"')}</div>
    <div class="small" style="margin-top:6px">Weigh the finished pot to log your portion in grams.</div><div id="rsum" style="margin-top:12px">${recipeSum()}</div></div>
  <button class="btn block" data-fa="saverecipe" ${bad ? 'disabled' : ''}>${bad ? 'Fix or remove the missing one first' : 'Save recipe'}</button>
  ${d.id ? '' : `<button class="btn ghost block" style="margin-top:8px" data-fa="logrecipe" ${bad ? 'disabled' : ''}>Log one serving without saving</button>`}` : ''}`;
}
const recipeSum = () => { const t = rowsTotal(), s = Number(fv.draft.servings) > 0 ? Number(fv.draft.servings) : 1, p = Calc.scale(t.n, 1 / s); return `<div class="row"><div class="sp"><b class="num" style="font-size:20px">${kc(p)}</b> <span class="mute">cal per serving</span><div class="small num">${macroLine(p)}</div></div><div class="small num">${kc(t.n)} total</div></div>`; };
function recipeToFood() {
  const d = fv.draft, items = fv.rows.map(r => { const a = rowN(r); return { name:r.food.name, foodId:r.food.id || '', qty:r.qty, unit:r.unit, n:a.n, low:a.low }; });
  return Store.cleanFood({ id:d.id, name:d.name.trim() || 'Recipe', src:'recipe', ...Calc.recipeFood(items, d.servings, d.cooked), recipe:{ items, servings:d.servings, cooked:d.cooked }, updated:new Date().toISOString() });
}
// Opens a saved recipe with the numbers it was saved with
function recipeRows(items) {
  return items.map(it => {
    const now = it.foodId && Foods.get(it.foodId), fits = now && Calc.amount(now, it.qty, it.unit);
    return { raw:'', name:it.name, food:fits ? now : { id:it.foodId, name:it.name, g:false, n:Calc.scale(it.n, 1 / (it.qty || 1)), low:it.low, portions:[[it.unit || 'serving', 0]] }, qty:it.qty, unit:it.unit || 'serving', sure:true };
  });
}

// ---------- cards that live on Athena's own tabs ----------
const seg = on => `<div class="mseg seg"><button data-a="go" data-go="library" aria-pressed="${on === 'library'}">Exercises</button><button data-fa="foods" aria-pressed="${on === 'foods'}">Foods</button></div>`;

function progressCards() {
  if (!fdb) return '';
  const tr = trendNow(), g = fdb.settings.goal, last = tr.at(-1);
  let out = '';
  if (!g || !last) out = `<div class="card"><h2>Weight goal</h2><p class="mute">Set a goal weight to get a daily calorie and cardio target.</p><button class="btn sm" data-fa="goal">Set a goal</button></div>`;
  else {
    const p = goalPlan(tr), old = tr.findLast(x => x.day <= shift(last.day, -14)), days = old ? (dayDate(last.day) - dayDate(old.day)) / 864e5 : 0, rate = days ? (last.trend - old.trend) / days * 7 : 0;
    const whole = Math.abs(g.start - g.weight), done = whole ? Math.min(1, Math.max(0, (g.start - last.trend) / (g.start - g.weight))) : 1, togo = Math.abs(last.trend - g.weight);
    out = `<div class="card"><div class="row"><h2 class="sp">Weight goal</h2><button class="btn sm ghost" data-fa="goal">Edit</button></div>
      <div style="margin-top:6px"><b class="num" style="font-size:20px">${!whole ? 'Staying at ' + num(g.weight, 1) + ' lb' : p?.reached ? 'You made it' : num(togo, 1) + ' lb to go'}</b></div>
      ${whole ? `<div class="progress"><i style="width:${done * 100}%"></i></div><div class="row small num"><span>${num(g.start, 1)} lb</span><span class="sp"></span><span>${num(g.weight, 1)} lb</span></div>` : ''}
      <div class="mute" style="margin-top:8px">Your weight trend is ${num(last.trend, 1)} lb${days ? `, ${Math.abs(rate) < .1 ? 'holding steady' : `${rate < 0 ? 'down' : 'up'} ${num(Math.abs(rate), 1)} lb a week lately`}` : ''}. The trend smooths out day to day swings.</div></div>`;
  }
  return out + calCard(tr);
}
function calCard(tr = trendNow()) {
  const days = Array.from({ length:14 }, (_, i) => shift(dayKey(), i - 13)), rows = days.map(day => { const l = dayEntries(day); return { day, n:l.length, eaten:sum(l, e => e.n[0]), burned:dayBurn(day, tr).total }; });
  const logged = rows.filter(r => r.n), T = targets(tr); if (!logged.length) return '';
  const top = Math.max(T.kcal, ...logged.map(r => r.eaten)) * 1.08 || 1, sel = rows.find(r => r.day === barDay && r.n), full = logged.filter(r => r.day !== dayKey()), avg = full.length ? sum(full, r => r.eaten) / full.length : 0;
  const text = r => `${dayLabel(r.day)}: ${cal(r.eaten)} eaten${r.burned ? `, about ${cal(r.burned)} burned` : ''}`;
  return `<div class="card" id="calchart"><h2>Calories, last 2 weeks</h2><div class="small" style="margin-top:4px" aria-live="polite">${sel ? text(sel) : avg ? `Averaging ${cal(avg)} on days you logged, not counting today. Tap a bar for details.` : 'Tap a bar for details.'}</div>
    <div class="cbars">${rows.map(r => `<button class="cbar ${sel === r ? 'sel' : ''}" data-fa="bar" data-d="${r.day}" aria-label="${r.n ? text(r) : dayLabel(r.day) + ': nothing logged'}">${r.n ? `<i style="height:${Math.max(2, r.eaten / top * 100)}%"></i>` : ''}</button>`).join('')}${T.kcal ? `<span class="cline" style="bottom:${T.kcal / top * 100}%"></span>` : ''}</div>
    <div class="row small" style="margin-top:6px"><span>${dayLabel(days[0])}</span><span class="sp" style="text-align:center">${T.kcal ? `Dashed line: ${T.kcal.toLocaleString()} target` : ''}</span><span>Today</span></div>
    <details id="callist"><summary class="dsum">Show as a list</summary>${logged.slice().reverse().map(r => `<div class="nut num"><span>${dayLabel(r.day)}</span><span><b>${cal(r.eaten)}</b> <span class="small">eaten${r.burned ? ` · ${cal(r.burned)} burned` : ''}</span></span></div>`).join('')}</details></div>`;
}
function settingsCards() {
  if (!fdb) return broken ? brokenCard() : '';
  const s = fdb.settings, T = s.targets, f = (k, label) => `<div><label for="t${k}">${label}</label><input id="t${k}" type="number" inputmode="numeric" min="0" data-ff="target" data-k="${k}" value="${T[k] || ''}" placeholder="none"></div>`;
  return `<div class="card"><h2>Daily food targets</h2>${s.goal ? `<div class="mute" style="margin-top:6px">Your weight goal sets your calories. <button class="day" data-fa="goal" style="color:var(--acc-text);font-weight:600">Edit goal</button></div>` : f('kcal', 'Calories')}<div class="macros" style="margin-top:0">${f('protein', 'Protein g')}${f('carbs', 'Carbs g')}${f('fat', 'Fat g')}</div><div class="small" id="tnote" style="margin-top:8px">${targetNote(T)}</div></div>
  <div class="card"><h2>Meals</h2><div class="small" style="margin:4px 0 10px">Separated by commas. Renaming one doesn't change days you already logged.</div><input data-ff="meals" value="${esc(s.meals.join(', '))}"></div>
  <div class="card"><h2>Food lookup</h2><div class="small" style="margin:4px 0 10px">Barcodes and brands come from Open Food Facts, which is free and run by volunteers. Only the barcode or the words you search get sent. A free USDA key (from fdc.nal.usda.gov) adds more US brands. It stays on this phone and isn't in your backups.</div><label for="usdakey">USDA key (optional)</label><input id="usdakey" data-ff="usdakey" value="${esc(s.usdaKey)}" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="none"></div>`;
}
const targetNote = T => { const m = T.protein * 4 + T.carbs * 4 + T.fat * 9; return m ? `Those macros add up to ${cal(m)} calories.` : 'Leave any of these blank to skip it.'; };
const brokenCard = () => '<div class="card" style="border-color:var(--warm-border)"><h2>Your food log didn\'t open</h2><p class="mute">Nothing was deleted. Close Athena fully and open it again. In a private tab, saving is turned off.</p></div>';

// ---------- drawing ----------
const screens = { today:vToday, add:vAdd, food:vFood, quick:vQuick, foods:vFoods, editfood:vEditFood, recipe:vRecipe, scan:vScan, lookup:vLookup, check:vCheck, cardio:vCardio, lift:vLift, goal:vGoal };
const html = () => fdb ? screens[fv.t]() : broken ? brokenCard() : '<div class="card empty">Opening your food log...</div>';
// Foods opened from the Library tab keep that tab lit
function tab() { let v = fv; while (v.from) v = v.from; return v.host ? v.host.t : v.t === 'foods' ? 'library' : 'food'; }
function draw(keep) {
  const y = window.scrollY; view.t === 'food' || (view = { t:'food' });
  render(); window.scrollTo(0, keep === false ? 0 : y);
}
// Opens a screen and remembers where you came from, even if that was one of Athena's screens
function go(next) {
  if (view.t === 'food') next.from = fv; else { next.host = { ...view, scroll:window.scrollY }; view = { t:'food' }; }
  fv = next; draw(false);
}
function back() {
  if (!fv.from && fv.host) { view = fv.host; fv = { t:'today', day:dayKey() }; return render(); }
  fv = fv.from || { t:'today', day:dayKey() };
  if (fv.t === 'food' && fv.food.own) { const f = Foods.get(fv.food.id); if (f) { fv.food = f; if (!Calc.units(f).some(u => u[0] === fv.unit)) fv.unit = Calc.units(f)[0][0]; } else return back(); }
  draw(false);
}
// For Undo, which can be tapped after you've moved to another tab
const redraw = () => { if (view.t === 'food') draw(); else render(); };
const home = day => { fv = { t:'today', day:day || dayKey() }; draw(false); };
const reset = () => { fv = { t:'today', day:dayKey() }; window.scrollTo(0, 0); };

// ---------- backup. Athena's export and import call these ----------
const backup = () => fdb && { version:2, settings:{ ...fdb.settings, usdaKey:'' }, foods:fdb.foods, entries:fdb.entries, days:fdb.days, cardio:fdb.cardio, tweaks:fdb.tweaks, scans:fdb.scans };
const summary = d => { if (!d && !fdb) return ''; const x = d ? Store.clean(d) : fdb; return `${x.entries.length} food entries over ${new Set(x.entries.map(e => e.day)).size} days, ${x.foods.length} saved foods, ${x.cardio.length} cardio${x.settings.goal ? ', 1 weight goal' : ''}${d && x.skipped ? `, ${x.skipped} unreadable left out` : ''}`; };
// Days of food or cardio logged after a given time, for the backup reminder
const since = t => fdb ? new Set([...fdb.entries, ...fdb.cardio].filter(e => new Date(e.at).getTime() > t).map(e => e.day)).size : 0;
async function restore(raw, all) {
  const next = Store.clean(raw);
  if (!all && fdb) next.settings.usdaKey = fdb.settings.usdaKey;  // backups never hold the key, so keep the one that's here
  await Store.flush(); await Store.replaceAll(next);
  fdb = { ...next, skipped:0 }; broken = false; foodsChanged(); usesChanged(); fv = { t:'today', day:dayKey() };
}
const wipe = () => restore({}, true).catch(failed);
// Backups made when Demeter was a separate page
function importOld(raw) {
  if (!fdb || !Array.isArray(raw.entries)) return toast('That food backup couldn\'t be read. Nothing was changed.');
  ask(`Replace your food log with this backup?\n\nIn the backup:\n${summary(raw)}\n\nOn this device now:\n${summary()}\n\nYour workouts aren't affected.`, () => restore(raw).then(() => { home(); toast('Food log restored'); }, failed), 'Replace');
}
// ---------- taps ----------
const val = id => $('#' + id).value.trim();
const numOf = id => { const v = val(id); return v === '' ? null : Number(v); };
function tap(a, d) {
  const day = fv.day || dayKey();
  switch (a) {
    case 'foods': view = { t:'food' }; fv = { t:'foods', day:dayKey() }; return draw(false);
    case 'bar': barDay = barDay === d.d ? '' : d.d; $('#calchart').outerHTML = calCard(); if (openIds.has('callist')) $('#callist').open = true; return;
    case 'cardio': return go({ t:'cardio', day, c:{ type:fdb.cardio.at(-1)?.type || 'walk', minutes:0 } });
    case 'editcardio': { const c = fdb.cardio.find(x => x.id === d.id); return c && go({ t:'cardio', day:c.day, c:{ ...c } }); }
    case 'sescardio': { const s = dayBurn(day, trendNow()).sessions.find(x => x.id === d.id), c = s?.cardio.find(x => x.key === d.k); return c && go({ t:'cardio', day, c:{ ...c }, src:{ id:s.id, key:c.key, name:c.name, session:s.name } }); }
    case 'seslift': { const s = dayBurn(day, trendNow()).sessions.find(x => x.id === d.id); return s && go({ t:'lift', day, s }); }
    case 'effort': fv.c.effort = d.e; document.querySelectorAll('[data-fa="effort"]').forEach(c => c.classList.toggle('on', c.dataset.e === d.e)); return refresh();
    case 'savecardio': {
      const c = fv.c, s = fv.src;
      if (s) { saveTweak(s.id, { cardio:{ ...(tweakOf(s.id)?.cardio || {}), [s.key]:c } }); home(day); return toast('Saved'); }
      if (!(c.minutes > 0)) { $('#cmin').focus(); return toast('Enter the minutes'); }
      const rec = Store.cleanCardio({ ...c, day }), i = fdb.cardio.findIndex(x => x.id === rec.id);
      if (i >= 0) { fdb.cardio[i] = rec; put('kv', rec); home(day); return toast('Saved'); }
      addCardio(rec); return home(day);
    }
    case 'cagain': { const c = fdb.cardio.find(x => x.id === d.id); if (!c) return; addCardio(Store.cleanCardio({ ...c, id:'', at:'', day })); return home(day); }
    case 'delcardio': { const c = fdb.cardio.find(x => x.id === fv.c.id); if (!c) return; fdb.cardio = fdb.cardio.filter(x => x !== c); del('kv', c.k); home(day); return toast('Deleted ' + Energy.type(c.type).name, () => { fdb.cardio.push(c); fdb.cardio.sort((p, q) => p.at < q.at ? -1 : 1); put('kv', c); redraw(); }); }
    case 'savelift': { const m = numOf('lmin'); if (!(m > 0)) return toast('Enter the minutes'); saveTweak(fv.s.id, { minutes:m }); return home(day); }
    case 'resetlift': saveTweak(fv.s.id, { minutes:0 }); return home(day);
    case 'goal': return openGoal();
    case 'gset': fv.g[d.k] = d.v; return draw();
    case 'savegoal': {
      const i = goalInput(); if (typeof i === 'string') return toast(i);
      const p = Energy.plan(i); if (p.blocked) return toast(p.blocked);
      if (Math.abs((db.bodyweight.at(-1)?.weight || 0) - i.lb) >= .05) { db.bodyweight.push({ date:new Date().toISOString(), weight:i.lb }); save(); }
      // Progress is measured on the smoothed trend, so a new goal starts there too, unless that would flip losing and gaining
      const now = lbOn(trendNow(), dayKey()), w = i.goal.weight; if (i.goal.start === i.lb && Math.sign(now - w) === Math.sign(i.lb - w)) i.goal.start = Calc.round(now, 1);
      fdb.settings = Store.cleanSettings({ ...fdb.settings, profile:{ height:i.height, born:new Date().getFullYear() - i.age, sex:i.sex, factor:i.factor }, goal:i.goal }); saveSettings();
      home(); return toast('Goal saved');
    }
    case 'delgoal': { const g = fdb.settings.goal; fdb.settings.goal = null; saveSettings(); home(); return toast('Goal removed', () => { fdb.settings.goal = g; saveSettings(); redraw(); }); }
    case 'back': return back();
    case 'day': fv.day = shift(fv.day, Number(d.d)); return draw();
    case 'today': fv.day = dayKey(); return draw();
    case 'add': return go({ t:'add', day, meal:d.m || defaultMeal(), q:'', rows:[] });
    case 'meal': fv.meal = d.m; document.querySelectorAll('.chip[data-fa="meal"]').forEach(c => c.classList.toggle('on', c.dataset.m === d.m)); if (fv.t === 'add' && !fv.q) $('#results').innerHTML = resultsHtml(); return;
    case 'done': { let r = fdb.days.find(x => x.day === day); if (!r) fdb.days.push(r = { day, done:false }); r.done = !r.done; put('days', r); return draw(); }

    case 'food': { const f = Foods.get(d.id); if (f) openFood(f, fdb.entries.find(e => e.id === d.e) || fdb.entries.findLast(e => e.foodId === f.id)); return; }
    case 'log': { const e = Number(fv.qty) > 0 && makeEntry(fv.food, fv.qty, fv.unit, fv.day, fv.meal); if (!e) return toast('Enter an amount'); if (fv.scanId) dropScan(fv.scanId); addEntries([e]); return home(fv.day); }
    case 'again': { const e = fdb.entries.find(x => x.id === d.e); if (!e) return; addEntries([again(e, fv.day, fv.meal)]); $('#results').innerHTML = resultsHtml(); return; }
    case 'logrows': { const bad = fv.rows.find(r => !(Number(r.qty) > 0) || !rowN(r)); if (bad) return toast('Enter an amount for ' + (bad.food?.name || bad.name)); addEntries(fv.rows.map(r => makeEntry(r.food, r.qty, r.unit, fv.day, fv.meal))); return home(fv.day); }
    case 'fav': { const id = fv.food.id, l = fdb.settings.favs; fdb.settings.favs = l.includes(id) ? l.filter(x => x !== id) : [...l, id]; saveSettings(); return draw(); }
    case 'copymeal': return addEntries(dayEntries(d.from).filter(e => e.meal === d.m).map(e => again(e, d.to, d.m)), `Copied ${d.m} to ${dayLabel(d.to).toLowerCase()}`), draw();
    case 'copyday': return addEntries(dayEntries(day).map(e => again(e, dayKey(), e.meal)), `Copied ${dayLabel(day)} to today`), home();

    case 'entry': { const e = fdb.entries.find(x => x.id === d.id); if (!e) return; const f = entryFood(e); return go({ t:'food', entry:e, food:f, qty:e.qty, unit:e.unit || 'serving', day:e.day, meal:e.meal }); }
    case 'saveentry': {
      const e = fv.entry, x = Number(fv.qty) > 0 && Calc.amount(fv.food, fv.qty, fv.unit); if (!x) return toast('Enter an amount');
      Object.assign(e, { qty:Number(fv.qty), unit:fv.food.quick ? '' : fv.unit, grams:x.grams, n:x.n, meal:fv.meal }); put('entries', e); return home(e.day);
    }
    case 'delentry': { const e = fv.entry; fdb.entries = fdb.entries.filter(x => x !== e); del('entries', e.id); usesChanged(); home(e.day); return toast('Deleted ' + e.name, () => { fdb.entries.push(e); fdb.entries.sort((p, q) => p.at < q.at ? -1 : 1); put('entries', e); usesChanged(); redraw(); }); }
    case 'quick': return go({ t:'quick', day, meal:fv.meal });
    case 'savequick': {
      const k = numOf('qk'); if (k === null || !(k >= 0)) return toast('Enter the calories');
      addEntries([Store.cleanEntry({ day:fv.day, meal:fv.meal, name:val('qname') || 'Quick add', qty:1, unit:'', n:[k, numOf('qp'), numOf('qc'), numOf('qf')] })]); return home(fv.day);
    }

    case 'newfood': return go({ t:'editfood', day, meal:fv.meal, food:{ id:'', name:fv.t === 'add' ? (fv.rows?.[0]?.name || fv.q || '').trim() : '', brand:'', g:false, n:Calc.blank(), portions:[['serving', 0]] } });
    case 'ownfood': { const f = fv.food; return go({ t:'editfood', day, meal:fv.meal, food:{ ...f, id:'', src:'my' } }); }
    case 'editfood': { const f = fdb.foods.find(x => x.id === d.id); if (!f) return; return f.recipe ? go({ t:'recipe', day, meal:fv.meal, draft:{ id:f.id, name:f.name, text:'', servings:f.recipe.servings, cooked:f.recipe.cooked }, rows:recipeRows(f.recipe.items) }) : go({ t:'editfood', day, meal:fv.meal, food:f }); }
    case 'savefood': return saveFood(false);
    case 'delfood': { const f = fdb.foods.find(x => x.id === d.id); if (!f) return; fdb.foods = fdb.foods.filter(x => x !== f); del('foods', f.id); foodsChanged(); back(); return toast('Deleted ' + f.name + '. Past days keep it', () => { fdb.foods.push(f); put('foods', f); foodsChanged(); redraw(); }); }

    case 'newrecipe': return go({ t:'recipe', day, meal:fv.meal, draft:{ id:'', name:'', text:'', servings:4, cooked:0 }, rows:[] });
    case 'rowsrecipe': return go({ t:'recipe', day, meal:fv.meal, draft:{ id:'', name:'', text:'', servings:1, cooked:0 }, rows:fv.rows });
    case 'readrecipe': { const rows = readRows(fv.draft.text, true); if (!rows.length) return toast('Type or paste some ingredients first'); fv.rows.push(...rows); fv.draft.text = ''; return draw(); }
    case 'saverecipe': {
      if (!fv.draft.name.trim()) { $('#rname').focus(); return toast('Give it a name first'); }
      const f = recipeToFood(), i = fdb.foods.findIndex(x => x.id === f.id); i < 0 ? fdb.foods.push(f) : fdb.foods[i] = f; put('foods', f); foodsChanged();
      const from = fv.from; fv = { t:'foods', day, from:null }; if (from?.t === 'food') { fv = from; return back2(f); } fv.meal = undefined; openFood(Foods.get(f.id)); return toast('Recipe saved');
    }
    case 'logrecipe': { const f = recipeToFood(); f.id = ''; addEntries([makeEntry(f, 1, 'serving', day, fv.meal || defaultMeal())]); return home(day); }

    case 'scan': { const next = { t:'scan', day, meal:fv.meal || defaultMeal() }; return fv.t === 'lookup' ? swapTo({ ...next, scanId:fv.scanId }) : go(next); }
    case 'typed': { const c = Sources.code(val('bcode')); if (!c) { $('#bcode').focus(); return toast('Those digits don\'t add up. Check them against the package.'); } return openCode(c); }
    case 'light': { const on = $('#scanlight').getAttribute('aria-pressed') !== 'true'; Scanner.light(on)?.then(() => $('#scanlight')?.setAttribute('aria-pressed', on), () => toast('The light isn\'t available')); return; }
    case 'relook': return openCode(fv.code, { hit:fv.hit });
    case 'showhit': return showFound(fv.hit);
    case 'fromlabel': return go({ t:'editfood', day, meal:fv.meal, scanId:fv.scanId, food:{ id:'', name:'', brand:'', barcode:fv.code, g:false, n:Calc.blank(), portions:[['serving', 0]] } });
    case 'later': {
      if (!fv.scanId) { const s = Store.cleanScan({ code:fv.code, day, meal:fv.meal }); fdb.scans.push(s); put('kv', s); }
      home(day); return toast('Saved. Look it up from Today when you\'re back online');
    }
    case 'scanopen': { const s = fdb.scans.find(x => x.id === d.id); if (!s) return; go({ t:'lookup', state:'wait', day:s.day, meal:s.meal, scanId:s.id, code:s.code }); return openCode(s.code); }
    case 'scandel': { const s = dropScan(d.id); if (!s) return; draw(); return toast('Scan removed', () => { fdb.scans.push(s); put('kv', s); redraw(); }); }
    case 'checkok': case 'checkfix': {
      const { food, meal, scanId } = fv; if (a === 'checkfix') return go({ t:'editfood', day, meal, scanId, food, found:true });
      const f = Store.cleanFood({ ...food, updated:new Date().toISOString() }); fdb.foods.push(f); put('foods', f); foodsChanged();
      fv = fv.from || { t:'today', day }; return openFood(Foods.get(f.id), null, { day, meal, scanId });
    }
    case 'brands': return searchBrands();
    case 'brand': { const f = fv.online?.list[Number(d.i)]; if (!f) return; if (f.barcode) { go({ t:'lookup', state:'wait', day, meal:fv.meal, code:f.barcode }); return openCode(f.barcode, { hit:f }); } go({ t:'check', day, meal:fv.meal, food:f }); return; }

    case 'rowalt': { const i = Number(d.i); fv.alt = fv.alt === i ? null : i; fv.altq = undefined; return redrawRows(); }
    case 'rowdel': fv.rows.splice(Number(d.i), 1); fv.alt = null; if (fv.t === 'add' && !fv.rows.length) fv.q = ''; return fv.t === 'add' && !fv.rows.length ? draw() : redrawRows();
    case 'rowpick': { const r = fv.rows[Number(d.i)], f = Foods.get(d.id), x = Foods.fit(f, r.item || { qty:r.qty, unit:r.unit, size:'' }); Object.assign(r, { food:f, qty:x.qty, unit:x.unit, sure:true, note:'' }); fv.alt = null; fv.altq = undefined; return redrawRows(); }

  }
}
function back2(f) { fv.food = Foods.get(f.id); if (!Calc.units(fv.food).some(u => u[0] === fv.unit)) { fv.unit = Calc.units(fv.food)[0][0]; fv.qty = 1; } draw(false); toast('Recipe saved'); }
function redrawRows() { if (fv.t === 'add') $('#results').innerHTML = resultsHtml(); else draw(); }
function saveFood(sure) {
  const name = val('fname'), k = numOf('fn0'), g = numOf('fg');
  if (!name) { $('#fname').focus(); return toast('Give it a name first'); }
  if (k === null) { $('#fn0').focus(); return toast('Enter the calories'); }
  const per = Calc.cleanN(Calc.KEYS.map((_, i) => numOf('fn' + i)));
  if (!sure && Calc.macrosOff(per)) return ask(`Those numbers don't quite add up.\n\nThe protein, carbs, and fat come to about ${Math.round(Calc.macroKcal(per))} calories, but you entered ${Math.round(per[0])}. That can be normal with a lot of fiber or sugar alcohol. Otherwise it's usually a typo.`, () => saveFood(true), 'Save anyway');
  const old = fv.food, scanId = fv.scanId, label = val('fserv') || 'serving', w = g > 0;
  const f = Store.cleanFood({ id:old.id, name, brand:val('fbrand'), barcode:old.barcode, src:'my', g:w, n:w ? Calc.scale(per, 100 / g) : per, portions:[[label, w ? g : 0], ...(w && old.g ? old.portions.slice(1).filter(p => p[0] !== label) : [])], updated:new Date().toISOString() });
  const i = fdb.foods.findIndex(x => x.id === f.id); i < 0 ? fdb.foods.push(f) : fdb.foods[i] = f; put('foods', f); foodsChanged();
  const from = fv.from, { day, meal } = fv;
  if (from?.t === 'food' && from.food.id === f.id) { fv = from; return back2(f); }
  fv = { t:meal ? 'add' : 'foods', day:day || dayKey(), meal, q:'', rows:[], scanId }; openFood(Foods.get(f.id)); toast('Saved ' + f.name);
}

document.addEventListener('click', e => { const b = e.target.closest('[data-fa]'); if (b && fdb) tap(b.dataset.fa, b.dataset); });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'q') e.target.blur(); if (e.key === 'Enter' && e.target.id === 'bcode') tap('typed', {}); });
// A one-line box drops line breaks, which would glue pasted lines together
document.addEventListener('paste', e => {
  if (e.target.id !== 'q') return; const t = e.clipboardData?.getData('text') || ''; if (!/\n/.test(t)) return;
  e.preventDefault(); const q = e.target; q.setRangeText(t.split(/\n+/).map(s => s.trim()).filter(Boolean).join('; '), q.selectionStart, q.selectionEnd, 'end'); q.dispatchEvent(new Event('input', { bubbles:true }));
});
// These only redraw the part below the box, so typing never loses the cursor
document.addEventListener('input', e => {
  const t = e.target, f = t.dataset.ff, i = Number(t.dataset.i); if (!f) return;
  if (f === 'q') { fv.q = t.value; if (foodsReady) readQuery(); $('#results').innerHTML = resultsHtml(); }
  else if (f === 'altq') { fv.altq = t.value; $('#alts').innerHTML = altHtml(i); }
  else if (f === 'fq') { fv.fq = t.value; const s = document.createElement('div'); s.innerHTML = vFoods(); $('#myfoods').innerHTML = s.querySelector('#myfoods').innerHTML; }
  else if (f === 'qty' || f === 'unit') { fv[f] = t.value; const a = Calc.amount(fv.food, fv.qty, fv.unit); $('#nut').innerHTML = nutrientTable(a ? a.n : Calc.blank(), a?.low); }
  else if (f === 'rowqty' || f === 'rowunit') {
    const r = fv.rows[i]; if (f === 'rowqty') r.qty = Number(t.value); else r.unit = t.value;
    const a = rowN(r); $('#rk' + i).textContent = a ? kc(a.n) : ''; if ($('#rowsum')) $('#rowsum').textContent = kc(rowsTotal().n); if ($('#rsum')) $('#rsum').innerHTML = recipeSum();
  }
  else if (f === 'rname') fv.draft.name = t.value; else if (f === 'rtext') fv.draft.text = t.value;
  else if (f === 'rserv' || f === 'rcook') { fv.draft[f === 'rserv' ? 'servings' : 'cooked'] = Number(t.value) || 0; $('#rsum').innerHTML = recipeSum(); }
  else if (f === 'cnum') { fv.c[t.dataset.k] = Number(t.value) || 0; refresh(); }
  else if (f === 'gnum') { fv[t.dataset.o][t.dataset.k] = t.value; refresh(); }
  else if (f === 'target') { const T = fdb.settings.targets; T[t.dataset.k] = Math.max(0, Math.round(Number(t.value)) || 0); $('#tnote').textContent = targetNote(T); saveSettings(); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.ff === 'meals') { fdb.settings = Store.cleanSettings({ ...fdb.settings, meals:t.value.split(',') }); t.value = fdb.settings.meals.join(', '); saveSettings(); }
  if (t.dataset.ff === 'usdakey') { fdb.settings = Store.cleanSettings({ ...fdb.settings, usdaKey:t.value }); t.value = fdb.settings.usdaKey; saveSettings(); }
  if (t.dataset.ff === 'photo' && t.files[0]) {
    const here = fv; scanSays('Reading the photo...');
    Scanner.photo(t.files[0]).then(c => { if (fv !== here) return; c ? openCode(c) : scanSays('No barcode found in that photo. Get closer, with the bars sharp and flat, or type the number.'); }, () => { if (fv === here) scanSays('That photo couldn\'t be read. Try again, or type the number.'); }); t.value = '';
  }
  if (t.dataset.ff === 'ctype') { const c = fv.c, keep = Energy.type(t.value).fields; c.type = t.value; c.effort = ''; for (const k in ACTF) if (!keep.includes(k)) c[k] = 0; draw(); }
  if (t.dataset.ff === 'sel') { fv[t.dataset.o][t.dataset.k] = t.value; refresh(); }
});
// iOS freezes the camera in the background, so let go of it and start fresh when you're back
document.addEventListener('visibilitychange', () => { if (document.hidden) Scanner.stop(); else if (fdb && view.t === 'food' && fv.t === 'scan') startScan(); });
// Left open overnight: move on to the new day instead of logging breakfast to yesterday
document.addEventListener('visibilitychange', () => { if (document.hidden || !fdb) return; const now = dayKey(); if (now !== lastToday) { if (fv.day === lastToday) { if (fv.t === 'today') { fv.day = now; redraw(); } else if (!fv.entry) fv.day = now; } lastToday = now; } });

function addCardio(rec) {
  fdb.cardio.push(rec); put('kv', rec);
  toast('Logged ' + Energy.type(rec.type).name.toLowerCase(), () => { fdb.cardio = fdb.cardio.filter(x => x.id !== rec.id); del('kv', rec.k); redraw(); });
}

async function start() {
  // Redraws only if you aren't already typing somewhere
  const show = () => { if (!document.activeElement?.matches('input, textarea, select')) render(); };
  try { fdb = await Store.load(); } catch (e) { console.error(e); broken = true; return show(); }
  show();
  navigator.storage?.persist?.().catch(() => {});
  try {
    const [data, plain] = await Promise.all(['foods.json', 'common.json'].map(f => fetch('./demeter/' + f).then(r => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.json(); })));
    Foods.load(data, plain); foodsChanged(); usesChanged(); foodsReady = true;
    if (view.t === 'food' && fv.t === 'add') { readQuery(); $('#results').innerHTML = resultsHtml(); }
  } catch (e) { console.error(e); toast('The food list didn\'t load. Connect once and reopen.'); }
}

return { start, html, tab, reset, seg, progress:progressCards, settings:settingsCards, backup, summary, since, restore, importOld, wipe, ready:() => !!fdb,
  // For the tests
  get db() { return fdb; }, get view() { return fv; }, foodsReady:() => foodsReady, tap, dayBurn, trendNow, goalPlan, targets };
})();
Demeter.start();
