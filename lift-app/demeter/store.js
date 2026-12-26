'use strict';

// Saved data. Lives in an IndexedDB database called "demeter" so it can never fill up or touch Athena's localStorage.
//   foods    your foods and recipes      entries  everything you logged
//   days     per-day flags               kv       settings, plus cardio (k starts with "cardio:") and
//                                                 details added to Athena workouts (k starts with "session:")
//                                                 and scans to look up later (k starts with "scan:")
// Every field has to be listed in a clean function below, or it's dropped on the next load or import.
const Store = (() => {
  const NAME = 'demeter', VERSION = 1, KEYS = { foods:'id', entries:'id', days:'day', kv:'k' };
  let idb = null;
  const pending = new Set();

  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const str = v => String(v ?? '');
  const pos = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  const isDay = v => /^\d{4}-\d\d-\d\d$/.test(v);
  const date = v => v && !isNaN(new Date(v)) ? str(v) : '';
  const low = v => Array.isArray(v) ? v.map(Number).filter(i => Number.isInteger(i) && i >= 0 && i < Calc.KEYS.length) : [];

  const cleanItem = x => ({ name:str(x.name), foodId:str(x.foodId), qty:pos(x.qty), unit:str(x.unit), n:Calc.cleanN(x.n), low:low(x.low) });

  function cleanFood(f) {
    if (!f || typeof f !== 'object' || !str(f.name).trim()) return null;
    const g = !!f.g, r = f.recipe;
    let portions = (Array.isArray(f.portions) ? f.portions : []).filter(p => Array.isArray(p) && str(p[0]).trim() && (!g || pos(p[1]))).map(p => [str(p[0]), g ? pos(p[1]) : 0]);
    if (!g) portions = portions.length ? portions.slice(0, 1) : [['serving', 0]];
    return {
      id:str(f.id || uid()), name:str(f.name).trim(), brand:str(f.brand), barcode:str(f.barcode), src:str(f.src || 'my'), g, n:Calc.cleanN(f.n), low:low(f.low), portions,
      recipe:r && typeof r === 'object' ? { items:(Array.isArray(r.items) ? r.items : []).filter(Boolean).map(cleanItem), servings:pos(r.servings) || 1, cooked:pos(r.cooked) } : null,
      updated:date(f.updated)
    };
  }
  function cleanEntry(e) {
    if (!e || typeof e !== 'object' || !isDay(str(e.day))) return null;
    return { id:str(e.id || uid()), day:str(e.day), meal:str(e.meal || 'Snacks'), at:date(e.at) || new Date().toISOString(), name:str(e.name || 'Food'), foodId:str(e.foodId),
      qty:pos(e.qty) || 1, unit:str(e.unit), grams:pos(e.grams), n:Calc.cleanN(e.n), low:low(e.low) };
  }
  const cleanDay = d => d && typeof d === 'object' && isDay(str(d.day)) ? { day:str(d.day), done:!!d.done } : null;
  const cleanAct = a => { a = a && typeof a === 'object' ? a : {}; return { type:Energy.type(a.type).id, miles:pos(a.miles), mph:pos(a.mph), incline:pos(a.incline), watts:pos(a.watts), effort:str(a.effort) }; };
  function cleanCardio(c) {
    if (!c || typeof c !== 'object' || !isDay(str(c.day)) || !pos(c.minutes)) return null;
    const id = str(c.id || uid()); return { k:'cardio:' + id, id, day:str(c.day), at:date(c.at) || new Date().toISOString(), minutes:pos(c.minutes), ...cleanAct(c) };
  }
  // What you added to an Athena workout: a corrected lifting time, or speed and incline for its cardio
  function cleanTweak(t) {
    if (!t || typeof t !== 'object' || !str(t.id)) return null;
    return { k:'session:' + str(t.id), id:str(t.id), minutes:pos(t.minutes), cardio:Object.fromEntries(Object.entries(t.cardio && typeof t.cardio === 'object' ? t.cardio : {}).map(([k, v]) => [k, cleanAct(v)])) };
  }
  // A barcode scanned with no connection. code is 14 digits.
  function cleanScan(s) {
    if (!s || typeof s !== 'object' || !/^\d{14}$/.test(str(s.code)) || !isDay(str(s.day))) return null;
    const id = str(s.id || uid()); return { k:'scan:' + id, id, code:str(s.code), day:str(s.day), meal:str(s.meal || 'Snacks'), at:date(s.at) || new Date().toISOString() };
  }
  function cleanProfile(p) {
    if (!p || typeof p !== 'object' || !pos(p.height) || !pos(p.born)) return null;
    return { height:pos(p.height), born:pos(p.born), sex:p.sex === 'm' ? 'm' : 'f', factor:Math.min(2.2, Math.max(1.1, pos(p.factor) || 1.2)) };
  }
  function cleanGoal(g) {
    if (!g || typeof g !== 'object' || !pos(g.weight) || !pos(g.start)) return null;
    return { weight:pos(g.weight), start:pos(g.start), mode:g.mode === 'date' ? 'date' : 'pace', pace:pos(g.pace), date:isDay(str(g.date)) ? str(g.date) : '', flex:g.flex === 'food' ? 'food' : 'cardio', eat:pos(g.eat), minutes:pos(g.minutes), act:cleanAct(g.act) };
  }
  function cleanSettings(s) {
    s = s && typeof s === 'object' ? s : {};
    const t = s.targets || {}, meals = [...new Set((Array.isArray(s.meals) ? s.meals : []).map(x => str(x).trim()).filter(Boolean))].slice(0, 10);
    return { k:'settings', targets:{ kcal:pos(t.kcal), protein:pos(t.protein), carbs:pos(t.carbs), fat:pos(t.fat) }, meals:meals.length ? meals : ['Breakfast', 'Lunch', 'Dinner', 'Snacks'],
      favs:[...new Set((Array.isArray(s.favs) ? s.favs : []).map(str))], profile:cleanProfile(s.profile), goal:cleanGoal(s.goal), usdaKey:str(s.usdaKey).trim().slice(0, 80) };
  }

  const wait = req => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
  async function open() {
    const req = indexedDB.open(NAME, VERSION);
    req.onupgradeneeded = () => { for (const s in KEYS) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s, { keyPath:KEYS[s] }); };
    idb = await wait(req);
    idb.onversionchange = () => { idb.close(); idb = null; };
    idb.onclose = () => { idb = null; };
  }

  // Runs one transaction. iOS sometimes drops the connection in the background, so it reconnects once.
  async function run(stores, mode, fn) {
    for (let tries = 0; ; tries++) {
      try {
        if (!idb) await open();
        const tx = idb.transaction(stores, mode);
        const out = fn(tx);
        await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error || new Error('Save was cancelled')); });
        return out;
      } catch (e) {
        if (tries || e.name === 'QuotaExceededError') throw e;
        try { idb && idb.close(); } catch (_) {}
        idb = null;
      }
    }
  }
  const track = p => { pending.add(p); p.catch(() => {}).finally(() => pending.delete(p)); return p; };
  const flush = () => Promise.allSettled([...pending]);

  const put = (store, ...items) => track(run([store], 'readwrite', tx => { for (const x of items) tx.objectStore(store).put(x); }));
  const del = (store, ...keys) => track(run([store], 'readwrite', tx => { for (const k of keys) tx.objectStore(store).delete(k); }));

  async function load() {
    const reqs = await run(Object.keys(KEYS), 'readonly', tx => Object.fromEntries(Object.keys(KEYS).map(s => [s, tx.objectStore(s).getAll()])));
    return clean({ foods:reqs.foods.result, entries:reqs.entries.result, days:reqs.days.result, settings:reqs.kv.result.find(x => x.k === 'settings'),
      cardio:reqs.kv.result.filter(x => str(x.k).startsWith('cardio:')), tweaks:reqs.kv.result.filter(x => str(x.k).startsWith('session:')), scans:reqs.kv.result.filter(x => str(x.k).startsWith('scan:')) });
  }

  function clean(raw) {
    const list = (v, fn) => (Array.isArray(v) ? v : []).map(fn);
    const foods = list(raw.foods, cleanFood), entries = list(raw.entries, cleanEntry), days = list(raw.days, cleanDay), cardio = list(raw.cardio, cleanCardio), tweaks = list(raw.tweaks, cleanTweak), scans = list(raw.scans, cleanScan);
    const skipped = [...foods, ...entries, ...days, ...cardio, ...tweaks, ...scans].filter(x => !x).length;
    return { foods:foods.filter(Boolean), entries:entries.filter(Boolean).sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0), days:days.filter(Boolean), cardio:cardio.filter(Boolean).sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0), tweaks:tweaks.filter(Boolean),
      scans:scans.filter(Boolean).sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0),
      settings:cleanSettings(raw.settings), skipped };
  }

  // Swaps everything in one transaction: it all lands, or nothing changes
  const replaceAll = data => track(run(Object.keys(KEYS), 'readwrite', tx => {
    for (const s in KEYS) tx.objectStore(s).clear();
    for (const s of ['foods', 'entries', 'days']) for (const x of data[s]) tx.objectStore(s).put(x);
    for (const x of [data.settings, ...data.cardio, ...data.tweaks, ...data.scans]) tx.objectStore('kv').put(x);
  }));

  return { uid, load, clean, put, del, replaceAll, flush, cleanFood, cleanEntry, cleanSettings, cleanCardio, cleanTweak, cleanScan };
})();
