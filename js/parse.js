// Reads Google Timeline exports. Everything runs in the browser; nothing is uploaded.
// Supported: Android phone export, iPhone export, older Takeout "Semantic Location History".

export const R_EARTH = 6371;
const rad = Math.PI / 180;
export function km(aLat, aLon, bLat, bLon) {
  const s1 = Math.sin((bLat - aLat) * rad / 2), s2 = Math.sin((bLon - aLon) * rad / 2);
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(s1 * s1 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * s2 * s2)));
}

const NUM = /-?\d+(?:\.\d+)?/g;
function latLng(s) { // "23.74°, 90.40°", "geo:23.74,90.40", {latitudeE7,...}
  if (!s) return null;
  if (typeof s === 'string') { const m = s.match(NUM); return m && m.length >= 2 ? [+m[0], +m[1]] : null; }
  if (s.latLng) return latLng(s.latLng);
  let la = s.latitudeE7 ?? s.latE7, lo = s.longitudeE7 ?? s.lngE7;
  if (la == null) return s.latitude != null ? [s.latitude, s.longitude] : null;
  if (la > 900000000) la -= 4294967296;
  if (lo > 1800000000) lo -= 4294967296;
  return [la / 1e7, lo / 1e7];
}

function offsetOf(iso) { // minutes east of UTC written in the time itself
  const m = /([+-])(\d\d):?(\d\d)$/.exec(iso);
  if (m) return (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]);
  return -new Date(iso).getTimezoneOffset();
}

export function modeOf(type, dist, hours) {
  const t = String(type || '').toUpperCase().replace(/[^A-Z]+/g, '_');
  if (/FLY|PLANE|AIR/.test(t) && !/STAIR/.test(t)) return 'plane';
  if (/FERRY|SHIP|CRUISE/.test(t)) return dist >= 40 ? 'ship' : 'boat';
  if (/SAIL|BOAT|KAYAK|ROWING|SURF|PADDL/.test(t)) return 'boat';
  if (/RICKSHAW|TUK/.test(t)) return 'rickshaw';
  if (/MOTORCYCL|TWO_WHEELER|SCOOTER/.test(t)) return 'motorbike';
  if (/CYCLING|BICYCLE/.test(t)) return 'bike';
  if (/RUNNING/.test(t)) return 'run';
  if (/WALK|HIK|ON_FOOT/.test(t)) return 'walk';
  if (/BUS/.test(t)) return 'bus';
  if (/SUBWAY|METRO/.test(t)) return 'metro';
  if (/TRAM|CABLE|FUNICULAR|GONDOLA|LIFT/.test(t)) return 'tram';
  if (/TRAIN|RAIL/.test(t)) return 'train';
  if (/VEHICLE|TAXI|DRIV|CAR/.test(t)) return 'car';
  return 'other';
}

/** Collects raw items from one or more parsed JSON files. Times stay as ISO text so years can be counted fast. */
export function readFiles(jsons) {
  const acts = [], visits = [], paths = [];
  let raw = false;
  for (const j of jsons) {
    const segs = j.semanticSegments || (Array.isArray(j) ? j : null);
    if (segs) {
      for (const s of segs) {
        const t0 = s.startTime, t1 = s.endTime;
        if (!t0) continue;
        if (s.activity) {
          const a = s.activity;
          acts.push({ t0, t1, a: latLng(a.start), b: latLng(a.end), m: +a.distanceMeters || 0, type: a.topCandidate?.type });
        } else if (s.visit) {
          const c = s.visit.topCandidate || {};
          const p = latLng(c.placeLocation);
          if (p) visits.push({ t0, t1, p, type: String(c.semanticType || '').toUpperCase().replace(/[^A-Z]+/g, '_') });
        }
        if (s.timelinePath) paths.push({ t0, pts: s.timelinePath });
      }
    } else if (j.timelineObjects) {
      for (const o of j.timelineObjects) {
        const a = o.activitySegment, v = o.placeVisit;
        if (a) {
          const d = a.duration || {}, t0 = d.startTimestamp || (d.startTimestampMs && new Date(+d.startTimestampMs).toISOString());
          const t1 = d.endTimestamp || (d.endTimestampMs && new Date(+d.endTimestampMs).toISOString());
          if (!t0 || !t1) continue;
          const way = a.simplifiedRawPath?.points || a.waypointPath?.waypoints || a.transitPath?.transitStops || [];
          acts.push({ t0, t1, a: latLng(a.startLocation), b: latLng(a.endLocation), m: a.distance || 0, type: a.activityType, way: way.map(latLng).filter(Boolean) });
        } else if (v) {
          const d = v.duration || {}, t0 = d.startTimestamp || (d.startTimestampMs && new Date(+d.startTimestampMs).toISOString());
          const t1 = d.endTimestamp || (d.endTimestampMs && new Date(+d.endTimestampMs).toISOString());
          const p = latLng(v.location);
          if (t0 && t1 && p) visits.push({ t0, t1, p, type: String(v.location?.semanticType || '').replace(/^TYPE_/, '') });
        }
      }
    } else if (j.locations) raw = true;
  }
  if (!acts.length && !visits.length) {
    throw new Error(raw
      ? 'This is Records.json, which has no trips in it. Export Timeline data from your phone instead, then add that file.'
      : 'No trips found in this file. It should be the Timeline file exported from your phone, usually called Timeline.json.');
  }
  const years = {};
  for (const a of acts) { const y = a.t0.slice(0, 4); years[y] = (years[y] || 0) + 1; }
  return { acts, visits, paths, years };
}

