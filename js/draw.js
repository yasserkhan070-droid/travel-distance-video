// Draws one moment of the story: satellite map with roads and rivers underneath, everything else on a 2D canvas on top.
import * as maplibregl from '../vendor/maplibre-gl.mjs';
import { ICONS } from './icons.js';
import { MODES, INTRO, OUTRO, ease, mx, my, unLon, unLat, pointIn } from './story.js';

export const CREDITS = 'Map data © OpenStreetMap, OpenMapTiles, OpenFreeMap. Sentinel-2 cloudless 2016 by EOX (modified Copernicus data)';
const ROAD = '#FFB52E', RIVER = '#2BB3FF', RAIL = '#E3D7FF';
const FONT = 'Overpass, "Segoe UI", system-ui, sans-serif';
const UNIT = 1e4; // route coordinates are kept in units of 1/10000 of the world, measured from an origin near home
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const icon = Object.fromEntries(Object.entries(ICONS).map(([k, d]) => [k, new Path2D(d)]));

export const FORMATS = {
  tall: { w: 1080, h: 1920, focus: [540, 985], area: [900, 640], hud: { x: 70, y: 300, k: 1, w: 940 }, key: [70, 690] },
  wide: { w: 1920, h: 1080, focus: [1320, 560], area: [960, 760], hud: { x: 64, y: 128, k: .74, w: 940 }, key: [64, 1010] },
};

