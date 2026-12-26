'use strict';

// Finds foods: search, matching typed names, and working out what "1 cup" or "2 large" means for a food.
const Foods = (() => {
  const SOURCES = { s:'USDA', f:'USDA', n:'USDA', my:'My food', recipe:'My recipe', off:'Open Food Facts', usdab:'USDA brands' };
  let usda = [], common = [], mine = [], alias = new Map(), byId = new Map(), uses = new Map();

  const stem = w => {
    w = w.replace(/'s$/, '');
    if (w.length < 4) return w;
    if (/ies$/.test(w)) return w.slice(0, -3) + 'y';
    if (/ie$/.test(w)) return w.slice(0, -2) + 'y';
    if (/oes$/.test(w)) return w.slice(0, -2);
    if (/(s|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
    if (/s$/.test(w) && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
    return w;
  };
  const stems = s => Parse.words(s).map(stem);
  const key = s => stems(s).join(' ');
  const hay = s => ' ' + key(s) + ' ';

  // data is foods.json, plain is common.json
  function load(data, plain) {
    usda = data.foods.map(([id, name, src, n, portions]) => ({ id:'u:' + id, name, src, g:true, n, portions }));
    const base = new Map(usda.map(f => [f.id, f]));
    alias = new Map();
    common = plain.map(([name, names, id, portions]) => {
      const f = { ...base.get('u:' + id), id:'c:' + name, name, usda:base.get('u:' + id).name, portions, common:true };
      f.hays = [name, ...names].map(hay);
      for (const a of [name, ...names]) alias.set(key(a), f);
      return f;
    });
    usda.forEach(f => { f.hays = [hay(f.name)]; });
    index();
  }

  function setMine(list) {
    mine = list.map(f => ({ ...f, own:true, hays:[hay(f.name + ' ' + (f.brand || ''))] }));
    index();
  }
  function setUses(map) { uses = map; }
  function index() { byId = new Map([...usda, ...common, ...mine].map(f => [f.id, f])); }
  const get = id => byId.get(id) || null;
  const sourceLabel = f => SOURCES[f.recipe ? 'recipe' : f.src] || 'My food';

  function score(f, toks, full, partial) {
    let best = -Infinity;
    for (const h of f.hays) {
      let hit = 0;
      for (const t of toks) if (h.includes(' ' + t)) hit++;
      if (hit < toks.length - (partial ? 1 : 0)) continue;
      const count = h.trim().split(' ').length;
      let s = 40 * hit / Math.max(count, toks.length) - (toks.length - hit) * 60;
      if (h.trim() === full) s += 100;
      if (h.startsWith(' ' + toks[0])) s += 15;
      if (s > best) best = s;
    }
    if (best === -Infinity) return best;
    return best + (f.own ? 60 : f.common ? 50 : f.src === 'f' ? 4 : 0) + Math.min(uses.get(f.id) || 0, 20) * 3;
  }

  function search(text, limit = 30) {
    const toks = stems(text); if (!toks.length) return [];
    const full = toks.join(' ');
    const run = partial => {
      const out = [];
      for (const group of [mine, common, usda]) for (const f of group) { const s = score(f, toks, full, partial); if (s > -Infinity) out.push([s, f]); }
      return out;
    };
    let found = run(false);
    if (!found.length && toks.length > 2) found = run(true);
    return found.sort((a, b) => b[0] - a[0] || a[1].name.length - b[1].name.length).slice(0, limit).map(x => x[1]);
  }

  const mineByName = k => mine.find(f => key(f.name) === k);
  const exact = name => { const k = key(name); return k ? mineByName(k) || alias.get(k) || null : null; };
  const known = name => !!exact(name);

  // Best food for a typed name. sure is false when it's a guess the user should look at.
  function match(name, raw = false) {
    let f = exact(name), sure = !!f;
    if (!f) { f = exact(Parse.stripPrep(name)); sure = !!f; }
    if (!f) { f = search(Parse.stripPrep(name) || name, 1)[0] || null; }
    // Recipes list food before cooking, so "1 lb chicken breast" means raw there
    if (raw && f && f.common && !/\bcooked\b/i.test(name)) {
      const stemName = f.name.replace(/, cooked.*$/, '');
      const swap = f.name !== stemName && (common.find(x => x.name === stemName + ', raw') || common.find(x => x.name === stemName + ', dry'));
      if (swap) f = swap;
      if (f.name === 'Potato, baked with skin') f = common.find(x => x.name === 'Potato, raw') || f;
      if (f.name === 'Sweet potato, baked') f = common.find(x => x.name === 'Sweet potato, raw') || f;
    }
    return { food:f, sure };
  }

  // When a food has no size with that name, these are treated as a volume (in teaspoons)
  const ROUGH = { glass:48, mug:48, bowl:72, handful:12, shot:9, pinch:1 / 16, dash:1 / 8 };

  // Turns a parsed amount into one of the food's own units
  function fit(food, item) {
    const units = Calc.units(food), first = units[0][0];
    let { qty, unit, size } = item;
    const q = qty === null ? 1 : qty;
    const done = (n, label, sure = true) => ({ qty:Calc.round(n, 3), unit:label, sure });
    const find = re => units.find(u => re.test(u[0].toLowerCase()));

    if (!food.g) return done(q, first, !unit || unit === 'serving' || first.toLowerCase().includes(unit));
    if (Parse.isMass(unit)) return unit === 'kg' ? done(q * 1000, 'g') : done(q, unit);
    if (Parse.isVol(unit)) {
      const own = units.find(u => u[0].toLowerCase() === unit);
      if (own) return done(q, own[0]);
      const tsp = Calc.perTsp(food);
      if (tsp) return done(q * Calc.VOL[unit] / 48, 'cup');
      return done(q, first, false);
    }
    if (unit) {
      const same = { strip:'strip|slice', slice:'slice|strip', pack:'pack|package|packet|bag', package:'package|pack|packet', packet:'packet|pack|package', bag:'bag|pack', bottle:'bottle|can', square:'square|piece' }[unit] || unit;
      const own = find(new RegExp('(^|[^a-z])(' + same + ')(e?s)?([^a-z]|$)'));
      if (own) return done(q, own[0]);
      if (unit === 'serving') return done(q, first);
      if (unit === 'head' || unit === 'bunch' || !(unit in ROUGH)) {
        // "2 pieces of toast": use the food's own countable size
        const count = units.find(u => !Calc.volOf(u[0]) && !(u[0] in Calc.MASS));
        return done(q, (count || units[0])[0], !!count && unit === 'piece');
      }
      const tsp = Calc.perTsp(food);
      return tsp ? done(q * ROUGH[unit] / 48, 'cup', false) : done(q, first, false);
    }
    if (size) { const own = find(new RegExp('^' + size + '\\b')) || find(new RegExp('\\b' + size + '\\b')); if (own) return done(q, own[0]); }
    if (qty === null) return done(first === 'tsp' ? .25 : 1, first);  // "salt" on its own is a pinch, not a spoonful
    const count = units.find(u => !Calc.volOf(u[0]) && !(u[0] in Calc.MASS) && !/^(serving|half cup|quarter cup)/.test(u[0]));
    return count ? done(q, count[0], !size) : done(q, first, false);
  }

  // The size printed on a can includes its liquid. These are the rough share that's food.
  const drained = item => /\b(tuna|chicken|salmon)\b/i.test(item.name) ? .75 : /drain/i.test(item.raw) || /bean|chickpea|garbanzo|\bcorn\b|\bpeas\b|olive/i.test(item.name) && !/baked|refried/i.test(item.name) ? .6 : 0;

  // Text in, rows out: { raw, name, food, qty, unit, sure }
  function read(text, raw = false) {
    return Parse.list(text, known).map(item => {
      const { food, sure } = match(item.name, raw);
      if (!food) return { raw:item.raw, name:item.name, food:null, qty:item.qty === null ? 1 : item.qty, unit:item.unit || 'serving', sure:false, item };
      const a = fit(food, item), wet = item.can && drained(item);
      if (wet && a.unit in Calc.MASS) return { raw:item.raw, name:item.name, food, qty:Calc.round(a.qty * wet, 1), unit:a.unit, sure, note:'Counted without the liquid in the can', item };
      return { raw:item.raw, name:item.name, food, qty:a.qty, unit:a.unit, sure:sure && a.sure, item };
    });
  }

  return { load, setMine, setUses, get, search, match, fit, read, known, key, sourceLabel, get size() { return usda.length; } };
})();
