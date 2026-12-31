// Turns trips into a story: where you stayed, how you moved, which places and countries, and what the camera does.
import { km } from './parse.js';

export const MODES = {
  plane: ['Plane', '#7DE3FF'], ship: ['Ship', '#4FA8FF'], boat: ['Boat', '#38E0C8'], train: ['Train', '#C9A2FF'], metro: ['Metro', '#9C8BFF'],
  tram: ['Tram', '#E6A8FF'], bus: ['Bus', '#FF9A3D'], car: ['Car', '#FF4FA3'], rickshaw: ['Rickshaw', '#B8F23C'], motorbike: ['Motorbike', '#FF6B4A'],
  bike: ['Bike', '#5CF08A'], walk: ['Walking', '#FFE14D'], run: ['Running', '#FFF3A6'], other: ['Other', '#C7D2E0'],
};
export const TRIP_COLORS = ['#FF3FC8', '#FFE51F', '#45F23A', '#FF8A1F', '#B98AFF', '#FF5566', '#35F0C0', '#FFB3E6', '#8CB4FF', '#D4FF5A'];
export const HOME_COLOR = '#22E3FF';
export const COUNTRY_COLORS = ['#2FD6A3', '#FF8FB8', '#FFC24B', '#8FA8FF', '#FF9470', '#7FDDF5', '#D79BFF', '#C5E063', '#FF7A8A', '#8BE0B4', '#E8C39A', '#A9C1D9'];

// Web Mercator, whole world = 0..1
export const mx = lon => lon / 360 + 0.5;
export const my = lat => { const s = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
export const unLon = x => (x - 0.5) * 360;
export const unLat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const ease = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

function arc(a, b, n = 40) { // great circle
  const r = Math.PI / 180, A = [a[0] * r, a[1] * r], B = [b[0] * r, b[1] * r];
  const d = km(...a, ...b) / 6371;
  if (d < 1e-6) return [a, b];
  const out = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n, p = Math.sin((1 - f) * d) / Math.sin(d), q = Math.sin(f * d) / Math.sin(d);
    const x = p * Math.cos(A[0]) * Math.cos(A[1]) + q * Math.cos(B[0]) * Math.cos(B[1]);
    const y = p * Math.cos(A[0]) * Math.sin(A[1]) + q * Math.cos(B[0]) * Math.sin(B[1]);
    const z = p * Math.sin(A[0]) + q * Math.sin(B[0]);
    out.push([Math.atan2(z, Math.hypot(x, y)) / r, Math.atan2(y, x) / r]);
  }
  return out;
}

function cityFinder(cities) {
  const grid = new Map();
  for (const c of cities) { const k = Math.floor(c[1]) + '_' + Math.floor(c[2]); (grid.get(k) || grid.set(k, []).get(k)).push(c); }
  return (la, lo) => {
    let best = null, bs = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of grid.get(Math.floor(la) + i + '_' + (Math.floor(lo) + j)) || []) {
      const d = km(la, lo, c[1], c[2]); if (d > 28) continue;
      const s = Math.sqrt(c[3] + 5) / Math.pow(d + 3, 1.5);
      if (s > bs) bs = s, best = c;
    }
    if (best && km(la, lo, best[1], best[2]) > 16) return ['Near ' + best[0], ...best.slice(1)];
    return best;
  };
}

function countryFinder(features) {
  const cache = new Map();
  const polys = features.map(f => ({ f, parts: f.parts }));
  const inside = (ring, x, y) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  };
  const hit = (la, lo) => {
    for (const p of polys) for (const q of p.parts) {
      if (lo < q.box[0] || lo > q.box[2] || la < q.box[1] || la > q.box[3]) continue;
      if (inside(q.rings[0], lo, la) && !q.rings.slice(1).some(r => inside(r, lo, la))) return p.f;
    }
    return null;
  };
  return (la, lo) => {
    const k = la.toFixed(2) + ',' + lo.toFixed(2);
    if (cache.has(k)) return cache.get(k);
    let f = hit(la, lo);
    for (const r of [0.03, 0.12]) for (let i = 0; !f && i < 8; i++) f = hit(la + r * Math.sin(i * Math.PI / 4), lo + r * Math.cos(i * Math.PI / 4));
    cache.set(k, f); return f;
  };
}

