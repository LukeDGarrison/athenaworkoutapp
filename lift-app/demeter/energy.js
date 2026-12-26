'use strict';

// Calories burned and the weight goal planner. Math only: no screens, no storage.
// Everything here returns NET calories, meaning only what the exercise added. The baseline already
// covers what you'd have burned sitting still, so using totals would count that part twice.
const Energy = (() => {
  const KG = 0.45359237, MPM = 26.8224, PER_LB = 3500, LIFT_MET = 3.5, MIN_PER_SET = 3, LONG = 180;

  // Effort numbers are METs from the 2024 Compendium of Physical Activities (pacompendium.com).
  // The middle one is the default. Walk and Run use the ACSM speed and incline formulas instead.
  const TYPES = [
    { id:'walk', name:'Walk', mph:3, fields:['miles','mph','incline'] },
    { id:'run', name:'Run', mph:6, fields:['miles','mph','incline'] },
    { id:'bike', name:'Stationary bike', efforts:[['Easy', 5], ['Moderate', 6.8], ['Hard', 10.3]], fields:['watts'] },
    { id:'ride', name:'Bike ride', efforts:[['Easy', 5.8], ['Moderate', 8], ['Hard', 10]], fields:['miles','mph'] },
    { id:'elliptical', name:'Elliptical', efforts:[['Moderate', 5], ['Hard', 9]], fields:[] },
    { id:'stairs', name:'Stairs', efforts:[['Easy', 4.5], ['Moderate', 6.8], ['Hard', 9.3]], fields:[] },
    { id:'row', name:'Rowing', efforts:[['Moderate', 5], ['Hard', 7.3]], fields:['watts'] },
    { id:'swim', name:'Swim', efforts:[['Easy', 5.8], ['Moderate', 8], ['Hard', 9.8]], fields:[] },
    { id:'rope', name:'Jump rope', efforts:[['Easy', 8.3], ['Moderate', 11.8], ['Hard', 12.3]], fields:[] },
    { id:'hike', name:'Hike', efforts:[['Easy', 3.8], ['Moderate', 5.3], ['Hard', 7.8]], fields:['miles'] },
    { id:'hiit', name:'HIIT', efforts:[['Moderate', 7], ['Hard', 11]], fields:[] },
    { id:'basketball', name:'Basketball', efforts:[['Easy', 5], ['Moderate', 7.5], ['Hard', 8]], fields:[] },
    { id:'soccer', name:'Soccer', efforts:[['Moderate', 7], ['Hard', 9.5]], fields:[] },
    { id:'tennis', name:'Tennis', efforts:[['Easy', 5], ['Moderate', 6.8], ['Hard', 8]], fields:[] },
    { id:'martial', name:'Boxing or martial arts', efforts:[['Easy', 5.3], ['Moderate', 7.3], ['Hard', 10.3]], fields:[] },
    { id:'other', name:'Other', efforts:[['Easy', 3.5], ['Moderate', 5], ['Hard', 7.5]], fields:[] }
  ];
  const type = id => TYPES.find(t => t.id === id) || TYPES[TYPES.length - 1];
  const defaultEffort = t => t.efforts ? (t.efforts.find(e => e[0] === 'Moderate') || t.efforts[0])[0] : '';
  const pos = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };

  const metNet = (met, lb, min) => Math.max(0, met - 1) * 3.5 * lb * KG / 200 * min;
  const vo2Net = (vo2, lb, min) => Math.max(0, vo2) * lb * KG / 200 * min;  // ml per kg per minute above rest
  const band = (v, list) => list.find(x => v < x[0])[1];

  // Speed from what was entered: distance over time beats a typed speed
  const speed = a => pos(a.miles) && pos(a.minutes) ? pos(a.miles) / (pos(a.minutes) / 60) : pos(a.mph);

  // a = { type, minutes, miles, mph, incline, watts, effort }. sure is false when speed or effort was assumed.
  function cardio(a, lb) {
    const t = type(a.type), min = pos(a.minutes), w = pos(a.watts), v = speed(a);
    if (!min || !pos(lb)) return { net:0, sure:false, mph:0 };
    if (t.id === 'walk' || t.id === 'run') {
      const mph = v || t.mph, s = mph * MPM, g = pos(a.incline) / 100, run = t.id === 'run' || mph > 5;
      return { net:vo2Net(run ? .2 * s + .9 * s * g : .1 * s + 1.8 * s * g, lb, min), sure:!!v, mph };
    }
    if (t.id === 'bike' && w) return { net:vo2Net(10.8 * w / (lb * KG) + 3.5, lb, min), sure:true, mph:0 };
    if (t.id === 'row' && w) return { net:metNet(band(w, [[100, 5], [150, 7.5], [200, 11], [Infinity, 14]]), lb, min), sure:true, mph:0 };
    if (t.id === 'ride' && v) return { net:metNet(band(v, [[8, 4], [10, 5.8], [12, 6.8], [14, 8], [16, 10], [Infinity, 12]]), lb, min), sure:true, mph:v };
    const e = t.efforts.find(x => x[0] === a.effort);
    return { net:metNet((e || t.efforts.find(x => x[0] === defaultEffort(t)))[1], lb, min), sure:!!e, mph:v };
  }

  const lifting = (min, lb) => metNet(LIFT_MET, lb, min);

  function typeFromName(name) {
    const n = String(name).toLowerCase();
    const rules = [[/tread|walk/, 'walk'], [/\brun|jog|sprint/, 'run'], [/ellip|cross.?train/, 'elliptical'], [/stair|step/, 'stairs'], [/\brow|\berg\b/, 'row'], [/outdoor.*(bike|cycl)|bike ride/, 'ride'], [/bike|cycl|spin|peloton/, 'bike'],
      [/swim/, 'swim'], [/rope/, 'rope'], [/hik|ruck/, 'hike'], [/hiit|interval|tabata/, 'hiit'], [/basketball/, 'basketball'], [/soccer/, 'soccer'], [/tennis/, 'tennis'], [/box|martial|jiu|karate/, 'martial']];
    return (rules.find(r => r[0].test(n)) || [0, 'other'])[1];
  }

  // Reads one Athena workout. help = { isCardio(ex), parseTime(text) }. tweak holds details added on the food side.
  function fromSession(s, help, tweak) {
    const cardioList = [], seen = {}; let sets = 0, cardioMin = 0;
    for (const e of s.ex) {
      if (!help.isCardio(e)) { sets += e.sets.filter(x => x.done).length; continue; }
      const used = e.sets.filter(x => x.done || String(x.time || '').trim()); if (!used.length) continue;
      const minutes = used.reduce((n, x) => n + (help.parseTime(x.time) || 0), 0) / 60;
      seen[e.exId] = (seen[e.exId] || 0) + 1;
      const key = e.exId + '#' + seen[e.exId], add = tweak && tweak.cardio && tweak.cardio[key] || {};
      cardioMin += minutes;
      cardioList.push({ key, name:e.name, type:typeFromName(e.name), ...add, minutes });
    }
    const start = new Date(s.date).getTime(), end = s.endedAt ? new Date(s.endedAt).getTime() : NaN, clock = (end - start) / 60000;
    let min = 0, why = '';
    if (sets) {
      if (tweak && pos(tweak.minutes)) { min = pos(tweak.minutes); why = 'yours'; }
      else if (clock >= 1 && clock <= LONG) min = Math.max(0, clock - cardioMin);  // cardio time comes out of lifting time
      else { min = sets * MIN_PER_SET; why = clock > LONG ? 'long' : 'none'; }     // a forgotten Finish button isn't an 11 hour workout
    }
    return { id:s.id, name:s.name, date:s.date, sets, minutes:min, why, cardio:cardioList };
  }

  // ---------- weight ----------
  // One point per day, plus a smoothed trend so a salty dinner doesn't look like progress lost
  function trend(weighIns) {
    const days = new Map();
    for (const w of weighIns) { if (!w.day || !pos(w.lb)) continue; const d = days.get(w.day) || [0, 0]; d[0] += w.lb; d[1]++; days.set(w.day, d); }
    let t = null, last = null;
    return [...days].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([day, [sum, n]]) => {
      const lb = sum / n, at = Date.parse(day + 'T12:00:00Z') / 864e5;
      t = t === null ? lb : t + (lb - t) * (1 - Math.pow(.9, Math.max(1, at - last))); last = at;
      return { day, lb, trend:t };
    });
  }

  // Mifflin-St Jeor resting burn
  const resting = p => 10 * p.lb * KG + 6.25 * p.height * 2.54 - 5 * p.age + (p.sex === 'm' ? 5 : -161);
  const baseline = p => resting(p) * p.factor;
  const bmi = (lb, height) => 703 * lb / (height * height);
  const floor = sex => sex === 'm' ? 1500 : 1200;

  // ---------- planner ----------
  // i = { lb, height, age, sex, factor, liftAvg, eat, today, goal }
  // goal = { weight, start, mode:'pace'|'date', pace, date, flex:'cardio'|'food', minutes, act }
  // flex says which side moves: 'cardio' keeps your calories fixed, 'food' keeps your cardio fixed.
  function plan(i) {
    const g = i.goal, base = baseline(i), idle = base + (i.liftAvg || 0), notes = [], out = { base, idle, notes, blocked:'' };
    out.dir = Math.abs(g.start - g.weight) < .5 ? 0 : g.weight < g.start ? -1 : 1;
    if (out.dir < 0 && i.age < 18) out.blocked = 'Weight loss plans here are for adults. If you\'re under 18, talk to a doctor first.';
    else if (out.dir <= 0 && bmi(g.weight, i.height) < 18.5) out.blocked = `${Math.round(g.weight)} lb is under the healthy range for your height, so I won't plan for it. The low end is about ${Math.ceil(18.5 * i.height * i.height / 703)} lb.`;
    const togo = Math.abs(g.weight - i.lb);
    out.reached = out.dir < 0 ? i.lb <= g.weight : out.dir > 0 ? i.lb >= g.weight : true;
    let pace = pos(g.pace);
    if (g.mode === 'date' && out.dir) {
      const weeks = (Date.parse(g.date + 'T12:00:00Z') - Date.parse(i.today + 'T12:00:00Z')) / 6048e5;
      if (!(weeks >= 1)) { if (!out.reached && !out.blocked) out.blocked = g.date ? 'That date is too close. Pick one at least a week out.' : 'Pick a date.'; }
      else pace = togo / weeks;
    }
    if (!out.dir || out.reached) pace = 0;
    out.pace = pace; out.weeks = pace ? togo / pace : 0;
    const change = Math.sign(out.dir) * pace * PER_LB / 7, perMin = cardio({ ...g.act, minutes:1, miles:0 }, i.lb).net;
    out.change = change; out.perMin = perMin;
    const flex = out.dir > 0 ? 'food' : g.flex;
    if (flex === 'cardio') {
      out.eat = pos(i.eat); const need = out.eat - idle - change;
      out.cardio = Math.max(0, need);
      if (need < -50 && out.eat) notes.push(out.dir ? `That's already enough of a cut. With no cardio you'd lose about ${(( idle - out.eat) * 7 / PER_LB).toFixed(1)} lb a week.` : 'You\'re eating less than you burn, so you\'d keep losing.');
      if (!out.eat && !out.blocked) out.blocked = 'Enter how many calories you want to eat.';
    } else {
      out.cardio = pos(g.minutes) * perMin; out.eat = idle + out.cardio + change;
    }
    out.minutes = perMin ? out.cardio / perMin : 0;
    const low = floor(i.sex);
    if (out.eat && out.eat < low) {
      if (flex === 'food') {
        out.eat = low; const real = (idle + out.cardio - low) * 7 / PER_LB;
        notes.push(`That pace would need fewer than ${low.toLocaleString()} calories a day, so I stopped there. ${real > 0 ? `Expect about ${real.toFixed(1)} lb a week instead, or add cardio.` : 'Add cardio to keep losing.'}`);
      } else notes.push(`${Math.round(out.eat).toLocaleString()} calories is low. Under ${low.toLocaleString()} a day, talk to a doctor first.`);
    }
    if (out.dir < 0 && pace > i.lb * .01) notes.push(`${pace.toFixed(1)} lb a week is fast. Under 1% of your weight (${(i.lb * .01).toFixed(1)} lb) is easier to keep up and easier on muscle.`);
    if (flex === 'cardio' && out.minutes > 90) notes.push(`That's ${Math.round(out.minutes)} minutes of cardio every day. Eating a bit less or going slower would be easier to stick to.`);
    return out;
  }

  return { TYPES, type, defaultEffort, speed, cardio, lifting, typeFromName, fromSession, trend, resting, baseline, bmi, plan, KG };
})();
