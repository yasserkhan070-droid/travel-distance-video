import { feature } from '../vendor/topojson-client.mjs';
import { readFiles, inRange } from './parse.js';
import { buildStory, prepareCountries, MODES } from './story.js';
import { Stage, FORMATS } from './draw.js';
import { exportVideo, canExport, fitMusic } from './export.js';
import { demoFile } from './demo.js';
import { ICONS } from './icons.js';
import { countVisit, countStart, countMade, showTally } from './stats.js';

const $ = id => document.getElementById(id);
const stage = new Stage($('view'));
let world, raw, isDemo = true, story = null, playing = false, time = 0, last = 0, busy = null, ownMusic = null, touchedTitle = false;

const veil = s => { $('veil').textContent = s || ''; };
const say = (id, s, bad) => { const e = $(id); e.textContent = s; e.classList.toggle('bad', !!bad); };
const clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

async function loadWorld() {
  const [topo, cities] = await Promise.all(['data/countries-10m.json', 'data/cities.json'].map(u => fetch(u).then(r => { if (!r.ok) throw new Error('Could not load ' + u); return r.json(); })));
  world = { countries: prepareCountries(feature(topo, topo.objects.countries)), cities: cities.d };
}

function setYears() {
  const ys = Object.keys(raw.years).sort(), box = $('years'); box.replaceChildren();
  if (ys.length > 1) for (const y of ys) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = y; b.onclick = () => { pickYear(y); refresh(); }; box.append(b);
  }
  const best = [...ys].reverse().find(y => raw.years[y] >= 20) || ys[ys.length - 1]; pickYear(best);
}
function pickYear(y) { $('from').value = y + '-01-01'; $('to').value = y + '-12-31'; if (!touchedTitle) $('title').value = y; markYear(); }
function markYear() { for (const b of $('years').children) b.setAttribute('aria-pressed', String($('from').value === b.textContent + '-01-01' && $('to').value === b.textContent + '-12-31')); }

let run = 0; const rename = {};
async function refresh() {
  if (!world || !raw) return; const me = ++run; clearDone();
  const format = $('format').value, F = FORMATS[format]; $('frame').classList.toggle('wide', format === 'wide');
  try {
    if (!$('from').value || !$('to').value || $('from').value > $('to').value) throw new Error('Pick a start date that comes before the end date.');
    const data = inRange(raw, $('from').value, $('to').value, { rickshaw: $('rick').checked });
    const next = buildStory(data, world, { seconds: +$('seconds').value, hidePrivate: $('hide').checked, colorBy: $('colorBy').value, rename, frame: { ...F, minScale: Math.max(F.h, F.w * .6) } });
    veil('Loading the map'); await stage.setup(format, $('look').value); if (me !== run) return;
    const miles = $('units').value === 'mi', name = $('title').value.trim();
    story = next;
    stage.setStory(story, { title: name || ' ', subtitle: $('subtitle').value.trim(), miles, closing: name ? `${name} in total` : 'In total' });
    time = Math.min(time, story.seconds - .1); veil(''); signRows(miles); nameEditor();
    $('make').disabled = !canExport();
    if (!canExport()) say('makeNote', 'This browser can show the preview but cannot make the video file. Open this page in Chrome or Edge on a computer.', true);
    if (!isDemo) say('status', `Found ${story.trips.toLocaleString('en')} trips and ${story.places.length} places in ${story.countries.length || 'no'} ${story.countries.length === 1 ? 'country' : 'countries'}. Press play to watch.`);
    await stage.settle(time, 4000); if (me === run && !busy) { stage.draw(time, { steady: true }); show(); }
  } catch (e) { if (me !== run) return; console.error(e); veil(''); say('status', /WebGL/i.test(e.message) ? 'This browser cannot draw the map because its graphics support is off. Turn on hardware acceleration in the browser settings, or open this page in Chrome or Edge on another computer.' : e.message, true); }
}

function nameEditor() {
  const box = $('nameList'); $('names').hidden = isDemo || !story.allPlaces.length; const key = story.allPlaces.slice(0, 24).map(p => p.was).join('|');
  if (box.dataset.key === key) return; box.dataset.key = key; box.replaceChildren();
  for (const p of story.allPlaces.slice(0, 24)) { const i = document.createElement('input'); i.type = 'text'; i.maxLength = 32; i.value = p.name; i.setAttribute('aria-label', 'Name for ' + p.was); i.onchange = () => { rename[p.was] = i.value.trim(); if (!busy) { setPlaying(false); refresh(); } }; box.append(i); }
}

function signRows(miles) {
  const k = miles ? .621371 : 1, u = miles ? 'mi' : 'km', ul = $('signRows'); ul.replaceChildren();
  const rows = Object.entries(story.byMode).filter(([m, v]) => m !== 'other' && v >= 1).sort((a, b) => b[1] - a[1]).slice(0, 4);
  for (const [m, v] of rows) {
    const li = document.createElement('li'), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICONS[m] || ''); svg.append(p);
    const a = document.createElement('span'), b = document.createElement('span'); a.textContent = MODES[m][0]; b.textContent = Math.round(v * k).toLocaleString('en') + ' ' + u; li.append(svg, a, b); ul.append(li);
  }
}

function show() { $('seek').value = story ? Math.round(time / story.seconds * 1000) : 0; $('clock').textContent = clock(time); }
function setPlaying(on) {
  playing = on && !!story; last = 0; $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play'); $('playIcon').setAttribute('d', playing ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M7 4v16l13-8z');
  if (playing) { if (time >= story.seconds - .15) time = 0; requestAnimationFrame(tick); }
}
function tick(now) {
  if (!playing || busy) return; if (last) time += Math.min(.1, (now - last) / 1000); last = now;
  if (time >= story.seconds - .05) { time = story.seconds - .05; stage.draw(time, { live: true }); show(); return setPlaying(false); }
  stage.draw(time, { live: true }); show(); requestAnimationFrame(tick);
}

