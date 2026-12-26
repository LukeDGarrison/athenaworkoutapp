'use strict';

// Barcodes and packaged foods. Open Food Facts first, then USDA's branded list if you've added a key in Settings.
// Both are filled in by volunteers and companies, so bad numbers are common. Anything impossible becomes unknown,
// and food.js always asks you to compare with the label before it saves.
const Sources = (() => {
  // ---------- barcodes. Saved as 14 digits, so the same product always matches however it was read ----------
  const digits = s => String(s ?? '').replace(/\D/g, '');
  const pad = d => d.padStart(14, '0');
  function checks(d) {  // the last digit is worked out from the others, which catches misreads and typos
    let s = 0; for (let i = d.length - 2, w = 3; i >= 0; i--, w = 4 - w) s += d[i] * w;
    return (10 - s % 10) % 10 === Number(d[d.length - 1]);
  }
  // UPC-E is the short 8 digit code on small packages. It stands for a full 12 digit one.
  function expand(e) {
    const [s, a, b, c, d, f, x, k] = e;
    return s + (x <= '2' ? a + b + x + '0000' + c + d + f : x === '3' ? a + b + c + '00000' + d + f : x === '4' ? a + b + c + d + '00000' + f : a + b + c + d + f + '0000' + x) + k;
  }
  function code(text, format = '') {
    const d = digits(text);
    if (d.length === 8 && (/upc-?e/i.test(format) || !format && d[0] === '0') && checks(expand(d))) return pad(expand(d));
    return [8, 12, 13, 14].includes(d.length) && Number(d) && checks(d) ? pad(d) : '';
  }
  // Codes starting with 2 are printed by the store for its own meat, deli, and bakery. No database has them.
  const storeLabel = c => /^0(2|02)/.test(c) || /^000000[02]\d{7}$/.test(c);
  const bare = c => c.replace(/^0+/, '');
  const short = c => { const b = bare(c); return b.padStart(b.length <= 8 ? 8 : b.length <= 12 ? 12 : b.length, '0'); };
  const offCode = c => { const b = bare(c); return b.padStart(b.length <= 8 ? 8 : 13, '0'); };

  // ---------- cleaning up what comes back ----------
  const numOr = v => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? Math.max(0, n) : null; };
  const pos = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  // Highest believable amount per 100 g, in Calc.KEYS order
  const MAX = [920, 101, 101, 101, 101, 101, 101, 40000, 10000, 5000, 200, 3500, 8000, 101];

  // Blanks out impossible numbers. serving is grams, or 0 when n is already for one serving.
  function tidy(n, serving, per100) {
    const odd = [], drop = i => { if (n[i] !== null) { n[i] = null; odd.push(i); } };
    if (per100) n.forEach((v, i) => { if (v !== null && v > MAX[i]) drop(i); });
    // Someone typing milligrams as grams is the most common mistake: a real can of Coke came back with 45 g of sodium
    const sodium = n[7] === null ? 0 : per100 && serving ? n[7] * serving / 100 : n[7];
    if (sodium > (per100 && !serving ? 10000 : 5000) || serving && sodium > 0 && sodium < 1) drop(7);  // the other way round gives 0.1 mg, which no label prints
    if (n[6] !== null && n[3] !== null && n[6] > n[3] * 1.1 + .5) drop(6);
    if (n[5] !== null && n[2] !== null && n[5] > n[2] * 1.1 + .5) drop(5);
    return odd;
  }

  // "2 cookies (30 g)" -> "2 cookies", "1 bar (60g)" -> "bar", "39g" -> "serving"
  const WEIGHT = /[\d.,\/]+\s*(grams?|grm|gr|g|ml|mlt|milliliters?|cl|liters?|l|fl\.?\s*oz|fluid ounces?|oz|onz|ounces?)\b\.?/gi;
  function servingName(text) {
    const s = String(text ?? ''), inside = (s.match(/\(([^)]*)\)/) || [])[1] || '';
    for (const part of [s.replace(/\([^)]*\)?/g, ' '), inside]) {
      const t = part.replace(WEIGHT, ' ').replace(/[|=~]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,.\-]+|[\s,.\-]+$/g, '').replace(/^1(\.0+)?\s+(?=\D)/, '').toLowerCase();
      if (/[a-z]/.test(t) && t.length <= 30 && !/^(portion|serving|about)s?$/.test(t)) return t;
    }
    return 'serving';
  }
  // Grams or ml written in the text, for when the separate number is missing
  function servingAmount(text) {
    const m = String(text ?? '').replace(',', '.').match(/([\d.]+)\s*(g|grams?|grm|gr|ml|mlt)\b/i); return m ? pos(m[1]) : 0;
  }

  // Builds a food in the shape calc.js uses. x = { name, brand, barcode, src, per100, perServing, amount, unit, text, pack }
  function build(x) {
    const liquid = x.unit === 'ml', amount = x.amount > 0 && x.amount <= 5000 ? x.amount : 0, name = servingName(x.text);
    let n = x.per100, g = true;
    if (n[0] === null && x.perServing && x.perServing[0] !== null) { if (amount) n = Calc.scale(x.perServing, 100 / amount); else { n = x.perServing; g = false; } }
    n = Calc.cleanN(n);
    const odd = tidy(n, g ? amount : 0, g), portions = [];
    if (!g) portions.push([name, 0]);
    else {
      if (amount) portions.push([name, amount]);
      // Liquids are listed per 100 ml, so here 1 "gram" is 1 ml
      if (liquid) for (const p of [['fl oz', 29.5735], ['ml', 1]]) if (p[0] !== name) portions.push(p);
      if (!amount && !liquid) portions.push(['100 g', 100]);
      if (x.pack > amount * 1.2 && x.pack <= 3000) portions.push(['whole package', x.pack]);
    }
    return { id:'', name:String(x.name || '').trim().slice(0, 120), brand:String(x.brand || '').trim().slice(0, 60), barcode:x.barcode, src:x.src, g, n, portions, recipe:null, odd };
  }

  // OFF gives grams for everything except calories, and alcohol as percent by volume
  const OFF = [['energy-kcal', 1], ['proteins', 1], ['carbohydrates', 1], ['fat', 1], ['fiber', 1], ['sugars', 1], ['saturated-fat', 1], ['sodium', 1000], ['potassium', 1000], ['calcium', 1000], ['iron', 1000], ['cholesterol', 1000], ['caffeine', 1000], ['alcohol', .789]];
  function fromOff(p, c) {
    const m = p.nutriments || {}, read = end => {
      const n = OFF.map(([k, f]) => { const v = numOr(m[k + end]); return v === null ? null : v * f; });
      if (n[0] === null) { const kj = numOr(m['energy-kj' + end] ?? m['energy' + end]); if (kj !== null) n[0] = kj / 4.184; }
      if (n[13] === 0) n[13] = null;  // filled in as 0 when nobody checked
      return n;
    };
    const brand = [].concat(p.brands || []).join(',').split(',')[0].replace(/^\w\w:/, '').replace(/-/g, ' ');
    const unit = /ml/i.test(p.serving_quantity_unit || '') || !p.serving_quantity_unit && (/ml/i.test(p.product_quantity_unit || '') || /\d\s*(ml|fl)/i.test(p.serving_size || '')) ? 'ml' : 'g';
    return build({ name:p.product_name || p.product_name_en, brand, barcode:c || code(p.code), src:'off', per100:read('_100g'), perServing:read('_serving'), amount:pos(p.serving_quantity) || servingAmount(p.serving_size), unit, text:p.serving_size, pack:pos(p.product_quantity) });
  }

  const USDA = [[1008, 2047, 2048], [1003], [1005], [1004], [1079], [2000, 1063], [1258], [1093], [1092], [1087], [1089], [1253], [1057], [1018]];
  const titled = s => s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s(&/-])[a-z]/g, x => x.toUpperCase()) : s;
  function fromUsda(f) {
    const by = new Map((f.foodNutrients || []).map(x => [x.nutrientId, x.value])), id = pad(digits(f.gtinUpc)), unit = /^ml/i.test(f.servingSizeUnit || '') ? 'ml' : 'g';
    return build({ name:titled(String(f.description || '')), brand:titled(String(f.brandName || f.brandOwner || '')), barcode:id.length === 14 && checks(id) ? id : '', src:'usdab', per100:USDA.map(ids => numOr(by.get(ids.find(i => by.has(i))))), perServing:null,
      amount:/^(g|grm|ml|mlt)$/i.test(f.servingSizeUnit || '') ? pos(f.servingSize) : 0, unit, text:f.householdServingFullText, pack:0 });
  }

  // ---------- network ----------
  // Errors carry why: 'offline' or 'busy' (the site is down or wants us to slow down)
  const fail = why => Object.assign(new Error(why), { why });
  async function getJson(url, headers) {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 12000);
    try {
      let r; try { r = await fetch(url, { headers, signal:stop.signal, credentials:'omit', referrerPolicy:'no-referrer' }); } catch (e) { throw fail(navigator.onLine === false || !stop.signal.aborted ? 'offline' : 'busy'); }
      if (r.status === 404) return null;
      if (r.status === 401 || r.status === 403) throw fail('key');
      if (!r.ok) throw fail('busy');
      try { return await r.json(); } catch (e) { throw fail('busy'); }
    } finally { clearTimeout(t); }
  }
  const FIELDS = 'code,product_name,product_name_en,brands,serving_size,serving_quantity,serving_quantity_unit,product_quantity,product_quantity_unit,nutriments';
  async function offLookup(c) {
    const r = await getJson(`https://world.openfoodfacts.org/api/v2/product/${offCode(c)}.json?fields=${FIELDS}`);
    return r && r.status === 1 && r.product ? fromOff(r.product, c) : null;
  }
  // The key goes in a header, never in the address
  const usdaSearch = (q, key, size) => getJson(`https://api.nal.usda.gov/fdc/v1/foods/search?dataType=Branded&pageSize=${size}&query=${encodeURIComponent(q)}`, { 'X-Api-Key':key }).then(r => r && Array.isArray(r.foods) ? r.foods : []);
  async function usdaLookup(c, key) {
    for (const q of [c, short(c)]) {
      const hits = (await usdaSearch(q, key, 10)).filter(f => pad(digits(f.gtinUpc)) === c).sort((a, b) => String(b.publishedDate).localeCompare(String(a.publishedDate)));
      if (hits.length) return fromUsda(hits[0]);
    }
    return null;
  }

  // One product, or null if nobody has it. A result can still be missing calories.
  async function lookup(c, key) {
    let off = null, err = null;
    try { off = await offLookup(c); } catch (e) { err = e; }
    if (off && off.name && off.n[0] !== null) return off;
    if (key) try { const u = await usdaLookup(c, key); if (u) return u; } catch (e) { if (!off) throw err || e; }
    if (err) throw err;
    return off;
  }

  async function search(text, key) {
    const q = String(text).replace(/[^\p{L}\p{N}%.' ]+/gu, ' ').trim().slice(0, 80), words = Foods.key(q).split(' ').filter(Boolean); if (!words.length) return [];
    const jobs = [getJson(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&langs=en&page_size=40&fields=${FIELDS}`).then(r => (r && Array.isArray(r.hits) ? r.hits : []).map(h => fromOff(h)))];
    if (key) jobs.push(usdaSearch(q, key, 25).then(l => l.map(fromUsda)));
    const done = await Promise.allSettled(jobs), good = done.filter(d => d.status === 'fulfilled');
    if (!good.length) throw done[0].reason;
    const seen = new Set(), out = [];
    good.flatMap(d => d.value).forEach((f, i) => {
      if (!f.name || f.n[0] === null || f.barcode && seen.has(f.barcode)) return; if (f.barcode) seen.add(f.barcode);
      const hay = ' ' + Foods.key(f.name + ' ' + f.brand) + ' ', hit = words.filter(w => hay.includes(' ' + w)).length;
      if (hit < words.length - (words.length > 2 ? 1 : 0)) return;
      out.push([hit * 100 + (/^00/.test(f.barcode) ? 30 : 0) + (f.portions[0][0] !== '100 g' ? 5 : 0) - i * .5, f]);  // 00 is a US or Canadian code
    });
    const list = out.sort((a, b) => b[0] - a[0]).slice(0, 20).map(x => x[1]);
    list.badKey = done.some(d => d.status === 'rejected' && d.reason.why === 'key');
    return list;
  }

  return { code, short, storeLabel, servingName, fromOff, fromUsda, lookup, search };
})();
