// An invented traveller, so people can see the video before adding their own file. No real person's data.
const P = {
  home: [23.777, 90.399], work: [23.728, 90.412], market: [23.752, 90.378], park: [23.812, 90.358], river: [23.706, 90.407], airport: [23.843, 90.398],
  khulna: [22.816, 89.551], mongla: [22.481, 89.608], sundarban: [21.93, 89.55],
  istAir: [41.275, 28.752], sultan: [41.006, 28.977], kadikoy: [40.991, 29.023], galata: [41.026, 28.974], bursa: [40.184, 29.061],
  athAir: [37.936, 23.947], acropolis: [37.972, 23.726], piraeus: [37.943, 23.647], santorini: [36.417, 25.432], oia: [36.462, 25.376],
  cox: [21.427, 91.978], inani: [21.232, 92.046], ktmAir: [27.697, 85.359], thamel: [27.715, 85.312], pokhara: [28.209, 83.959], sarangkot: [28.244, 83.949],
};
const VIA = {
  'home>khulna': [[23.99, 90.27], [24.13, 89.9], [24.39, 89.75], [24.07, 89.03], [23.64, 89.13], [23.17, 89.21]], 'mongla>sundarban': [[22.28, 89.6], [22.1, 89.58]],
  'kadikoy>bursa': [[40.88, 29.23], [40.76, 29.52], [40.61, 29.45], [40.42, 29.17]], 'piraeus>santorini': [[37.62, 23.86], [37.33, 24.35], [37.02, 25.0], [36.62, 25.28]],
  'home>cox': [[23.86, 90.41], [23.93, 90.72], [24.05, 91.0], [23.78, 91.12], [23.46, 91.18], [23.01, 91.4], [22.36, 91.82], [21.87, 92.06]], 'thamel>pokhara': [[27.7, 85.18], [27.8, 84.87], [27.87, 84.55], [27.98, 84.27], [28.05, 84.07]],
};
let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const D = 86400e3, H = 3600e3, iso = t => new Date(t + 6 * H).toISOString().replace('Z', '+06:00');
const dist = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos(a[0] * Math.PI / 180)) * 111.2;

