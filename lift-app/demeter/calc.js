'use strict';

// Nutrition math. No screens and no storage in here, so tests/index.html can check it alone.
//
// A food looks like this:
//   { id, name, brand, src, g, n, portions }
//   g: true   n is per 100 grams, and portions are [label, grams]
//   g: false  no weight known, n is per one portion, and portions are [[label, 0]]
// n is a list of 14 numbers in the order of KEYS. null means "unknown" and must never be shown as 0.
const Calc = (() => {
  const KEYS = ['kcal','protein','carbs','fat','fiber','sugar','satfat','sodium','potassium','calcium','iron','cholesterol','caffeine','alcohol'];
  const LABELS = ['Calories','Protein','Carbs','Fat','Fiber','Sugar','Saturated fat','Sodium','Potassium','Calcium','Iron','Cholesterol','Caffeine','Alcohol'];
  const UNITS = ['','g','g','g','g','g','g','mg','mg','mg','mg','mg','mg','g'];
  const MASS = { g:1, oz:28.349523, lb:453.59237, kg:1000 };
  // Volumes in teaspoons
  const VOL = { tsp:1, tbsp:3, 'fl oz':6, cup:48, ml:0.202884, l:202.884, pint:96, quart:192 };

  const blank = () => KEYS.map(() => null);
  const cleanN = list => KEYS.map((_, i) => {
    const v = Array.isArray(list) ? list[i] : null;
    if (v === null || v === undefined || v === '') return null;
    const x = Number(v);
    return Number.isFinite(x) ? Math.max(0, x) : null;
  });
  const scale = (n, f) => n.map(v => v === null ? null : v * f);

  // Adds up things that have n. low lists nutrients where at least one item didn't know its number.
  function total(items) {
    const n = blank(), low = new Set();
    for (const it of items) {
      (it.low || []).forEach(i => low.add(i));
      it.n.forEach((v, i) => { if (v === null) low.add(i); else n[i] = (n[i] || 0) + v; });
    }
    return { n, low:[...low].sort((a, b) => a - b) };
  }

  const volOf = label => { const m = String(label).toLowerCase().match(/^(fl oz|cup|tbsp|tsp)\b/); return m ? m[1] : ''; };

  // Grams in one teaspoon, worked out from any cup or spoon size the food has
  function perTsp(food) {
    if (!food.g) return 0;
    const vols = food.portions.filter(p => p[1] > 0 && volOf(p[0]));
    const best = vols.find(p => p[0].toLowerCase() === volOf(p[0])) || vols[0];
    return best ? best[1] / VOL[volOf(best[0])] : 0;
  }

  // Every unit you can log this food in, as [label, grams]
  function units(food) {
    if (!food.g) return food.portions.length ? food.portions.map(p => [p[0], 0]) : [['serving', 0]];
    const out = food.portions.filter(p => p[1] > 0).map(p => [p[0], p[1]]);
    const has = u => out.some(p => p[0].toLowerCase() === u);
    const tsp = perTsp(food);
    if (tsp) for (const u of ['cup','tbsp','tsp']) if (!has(u)) out.push([u, tsp * VOL[u]]);
    for (const u of ['g','oz','lb']) if (!has(u)) out.push([u, MASS[u]]);
    return out;
  }

  // Nutrition for an amount. Returns null if the unit doesn't fit the food.
  function amount(food, qty, unit) {
    const q = Number(qty);
    if (!Number.isFinite(q) || q < 0) return null;
    const u = units(food).find(p => p[0] === unit);
    if (!u) return null;
    const grams = food.g ? q * u[1] : 0;
    return { grams, n:scale(food.n, food.g ? grams / 100 : q), low:food.low || [] };
  }

  const macroKcal = n => (n[1] || 0) * 4 + (n[2] || 0) * 4 + (n[3] || 0) * 9 + (n[13] || 0) * 7;

  // True when label numbers don't roughly add up. A typo check, not proof: fiber and sugar alcohols throw it off.
  function macrosOff(n) {
    if (n[0] === null || n[1] === null || n[2] === null || n[3] === null) return false;
    const m = macroKcal(n);
    return Math.abs(m - n[0]) > Math.max(25, 0.2 * Math.max(n[0], m));
  }

  // Turns a recipe's ingredients into one food
  function recipeFood(items, servings, cooked) {
    const t = total(items), s = Number(servings) > 0 ? Number(servings) : 1, w = Number(cooked) > 0 ? Number(cooked) : 0;
    return w
      ? { g:true, n:scale(t.n, 100 / w), low:t.low, portions:[['serving', w / s]] }
      : { g:false, n:scale(t.n, 1 / s), low:t.low, portions:[['serving', 0]] };
  }

  const round = (v, dp = 0) => { const f = 10 ** dp; return Math.round(v * f) / f; };
  // "12", "3.4", "?" when unknown, "12+" when some of it is unknown
  const show = (v, i, low) => v === null ? '?' : (i > 0 && v < 10 ? round(v, 1) : round(v)).toLocaleString() + (low && low.includes(i) ? '+' : '');

  return { KEYS, LABELS, UNITS, MASS, VOL, blank, cleanN, scale, total, volOf, perTsp, units, amount, macroKcal, macrosOff, recipeFood, round, show };
})();