/** Turns raw items between two dates (YYYY-MM-DD, inclusive) into numbers. */
export function inRange(raw, from, to, opt = {}) {
  const end = to + '~';
  const ok = s => s >= from && s <= end;
  const off = [];
  const T = iso => Date.parse(iso);
  const acts = [];
  for (const s of raw.acts) {
    if (!ok(s.t0) || !s.a || !s.b) continue;
    const t0 = T(s.t0), t1 = Math.max(T(s.t1), t0 + 1000);
    off.push([t0, offsetOf(s.t0)]);
    let d = s.m / 1000;
    if (!d) { const w = [s.a, ...(s.way || []), s.b]; for (let i = 1; i < w.length; i++) d += km(...w[i - 1], ...w[i]); }
    const h = (t1 - t0) / 36e5;
    let mode = modeOf(s.type, d, h), est = false;
    if (opt.rickshaw && mode === 'car' && d <= 4 && d / h <= 14) { mode = 'rickshaw'; est = true; }
    acts.push({ t0, t1, a: s.a, b: s.b, km: d, mode, est, way: s.way, month: s.t0.slice(0, 7) });
  }
  acts.sort((x, y) => x.t0 - y.t0);
  const visits = [];
  for (const v of raw.visits) if (ok(v.t0)) visits.push({ t0: T(v.t0), t1: T(v.t1), p: v.p, type: v.type }), off.push([T(v.t0), offsetOf(v.t0)]);
  visits.sort((x, y) => x.t0 - y.t0);
  let pts = [];
  for (const g of raw.paths) {
    if (!ok(g.t0)) continue;
    const base = T(g.t0);
    for (const q of g.pts) {
      const p = latLng(q.point); if (!p) continue;
      pts.push([q.time ? T(q.time) : base + (+q.durationMinutesOffsetFromStartTime || 0) * 6e4, p[0], p[1]]);
    }
  }
  for (const a of acts) if (a.way?.length) a.way.forEach((p, i) => pts.push([a.t0 + (a.t1 - a.t0) * (i + 1) / (a.way.length + 1), p[0], p[1]]));
  pts.sort((x, y) => x[0] - y[0]);
  pts = despike(pts);
  off.sort((x, y) => x[0] - y[0]);
  return { acts, visits, pts, off };
}

// GPS sometimes jumps away and straight back. Drop those points.
function despike(p) {
  const med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
  for (let pass = 0; pass < 3; pass++) {
    const keep = p.filter((q, i) => {
      if (i < 2 || i > p.length - 3) return true;
      const w = p.slice(i - 2, i + 3), a = p[i - 1], b = p[i + 1];
      const d1 = km(a[1], a[2], q[1], q[2]), d2 = km(q[1], q[2], b[1], b[2]), d = km(a[1], a[2], b[1], b[2]);
      const extra = d1 + d2 - d, off = km(q[1], q[2], med(w.map(x => x[1])), med(w.map(x => x[2])));
      const speed = d1 / Math.max((q[0] - a[0]) / 36e5, 0.02);
      return !((off > 4 && extra > 8) || (d < 60 && speed > 140 && extra > 2));
    });
    if (keep.length === p.length) break;
    p = keep;
  }
  return p;
}
