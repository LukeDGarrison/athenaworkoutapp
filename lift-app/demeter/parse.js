'use strict';

// Turns "2 eggs, 1 cup rice, 6 oz chicken" or a pasted ingredient list into amounts and names.
// It only reads the text. foods.js finds the matching food.
const Parse = (() => {
  const FRACTIONS = { '½':'1/2','⅓':'1/3','⅔':'2/3','¼':'1/4','¾':'3/4','⅛':'1/8','⅜':'3/8','⅝':'5/8','⅞':'7/8','⅕':'1/5','⅙':'1/6' };
  const WORDS = { a:1, an:1, one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10, eleven:11, twelve:12 };
  const UNIT = {};
  const add = (unit, names) => names.split(' ').forEach(n => { UNIT[n] = unit; });
  add('g', 'g gram grams gr'); add('kg', 'kg kilo kilos kilogram kilograms'); add('oz', 'oz ounce ounces'); add('lb', 'lb lbs pound pounds');
  add('cup', 'c cup cups'); add('tbsp', 'tbsp tbsps tbs tablespoon tablespoons'); add('tsp', 'tsp tsps teaspoon teaspoons');
  add('ml', 'ml milliliter milliliters'); add('l', 'l liter liters litre litres'); add('pint', 'pint pints'); add('quart', 'quart quarts qt');
  for (const u of ['slice','piece','clove','can','scoop','stick','packet','package','container','bottle','glass','shot','bowl','mug','handful','serving','spear','stalk','fillet','patty','strip','wedge','ear','jar','bag','box','pinch','dash','link','bar','leaf','sprig','head','bunch','pack','order','square'])
    add(u, u === 'patty' ? 'patty patties' : u === 'leaf' ? 'leaf leaves' : /ch$|sh$|ss$|x$/.test(u) ? `${u} ${u}es` : `${u} ${u}s`);
  const SIZE = { small:'small', medium:'medium', med:'medium', large:'large', lg:'large', xl:'extra large', jumbo:'extra large' };
  const isMass = u => ['g','kg','oz','lb'].includes(u);
  const isVol = u => ['cup','tbsp','tsp','ml','l','pint','quart','fl oz'].includes(u);
  const isHolder = u => ['can','package','packet','container','bottle','jar','bag','box','pack','bar'].includes(u);

  // Words that describe how to prepare something, not what it is
  const PREP = new Set(('chopped diced minced sliced shredded grated crushed cubed halved quartered peeled seeded cored trimmed softened melted divided packed drained rinsed ' +
    'beaten sifted thawed frozen fresh freshly finely roughly coarsely thinly thickly lightly loosely firmly optional room temperature temp cold warm hot at to taste for serving garnish garnishing plus more ' +
    'needed as and or into pieces chunks inch cut boneless skinless lean organic ripe about approximately heaping scant level such your favorite cooled deveined pitted toasted uncooked').split(' '));
  const words = s => s.toLowerCase().split(/[^a-z0-9%&'/]+/).filter(Boolean);
  const allPrep = s => { const w = words(s); return !w.length || w.every(x => PREP.has(x)); };
  const stripPrep = s => s.split(/\s+/).filter(w => !PREP.has(w.toLowerCase().replace(/[^a-z]/g, '')) || /^(and|or)$/i.test(w)).join(' ').replace(/^(and|or)\s+|\s+(and|or)$/gi, '').trim();

  const tidy = s => s.replace(/[½⅓⅔¼¾⅛⅜⅝⅞⅕⅙]/g, c => ' ' + FRACTIONS[c] + ' ').replace(/⁄/g, '/').replace(/[–—]/g, '-').replace(/[“”]/g, '"').replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();

  function oneNumber(s) {
    let m = s.match(/^(\d+)\s+(?:and\s+)?(\d+)\s*\/\s*(\d+)(?![\d/%])/);
    if (m && +m[3]) return [+m[1] + m[2] / m[3], s.slice(m[0].length)];
    m = s.match(/^(\d+)\s*\/\s*(\d+)(?![\d/%])/);
    if (m && +m[2]) return +m[1] + +m[2] === 100 ? null : [m[1] / m[2], s.slice(m[0].length)];  // 80/20 beef is not a fraction
    m = s.match(/^(\d*\.\d+|\d+)(?![\d/%.])/);
    return m ? [+m[1], s.slice(m[0].length)] : null;
  }

  // Reads an amount off the front of the text. Returns [number, rest] or null.
  function takeQty(s) {
    const n = oneNumber(s);
    if (n) {
      const range = n[1].match(/^\s*(?:-|to)\s*(?=[\d.])/);  // "2-3 cloves" becomes 2.5
      if (range) { const hi = oneNumber(n[1].slice(range[0].length)); if (hi && hi[0] > n[0]) return [(n[0] + hi[0]) / 2, hi[1]]; }
      const next = n[1].match(/^([a-z]+)/i);
      if (next && !(next[1].toLowerCase() in UNIT) && !/^x$/i.test(next[1])) return null;  // "7up", "3d"
      return [n[0], n[1].replace(/^\s*x\s+/i, ' ')];
    }
    let m = s.match(/^(?:a\s+)?(half|quarter|dozen|couple|few)\b(?:\s+(?:of|a|an)\b)*/i);
    if (m && !/^\s*(and|&)\b/i.test(s.slice(m[0].length))) return [{ half:.5, quarter:.25, dozen:12, couple:2, few:3 }[m[1].toLowerCase()], s.slice(m[0].length)];
    m = s.match(/^([a-z]+)(?=\s)(?:\s+and\s+a\s+(half)\b)?/i);
    if (m && m[1].toLowerCase() in WORDS) {
      let q = WORDS[m[1].toLowerCase()] + (m[2] ? .5 : 0), rest = s.slice(m[0].length);
      const doz = rest.match(/^\s+dozen\b/i);
      if (doz) { q *= 12; rest = rest.slice(doz[0].length); }
      return [q, rest];
    }
    return null;
  }

  function takeUnit(s) {
    s = s.replace(/^[\s-]+/, '');
    let m = s.match(/^(?:fl\.?\s*oz\.?|fluid\s+ounces?)(?![a-z])/i);
    if (m) return ['fl oz', s.slice(m[0].length)];
    m = s.match(/^([a-z]+)\.?(?![a-z'])/i);
    if (!m) return ['', s];
    const unit = m[1] === 'T' ? 'tbsp' : m[1] === 't' ? 'tsp' : UNIT[m[1].toLowerCase()];
    return unit ? [unit, s.slice(m[0].length)] : ['', s];
  }

  function takeSize(s) {
    s = s.trim();
    let m = s.match(/^extra[\s-]+large\b/i);
    if (m) return ['extra large', s.slice(m[0].length)];
    m = s.match(/^([a-z]+)\b/i);
    const size = m && SIZE[m[1].toLowerCase()];
    return size ? [size, s.slice(m[0].length)] : ['', s];
  }

  // One item. qty is null when no amount was given.
  function line(text) {
    const raw = text.trim();
    let s = tidy(raw).replace(/^[-*•·▢□☐]+\s*/, '').replace(/^\d+[.)]\s+(?=\S)/, '');
    let inner = null, can = false;
    s = s.replace(/\(([^)]*)\)/g, (_, inside) => {  // "1 (14.5 oz) can" or "1 cup (120 g)"
      const q = takeQty(inside.trim());
      if (q && !inner) { const u = takeUnit(q[1]); if (isMass(u[0]) || isVol(u[0])) inner = { qty:q[0], unit:u[0] }; }
      return ' ';
    }).replace(/\s+/g, ' ').trim();

    let qty = null, unit = '', size = '', rest = s;
    const q = takeQty(s);
    if (q) {
      qty = q[0]; rest = q[1];
      const again = takeQty(rest.trim());  // "2 15-oz cans beans"
      if (again) { const u = takeUnit(again[1].replace(/^-/, ' ')); if (isMass(u[0]) || isVol(u[0])) { inner = { qty:again[0], unit:u[0] }; rest = u[1]; } }
      [size, rest] = takeSize(rest);
      [unit, rest] = takeUnit(rest);
      if (!size) [size, rest] = takeSize(rest);
      if (isMass(unit) || unit === 'fl oz') { const u = takeUnit(rest); if (isHolder(u[0]) && u[1].trim()) { rest = u[1]; can = u[0] === 'can'; } }  // "6 oz can tuna"
    } else {
      const m = s.match(/^(.*\S)\s+x?\s*(\d[\d./ ]*)\s*([a-z. ]*)$/i);  // "chicken 6 oz", "eggs x2"
      if (m) {
        const t = takeQty(m[2].trim() + ' '), u = m[3].trim() ? takeUnit(m[3]) : ['', ''];
        if (t && !u[1].trim() && (u[0] || !m[3].trim())) { qty = t[0]; unit = u[0]; rest = m[1]; }
      }
      if (qty === null) {
        const u = takeUnit(s);  // "bowl of cereal", "handful of almonds"
        if (u[0] && /^\s+of\s+\S/i.test(u[1])) { qty = 1; unit = u[0]; rest = u[1]; }
        else [size, rest] = takeSize(rest);
      }
    }
    if (inner) {
      can = can || unit === 'can';
      if (isMass(unit) || isVol(unit)) { if (isMass(inner.unit)) { qty = inner.qty; unit = inner.unit; } }  // the weight beats the cup
      else { qty = (qty === null ? 1 : qty) * inner.qty; unit = inner.unit; }
    }
    let name = rest.trim().replace(/^of\s+/i, '').replace(/^[,;:.\s-]+|[,;:.\s]+$/g, '');
    if (!name && unit && !isMass(unit) && !isVol(unit)) { name = unit; unit = ''; }  // "1 bar"
    return { raw, qty, unit, size, name, can };
  }

  const startsWithQty = s => { const q = takeQty(tidy(s)); return !!(q && q[1].trim()); };

  // Splits text into items. known(name) says whether a phrase is one food, so "mac and cheese" stays whole.
  function split(text, known = () => false) {
    const out = [];
    for (const row of String(text).split(/[\n;]+/)) {
      if (!row.trim() || /:\s*$/.test(row)) continue;  // skip headings like "For the sauce:"
      let held = '', depth = 0, cur = '';
      const parts = [];
      for (let i = 0; i < row.length; i++) {
        const c = row[i];
        if (c === '(') depth++; else if (c === ')') depth = Math.max(0, depth - 1);
        if (c === ',' && !depth && !(/\d/.test(row[i - 1] || '') && /^\d{3}\b/.test(row.slice(i + 1)))) { parts.push(cur); cur = ''; } else cur += c;
      }
      parts.push(cur);
      for (const p of parts) {
        if (!p.trim()) continue;
        if (held) { held += ' ' + p.trim(); if (!allPrep(line(held).name)) { out.push(held); held = ''; } continue; }
        if (allPrep(p) && !startsWithQty(p)) continue;                                  // ", diced"
        if (/\bto taste$/i.test(p.trim()) && allPrep(p)) continue;
        const l = line(p);
        if (l.qty !== null && l.name && allPrep(l.name)) { held = p.trim(); continue; }  // "1 lb boneless, skinless chicken"
        out.push(p.trim());
      }
      if (held) out.push(held);
    }
    // "eggs and toast" is two foods, "peanut butter and jelly" is one
    const cut = s => {
      const l = line(s);
      if (known(l.name) || known(stripPrep(l.name))) return [s];
      const re = /\s+(?:and|with|\+|&|plus)\s+/gi; let m;
      while ((m = re.exec(s))) {
        const left = s.slice(0, m.index), right = s.slice(m.index + m[0].length);
        if (!left.trim() || !right.trim() || /^a\s+half\b/i.test(right) || /^\d+\s*\/\s*\d+/.test(right) && /\d$/.test(left)) continue;
        const ln = line(left).name, rn = line(right).name;
        if (startsWithQty(right) || (known(ln) || known(stripPrep(ln))) && (known(rn) || known(stripPrep(rn)))) return [...cut(left), ...cut(right)];
      }
      return [s];
    };
    return out.flatMap(cut);
  }

  const list = (text, known) => split(text, known).map(line).filter(l => l.name);

  return { list, line, split, stripPrep, isMass, isVol, words };
})();