export function demoFile() {
  seed = 11; const seg = [], g = p => `${p[0].toFixed(6)}°, ${p[1].toFixed(6)}°`; let t = Date.UTC(2025, 0, 1, 2), at = 'home';
  const stay = (h, tag) => { seg.push({ startTime: iso(t), endTime: iso(t + h * H), visit: { topCandidate: { semanticType: tag || (at === 'home' ? 'HOME' : at === 'work' ? 'WORK' : 'UNKNOWN'), placeLocation: { latLng: g(P[at]) } } } }); t += h * H; };
  const go = (to, type, speed) => {
    const via = VIA[at + '>' + to] || (VIA[to + '>' + at] || []).slice().reverse(), line = [P[at], ...via, P[to]], pts = []; let d = 0;
    for (let i = 1; i < line.length; i++) d += dist(line[i - 1], line[i]);
    const dur = d / speed * H, n = type === 'FLYING' ? 0 : Math.min(60, 4 + Math.round(d / 1.2)); let k = 0;
    for (let i = 1; i < line.length && n; i++) { const m = Math.max(1, Math.round(n * dist(line[i - 1], line[i]) / d)); for (let j = 0; j < m; j++, k++) { const f = j / m, w = Math.min(.012, d * .0012); pts.push([line[i - 1][0] + (line[i][0] - line[i - 1][0]) * f + (rnd() - .5) * w, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * f + (rnd() - .5) * w]); } }
    seg.push({ startTime: iso(t), endTime: iso(t + dur), activity: { start: { latLng: g(P[at]) }, end: { latLng: g(P[to]) }, distanceMeters: d * 1000 * (type === 'FLYING' ? 1 : 1.12), topCandidate: { type } } });
    if (pts.length) seg.push({ startTime: iso(t), endTime: iso(t + dur), timelinePath: pts.map((p, i) => ({ point: g(p), time: iso(t + dur * (i + .5) / pts.length) })) });
    t += dur; at = to;
  };
  const daily = until => { while (t < until) {
    const r = rnd(); stay(1 + rnd());
    go('work', r < .45 ? 'IN_BUS' : r < .8 ? 'IN_RICKSHAW' : 'IN_PASSENGER_VEHICLE', r < .45 ? 14 : 11); stay(7);
    if (rnd() < .5) { const s = ['market', 'park', 'river'][Math.floor(rnd() * 3)]; go(s, rnd() < .5 ? 'IN_RICKSHAW' : 'CYCLING', 12); stay(1.5); }
    go('home', rnd() < .5 ? 'IN_BUS' : 'IN_PASSENGER_VEHICLE', 15); stay(1); if (rnd() < .3) { go('park', rnd() < .5 ? 'RUNNING' : 'WALKING', 7); go('home', 'WALKING', 5); }
    stay(Math.max(2, 24 - ((t - Date.UTC(2025, 0, 1, 2)) % D) / H));
  } };
  const day = (m, d) => Date.UTC(2025, m, d, 2);
  daily(day(1, 20)); go('khulna', 'IN_TRAIN', 48); stay(20); go('mongla', 'IN_BUS', 35); stay(4); go('sundarban', 'BOATING', 14); stay(40); go('mongla', 'BOATING', 14); stay(3); go('khulna', 'IN_BUS', 35); stay(12); go('home', 'IN_TRAIN', 48);
  daily(day(4, 6)); go('airport', 'IN_PASSENGER_VEHICLE', 20); stay(.3); go('istAir', 'FLYING', 780); stay(.3); go('sultan', 'IN_SUBWAY', 40); stay(30); for (let i = 0; i < 3; i++) { go('kadikoy', 'IN_FERRY', 16); stay(5); go('galata', 'IN_FERRY', 16); stay(4); go('sultan', 'IN_TRAM', 14); stay(14); }
  go('kadikoy', 'IN_FERRY', 16); stay(2); go('bursa', 'IN_BUS', 60); stay(40); go('kadikoy', 'IN_BUS', 60); stay(3); go('sultan', 'IN_SUBWAY', 30); stay(12); go('istAir', 'IN_SUBWAY', 40); stay(.3);
  go('athAir', 'FLYING', 650); stay(.3); go('acropolis', 'IN_SUBWAY', 40); stay(44); go('piraeus', 'IN_SUBWAY', 30); stay(.3); go('santorini', 'IN_FERRY', 34); stay(20); go('oia', 'MOTORCYCLING', 28); stay(30); go('santorini', 'WALKING', 4.5); stay(16); go('piraeus', 'IN_FERRY', 34); stay(.3); go('acropolis', 'IN_SUBWAY', 30); stay(12); go('athAir', 'IN_SUBWAY', 40); stay(.3); go('airport', 'FLYING', 780); stay(.3); go('home', 'IN_PASSENGER_VEHICLE', 18);
  daily(day(8, 18)); go('cox', 'IN_TRAIN', 55); stay(18); go('inani', 'IN_RICKSHAW', 24); stay(6); go('cox', 'IN_RICKSHAW', 24); stay(30); go('home', 'IN_TRAIN', 55);
  daily(day(10, 12)); go('airport', 'IN_PASSENGER_VEHICLE', 20); stay(.3); go('ktmAir', 'FLYING', 620); stay(.3); go('thamel', 'IN_PASSENGER_VEHICLE', 18); stay(44); go('pokhara', 'IN_BUS', 32); stay(18); go('sarangkot', 'WALKING', 3); stay(6); go('pokhara', 'CYCLING', 14); stay(40); go('thamel', 'IN_BUS', 32); stay(14); go('ktmAir', 'IN_PASSENGER_VEHICLE', 18); stay(.3); go('airport', 'FLYING', 620); stay(.3); go('home', 'IN_PASSENGER_VEHICLE', 18);
  daily(day(11, 31)); return { semanticSegments: seg };
}
