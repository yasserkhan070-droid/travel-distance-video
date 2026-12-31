// Counts visits with GoatCounter (no cookies). It sends only the names below, never anything from a Timeline file.
// Making your own copy? Put your own GoatCounter code here, or leave it empty to turn counting off.
export const SITE_CODE = '';

const PAGE = '/travel-distance-video/', MADE = 'video-made';
const base = () => `https://${SITE_CODE}.goatcounter.com`;
const on = () => !!SITE_CODE && location.hostname.endsWith('.github.io');

function send(path, title, event) {
  if (!on()) return;
  const q = new URLSearchParams({ p: path, t: title, rnd: Math.random().toString(36).slice(2, 8) });
  if (event) q.set('e', 'true'); else if (document.referrer) q.set('r', new URL(document.referrer).origin);
  new Image().src = `${base()}/count?${q}`;
}
export const countVisit = () => send(PAGE, 'App opened');
export const countStart = () => send('video-started', 'Make video pressed', true);
export const countMade = () => send(MADE, 'Video finished', true);

async function total(path) {
  try { const r = await fetch(`${base()}/counter/${encodeURIComponent(path)}.json`); return r.ok ? +String((await r.json()).count).replace(/\D/g, '') || 0 : 0; } catch { return 0; }
}
/** Shows the public tally. Stays hidden until there is something to show. */
export async function showTally(el, note) {
  if (!on()) return; note.hidden = false;
  const [visits, made] = await Promise.all([total(PAGE), total(MADE)]); if (!visits) return;
  const box = document.createElement('span'), name = document.createElement('span'); box.className = 'odo'; box.setAttribute('aria-hidden', 'true');
  for (const d of String(visits).padStart(5, '0')) { const i = document.createElement('i'); i.textContent = d; box.append(i); }
  name.textContent = visits === 1 ? 'visitor' : 'visitors'; el.replaceChildren(box, name);
  if (made) { const m = document.createElement('span'); m.textContent = `${made.toLocaleString('en')} made a video`; el.append(m); }
  el.setAttribute('role', 'img'); el.setAttribute('aria-label', el.textContent.replace(/^\d+/, visits.toLocaleString('en') + ' ')); el.hidden = false;
}