/** GeoJSON features -> parts with boxes, for hit tests, drawing and labels. */
export function prepareCountries(geo) {
  return geo.features.map(f => {
    const g = f.geometry; if (!g) return null;
    const parts = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(rings => {
      const box = [180, 90, -180, -90];
      for (const p of rings[0]) { box[0] = Math.min(box[0], p[0]); box[1] = Math.min(box[1], p[1]); box[2] = Math.max(box[2], p[0]); box[3] = Math.max(box[3], p[1]); }
      return { rings, box, size: (box[2] - box[0]) * (box[3] - box[1]) };
    }).sort((a, b) => b.size - a.size);
    return { name: f.properties.name, parts };
  }).filter(Boolean);
}

export function pointIn(country, la, lo) {
  for (const q of country.parts) {
    if (lo < q.box[0] || lo > q.box[2] || la < q.box[1] || la > q.box[3]) continue;
    const r = q.rings[0]; let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > la) !== (r[j][1] > la) && lo < (r[j][0] - r[i][0]) * (la - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
    if (c) return true;
  }
  return false;
}

export const INTRO = 3.2, OUTRO = 7;

/**
 * @param data   result of inRange()
 * @param world  { cities, countries }
 * @param o      { seconds, hidePrivate, colorBy, frame:{w,h,focus:[x,y],area:[w,h]} }
 */