async function openFiles(files) {
  if (!files?.length || busy) return; setPlaying(false); say('status', 'Reading your file. A big one can take a few seconds.');
  await new Promise(r => setTimeout(r, 40));
  try {
    const js = []; for (const f of files) { let j; try { j = JSON.parse(await f.text()); } catch { throw new Error(`${f.name} could not be read. Choose the .json file exported from your phone.`); } js.push(j); }
    raw = readFiles(js); isDemo = false; time = 0; $('dropText').textContent = files.length === 1 ? files[0].name : files.length + ' files'; setYears(); await refresh();
  } catch (e) { say('status', e.message, true); }
}

function clearDone() { const s = $('save'); if (!s.hidden) { URL.revokeObjectURL(s.href); s.hidden = true; } }
async function getMusic() {
  const m = $('music').value; if (m === 'none') return null;
  if (m === 'own') { if (!ownMusic) return null; return fitMusic(ownMusic, story.seconds); }
  return fitMusic(await (await fetch('assets/music.mp3')).arrayBuffer(), story.seconds, [19.5, 57.5]);
}
async function make() {
  if (!story || busy) return; setPlaying(false); clearDone(); const ac = busy = new AbortController(), t0 = performance.now();
  $('make').disabled = true; $('stop').hidden = false; $('bar').hidden = false; $('bar').value = 0; say('makeNote', 'Getting ready.'); countStart();
  try {
    let music = null; try { music = await getMusic(); } catch (e) { console.error(e); say('makeNote', 'That music file could not be read, so the video will be silent.'); }
    const r = await exportVideo({ stage, seconds: story.seconds, music, signal: ac.signal, onProgress: p => {
      $('bar').value = p; time = p * story.seconds; show(); if (p > .03 && p < 1) { const left = (performance.now() - t0) / p * (1 - p) / 1000; say('makeNote', `Making your video, ${Math.round(p * 100)}% done. About ${left > 90 ? Math.round(left / 60) + ' minutes' : Math.max(5, Math.round(left / 5) * 5) + ' seconds'} left. Keep this tab in front.`); }
    } });
    const a = $('save'); a.href = URL.createObjectURL(r.blob); a.download = `travel-video-${($('title').value || 'mine').replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.mp4`; a.hidden = false;
    countMade();
    window.lastExport = { size: r.blob.size, codec: r.codec, sound: r.sound, missingMap: r.missingMap, took: (performance.now() - t0) / 1000 };
    say('makeNote', `Your video is ready, ${(r.blob.size / 1e6).toFixed(0)} MB.` + (music && !r.sound ? ' This browser could not add the music.' : '') + (r.missingMap > 5 ? ' Parts of the map did not load, so check it before posting.' : '')); a.focus();
  } catch (e) { if (e.name === 'AbortError') say('makeNote', 'Stopped. Nothing was saved.'); else { console.error(e); say('makeNote', e.message, true); } }
  busy = null; $('make').disabled = false; $('stop').hidden = true; $('bar').hidden = true; time = 0; await stage.settle(0, 3000); stage.draw(0, { steady: true }); show();
}

$('file').onchange = e => openFiles([...e.target.files]);
const drop = $('drop'); for (const n of ['dragenter', 'dragover']) drop.addEventListener(n, e => { e.preventDefault(); drop.classList.add('over'); });
for (const n of ['dragleave', 'drop']) drop.addEventListener(n, e => { e.preventDefault(); drop.classList.remove('over'); }); drop.addEventListener('drop', e => openFiles([...e.dataTransfer.files]));
$('play').onclick = () => setPlaying(!playing);
$('seek').oninput = async e => { if (!story || busy) return; const was = playing; setPlaying(false); time = e.target.value / 1000 * story.seconds; $('clock').textContent = clock(time); stage.draw(time, { live: true, steady: true }); if (was) return; const t = time; await stage.settle(t, 5000); if (t === time && !playing && !busy) stage.draw(t, { steady: true }); };
$('title').oninput = () => { touchedTitle = !!$('title').value; };
for (const id of ['from', 'to', 'title', 'subtitle', 'format', 'seconds', 'look', 'colorBy', 'units', 'hide', 'rick']) $(id).addEventListener('change', () => { if (busy) return; setPlaying(false); if (id === 'units') { const s = $('subtitle'), a = ['Every kilometre I travelled', 'Every mile I travelled']; if (a.includes(s.value)) s.value = a[+($('units').value === 'mi')]; } markYear(); refresh(); });
$('music').onchange = () => { $('ownMusic').hidden = $('music').value !== 'own'; clearDone(); };
$('ownMusic').onchange = async e => { ownMusic = e.target.files[0] ? await e.target.files[0].arrayBuffer() : null; clearDone(); };
$('make').onclick = make; $('stop').onclick = () => busy?.abort();

(async () => {
  try {
    await Promise.all([loadWorld(), document.fonts.load('900 40px Overpass'), document.fonts.load('600 40px Overpass', 'ğ')]);
    raw = readFiles([demoFile()]); setYears(); await refresh();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(true);
  } catch (e) { console.error(e); veil(''); say('status', 'The page could not finish loading. Check your connection and reload.', true); }
})();
showTally($('tally'), $('countNote')); countVisit();
window.app = { stage, get story() { return story; }, make };