const between = (a, b) => ['interpolate', ['exponential', 1.5], ['zoom'], ...a.flatMap((z, i) => [z, b[i]])];
function mapStyle(look) {
  const sat = look !== 'dark';
  const line = (id, source, layer, filter, color, z, w, extra = {}) => ({ id, type: 'line', source, 'source-layer': layer, ...(filter ? { filter } : {}), layout: { 'line-cap': extra.cap || 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': between(z, w), 'line-opacity': extra.o ?? 1, ...(extra.dash ? { 'line-dasharray': extra.dash } : {}), ...(extra.blur ? { 'line-blur': extra.blur } : {}) } });
  const cls = (...c) => ['match', ['get', 'class'], c, true, false];
  const O = 'osm', T = 'transportation';
  return {
    version: 8,
    sources: {
      osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      ...(sat ? { sat: { type: 'raster', tileSize: 256, maxzoom: 14, tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'] } } : {}),
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': sat ? '#0a1a2c' : '#1b2740' } },
      ...(sat ? [{ id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-fade-duration': 0, 'raster-saturation': -.05, 'raster-contrast': .12, 'raster-brightness-max': .92 } }]
        : [{ id: 'green', type: 'fill', source: O, 'source-layer': 'landcover', filter: cls('wood', 'grass'), paint: { 'fill-color': '#22404a', 'fill-opacity': .6, 'fill-antialias': false } }]),
      { id: 'water', type: 'fill', source: O, 'source-layer': 'water', paint: { 'fill-color': sat ? '#0b6fc0' : '#0d3f74', 'fill-opacity': sat ? .42 : 1 } },
      line('river-glow', O, 'waterway', cls('river', 'canal'), RIVER, [5, 9, 13], [2, 6, 14], { o: .22, blur: 3 }),
      line('river', O, 'waterway', cls('river', 'canal'), RIVER, [5, 9, 13], [.8, 2, 5], { o: .9 }),
      line('road-edge', O, T, cls('motorway', 'trunk', 'primary'), '#1a1206', [6, 9, 13], [1.6, 4.2, 9], { o: .55 }),
      line('road-small', O, T, cls('secondary', 'tertiary'), '#FFD890', [9, 11, 13], [.3, .9, 2.2], { o: .55 }),
      line('road-primary', O, T, cls('primary'), '#FFCB6B', [7, 9, 13], [.5, 1.5, 4], { o: .85 }),
      line('road-main', O, T, cls('motorway', 'trunk'), ROAD, [5, 9, 13], [.8, 2.4, 6], { o: .95 }),
      line('rail', O, T, cls('rail'), RAIL, [8, 10, 13], [.8, 1.5, 2.6], { o: .8, dash: [3, 2], cap: 'butt' }),
      { ...line('border', O, 'boundary', ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], '#ffffff', [2, 6, 12], [.7, 1.8, 3], { o: .75 }) },
    ],
  };
}

// Cuts a ring to a box (Sutherland-Hodgman) and drops points closer than `tol`, so only what is on screen gets drawn.
function cut(ring, b, tol) {
  let p = ring;
  for (const [ax, lim, keep] of [[0, b[0], 1], [0, b[2], -1], [1, b[1], 1], [1, b[3], -1]]) {
    const out = [], n = p.length; if (!n) return p;
    for (let i = 0, a = p[n - 1]; i < n; a = p[i++]) {
      const q = p[i], ia = (a[ax] - lim) * keep >= 0, iq = (q[ax] - lim) * keep >= 0;
      if (ia !== iq) { const k = (lim - a[ax]) / (q[ax] - a[ax]), o = 1 - ax, z = []; z[ax] = lim; z[o] = a[o] + (q[o] - a[o]) * k; out.push(z); }
      if (iq) out.push(q);
    }
    p = out;
  }
  const r = []; let l = null; for (const q of p) if (!l || Math.abs(q[0] - l[0]) + Math.abs(q[1] - l[1]) > tol) r.push(l = q);
  return r.length > 2 ? r : [];
}

export class Stage {
  constructor(canvas) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d', { alpha: false });
    this.labels = new Map(); this.ready = null;
  }
  async setup(format, look) {
    if (this.format === format && this.look === look) return this.ready;
    this.format = format; this.look = look; const f = FORMATS[format];
    this.canvas.width = f.w; this.canvas.height = f.h; this.f = f;
    this.map?.remove(); this.holder?.remove();
    this.holder = document.createElement('div');
    this.holder.setAttribute('aria-hidden', 'true');
    this.holder.style.cssText = `position:fixed;left:0;top:0;width:${f.w}px;height:${f.h}px;z-index:-1;opacity:0;pointer-events:none`;
    document.body.append(this.holder);
    this.map = new maplibregl.Map({
      container: this.holder, style: mapStyle(look), center: [0, 20], zoom: 1, interactive: false, attributionControl: false,
      pixelRatio: 1, fadeDuration: 0, maxZoom: 14, renderWorldCopies: true, canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true }, maxTileCacheSize: 400,
    });
    this.news = 0; for (const e of ['sourcedata', 'error']) this.map.on(e, () => { this.news++; });
    this.ready = new Promise(r => { this.map.once('style.load', r); setTimeout(r, 15000); });
    return this.ready;
  }

  setStory(story, words) {
    this.story = story; this.words = words; this.labels.clear();
    const o = this.origin = { x: story.cAll.x, y: story.cAll.y };
    // simplify a little: drop points closer than ~40 m
    for (const g of story.groups) {
      g.runs = g.runs.map(r => r.filter((q, i) => i === 0 || i === r.length - 1 || Math.hypot(q[1] - r[i - 1][1], q[2] - r[i - 1][2]) > 1e-6));
      g.box = [9, 9, -9, -9]; for (const r of g.runs) for (const q of r) { g.box[0] = Math.min(g.box[0], q[1]); g.box[1] = Math.min(g.box[1], q[2]); g.box[2] = Math.max(g.box[2], q[1]); g.box[3] = Math.max(g.box[3], q[2]); }
    }
    for (const c of story.countries) {
      c.rings = c.f.parts.flatMap(p => p.rings).map(ring => { const pts = ring.map(q => [mx(q[0]), my(q[1])]), b = [9, 9, -9, -9]; for (const q of pts) { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]); } return { pts, b }; });
    }
    // a good spot for each country's name, for each camera view
    this.anchors = story.cams.map(k => story.countries.map(c => this.anchor(c, k.c)));
  }

  /** Rebuilds the paths for the area around the current view when the camera has moved far enough. */
  shapes() {
    const c = this.view, f = this.f, o = this.origin, k = this.cache, W = f.w / c.s, H = f.h / c.s;
    const v = [c.x - f.focus[0] / c.s, c.y - f.focus[1] / c.s]; v[2] = v[0] + W; v[3] = v[1] + H;
    if (k && k.story === this.story && c.s < k.s * 1.9 && c.s > k.s / 1.9 && v[0] > k.b[0] && v[1] > k.b[1] && v[2] < k.b[2] && v[3] < k.b[3]) return;
    const b = [v[0] - W, v[1] - H, v[2] + W, v[3] + H], tol = .9 / c.s, meets = q => q[0] < b[2] && q[2] > b[0] && q[1] < b[3] && q[3] > b[1];
    for (const q of this.story.countries) {
      q.path = new Path2D();
      for (const r of q.rings) { if (!meets(r.b) || (r.b[2] - r.b[0]) + (r.b[3] - r.b[1]) < tol * 2) continue; cut(r.pts, b, tol).forEach((z, i) => q.path[i ? 'lineTo' : 'moveTo']((z[0] - o.x) * UNIT, (z[1] - o.y) * UNIT)); q.path.closePath(); }
    }
    for (const g of this.story.groups) {
      g.path = null; if (!meets(g.box)) continue; g.path = new Path2D();
      for (const r of g.runs) { let l = null; r.forEach((q, i) => { if (l && i < r.length - 1 && Math.abs(q[1] - l[1]) + Math.abs(q[2] - l[2]) < tol * 1.6) return; g.path[l ? 'lineTo' : 'moveTo']((q[1] - o.x) * UNIT, (q[2] - o.y) * UNIT); l = q; }); }
    }
    this.cache = { story: this.story, s: c.s, b };
  }

  anchor(c, cam) {
    const f = this.f, [fx, fy] = f.focus, tall = f.h > f.w;
    const X0 = tall ? 150 : 900, X1 = f.w - 150, Y0 = tall ? 790 : 120, Y1 = tall ? 1560 : 960;
    let best = null, bs = -1e9;
    const spots = this.story.places.slice(0, 10).map(p => [(mx(p.lo) - cam.x) * cam.s + fx, (my(p.la) - cam.y) * cam.s + fy]);
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 10; j++) {
      const x = X0 + (X1 - X0) * i / 8, y = Y0 + (Y1 - Y0) * j / 10;
      const lo = unLon((x - fx) / cam.s + cam.x), la = unLat((y - fy) / cam.s + cam.y);
      if (!pointIn(c.f, la, lo)) continue;
      let room = 0; for (const dx of [-130, -65, 65, 130]) if (pointIn(c.f, la, unLon((x + dx - fx) / cam.s + cam.x))) room++;
      const near = Math.min(400, ...spots.map(s => Math.hypot(s[0] - x, (s[1] - y) * 1.6)));
      const score = room * 90 + near * .9 - Math.abs(y - (tall ? 900 : 500)) * .12;
      if (score > bs) bs = score, best = { lo, la };
    }
    if (!best) { // too small for the grid: use the middle of its biggest part when that is on screen
      const b = c.f.parts[0].box, lo = (b[0] + b[2]) / 2, la = (b[1] + b[3]) / 2, x = (mx(lo) - cam.x) * cam.s + fx, y = (my(la) - cam.y) * cam.s + fy;
      if (x > X0 - 80 && x < X1 + 80 && y > Y0 - 60 && y < Y1) best = { lo, la, small: true };
    }
    return best;
  }

  moveMap(v) {
    const c = this.story.camera(v), f = this.f;
    const x = c.x + (f.w / 2 - f.focus[0]) / c.s, y = clamp(c.y + (f.h / 2 - f.focus[1]) / c.s, 0, 1);
    this.map.jumpTo({ center: [unLon(x), unLat(y)], zoom: Math.log2(c.s / 512) });
    // the map may keep itself inside the world, so read back where it really is
    const q = this.map.getCenter(), s = 512 * 2 ** this.map.getZoom();
    this.view = { x: mx(q.lng) - (f.w / 2 - f.focus[0]) / s, y: my(q.lat) - (f.h / 2 - f.focus[1]) / s, s };
  }

  /** Waits until every map tile for this moment is there. */
  async settle(v, limit = 9000) {
    this.moveMap(v); const until = performance.now() + limit; this.map.redraw();
    for (let news = this.news, last = performance.now(); !this.map.areTilesLoaded();) {
      if (performance.now() > until) return false;
      await new Promise(r => setTimeout(r, 15));
      if (this.news !== news && performance.now() - last > 60) { news = this.news; this.map.redraw(); last = performance.now(); }
    }
    if (this.news !== this.drawn) { this.map.redraw(); this.drawn = this.news; }
    return true;
  }

  draw(v, { live = false, steady = false } = {}) {
    const { ctx, story: S, f, words: W } = this; if (!S) return;
    if (live) { this.moveMap(v); this.map.redraw(); }
    const c = this.view, [fx, fy] = f.focus, t = S.realTime(v), END = S.END;
    const intro = 1 - ease((v - INTRO + .7) / .6), out = ease((v - END - .45) / .6);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    this.shapes(); ctx.drawImage(this.map.getCanvas(), 0, 0, f.w, f.h);
    const world = () => ctx.setTransform(c.s / UNIT, 0, 0, c.s / UNIT, fx + (this.origin.x - c.x) * c.s, fy + (this.origin.y - c.y) * c.s);
    const px = n => n * UNIT / c.s;

    // countries: everything is dim until you arrive, then it lights up in its own colour
    const lit = S.countries.map((q, i) => ({ q, a: v < INTRO ? 1 : ease((v - q.v) / .7) }));
    ctx.save(); world();
    const veil = new Path2D(); const far = UNIT * 4; veil.rect(-far, -far, far * 2, far * 2);
    for (const { q, a } of lit) if (a > .5) veil.addPath(q.path);
    const zoom = Math.log2(c.s / 512), close = clamp((zoom - 6.2) / 1.6, 0, 1), near = 1 - clamp((zoom - 7.4) / 1, 0, 1);
    // outlines are too coarse for a close-up, so they fade out there and the real border line takes over
    if (near > .01) { ctx.fillStyle = `rgba(8,12,34,${.52 * near})`; ctx.fill(veil, 'evenodd'); }
    for (const { q, a } of lit) if (a * near > .01) {
      ctx.globalAlpha = a * near * (.24 - .13 * close); ctx.fillStyle = q.color; ctx.fill(q.path, 'evenodd');
      ctx.globalAlpha = a * near * .95 * (1 - close * .75); ctx.strokeStyle = q.color; ctx.lineWidth = px(3); ctx.lineJoin = 'round'; ctx.stroke(q.path);
    }
    ctx.restore();

    this.routes(v, t, world, px, intro);

    // soft shade behind the text
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const tall = f.h > f.w, g = tall ? ctx.createLinearGradient(0, 0, 0, 900) : ctx.createLinearGradient(0, 0, 900, 0);
    const deep = .66 + out * .16; [[0, deep], [.45, deep * .92], [.72, deep * .5], [1, 0]].forEach(([p, a]) => g.addColorStop(p, `rgba(7,11,30,${a})`));
    ctx.fillStyle = g; ctx.fillRect(0, 0, tall ? f.w : 900, tall ? 900 : f.h);

    this.names(v, c, steady, intro);
    this.hud(v, t, intro, out);
    this.footer(v);
  }

  routes(v, t, world, px, intro) {
    const { ctx, story: S } = this, END = S.END, now = S.phases.findIndex(p => v < p.v1), before = v < INTRO;
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const pass = (g, path, bright) => {
      const plane = g.mode === 'plane', thin = g.home && !bright;
      world(); ctx.strokeStyle = g.color;
      if (plane) ctx.setLineDash([px(3), px(13)]);
      const w = thin ? 1.7 : 4;
      if (!thin && !plane) { ctx.globalAlpha = .13; ctx.lineWidth = px(w * 5); ctx.stroke(path); ctx.globalAlpha = .28; ctx.lineWidth = px(w * 2.5); ctx.stroke(path); }
      ctx.globalAlpha = thin ? .5 : 1; ctx.lineWidth = px(plane ? 5 : w); ctx.stroke(path); ctx.setLineDash([]);
    };
    const partial = (g, a, b) => { // the part of a group travelled between two moments
      const p = new Path2D(); let any = false, o = this.origin;
      for (const r of g.runs) {
        if (r[r.length - 1][0] < a || r[0][0] > b) continue; let on = false;
        for (let i = 0; i < r.length; i++) {
          const q = r[i], n = r[i + 1]; if (n && n[0] < a) continue; if (q[0] > b) break;
          p[on ? 'lineTo' : 'moveTo']((q[1] - o.x) * UNIT, (q[2] - o.y) * UNIT); on = any = true;
          if (n && n[0] > b) { const k = (b - q[0]) / Math.max(1, n[0] - q[0]); p.lineTo((q[1] + (n[1] - q[1]) * k - o.x) * UNIT, (q[2] + (n[2] - q[2]) * k - o.y) * UNIT); }
        }
      }
      return any ? p : null;
    };
    const past = S.realTime(Math.max(INTRO, v - .55));
    for (const g of S.groups) {
      if (!g.path) continue;
      if (before || v >= END || g.t1 <= t) pass(g, g.path, false);
      else if (g.t0 < t) { const p = partial(g, -Infinity, t); if (p) pass(g, p, false); }
    }
    if (!before && v < END) for (const g of S.groups) if (g.path && g.t1 > past && g.t0 < t) { const p = partial(g, past, t); if (p) pass(g, p, true); }

    // the traveller: an icon that rides along on every journey
    const ph = S.phases[now];
    if (!before && v < END && ph?.kind === 'move') {
      const L = S.legs.filter(l => l.t0 <= t && l.t1 >= ph.t0), l = L[L.length - 1] || S.legs.find(l => l.t1 > ph.t0);
      if (l) {
        const r = l.path; let i = 0; while (i < r.length - 2 && r[i + 1][0] < t) i++;
        const a = r[i], b = r[i + 1] || a, k = clamp((t - a[0]) / Math.max(1, b[0] - a[0]), 0, 1);
        const la = a[1] + (b[1] - a[1]) * k, lo = a[2] + (b[2] - a[2]) * k, c = this.view, [fx, fy] = this.f.focus;
        const x = (mx(lo) - c.x) * c.s + fx, y = (my(la) - c.y) * c.s + fy;
        const show = Math.min(ease((v - ph.v0) / .25), 1 - ease((v - ph.v1 + .2) / .2));
        const mode = S.legs.filter(q => q.t1 > ph.t0 && q.t0 < ph.t1).some(q => q === l) ? l.mode : 'other';
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        const ang = mode === 'plane' ? Math.atan2(my(b[1]) - my(a[1]), mx(b[2]) - mx(a[2])) + Math.PI / 2 : 0;
        this.badge(x, y, 40 * show, S.colorBy === 'mode' ? MODES[mode][1] : ph.color, mode, ang);
      }
    }
    ctx.restore();
  }

  badge(x, y, r, color, mode, angle = 0) {
    if (r < 2) return; const { ctx } = this;
    ctx.save(); ctx.translate(x, y); ctx.globalAlpha = .3; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(0, 0, r * 1.4, 0, 7); ctx.fill();
    ctx.globalAlpha = 1; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill(); ctx.lineWidth = r * .11; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.rotate(angle); const k = r * 1.3 / 24; ctx.scale(k, k); ctx.translate(-12, -12); ctx.fillStyle = '#0b1026'; if (icon[mode]) ctx.fill(icon[mode]); else { ctx.beginPath(); ctx.arc(12, 12, 6, 0, 7); ctx.fill(); }
    ctx.restore();
  }

  text(s, x, y, size, color, { w = 700, a = 1, al = 'left', halo = 0, max } = {}) {
    if (a < .01) return 0; const { ctx } = this;
    const set = z => { ctx.font = `${w} ${z}px ${FONT}`; };
    set(size); if (max) while (ctx.measureText(s).width > max && size > 14) set(size *= .94);
    ctx.textAlign = al; ctx.textBaseline = 'alphabetic'; ctx.globalAlpha = a;
    if (halo) { ctx.strokeStyle = 'rgba(6,9,26,.82)'; ctx.lineWidth = halo; ctx.lineJoin = 'round'; ctx.strokeText(s, x, y); }
    ctx.fillStyle = color; ctx.fillText(s, x, y); ctx.globalAlpha = 1; return ctx.measureText(s).width;
  }

  names(v, c, steady, intro) {
    const { ctx, story: S, f } = this, [fx, fy] = f.focus, tall = f.h > f.w, top = tall ? 715 : 40, left = tall ? 0 : 760;
    const P = (la, lo) => [(mx(lo) - c.x) * c.s + fx, (my(la) - c.y) * c.s + fy];
    const taken = [], hit = b => taken.some(q => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]);
    const fade = (k, on) => { let a = this.labels.get(k) ?? 0; a = steady ? +on : a + (on - a) * .2; this.labels.set(k, a); return a; };
    // countries
    let vi = S.cams.length - 1; while (vi > 0 && S.cams[vi].v - .3 > v) vi--;
    S.countries.forEach((q, i) => {
      const on = v < INTRO || v >= q.v, k = this.anchors[vi][i]; let a = fade('c' + i, on && k ? 1 : 0); if (!k) return;
      const [x, y] = P(k.la, k.lo), size = k.small ? 30 : 44;
      ctx.font = `800 ${size}px ${FONT}`; const w = ctx.measureText(q.name).width;
      if (y < top || x + w / 2 > f.w - 10 || x - w / 2 < left + 10) a *= 0;
      const pop = 1 + .35 * (1 - ease((v - q.v) / .5)) * (v > INTRO ? 1 : 0);
      let dy = 0; for (const o of [0, -48, 48, -92, 92]) { dy = o; if (!hit([x - w / 2 - 6, y + o - size * .8, x + w / 2 + 6, y + o + 8])) break; }
      if (a > .02) { taken.push([x - w / 2 - 6, y + dy - size * .8, x + w / 2 + 6, y + dy + 8]); this.text(q.name, x, y + dy, size * pop, q.color, { w: 800, a, al: 'center', halo: 9 }); }
    });
    // towns
    const cur = S.phases.find(p => v < p.v1), rank = p => (cur && (p.name === cur.name || p.name === cur.name2) ? 1e9 : 0) + p.mins;
    const list = S.places.map(p => ({ p, r: rank(p) })).sort((a, b) => b.r - a.r); let shown = 0;
    for (const { p } of list) {
      const [x, y] = P(p.la, p.lo), on0 = v < INTRO ? p.mins > 1440 : v >= p.v;
      ctx.font = `700 30px ${FONT}`; const w = ctx.measureText(p.name).width; let spot = null;
      if (on0 && x > left + 20 && x < f.w - 20 && y > top + 20 && y < f.h - 60 && shown < 14) for (const [dx, dy, al] of [[16, 10, 'left'], [-16, 10, 'right'], [0, -20, 'center'], [0, 42, 'center']]) {
        const x0 = al === 'left' ? x + dx : al === 'right' ? x + dx - w : x - w / 2, b = [x0 - 6, y + dy - 28, x0 + w + 6, y + dy + 10];
        if (b[0] < left + 8 || b[2] > f.w - 8 || hit(b)) continue; spot = { dx, dy, al, b }; break;
      }
      const a = fade('p' + p.name + p.la, spot ? 1 : 0);
      if (spot) p.spot = spot; if (a < .03 || !p.spot) continue; if (spot) { taken.push(spot.b, [x - 10, y - 10, x + 10, y + 10]); shown++; }
      ctx.globalAlpha = a; ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 5.5, 0, 7); ctx.fill();
      this.text(p.name, x + p.spot.dx, y + p.spot.dy, 30, '#fff', { a, al: p.spot.al, halo: 8 });
    }
  }

  dist(v) { return this.words.miles ? v * .621371 : v; }
  num(v) { return Math.round(this.dist(v)).toLocaleString('en'); }

  hud(v, t, intro, out) {
    const { ctx, story: S, f, words: W } = this, H = f.hud, U = W.miles ? 'miles' : 'km', main = (1 - intro) * (1 - ease((v - S.END - .05) / .35));
    ctx.setTransform(H.k, 0, 0, H.k, H.x, H.y); const R = H.w, soft = '#B9C6E2';
    if (intro > .01) {
      this.text(W.title, R / 2, 130, 210, '#fff', { w: 900, a: intro, al: 'center', max: R });
      this.text(W.subtitle, R / 2, 200, 46, '#FFB52E', { w: 700, a: intro, al: 'center', max: R });
    }
    if (main > .01) {
      const ph = S.phases.find(p => v < p.v1) || S.phases[S.phases.length - 1], q = S.totalsAt(t), d = new Date(t + S.tz(t) * 6e4);
      this.text(d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(S.months[0].y !== S.months[S.months.length - 1].y ? { year: 'numeric' } : {}), timeZone: 'UTC' }), 0, 30, 46, '#fff', { a: main });
      ctx.font = `900 128px ${FONT}`; const n = this.num(q.sum); let x = -4; ctx.fontVariantNumeric = 'tabular-nums';
      const dw = ctx.measureText('0').width; ctx.globalAlpha = main; ctx.fillStyle = ph.color; ctx.textAlign = 'center';
      for (const ch of n) { const w = /\d/.test(ch) ? dw : ctx.measureText(ch).width; ctx.fillText(ch, x + w / 2, 148); x += w; }
      ctx.globalAlpha = 1; this.text(U, x + 14, 148, 46, soft, { a: main });
      const ch = main * Math.min(ease((v - ph.v0) / .3), 1);
      if (!ph.home || ph.kind === 'move') { const nm = ph.name + (ph.name2 ? ' and ' + ph.name2 : ''); this.text(ph.kind === 'move' ? 'On the way to' : 'Staying in', R, 30, 32, soft, { a: ch, al: 'right', w: 600 }); this.text(nm, R, 88, 56, ph.color, { a: ch, al: 'right', w: 800, max: R - x - 110 }); }
      if (ph.country && ph.country !== ph.name && S.countries.length > 1) this.text(ph.country, R, 134, 36, S.countries.find(c => c.name === ph.country)?.color || '#fff', { a: ch, al: 'right', max: 420 });
      // months
      const M = S.months.slice(-24), off = S.months.length - M.length, st = (R + 12) / M.length, bw = st - 12 * Math.min(1, 12 / M.length), top = Math.max(...S.months.map(m => m.km), 1), now = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
      M.forEach((m, i) => {
        const X = i * st, h = 70 * q.mon[i + off] / top, cur = m.key === now; ctx.globalAlpha = main * .4; ctx.fillStyle = soft; ctx.fillRect(X, 244, bw, 2);
        ctx.globalAlpha = main; ctx.fillStyle = cur ? ph.color : '#8AA0D6'; if (h > 0) ctx.fillRect(X, 246 - h, bw, h); ctx.globalAlpha = 1;
        const nm = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m.m]; if (M.length <= 12 || m.m % 3 === 0) this.text(M.length <= 12 ? nm : nm[0], X + bw / 2, 276, 24, cur ? '#fff' : soft, { a: main, al: 'center', w: 600 });
      });
      // transport totals with icons
      const list = Object.entries(q.mode).filter(([k, x]) => k !== 'other' && x >= .5).sort((a, b) => b[1] - a[1]).slice(0, 6); let X = 0;
      for (const [k, km] of list) {
        const s = this.num(km); ctx.font = `700 30px ${FONT}`; const w = 58 + ctx.measureText(s).width + 26; if (X + w > R + 26) break;
        this.badge(X + 22, 326, 21, MODES[k][1], k); this.text(s, X + 52, 337, 30, '#fff', { a: main, halo: 5 }); X += w;
      }
    }
    if (out > .01) {
      this.text(W.closing, 0, 6, 40, soft, { a: out, w: 600, max: R });
      const n = this.num(S.total); const w = this.text(n, -4, 128, 138, '#fff', { w: 900, a: out }); this.text(U, w + 16, 128, 50, soft, { a: out });
      const a1 = out * ease((v - S.END - 1) / .5), far = S.longest;
      this.text(`${S.trips.toLocaleString('en')} trips`, R, 38, 46, '#FFB52E', { a: a1, al: 'right', w: 800 });
      const from = S.longestFrom, to = S.longestTo; this.text(`Longest trip ${this.num(far.km)} ${U}`, R, 84, 31, '#fff', { a: a1, al: 'right', w: 700 }); if (from && to && from !== to) this.text(`${from} to ${to}`, R, 124, 31, soft, { a: a1, al: 'right', w: 600, max: R - w - 110 });
      // countries in their colours
      let X = 0, Y = 192; const a2 = out * ease((v - S.END - 1.4) / .5); let left = S.countries.length;
      for (const c of S.countries) {
        ctx.font = `800 36px ${FONT}`; const cw = ctx.measureText(c.name).width + 52; if (X + cw > R) { if (Y > 200) { this.text(`and ${left} more`, X, Y, 32, soft, { a: a2 }); break; } X = 0; Y += 50; }
        ctx.globalAlpha = a2; ctx.fillStyle = c.color; ctx.beginPath(); ctx.arc(X + 12, Y - 12, 12, 0, 7); ctx.fill(); this.text(c.name, X + 34, Y, 36, c.color, { a: a2, w: 800 }); X += cw + 14; left--;
      }
      // transport, two columns
      const list = Object.entries(S.byMode).filter(([k, x]) => k !== 'other' && x >= .5).sort((a, b) => b[1] - a[1]).slice(0, 8), col = list.length > 1 ? 2 : 1, cw = (R - 40) / 2;
      list.forEach(([k, km], i) => {
        const a = out * ease((v - S.END - 1.8 - .12 * i) / .4); if (a < .01) return; const x = (i % col) * (cw + 40), y = Y + 66 + Math.floor(i / col) * 58;
        this.badge(x + 24, y - 12, 23 * a, MODES[k][1], k); this.text(MODES[k][0] + (k === 'rickshaw' && S.estimated ? ' (est.)' : ''), x + 62, y, 34, '#fff', { a, w: 600 }); this.text(`${this.num(km)} ${U}`, x + cw, y, 34, '#fff', { a, al: 'right', w: 800 });
      });
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  footer(v) {
    const { ctx, f } = this, tall = f.h > f.w; let [x, y] = f.key; const z = Math.log2(this.view.s / 512);
    const a = clamp((z - 6.5) / 1.2, 0, 1) * (v > INTRO && v < this.story.END ? 1 : 0);
    if (a > .02) for (const [n, col, dash] of [['Roads', ROAD], ['Railways', RAIL, 1], ['Rivers', RIVER]]) {
      ctx.globalAlpha = a; ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(6,9,26,.8)'; ctx.lineWidth = 11; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 40, y); ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = 6; if (dash) { ctx.lineCap = 'butt'; ctx.setLineDash([9, 6]); } ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 40, y); ctx.stroke(); ctx.setLineDash([]);
      x += 54 + this.text(n, x + 54, y + 9, 27, '#fff', { a, w: 600, halo: 6 }) + 34;
    }
    const cr = this.look === 'dark' ? CREDITS.split('. ')[0] : CREDITS;
    this.text(cr + '. Distances: Google Timeline estimates', tall ? f.w / 2 : f.w - 20, f.h - 16, tall ? 16.5 : 15, '#E6ECFA', { a: .85, al: tall ? 'center' : 'right', w: 500, halo: 4, max: f.w - 40 });
    ctx.globalAlpha = 1;
  }
}