export function buildStory(data, world, o) {
  const { acts, visits, off } = data;
  if (!acts.length) throw new Error('There are no trips between these dates. Pick a different year.');
  const tz = t => { let a = 0, b = off.length - 1; while (a < b) { const m = (a + b + 1) >> 1; off[m][0] <= t ? a = m : b = m - 1; } return off[a]?.[1] ?? 0; };
  const T0 = acts[0].t0, T1 = acts[acts.length - 1].t1;

  // --- private spots: home and work ---
  const secret = [];
  if (o.hidePrivate) {
    const tag = visits.filter(v => /HOME|WORK/.test(v.type));
    let spots = tag.map(v => v.p);
    if (!tag.length) {
      const dwell = new Map();
      for (const v of visits) { const k = v.p[0].toFixed(3) + ',' + v.p[1].toFixed(3), e = dwell.get(k) || { p: v.p, h: 0 }; e.h += v.t1 - v.t0; dwell.set(k, e); }
      spots = [...dwell.values()].sort((a, b) => b.h - a.h).slice(0, 2).map(e => e.p);
    }
    for (const p of spots) {
      if (secret.some(s => km(...p, s.real[0], s.real[1]) < 0.35)) continue;
      const a = Math.abs(Math.sin(p[0] * 91.7 + p[1] * 47.3) * 43758.5) % (2 * Math.PI); // circle is off-centre on purpose
      secret.push({ real: p, la: p[0] + 0.0045 * Math.sin(a), lo: p[1] + 0.0045 * Math.cos(a) / Math.cos(p[0] * Math.PI / 180) });
    }
  }
  const hidden = (la, lo) => secret.some(s => Math.abs(la - s.la) < 0.02 && km(la, lo, s.la, s.lo) < 1.1);

  // --- legs ---
  const legs = []; let pi = 0; const pts = data.pts;
  for (const a of acts) {
    while (pi < pts.length && pts[pi][0] <= a.t0) pi++;
    let path;
    const straight = km(...a.a, ...a.b);
    if (a.mode === 'plane' && straight > 60) path = arc(a.a, a.b).map((p, i, z) => [a.t0 + (a.t1 - a.t0) * i / (z.length - 1), p[0], p[1]]);
    else {
      path = [[a.t0, ...a.a]];
      for (let i = pi; i < pts.length && pts[i][0] < a.t1; i++) path.push(pts[i]);
      path.push([a.t1, ...a.b]);
    }
    legs.push({ ...a, straight, path });
  }

  // --- stays and moves ---
  const cityOf = cityFinder(world.cities), countryOf = countryFinder(world.countries);
  let stops = visits.filter(v => v.t1 - v.t0 >= 20 * 6e4).map(v => ({ t0: v.t0, t1: v.t1, la: v.p[0], lo: v.p[1] }));
  if (stops.length < 2) stops = acts.flatMap(a => [{ t0: a.t0, t1: a.t0 + 18e5, la: a.a[0], lo: a.a[1] }, { t0: a.t1, t1: a.t1 + 18e5, la: a.b[0], lo: a.b[1] }]);
  const MAIN = o.seconds - INTRO - OUTRO;
  const dwellOf = s => Math.max(s.t1 - s.t0, 6e4);
  function group(R) {
    let L = [];
    for (const s of stops) {
      const c = L[L.length - 1];
      if (c && km(s.la, s.lo, c.la, c.lo) <= R) {
        const w = dwellOf(s); c.la = (c.la * c.w + s.la * w) / (c.w + w); c.lo = (c.lo * c.w + s.lo * w) / (c.w + w); c.w += w; c.t1 = Math.max(c.t1, s.t1); c.s.push(s);
      } else L.push({ la: s.la, lo: s.lo, w: dwellOf(s), t0: s.t0, t1: s.t1, s: [s] });
    }
    const out = [];
    for (const [i, c] of L.entries()) { // very short stops far away are part of the journey
      if (c.t1 - c.t0 < 100 * 6e4 && i > 0 && i < L.length - 1) continue;
      const p = out[out.length - 1];
      if (p && km(p.la, p.lo, c.la, c.lo) <= R) { p.t1 = c.t1; p.s.push(...c.s); p.w += c.w; } else out.push(c);
    }
    return out;
  }
  let stays, R;
  for (R of [30, 45, 70, 110, 180, 300, 500, 900, 2000, 25000]) { stays = group(R); if (stays.length * 0.9 + (stays.length - 1) * 1.5 <= MAIN * 0.8) break; }

  // same place visited again keeps its colour
  const keys = [];
  for (const s of stays) { let k = keys.find(k => km(k.la, k.lo, s.la, s.lo) <= R); if (!k) keys.push(k = { la: s.la, lo: s.lo, w: 0 }); k.w += s.w; s.key = k; }
  const home = keys.slice().sort((a, b) => b.w - a.w)[0];
  let ci = 0; for (const k of keys) k.color = k === home ? HOME_COLOR : TRIP_COLORS[ci++ % TRIP_COLORS.length];

  // --- places and countries ---
  const rename = n => o.rename?.[n] ?? n;
  const places = new Map(), countries = [];
  const seen = new Map();
  for (const v of (visits.length ? visits : stops.map(s => ({ t0: s.t0, t1: s.t1, p: [s.la, s.lo] })))) {
    const mins = (v.t1 - v.t0) / 6e4;
    const f = countryOf(...v.p);
    if (f) { const e = seen.get(f) || { f, mins: 0, t: v.t0 }; e.mins += mins; seen.set(f, e); }
    const c = cityOf(...v.p);
    if (c) { const k = c[0] + c[1]; const e = places.get(k) || { name: c[0], la: c[1], lo: c[2], pop: c[3], mins: 0, t: v.t0 + Math.min(mins, 20) * 6e4, sla: 0, slo: 0 }; e.mins += mins; e.sla += v.p[0] * mins; e.slo += v.p[1] * mins; places.set(k, e); }
  }
  for (const e of [...seen.values()].filter(e => e.mins >= 45).sort((a, b) => a.t - b.t)) countries.push({ name: e.f.name, f: e.f, t: e.t, color: COUNTRY_COLORS[countries.length % COUNTRY_COLORS.length] });
  const allPlaces = [...places.values()].filter(p => p.mins >= 30).map(p => {
    const la = p.sla / p.mins, lo = p.slo / p.mins, near = km(la, lo, p.la, p.lo) < 6;
    return { was: p.name, name: rename(p.name), la: near ? p.la : la, lo: near ? p.lo : lo, mins: p.mins, t: p.t, pop: p.pop };
  }).sort((a, b) => b.mins - a.mins);
  const placeList = allPlaces.filter(p => p.name && !(p.name.startsWith('Near ') && p.mins < 600));
  const placeAt = (la, lo) => { const n = cityOf(la, lo)?.[0]; return n && rename(n); };

  // --- phases ---
  const ph = [];
  const box = list => { const b = [9, 9, -9, -9]; for (const [la, lo] of list) { const x = mx(lo), y = my(la); b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); } return b; };
  const pad = (b, minKm, la) => { const w = minKm / (40075 * Math.cos(la * Math.PI / 180)), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, dx = Math.max(b[2] - b[0], w) / 2 * 1.16, dy = Math.max(b[3] - b[1], w) / 2 * 1.16; return [cx - dx, cy - dy, cx + dx, cy + dy]; };
  const pct = (a, q) => a.sort((x, y) => x - y)[Math.floor((a.length - 1) * q)];
  stays.forEach((s, i) => {
    const t0 = i ? s.t0 : T0, t1 = i < stays.length - 1 ? s.t1 : T1;
    const q = []; for (const l of legs) if (l.t0 >= t0 && l.t1 <= t1 && l.mode !== 'plane') for (const p of l.path) q.push([p[1], p[2]]);
    for (const v of s.s) q.push([v.la, v.lo]);
    const la = q.map(p => p[0]), lo = q.map(p => p[1]);
    const b = box([[pct(la, .015), pct(lo, .015)], [pct(la, .985), pct(lo, .985)]]);
    const names = {}; for (const v of s.s) { const n = placeAt(v.la, v.lo); if (n) names[n] = (names[n] || 0) + dwellOf(v); }
    const nm = Object.entries(names).sort((a, b) => b[1] - a[1]);
    s.name = nm[0]?.[0] || countryOf(s.la, s.lo)?.name || 'On the road';
    if (nm[1] && nm[1][1] > nm[0][1] * .35 && s.key !== home) s.name2 = nm[1][0];
    s.country = countryOf(s.la, s.lo)?.name || '';
    ph.push({ kind: 'stay', t0, t1: Math.max(t1, t0 + 1), box: pad(b, 24, s.la), color: s.key.color, name: s.name, name2: s.name2, country: s.country, home: s.key === home });
    if (i < stays.length - 1) {
      const n = stays[i + 1], a0 = s.t1, a1 = Math.max(n.t0, s.t1 + 1);
      const q = [[s.la, s.lo], [n.la, n.lo]]; let d = 0;
      for (const l of legs) if (l.t1 > a0 && l.t0 < a1) { d += l.km; for (const p of l.path) q.push([p[1], p[2]]); }
      ph.push({ kind: 'move', t0: a0, t1: a1, box: pad(box(q), 30, s.la), km: d, color: n.key === home ? s.key.color : n.key.color, to: n, from: s });
    }
  });
  for (const p of ph) if (p.kind === 'move') { p.name = p.to.name; p.country = p.to.country; p.home = p.to.key === home; }

  // --- how long each phase lasts on screen ---
  const min = ph.map(p => p.kind === 'move' ? clamp(1.25 + .32 * Math.log2(1 + p.km / 120), 1.3, 3.2) : .9);
  let used = min.reduce((a, b) => a + b, 0), k = used > MAIN * .85 ? MAIN * .85 / used : 1;
  const days = ph.map(p => p.kind === 'stay' ? Math.pow((p.t1 - p.t0) / 864e5, .75) : 0), sd = days.reduce((a, b) => a + b, 0) || 1;
  const rest = MAIN - used * k; let v = INTRO;
  const kv = [], kt = [];
  ph.forEach((p, i) => {
    p.v0 = v; p.v1 = v = v + min[i] * k + rest * days[i] / sd;
    if (p.kind === 'stay') { kv.push(p.v0, p.v1 - 1e-6); kt.push(p.t0, p.t1); return; }
    const L = legs.filter(l => l.t1 > p.t0 && l.t0 < p.t1), knots = [[p.t0, 0]]; let w = 0, t = p.t0; // moving time counts, waiting mostly does not
    for (const l of L) { const a = Math.max(l.t0, t), b = Math.min(l.t1, p.t1); if (a > t) { w += (a - t) * .06; knots.push([a, w]); } if (b > a) { w += Math.pow(b - a, .8) * 30; knots.push([b, w]); t = b; } }
    if (t < p.t1) { w += (p.t1 - t) * .06; knots.push([p.t1, w]); }
    for (const [tt, ww] of knots) { kv.push(p.v0 + (p.v1 - p.v0) * (w ? ww / w : 0)); kt.push(tt); }
  });
  const END = INTRO + MAIN;
  const realTime = x => {
    if (x <= INTRO) return T0; if (x >= END) return T1;
    let a = 0, b = kv.length - 1; while (a < b) { const m = (a + b + 1) >> 1; kv[m] <= x ? a = m : b = m - 1; }
    if (a >= kv.length - 1) return T1;
    const d = kv[a + 1] - kv[a]; return kt[a] + (kt[a + 1] - kt[a]) * (d > 0 ? clamp((x - kv[a]) / d, 0, 1) : 1);
  };
  const videoTime = t => { // first moment on screen when real time t is reached
    let lo = INTRO, hi = END; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; realTime(m) < t ? lo = m : hi = m; } return hi;
  };

  // --- running totals ---
  const months = []; {
    const d0 = new Date(T0 + tz(T0) * 6e4), d1 = new Date(T1 + tz(T1) * 6e4);
    for (let y = d0.getUTCFullYear(), m = d0.getUTCMonth(); y < d1.getUTCFullYear() || (y === d1.getUTCFullYear() && m <= d1.getUTCMonth()); m === 11 ? (y++, m = 0) : m++) months.push({ key: y + '-' + String(m + 1).padStart(2, '0'), y, m, km: 0 });
  }
  if (months.length < 12 && months.every(m => m.y === months[0].y)) { const y = months[0].y; for (let m = 0; m < 12; m++) if (!months.some(q => q.m === m)) months.push({ key: y + '-' + String(m + 1).padStart(2, '0'), y, m, km: 0 }); months.sort((a, b) => a.m - b.m); }
  const mi = Object.fromEntries(months.map((m, i) => [m.key, i]));
  const byMode = {}; let total = 0;
  for (const a of acts) { total += a.km; byMode[a.mode] = (byMode[a.mode] || 0) + a.km; if (months[mi[a.month]]) months[mi[a.month]].km += a.km; }
  const totalsAt = t => {
    let sum = 0; const mode = {}, mon = new Float64Array(months.length);
    for (const a of acts) { if (a.t0 >= t) break; const q = a.km * Math.min(1, (t - a.t0) / (a.t1 - a.t0)); sum += q; mode[a.mode] = (mode[a.mode] || 0) + q; mon[mi[a.month]] += q; }
    return { sum, mode, mon };
  };
  const longest = legs.reduce((b, l) => l.km > (b?.km || 0) ? l : b, null);

  // --- routes, grouped so drawing stays quick ---
  const phaseOf = t => { let i = ph.findIndex(p => t < p.t1); return i < 0 ? ph.length - 1 : i; };
  const groups = [];
  for (const l of legs) {
    const i = phaseOf((l.t0 + l.t1) / 2), p = ph[i];
    const color = o.colorBy === 'mode' ? MODES[l.mode][1] : p.color;
    let g = groups[groups.length - 1];
    if (!g || g.phase !== i || g.mode !== l.mode && (o.colorBy === 'mode' || l.mode === 'plane' || g.mode === 'plane')) groups.push(g = { phase: i, mode: l.mode, color, home: p.kind === 'stay' && p.home, t0: l.t0, t1: l.t1, runs: [] });
    g.t1 = Math.max(g.t1, l.t1);
    let run = [];
    for (const q of l.path) {
      if (l.mode !== 'plane' && hidden(q[1], q[2])) { if (run.length > 1) g.runs.push(run); run = []; continue; }
      run.push([q[0], mx(q[2]), my(q[1])]);
    }
    if (run.length > 1) g.runs.push(run);
    // over the date line: draw the short way round
    for (const r of g.runs) for (let j = 1; j < r.length; j++) { if (r[j][1] - r[j - 1][1] > .5) r[j][1] -= 1; else if (r[j][1] - r[j - 1][1] < -.5) r[j][1] += 1; }
  }

  // --- camera ---
  const F = o.frame;
  const toCam = b => ({ x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, s: clamp(Math.min(F.area[0] / (b[2] - b[0]), F.area[1] / (b[3] - b[1])), F.minScale, 512 * 2 ** 12.4) });
  let all = [9, 9, -9, -9]; for (const p of ph) all = [Math.min(all[0], p.box[0]), Math.min(all[1], p.box[1]), Math.max(all[2], p.box[2]), Math.max(all[3], p.box[3])];
  const cAll = toCam(pad(all, 120, home.la));
  const cams = [{ v: 0, c: cAll }, ...ph.map(p => ({ v: p.v0, c: toCam(p.box), p })), { v: END + .3, c: cAll }];
  cams[1].v = 2.1;
  const camera = x => {
    let i = cams.length - 1; while (i > 0 && cams[i].v > x) i--;
    const mix = (A, B, p) => {
      p = ease(p); const s = Math.exp(Math.log(A.s) + (Math.log(B.s) - Math.log(A.s)) * p);
      const r = Math.abs(Math.log(B.s / A.s)), u0 = r < 1e-4 ? p : (1 / s - 1 / A.s) / (1 / B.s - 1 / A.s), w = clamp(r / .7, 0, 1), u = p + (u0 - p) * w;
      return { x: A.x + (B.x - A.x) * u, y: A.y + (B.y - A.y) * u, s };
    };
    const half = j => Math.min(.75, (cams[j].v - cams[j - 1].v) * .48, ((cams[j + 1]?.v ?? 1e9) - cams[j].v) * .48);
    if (i < cams.length - 1) { const h = half(i + 1); if (x > cams[i + 1].v - h) return mix(cams[i].c, cams[i + 1].c, (x - cams[i + 1].v + h) / (2 * h)); }
    if (i > 0) { const h = half(i); if (x < cams[i].v + h) return mix(cams[i - 1].c, cams[i].c, (x - cams[i].v + h) / (2 * h)); }
    return cams[i].c;
  };

  for (const c of countries) c.v = Math.max(INTRO, videoTime(c.t) - .1);
  for (const p of placeList) p.v = Math.max(INTRO, videoTime(p.t));
  const colorAt = p => { let b = null, bd = 1e9; for (const s of stays) for (const q of s.s) { const d = km(p.la, p.lo, q.la, q.lo); if (d < bd) bd = d, b = s; } return b?.key.color || HOME_COLOR; };
  for (const p of placeList) p.color = colorAt(p);

  return {
    T0, T1, END, seconds: o.seconds, phases: ph, groups, legs, countries, places: placeList, allPlaces, months, total, byMode, longest, trips: acts.length, colorBy: o.colorBy,
    nights: stays.length, tz, realTime, totalsAt, camera, cams, cAll, estimated: acts.some(a => a.est), stats: { stays: stays.length, radius: R },
    ...(() => { const p = ph[phaseOf((longest.t0 + longest.t1) / 2)]; return p.kind === 'move' ? { longestFrom: p.from.name, longestTo: p.to.name } : { longestFrom: placeAt(...longest.a), longestTo: placeAt(...longest.b) }; })(),
  };
}
