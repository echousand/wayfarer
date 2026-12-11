import { icon, hydrateIcons } from './icons.js';
import { esc, uid, isDate, isTime, addDays, dayList, fmtDay, fmtDayLong, fmtRange, fmtTime, nowIn, minutesUntil, fmtCountdown, toMin, deviceTz, daysBetween } from './util.js';
import * as S from './store.js';
import { COUNTRIES, countryName, countryTz, MAP_APPS, mapAppFor, defaultMapApp, directionsUrl } from './maps.js';
import { TYPES, TYPE_LABEL, planPrompt, bookingPrompt, parsePlan } from './importer.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
let view = $('#view');
const PALETTES = ['sage', 'blush', 'lavender', 'sky', 'butter', 'peach'];
const APP_VERSION = '1.3.0';

/* ================= Theme ================= */
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const { theme, mode } = S.state.settings;
  const dark = mode === 'dark' || (mode === 'auto' && darkMQ.matches);
  document.documentElement.dataset.theme = theme || 'sage';
  document.documentElement.dataset.mode = dark ? 'dark' : 'light';
  $$('meta[name="theme-color"]').forEach(m => m.setAttribute('content', dark ? '#15171a' : '#f7f7f4'));
}
darkMQ.addEventListener?.('change', applyTheme);

/* ================= Toast ================= */
let toastTimer;
function toast(msg, action) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  if (action) el.querySelector('button').onclick = () => { action.run(); el.classList.remove('show'); };
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), action ? 6000 : 2400);
}

/* ================= Small render helpers ================= */
const backLink = (href, label = 'Back') => `<a class="back" href="${href}">${icon('back')}<span>${esc(label)}</span></a>`;
const tripStatus = (t) => {
  const today = nowIn(t.timezone).date;
  if (!isDate(t.startDate)) return 'planning';
  if (today < t.startDate) return 'upcoming';
  if (today > (t.endDate || t.startDate)) return 'past';
  return 'current';
};
const packPct = t => t.packing.length ? Math.round(100 * t.packing.filter(p => p.done).length / t.packing.length) : 0;

function itemSub(it) {
  const bits = [];
  if (it.type === 'hotel' && isDate(it.endDate) && isDate(it.date) && it.endDate > it.date) {
    const n = daysBetween(it.date, it.endDate);
    bits.push(`Check in${isTime(it.time) ? ' ' + fmtTime(it.time) : ''} · ${n} night${n === 1 ? '' : 's'}`);
  }
  if (it.place && it.place !== it.title) bits.push(it.place);
  if (it.endTime && it.type !== 'hotel') bits.push(`until ${fmtTime(it.endTime)}${it.endDate && it.endDate !== it.date ? ` (${fmtDay(it.endDate)})` : ''}`);
  if (it.confirmation) bits.push(`Conf. ${it.confirmation}`);
  return bits.join(' · ');
}

function itemRow(trip, it, opts = {}) {
  const cls = ['item', it.type === 'home' ? 'home' : '', opts.clash ? 'clash' : '', opts.past ? 'past' : ''].join(' ');
  return `<a class="${cls}" href="#/trip/${trip.id}/item/${it.id}">
    <div class="time">${isTime(it.time) ? fmtTime(it.time).replace(' ', '&nbsp;') : '<span class="muted small">—</span>'}</div>
    <div class="ic">${icon(it.type === 'home' ? 'home' : it.type)}</div>
    <div>
      <div class="t">${esc(it.title)}</div>
      ${!opts.checkout && itemSub(it) ? `<div class="s">${esc(itemSub(it))}</div>` : ''}
      ${it.who ? `<div class="who">${esc(it.who)}</div>` : ''}
      ${opts.clash ? `<div class="flag">Overlaps another item</div>` : ''}
    </div>
  </a>`;
}

function tripCard(t) {
  const st = tripStatus(t);
  const label = { planning: 'Planning', upcoming: daysLabel(t), current: 'Happening now', past: 'Done' }[st];
  return `<a class="card trip-card c-${t.color}" href="#/trip/${t.id}">
    <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">
      <div class="name">${esc(t.name)}</div><span class="pill">${esc(label)}</span>
    </div>
    <div class="meta">${esc([t.destination, countryName(t.country)].filter(Boolean).join(', '))}</div>
    <div class="meta">${esc(fmtRange(t.startDate, t.endDate))}</div>
    ${t.packing.length && st !== 'past' ? `<div class="progress" title="Packing"><span style="width:${packPct(t)}%"></span></div>` : ''}
  </a>`;
}
function daysLabel(t) {
  const n = daysBetween(nowIn(t.timezone).date, t.startDate);
  return n === 1 ? 'Tomorrow' : `In ${n} days`;
}

/* ================= Views ================= */
function viewTrips() {
  const trips = [...S.state.trips].sort((a, b) => (a.startDate || '9999').localeCompare(b.startDate || '9999'));
  const groups = { current: [], upcoming: [], planning: [], past: [] };
  trips.forEach(t => groups[tripStatus(t)].push(t));
  groups.past.reverse();
  const section = (title, list) => list.length ? `<h3>${title}</h3>${list.map(tripCard).join('')}` : '';
  return `
    <div class="topbar"><h1>Trips</h1><a class="icon-btn" href="#/new" aria-label="New trip">${icon('plus')}</a></div>
    ${trips.length ? '' : `<div class="empty"><div class="big">No trips yet</div><p>Start with where you're going and when.</p><a class="btn" href="#/new">${icon('plus')} New trip</a></div>`}
    ${section('Now', groups.current)}${section('Coming up', groups.upcoming)}${section('Dates to be set', groups.planning)}${section('Past trips', groups.past)}
    ${installHint()}`;
}

function installHint() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone || localStorage.getItem('wayfarer.hideInstall')) return '';
  return `<div class="banner" style="margin-top:20px"><b>Tip:</b> add this app to your Home Screen so it opens full screen and keeps your trips offline. In Safari, tap the Share button, then <b>Add to Home Screen</b>.
    <div><button class="btn ghost small" data-act="hide-install" style="padding:0;min-height:32px">Got it</button></div></div>`;
}

function tripForm(trip) {
  const t = trip || { name: '', destination: '', country: 'US', startDate: '', endDate: '', color: PALETTES[S.state.trips.length % PALETTES.length], travelers: [], mapApp: 'auto', timezone: deviceTz() };
  const tzs = (Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : []);
  return `
    <div class="topbar">${backLink(trip ? `#/trip/${trip.id}` : '#/', trip ? 'Trip' : 'Trips')}</div>
    <h1>${trip ? 'Edit trip' : 'New trip'}</h1>
    <form id="trip-form" autocomplete="off">
      <label class="field"><span>Trip name</span><input class="input" name="name" required value="${esc(t.name)}" placeholder="Spring in Shanghai"></label>
      <label class="field"><span>Main city or area</span><input class="input" name="destination" value="${esc(t.destination)}" placeholder="Shanghai and Beijing"></label>
      <label class="field"><span>Country</span><select class="input" name="country">
        ${COUNTRIES.map(([c, n]) => `<option value="${c}" ${c === t.country ? 'selected' : ''}>${esc(n)}</option>`).join('')}
      </select></label>
      <div class="grid2">
        <label class="field"><span>Leave home</span><input class="input" type="date" name="startDate" value="${esc(t.startDate)}"></label>
        <label class="field"><span>Back home</span><input class="input" type="date" name="endDate" value="${esc(t.endDate)}"></label>
      </div>
      <label class="field"><span>Travelers (comma separated)</span><input class="input" name="travelers" value="${esc(t.travelers.join(', '))}" placeholder="Edel, Sam, Mia"></label>
      <label class="field"><span>Local time zone at the destination</span><input class="input" name="timezone" list="tzs" value="${esc(t.timezone)}"><datalist id="tzs">${tzs.map(z => `<option value="${z}">`).join('')}</datalist></label>
      <label class="field"><span>Directions open in</span><select class="input" name="mapApp">
        <option value="auto" ${t.mapApp === 'auto' ? 'selected' : ''}>Best for the country (${esc(MAP_APPS[defaultMapApp(t.country)])})</option>
        ${Object.entries(MAP_APPS).map(([k, n]) => `<option value="${k}" ${t.mapApp === k ? 'selected' : ''}>${esc(n)}</option>`).join('')}
      </select></label>
      <div class="field"><span>Trip color</span><div class="swatches">
        ${PALETTES.map(p => `<label class="c-${p}"><input type="radio" name="color" value="${p}" ${t.color === p ? 'checked' : ''} aria-label="${p}"><span></span></label>`).join('')}
      </div></div>
      ${trip ? '' : `<details class="card"${S.state.trips.length ? '' : ' open'}><summary>Start from a pasted AI plan (optional)</summary>
        <p class="muted small">Paste a plan from ChatGPT, Claude or a TripIt-style export. Dates fill in from the plan, and you review every item before it's added.</p>
        <textarea class="input" name="seed" rows="6" placeholder="Paste the plan here"></textarea></details>`}
      <button class="btn block" type="submit">${trip ? 'Save' : 'Create trip'}</button>
      ${trip ? `<div class="row-btns" style="justify-content:center"><button type="button" class="btn danger" data-act="delete-trip">Delete trip</button></div>` : ''}
    </form>`;
}

function bindTripForm(trip) {
  const f = $('#trip-form');
  let tzTouched = !!trip;
  f.timezone.addEventListener('input', () => { tzTouched = true; });
  f.country.addEventListener('change', () => {
    const tz = countryTz(f.country.value);
    if (!tzTouched) f.timezone.value = tz || deviceTz();
    f.mapApp.options[0].textContent = `Best for the country (${MAP_APPS[defaultMapApp(f.country.value)]})`;
  });
  if (!trip) { const tz = countryTz(f.country.value); if (tz) f.timezone.value = tz; }
  f.startDate.addEventListener('change', () => { if (!f.endDate.value || f.endDate.value < f.startDate.value) f.endDate.value = f.startDate.value; });
  f.addEventListener('submit', e => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(f));
    data.travelers = data.travelers.split(',').map(s => s.trim()).filter(Boolean);
    if (data.endDate && data.startDate && data.endDate < data.startDate) data.endDate = data.startDate;
    if (trip) {
      const oldStart = trip.startDate, oldEnd = trip.endDate;
      S.updateTrip(trip, data);
      // keep the home bookends on the new first/last day
      trip.items.forEach(it => {
        if (it.type !== 'home') return;
        if (/leave/i.test(it.title) && it.date === oldStart) it.date = data.startDate;
        if (/arrive/i.test(it.title) && it.date === oldEnd) it.date = data.endDate;
      });
      S.save();
      location.hash = `#/trip/${trip.id}`;
    } else {
      const seed = (data.seed || '').trim(); delete data.seed;
      if (seed) {
        const pre = parsePlan(seed, { startDate: data.startDate, country: data.country }).items;
        const starts = pre.map(i => i.date).filter(isDate).sort();
        const ends = pre.map(i => i.endDate || i.date).filter(isDate).sort();
        if (!data.startDate && starts.length) data.startDate = starts[0];
        if (!data.endDate && ends.length) data.endDate = ends.at(-1);
        if (data.country === 'US' && /\b(china|beijing|shanghai|guangzhou|shenzhen|zhengzhou|chengdu|xi'?an)\b/i.test(seed)) {
          data.country = 'CN'; if (!tzTouched || data.timezone === deviceTz()) data.timezone = countryTz('CN');
        }
      }
      const t = S.createTrip(data);
      if (seed) {
        const { items, format } = parsePlan(seed, t);
        importDraft = { tripId: t.id, kind: 'plan', text: seed, format, items: items.map(x => ({ ...x, _id: uid(), _keep: true })) };
        location.hash = `#/trip/${t.id}/import`;
      } else location.hash = `#/trip/${t.id}`;
    }
  });
  f.querySelector('[data-act="delete-trip"]')?.addEventListener('click', () => {
    if (confirmSheet(`Delete "${trip.name}"? This removes it from this phone.`, 'Delete', () => {
      S.deleteTrip(trip.id); location.hash = '#/';
    })) return;
  });
}

function tripTabs(trip, on) {
  return `<div class="segmented">
    <a href="#/trip/${trip.id}" class="${on === 'plan' ? 'on' : ''}">Itinerary</a>
    <a href="#/trip/${trip.id}/notes" class="${on === 'notes' ? 'on' : ''}">Notes${(trip.notes || []).length ? ` · ${trip.notes.length}` : ''}</a>
    <a href="#/trip/${trip.id}/packing" class="${on === 'pack' ? 'on' : ''}">Packing${trip.packing.length ? ` · ${packPct(trip)}%` : ''}</a>
  </div>`;
}

function tripHero(trip) {
  return `<div class="trip-hero c-${trip.color}">
    <h1>${esc(trip.name)}</h1>
    <div class="meta">${esc([trip.destination, countryName(trip.country)].filter(Boolean).join(', '))} · ${esc(fmtRange(trip.startDate, trip.endDate))}</div>
    ${trip.travelers.length ? `<div class="meta small">${esc(trip.travelers.join(', '))}</div>` : ''}
  </div>`;
}

function viewTrip(trip) {
  const items = S.sortItems(trip.items);
  const clashes = S.findClashes(trip.items);
  const now = nowIn(trip.timezone);
  const current = tripStatus(trip) === 'current';
  const dates = new Set(dayList(trip.startDate, trip.endDate));
  items.forEach(i => isDate(i.date) && dates.add(i.date));
  const days = [...dates].sort();
  const undated = items.filter(i => !isDate(i.date));
  const isPast = it => current && isDate(it.date) && minutesUntil(now, it.date, it.endTime || it.time || '23:59') < 0;

  const stays = items.filter(it => it.type === 'hotel' && isDate(it.date) && isDate(it.endDate) && it.endDate > it.date);
  const dayBlocks = days.map((d, i) => {
    let list = items.filter(it => it.date === d);
    const checkouts = stays.filter(h => h.endDate === d).map(h => ({ ...h, title: `Check out: ${h.title}`, time: h.endTime || '', _checkout: true }));
    if (checkouts.length) { const lead = list.filter(it => it.type === 'home' && /leave/i.test(it.title)); list = [...lead, ...checkouts, ...list.filter(it => !lead.includes(it))]; }
    const sleeping = stays.filter(h => h.date <= d && h.endDate > d && h.date !== d);
    const stayLine = sleeping.length ? `<div class="muted small stay">${icon('hotel', 'inl')} Staying at ${esc(sleeping.map(h => h.title).join(' and '))}</div>` : '';
    const n = daysBetween(trip.startDate || d, d) + 1;
    return `<section class="day" id="d-${d}">
      <div class="day-head"><span class="d">${n >= 1 && isDate(trip.startDate) ? `Day ${n}` : fmtDay(d)}</span><span class="w">${esc(fmtDayLong(d))}</span>
        ${d === now.date ? '<span class="pill today">Today</span>' : ''}
        <a class="btn ghost small" style="margin-left:${d === now.date ? '0' : 'auto'};min-height:32px" href="#/trip/${trip.id}/item/new?date=${d}" aria-label="Add to ${esc(fmtDayLong(d))}">${icon('plus')}</a></div>
      ${stayLine}
      ${list.length ? list.map(it => itemRow(trip, it, { clash: !it._checkout && clashes.has(it.id), past: isPast(it), checkout: it._checkout })).join('') : `<div class="muted small" style="padding:0 4px 8px">Nothing planned yet.</div>`}
    </section>`;
  }).join('');

  return `
    <div class="topbar">${backLink('#/', 'Trips')}
      <div style="display:flex;gap:8px">
        <a class="icon-btn" href="#/trip/${trip.id}/import" aria-label="Import a plan or booking">${icon('import')}</a>
        <a class="icon-btn" href="#/trip/${trip.id}/edit" aria-label="Edit trip">${icon('edit')}</a>
      </div></div>
    ${tripHero(trip)}
    ${tripTabs(trip, 'plan')}
    <div class="row-btns">
      <a class="btn" href="#/trip/${trip.id}/item/new">${icon('plus')} Add</a>
      <a class="btn secondary" href="#/trip/${trip.id}/import">${icon('import')} Import AI plan or booking</a>
    </div>
    ${clashes.size ? `<div class="banner">${clashes.size} items overlap in time. They're outlined in red below.</div>` : ''}
    ${undated.length ? `<section class="day"><div class="day-head"><span class="d">Not scheduled yet</span></div>${undated.map(it => itemRow(trip, it)).join('')}</section>` : ''}
    ${days.length ? dayBlocks : `<div class="empty"><div class="big">Add your dates</div><p>Set when you leave and come home to see the trip day by day.</p><a class="btn secondary" href="#/trip/${trip.id}/edit">Set dates</a></div>`}
    <div class="row-btns" style="justify-content:center;margin-top:24px"><button class="btn ghost" data-act="share-trip">${icon('share')} Send this trip to family</button></div>`;
}

function itemForm(trip, it, presetDate) {
  const x = it || { type: 'activity', title: '', date: presetDate || trip.startDate || '', time: '', endDate: '', endTime: '', place: '', address: '', localAddress: '', confirmation: '', notes: '', who: '' };
  const types = x.type === 'home' ? ['home', ...TYPES] : TYPES;
  const showLocal = trip.country !== 'US' || x.localAddress;
  return `
    <div class="topbar">${backLink(it ? `#/trip/${trip.id}/item/${it.id}` : `#/trip/${trip.id}`, it ? 'Details' : trip.name)}</div>
    <h1>${it ? 'Edit' : 'Add to trip'}</h1>
    <form id="item-form" autocomplete="off">
      <div class="types">${types.map(t => `<label><input type="radio" name="type" value="${t}" ${x.type === t ? 'checked' : ''}><span>${icon(t)}${TYPE_LABEL[t]}</span></label>`).join('')}</div>
      <label class="field"><span>Title</span><input class="input" name="title" required value="${esc(x.title)}" placeholder="Dinner at Din Tai Fung"></label>
      <div class="grid2">
        <label class="field"><span>Date</span><input class="input" type="date" name="date" value="${esc(x.date)}"></label>
        <label class="field"><span>Start time (local)</span><input class="input" type="time" name="time" value="${esc(x.time)}"></label>
        <label class="field"><span>End date</span><input class="input" type="date" name="endDate" value="${esc(x.endDate)}"></label>
        <label class="field"><span>End time</span><input class="input" type="time" name="endTime" value="${esc(x.endTime)}"></label>
      </div>
      <label class="field"><span>Place</span><input class="input" name="place" value="${esc(x.place)}" placeholder="Name of the place"></label>
      <label class="field"><span>Address</span><input class="input" name="address" value="${esc(x.address)}"></label>
      <label class="field ${showLocal ? '' : 'hidden'}" id="local-field"><span>Address in local language (for taxis, e.g. Chinese)</span><input class="input" name="localAddress" value="${esc(x.localAddress)}" lang="zh"></label>
      ${showLocal ? '' : `<button type="button" class="btn ghost small" data-act="show-local" style="margin:-6px 0 10px;padding:0">+ Add address in local language</button>`}
      <label class="field"><span>Confirmation code</span><input class="input mono" name="confirmation" value="${esc(x.confirmation)}" autocapitalize="characters"></label>
      <label class="field"><span>Who's going (leave empty for everyone)</span><input class="input" name="who" value="${esc(x.who || '')}" placeholder="${esc(trip.travelers.slice(0, 2).join(' and ') || 'Everyone')}"></label>
      <label class="field"><span>Notes</span><textarea class="input" name="notes" rows="3">${esc(x.notes)}</textarea></label>
      <button class="btn block" type="submit">Save</button>
      ${it ? `<div class="row-btns" style="justify-content:center"><button type="button" class="btn danger" data-act="delete-item">Delete</button></div>` : ''}
    </form>`;
}

function bindItemForm(trip, it) {
  const f = $('#item-form');
  f.querySelector('[data-act="show-local"]')?.addEventListener('click', e => { $('#local-field').classList.remove('hidden'); e.target.remove(); });
  f.addEventListener('submit', e => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(f));
    const item = { ...(it || {}), ...data, id: it?.id || uid() };
    S.upsertItem(trip, item);
    toast(it ? 'Saved' : 'Added to the trip');
    location.hash = `#/trip/${trip.id}`;
    setTimeout(() => document.getElementById(`d-${item.date}`)?.scrollIntoView({ block: 'start' }), 60);
  });
  f.querySelector('[data-act="delete-item"]')?.addEventListener('click', () => {
    const copy = { ...it };
    S.deleteItem(trip, it.id);
    location.hash = `#/trip/${trip.id}`;
    toast('Deleted', { label: 'Undo', run: () => S.upsertItem(trip, copy) });
  });
}

function viewItem(trip, it) {
  const url = directionsUrl(it, trip);
  const app = MAP_APPS[mapAppFor(trip, it)];
  const rows = [
    ['When', [fmtDayLong(it.date), fmtTime(it.time)].filter(Boolean).join(' · ') || 'Not scheduled'],
    ['Until', it.endTime || it.endDate ? [it.endDate && it.endDate !== it.date ? fmtDayLong(it.endDate) : '', fmtTime(it.endTime)].filter(Boolean).join(' · ') : ''],
    ['Time zone', it.tz && it.tz !== trip.timezone ? `${it.tz.split('/').pop().replace(/_/g, ' ')} time` : ''],
    ['Place', it.place], ['Address', it.address], ['Local address', it.localAddress],
    ['Confirmation', it.confirmation], ['Who', it.who], ['Notes', it.notes],
  ].filter(r => r[1]);
  return `
    <div class="topbar">${backLink(`#/trip/${trip.id}`, trip.name)}<a class="icon-btn" href="#/trip/${trip.id}/item/${it.id}/edit" aria-label="Edit">${icon('edit')}</a></div>
    <div class="trip-hero c-${trip.color}" style="display:flex;gap:14px;align-items:center">
      <div class="ic" style="width:48px;height:48px;border-radius:14px;background:var(--surface);display:flex;align-items:center;justify-content:center;flex:none">${icon(it.type === 'home' ? 'home' : it.type)}</div>
      <div><div class="muted small">${esc(TYPE_LABEL[it.type] || '')}</div><h1 style="font-size:24px">${esc(it.title)}</h1></div>
    </div>
    <div class="row-btns">
      ${url ? `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">${icon('map')} Directions in ${esc(app)}</a>` : ''}
      ${it.localAddress ? `<button class="btn secondary" data-act="driver">Show to driver</button>` : ''}
      ${it.confirmation ? `<button class="btn secondary" data-act="copy-conf">${icon('copy')} Copy code</button>` : ''}
    </div>
    <div class="card"><dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd class="${k === 'Confirmation' ? 'mono' : ''}">${esc(v).replace(/\n/g, '<br>')}</dd>`).join('')}</dl></div>
    <details class="card"><summary>Open in a different map app</summary>
      <div class="row-btns">${Object.entries(MAP_APPS).map(([k, n]) => { const u = directionsUrl(it, trip, k); return u ? `<a class="btn secondary" href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}</a>` : ''; }).join('')}</div>
    </details>`;
}

function showDriver(it) {
  const el = document.createElement('div');
  el.className = 'driver'; el.setAttribute('role', 'dialog');
  el.innerHTML = `<div class="zh" lang="zh">${esc(it.localAddress)}</div>
    ${it.place || it.title ? `<div class="en">${esc(it.place || it.title)}</div>` : ''}
    <div class="hint">Tap anywhere to close</div>`;
  el.addEventListener('click', () => el.remove());
  document.body.appendChild(el);
}

/* ---------- Now ---------- */
function pickNowTrip() {
  const trips = S.state.trips.filter(t => isDate(t.startDate));
  const cur = trips.filter(t => tripStatus(t) === 'current').sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (cur.length) return { trip: cur[0], mode: 'current' };
  const up = trips.filter(t => tripStatus(t) === 'upcoming').sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (up.length) return { trip: up[0], mode: 'upcoming' };
  return {};
}

function viewNow() {
  const { trip, mode } = pickNowTrip();
  if (!trip) return `<h1>Now</h1><div class="empty"><div class="big">No trip in progress</div><p>When a trip starts, this screen shows what's happening now and what's next.</p><a class="btn" href="#/new">Plan a trip</a></div>`;
  const now = nowIn(trip.timezone);
  const items = S.sortItems(trip.items).filter(i => isDate(i.date));
  const timed = items.filter(i => i.type !== 'home' || i.time);

  if (mode === 'upcoming') {
    const days = daysBetween(now.date, trip.startDate);
    const first = items.find(i => i.type !== 'home') || items[0];
    return `<h1>Now</h1>
      <div class="card now-card hl c-${trip.color}">
        <div class="now-label">Next trip</div>
        <div class="now-title">${esc(trip.name)}</div>
        <div class="countdown">${days === 1 ? 'Tomorrow' : `${days} days`}</div>
        <div class="muted">${esc(fmtRange(trip.startDate, trip.endDate))}</div>
      </div>
      ${first ? `<h3>First up</h3>${itemRow(trip, first)}` : ''}
      ${trip.packing.length ? `<a class="card" style="display:block;text-decoration:none" href="#/trip/${trip.id}/packing"><b>Packing</b> <span class="muted">${packPct(trip)}% done</span><div class="progress c-${trip.color}"><span style="width:${packPct(trip)}%"></span></div></a>` : ''}
      <div class="row-btns"><a class="btn secondary" href="#/trip/${trip.id}">Open trip</a></div>`;
  }

  // current trip
  // each item counts in its own local time (a Dallas departure uses Dallas time)
  const nowFor = it => (it.tz && it.tz !== trip.timezone ? nowIn(it.tz) : now);
  const startMin = it => minutesUntil(nowFor(it), it.date, it.time || '00:00');
  const endMin = it => {
    if (isTime(it.endTime)) return minutesUntil(nowFor(it), it.endDate || it.date, it.endTime);
    return startMin(it) + (it.type === 'hotel' ? 30 : 60);
  };
  const happening = timed.filter(it => isTime(it.time) && startMin(it) <= 0 && endMin(it) > 0).pop();
  const next = timed.find(it => isTime(it.time) ? startMin(it) > 0 : it.date > now.date);
  const today = items.filter(it => it.date === now.date && it !== happening && it !== next && (!isTime(it.time) || startMin(it) > 0));
  const dayN = daysBetween(trip.startDate, now.date) + 1;

  const block = (label, it, hl) => {
    if (!it) return '';
    const url = directionsUrl(it, trip);
    const mins = isTime(it.time) ? startMin(it) : null;
    return `<div class="card now-card ${hl ? 'hl' : ''}">
      <div class="now-label">${label}</div>
      <a href="#/trip/${trip.id}/item/${it.id}" style="text-decoration:none"><div class="now-title">${esc(it.title)}</div></a>
      <div class="muted">${esc([it.date !== now.date ? fmtDayLong(it.date) : '', fmtTime(it.time), it.place].filter(Boolean).join(' · '))}</div>
      ${label === 'Next' && mins !== null ? `<div class="countdown">in ${fmtCountdown(mins)}</div>` : ''}
      <div class="row-btns">
        ${url ? `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">${icon('map')} Directions</a>` : ''}
        ${it.localAddress ? `<button class="btn secondary" data-act="driver" data-id="${it.id}">Show to driver</button>` : ''}
        ${it.confirmation ? `<button class="btn secondary" data-act="copy" data-text="${esc(it.confirmation)}">${icon('ticket')} ${esc(it.confirmation)}</button>` : ''}
      </div></div>`;
  };

  return `<div class="topbar"><h1>Now</h1><span class="pill c-${trip.color}">Day ${dayN} · ${esc(fmtTime(now.time))} local</span></div>
    <p class="sub">${esc(trip.name)}</p>
    ${block('Happening now', happening, false)}
    ${block('Next', next, true)}
    ${!happening && !next ? `<div class="empty"><div class="big">Nothing else planned</div><p>Enjoy the free time.</p></div>` : ''}
    ${today.length ? `<h3>Later today</h3>${today.map(it => itemRow(trip, it)).join('')}` : ''}
    <div class="row-btns"><a class="btn secondary" href="#/trip/${trip.id}#d-${now.date}">Full itinerary</a></div>`;
}

/* ---------- Import ---------- */
let importDraft = null; // {tripId, kind, items:[{...,_id,_keep}], format}

function viewImport(trip) {
  const kind = importDraft?.tripId === trip.id ? importDraft.kind : 'plan';
  const prompt = kind === 'plan' ? planPrompt(trip) : bookingPrompt(trip);
  if (importDraft?.tripId === trip.id && importDraft.items) return viewReview(trip);
  const recent = [...(trip.imports || [])].reverse().slice(0, 5);
  return `
    <div class="topbar">${backLink(`#/trip/${trip.id}`, trip.name)}</div>
    <h1>Import</h1>
    <p class="sub">Bring in a plan or booking from ChatGPT, Claude or an email. You review everything before it's added.</p>
    <div class="segmented">
      <a href="#" data-kind="plan" class="${kind === 'plan' ? 'on' : ''}">Trip plan</a>
      <a href="#" data-kind="booking" class="${kind === 'booking' ? 'on' : ''}">Booking email</a>
    </div>
    <div class="card">
      <b>1. Copy this prompt into your AI</b>
      <p class="muted small" style="margin:4px 0 10px">${kind === 'plan' ? 'Paste it into the chat where you planned the trip, with your plan at the bottom.' : 'Paste it into ChatGPT or Claude, then paste the booking email at the bottom.'}</p>
      <div class="prompt-box" id="prompt">${esc(prompt)}</div>
      <div class="row-btns"><button class="btn secondary" data-act="copy-prompt">${icon('copy')} Copy prompt</button></div>
    </div>
    <div class="card">
      <b>2. Paste the AI's answer here</b>
      <p class="muted small" style="margin:4px 0 10px">A plain day-by-day plan works too, like "Day 2: 9am Yu Garden".</p>
      <textarea class="input" id="paste" rows="8" placeholder="Paste here"></textarea>
      <div class="row-btns"><button class="btn" data-act="read">Review items</button><button class="btn ghost" data-act="paste">Paste from clipboard</button></div>
    </div>
    ${recent.length ? `<h3>Recent imports</h3><div class="list">${recent.map(r => `<div class="li"><div class="grow">${r.count} items<div class="muted small">${new Date(r.at).toLocaleString()}</div></div><button class="btn ghost" data-act="undo-import" data-id="${r.id}">Undo</button></div>`).join('')}</div>` : ''}`;
}

function viewReview(trip) {
  const d = importDraft;
  const temp = d.items.map(x => ({ ...x, id: x._id }));
  let clashes = S.findClashes([...trip.items, ...temp.filter(x => x._keep)]);
  const kept = d.items.filter(x => x._keep).length;
  const existing = trip.items.filter(i => i.type !== 'home').length;
  const range = planRange(d.items.filter(x => x._keep));
  const datesNote = range && (range.start !== trip.startDate || range.end !== trip.endDate) ? ` and changes the dates to ${fmtRange(range.start, range.end)}` : '';
  const clashSet = d.replace ? S.findClashes([...trip.items.filter(i => i.type === 'home'), ...temp.filter(x => x._keep)]) : null;
  const groups = {};
  d.items.forEach(x => (groups[x.date || ''] ||= []).push(x));
  if (clashSet) clashes = clashSet;
  const order = Object.keys(groups).sort((a, b) => (a || '0').localeCompare(b || '0'));
  return `
    <div class="topbar"><button class="back" style="background:none;border:0;cursor:pointer" data-act="cancel-review">${icon('back')}<span>Edit text</span></button></div>
    <h1>Review</h1>
    <p class="sub">${d.items.length ? `Found ${d.items.length} items${d.format === 'text' ? ' (read from plain text, so check the times)' : d.format === 'blocks' ? ' from the TripIt-style plan' : ''}. Untick anything you don't want, and fix dates or times.` : 'Nothing could be read from that text. Go back and try the AI prompt.'}</p>
    ${order.map(date => `<h3>${date ? esc(fmtDayLong(date)) : 'No date'}</h3><div class="list">
      ${groups[date].map(x => `<div class="li draft">
        <button class="check ${x._keep ? 'on' : ''}" data-act="toggle-draft" data-id="${x._id}" aria-label="Keep">${icon('check')}</button>
        <div class="grow">
          <div><b>${esc(x.title)}</b>${clashes.has(x._id) ? '<span class="tag clash">Overlaps</span>' : '<span class="tag new">New</span>'}${!x.date ? '<span class="tag nodate">No date</span>' : ''}</div>
          ${x.place || x.notes ? `<div class="muted small">${esc((t => t.length > 140 ? t.slice(0, 137) + '…' : t)([x.place, x.notes].filter(Boolean).join(' · ')))}</div>` : ''}
          <div class="grid2" style="margin-top:8px">
            <input class="input" type="date" value="${esc(x.date)}" data-edit="date" data-id="${x._id}" aria-label="Date">
            <input class="input" type="time" value="${esc(x.time)}" data-edit="time" data-id="${x._id}" aria-label="Time">
          </div>
        </div>
      </div>`).join('')}</div>`).join('')}
    ${d.items.length && existing ? `<label class="card" style="display:flex;gap:12px;align-items:flex-start;cursor:pointer">
        <button type="button" class="check ${d.replace ? 'on' : ''}" data-act="toggle-replace" aria-label="Replace current itinerary">${icon('check')}</button>
        <span><b>Replace the current itinerary</b><br><span class="muted small">Removes the ${existing} items already in this trip${datesNote}. Notes and packing stay. You can undo this.</span></span>
      </label>` : ''}
    ${d.items.length ? `<button class="btn block" data-act="approve" ${kept ? '' : 'disabled'}>${d.replace ? 'Replace with' : 'Approve'} ${kept} item${kept === 1 ? '' : 's'}</button>` : ''}
    <div class="row-btns" style="justify-content:center"><button class="btn ghost" data-act="cancel-review">Back</button></div>`;
}

function bindImport(trip) {
  view.addEventListener('click', async e => {
    const k = e.target.closest('[data-kind]');
    if (k) { e.preventDefault(); importDraft = { tripId: trip.id, kind: k.dataset.kind, text: $('#paste')?.value }; render(); return; }
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'copy-prompt') copyText($('#prompt').textContent, 'Prompt copied');
    if (act === 'paste') {
      try { $('#paste').value = await navigator.clipboard.readText(); } catch { toast('Tap the box and choose Paste'); }
    }
    if (act === 'read') {
      const text = $('#paste').value.trim();
      if (!text) { toast('Paste the AI answer first'); return; }
      const { items, format } = parsePlan(text, trip);
      // a long plan pasted into a trip that already has one is most likely a new version of it
      const looksLikeFullPlan = items.length >= 10 && trip.items.some(i => i.type !== 'home');
      importDraft = { tripId: trip.id, kind: importDraft?.kind || 'plan', text, format, replace: looksLikeFullPlan, items: items.map(x => ({ ...x, _id: uid(), _keep: true })) };
      render(); window.scrollTo(0, 0);
    }
    if (act === 'cancel-review') { const text = importDraft.text; importDraft = { tripId: trip.id, kind: importDraft.kind }; render(); $('#paste').value = text || ''; }
    if (act === 'toggle-replace') { importDraft.replace = !importDraft.replace; render(); return; }
    if (act === 'toggle-draft') { const x = importDraft.items.find(i => i._id === a.dataset.id); x._keep = !x._keep; render(); }
    if (act === 'approve') {
      const keep = importDraft.items.filter(x => x._keep);
      const ids = [];
      let removed = [], oldDates = null;
      if (importDraft.replace) {
        removed = trip.items.filter(i => i.type !== 'home');
        oldDates = { startDate: trip.startDate, endDate: trip.endDate, homes: trip.items.filter(i => i.type === 'home').map(h => ({ id: h.id, date: h.date })) };
        trip.items = trip.items.filter(i => i.type === 'home');
        const range = planRange(keep);
        if (range) {
          trip.startDate = range.start; trip.endDate = range.end;
          trip.items.forEach(h => { h.date = /leave/i.test(h.title) ? range.start : range.end; });
        }
      }
      keep.forEach(({ _id, _keep, ...x }) => { const id = uid(); ids.push(id); trip.items.push({ ...x, id }); });
      trip.imports = trip.imports || [];
      const rec = { id: uid(), at: Date.now(), count: ids.length, itemIds: ids, removed, oldDates };
      trip.imports.push(rec);
      S.save();
      importDraft = null;
      location.hash = `#/trip/${trip.id}`;
      toast(removed.length ? `Itinerary replaced (${ids.length} items)` : `Added ${ids.length} items`, { label: 'Undo', run: () => undoImport(trip, rec.id) });
    }
    if (act === 'undo-import') { undoImport(trip, a.dataset.id); render(); }
  });
  view.addEventListener('change', e => {
    const el = e.target.closest('[data-edit]'); if (!el) return;
    const x = importDraft.items.find(i => i._id === el.dataset.id); x[el.dataset.edit] = el.value; render();
  });
  if (importDraft?.text && !importDraft.items && $('#paste')) $('#paste').value = importDraft.text;
}

// First and last day a set of plan items covers.
function planRange(items) {
  const starts = items.map(i => i.date).filter(isDate).sort();
  const ends = items.map(i => i.endDate || i.date).filter(isDate).sort();
  return starts.length ? { start: starts[0], end: ends.at(-1) } : null;
}

function undoImport(trip, importId) {
  const rec = (trip.imports || []).find(r => r.id === importId); if (!rec) return;
  const ids = new Set(rec.itemIds);
  trip.items = trip.items.filter(i => !ids.has(i.id));
  if (rec.removed?.length) trip.items.push(...rec.removed);
  if (rec.oldDates) {
    trip.startDate = rec.oldDates.startDate; trip.endDate = rec.oldDates.endDate;
    rec.oldDates.homes.forEach(h => { const it = trip.items.find(i => i.id === h.id); if (it) it.date = h.date; });
  }
  trip.imports = trip.imports.filter(r => r.id !== importId);
  S.save();
  toast(rec.removed?.length ? 'Restored the previous itinerary' : `Removed ${rec.count} imported items`);
}

/* ---------- Notes ---------- */
function viewTripNotes(trip) {
  const notes = [...(trip.notes || [])].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updatedAt - a.updatedAt);
  return `
    <div class="topbar">${backLink('#/', 'Trips')}<a class="icon-btn" href="#/trip/${trip.id}/edit" aria-label="Edit trip">${icon('edit')}</a></div>
    ${tripHero(trip)}
    ${tripTabs(trip, 'notes')}
    <div class="row-btns"><button class="btn" data-act="new-note">${icon('plus')} New note</button></div>
    ${notes.length ? notes.map(n => `<a class="card note-card" href="#/trip/${trip.id}/notes/${n.id}">
        <div class="name">${n.pinned ? '<span class="pill" style="margin-right:6px">Pinned</span>' : ''}${esc(n.title || 'Untitled')}</div>
        ${n.body ? `<div class="preview">${esc(n.body.slice(0, 220))}</div>` : ''}
        <div class="muted small" style="margin-top:6px">Edited ${esc(new Date(n.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))}</div>
      </a>`).join('')
    : `<div class="empty"><div class="big">No notes yet</div><p>Keep anything that isn't a timed plan here: emergency contacts, hotel Wi-Fi, visa details, ideas for free time.</p></div>`}`;
}

function viewNote(trip, n) {
  return `
    <div class="topbar">${backLink(`#/trip/${trip.id}/notes`, 'Notes')}<span class="muted small" id="note-saved">Saved</span></div>
    <input class="input note-title" id="note-title" value="${esc(n.title)}" placeholder="Title" aria-label="Title">
    <textarea class="input note-body" id="note-body" placeholder="Write anything…" aria-label="Note">${esc(n.body)}</textarea>
    <div class="row-btns">
      <button class="btn secondary" data-act="pin-note">${n.pinned ? 'Unpin' : 'Pin to top'}</button>
      <button class="btn secondary" data-act="copy-note">${icon('copy')} Copy</button>
      <button class="btn danger" data-act="del-note">Delete</button>
    </div>`;
}

function bindNotes(trip, n) {
  view.addEventListener('click', e => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'new-note') {
      const note = { id: uid(), title: '', body: '', pinned: false, updatedAt: Date.now() };
      (trip.notes ||= []).push(note); S.save();
      location.hash = `#/trip/${trip.id}/notes/${note.id}`;
      setTimeout(() => $('#note-title')?.focus(), 50);
    }
    if (!n) return;
    if (act === 'pin-note') { n.pinned = !n.pinned; S.save(); render(); }
    if (act === 'copy-note') copyText(`${n.title}\n\n${n.body}`.trim(), 'Note copied');
    if (act === 'del-note') {
      const copy = { ...n };
      trip.notes = trip.notes.filter(x => x.id !== n.id); S.save();
      location.hash = `#/trip/${trip.id}/notes`;
      toast('Note deleted', { label: 'Undo', run: () => { trip.notes.push(copy); S.save(); render(); } });
    }
  });
  if (!n) return;
  let timer;
  const status = $('#note-saved');
  const saveSoon = () => {
    status.textContent = 'Saving…';
    clearTimeout(timer);
    timer = setTimeout(() => { n.title = $('#note-title').value; n.body = $('#note-body').value; n.updatedAt = Date.now(); S.save(); status.textContent = 'Saved'; }, 400);
  };
  $('#note-title').addEventListener('input', saveSoon);
  $('#note-body').addEventListener('input', saveSoon);
  // grow the text box with its content
  const grow = el => { el.style.height = 'auto'; el.style.height = Math.max(280, el.scrollHeight + 4) + 'px'; };
  const body = $('#note-body'); grow(body); body.addEventListener('input', () => grow(body));
}

/* ---------- Packing ---------- */
function sectionsFor(trip) {
  const names = [...trip.travelers];
  trip.packing.forEach(p => { if (p.section !== 'Shared' && !names.includes(p.section)) names.push(p.section); });
  return [...names, 'Shared'];
}

function viewTripPacking(trip) {
  const secs = sectionsFor(trip);
  const done = trip.packing.filter(p => p.done).length;
  return `
    <div class="topbar">${backLink('#/', 'Trips')}<a class="icon-btn" href="#/trip/${trip.id}/edit" aria-label="Edit trip">${icon('edit')}</a></div>
    ${tripHero(trip)}
    ${tripTabs(trip, 'pack')}
    ${trip.packing.length ? `<div class="muted small">${done} of ${trip.packing.length} packed</div><div class="progress c-${trip.color}" style="margin-bottom:12px"><span style="width:${packPct(trip)}%"></span></div>` : `<div class="banner">Start from a template, then add anything else this trip needs.${trip.travelers.length ? '' : ' Add travelers on the trip to get a list for each person.'}</div>`}
    ${secs.map(sec => {
      const list = trip.packing.filter(p => p.section === sec);
      if (!list.length) return '';
      return `<h3>${esc(sec)}</h3><div class="list">${list.map(p => `<div class="li">
        <button class="check ${p.done ? 'on' : ''}" data-act="toggle-pack" data-id="${p.id}" aria-label="Packed">${icon('check')}</button>
        <div class="grow ${p.done ? 'done-text' : ''}">${esc(p.text)}</div>
        <button class="x-btn" data-act="del-pack" data-id="${p.id}" aria-label="Remove">${icon('x')}</button></div>`).join('')}</div>`;
    }).join('')}
    <form class="card" id="pack-add">
      <div class="add-row"><input class="input" name="text" placeholder="Add an item" required>
      <select class="input" name="section" style="max-width:40%">${secs.map(s => `<option>${esc(s)}</option>`).join('')}</select></div>
      <button class="btn block" style="margin-top:10px" type="submit">Add</button>
    </form>
    <h3>Add from a template</h3>
    <div class="row-btns">${S.state.templates.map(t => `<button class="btn secondary" data-act="apply-tpl" data-id="${t.id}">+ ${esc(t.name)}</button>`).join('')}</div>
    ${trip.packing.length ? `<div class="row-btns"><button class="btn ghost" data-act="save-tpl">Save this list as a template</button><button class="btn ghost" data-act="reset-pack">Untick all</button></div>` : ''}`;
}

function bindTripPacking(trip) {
  $('#pack-add').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target; S.addPacking(trip, f.text.value.trim(), f.section.value);
    render(); $('#pack-add input').focus();
  });
  view.addEventListener('click', e => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'toggle-pack') { const p = trip.packing.find(x => x.id === a.dataset.id); p.done = !p.done; S.save(); render(); }
    if (act === 'del-pack') { trip.packing = trip.packing.filter(x => x.id !== a.dataset.id); S.save(); render(); }
    if (act === 'apply-tpl') { const t = S.state.templates.find(x => x.id === a.dataset.id); S.applyTemplate(trip, t); render(); toast(`Added ${t.name}`); }
    if (act === 'reset-pack') { trip.packing.forEach(p => { p.done = false; }); S.save(); render(); }
    if (act === 'save-tpl') {
      const name = prompt('Template name', `${trip.name} list`); if (!name) return;
      const seen = new Set();
      const items = trip.packing.map(p => ({ text: p.text, section: trip.travelers.includes(p.section) ? 'Each person' : p.section }))
        .filter(i => { const k = i.text + '|' + i.section; if (seen.has(k)) return false; seen.add(k); return true; });
      S.state.templates.push({ id: uid(), name, items }); S.save(); render(); toast('Template saved');
    }
  });
}

function viewPackingHome() {
  const trips = S.state.trips.filter(t => tripStatus(t) !== 'past').sort((a, b) => (a.startDate || '9999').localeCompare(b.startDate || '9999'));
  return `<h1>Packing</h1>
    <p class="sub">Each trip has its own list. Templates are reusable starting points.</p>
    ${trips.length ? `<h3>Trips</h3>${trips.map(t => `<a class="card trip-card c-${t.color}" href="#/trip/${t.id}/packing">
      <div class="name">${esc(t.name)}</div><div class="meta">${t.packing.length ? `${t.packing.filter(p => p.done).length} of ${t.packing.length} packed` : 'No list yet'}</div>
      ${t.packing.length ? `<div class="progress"><span style="width:${packPct(t)}%"></span></div>` : ''}</a>`).join('')}` : `<div class="empty"><div class="big">No upcoming trips</div></div>`}
    <h3>Templates</h3>
    <div class="list">${S.state.templates.map(t => `<a class="li" href="#/template/${t.id}"><div class="grow">${esc(t.name)}<div class="muted small">${t.items.length} items</div></div><span class="chev">${icon('chev')}</span></a>`).join('')}</div>
    <div class="row-btns"><button class="btn secondary" data-act="new-tpl">${icon('plus')} New template</button></div>`;
}

function viewTemplate(t) {
  const secs = [...new Set(['Each person', 'Shared', ...t.items.map(i => i.section)])];
  return `<div class="topbar">${backLink('#/packing', 'Packing')}</div>
    <label class="field"><span>Template name</span><input class="input" id="tpl-name" value="${esc(t.name)}"></label>
    ${secs.map(s => { const list = t.items.filter(i => i.section === s); return list.length ? `<h3>${esc(s)}</h3><div class="list">${list.map(i => `<div class="li"><div class="grow">${esc(i.text)}</div><button class="x-btn" data-act="del-ti" data-i="${t.items.indexOf(i)}" aria-label="Remove">${icon('x')}</button></div>`).join('')}</div>` : ''; }).join('')}
    <form class="card" id="tpl-add"><div class="add-row"><input class="input" name="text" placeholder="Add an item" required>
      <select class="input" name="section" style="max-width:42%">${secs.map(s => `<option>${esc(s)}</option>`).join('')}</select></div>
      <p class="muted small">"Each person" items are copied to every traveler's list.</p>
      <button class="btn block" type="submit">Add</button></form>
    <div class="row-btns" style="justify-content:center"><button class="btn danger" data-act="del-tpl">Delete template</button></div>`;
}

function bindTemplate(t) {
  $('#tpl-name').addEventListener('change', e => { t.name = e.target.value.trim() || t.name; S.save(); });
  $('#tpl-add').addEventListener('submit', e => { e.preventDefault(); t.items.push({ text: e.target.text.value.trim(), section: e.target.section.value }); S.save(); render(); $('#tpl-add input').focus(); });
  view.addEventListener('click', e => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'del-ti') { t.items.splice(+a.dataset.i, 1); S.save(); render(); }
    if (a.dataset.act === 'del-tpl') confirmSheet(`Delete the "${t.name}" template?`, 'Delete', () => { S.state.templates = S.state.templates.filter(x => x !== t); S.save(); location.hash = '#/packing'; });
  });
}

/* ---------- Settings ---------- */
function viewSettings() {
  const s = S.state.settings;
  return `<h1>Settings</h1>
    <h3>Look</h3>
    <div class="card">
      <div class="field"><span>Color theme</span><div class="swatches">
        ${PALETTES.map(p => `<label class="c-${p}"><input type="radio" name="theme" value="${p}" ${s.theme === p ? 'checked' : ''} aria-label="${p}"><span></span></label>`).join('')}
      </div></div>
      <div class="field" style="margin:0"><span>Appearance</span>
        <div class="segmented" style="margin:0">${['auto', 'light', 'dark'].map(m => `<a href="#" data-mode="${m}" class="${s.mode === m ? 'on' : ''}">${m[0].toUpperCase() + m.slice(1)}</a>`).join('')}</div>
      </div>
    </div>
    <h3>Family sharing</h3>
    <div class="card">
      <p style="margin-top:0">Live sync between family phones is the next step. Until then, open a trip and tap <b>Send this trip to family</b>. They save the file and import it here.</p>
      <label class="btn secondary block" style="cursor:pointer">${icon('import')} Import a trip or backup file<input type="file" id="file-in" accept=".json,application/json" hidden></label>
    </div>
    <h3>Backup</h3>
    <div class="card">
      <p style="margin-top:0" class="small muted">Everything is saved on this phone and works offline. Download a backup now and then, especially before a big trip.</p>
      <button class="btn secondary block" data-act="backup">Download a backup</button>
    </div>
    <h3>About</h3>
    <div class="card small muted">Wayfarer ${APP_VERSION} · ${S.state.trips.length} trips on this device${navigator.onLine ? '' : ' · offline'}</div>`;
}

function bindSettings() {
  $$('input[name="theme"]').forEach(r => r.addEventListener('change', () => { S.state.settings.theme = r.value; S.save(); applyTheme(); }));
  view.addEventListener('click', e => {
    const m = e.target.closest('a[data-mode]');
    if (m) { e.preventDefault(); S.state.settings.mode = m.dataset.mode; S.save(); applyTheme(); render(); }
    const a = e.target.closest('[data-act="backup"]');
    if (a) downloadFile(`wayfarer-backup-${new Date().toISOString().slice(0, 10)}.json`, S.exportAll());
  });
  $('#file-in').addEventListener('change', async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const res = S.importFile(await file.text());
      toast(res.type === 'trip' ? `${res.replaced ? 'Updated' : 'Added'} "${res.trip.name}"` : `Restored ${res.count} trips`);
      location.hash = res.type === 'trip' ? `#/trip/${res.trip.id}` : '#/';
    } catch (err) { toast(err.message || 'Could not read that file'); }
  });
}

/* ================= Shared actions ================= */
async function copyText(text, msg = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(msg); } catch { toast('Select the text and copy it'); }
    ta.remove();
  }
}

function downloadFile(name, text) {
  const blob = new Blob([text], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function shareTrip(trip) {
  const name = `${trip.name.replace(/[^\w\- ]+/g, '').trim() || 'trip'}.json`;
  const text = S.exportTrip(trip);
  const file = new File([text], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: trip.name, text: `Our trip: ${trip.name}. Open Wayfarer > Settings > Import to add it.` }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  downloadFile(name, text);
  toast('Trip file downloaded');
}

function confirmSheet(message, okLabel, onOk) {
  const root = $('#sheet-root');
  root.innerHTML = `<div class="overlay"><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>
    <p style="font-size:17px;font-weight:600">${esc(message)}</p>
    <button class="btn block" style="background:var(--danger);color:#fff" data-ok>${esc(okLabel)}</button>
    <button class="btn ghost block" data-cancel>Cancel</button></div></div>`;
  const close = () => { root.innerHTML = ''; };
  root.querySelector('[data-ok]').onclick = () => { close(); onOk(); };
  root.querySelector('[data-cancel]').onclick = close;
  root.querySelector('.overlay').onclick = e => { if (e.target.classList.contains('overlay')) close(); };
  return true;
}

/* ================= Router ================= */
let nowTimer;
function setTab(name) { $$('.tabbar a').forEach(a => a.classList.toggle('active', a.dataset.tab === name)); }

function render() {
  clearInterval(nowTimer);
  // replace the view element so old listeners are dropped
  const fresh = view.cloneNode(false); view.replaceWith(fresh); view = fresh;
  const [path, qs] = location.hash.replace(/^#/, '').split('?');
  const q = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean);
  let html = '', bind = null, tab = 'trips';
  const notFound = () => `<div class="empty"><div class="big">Not found</div><p>This trip may have been deleted.</p><a class="btn" href="#/">All trips</a></div>`;

  if (parts.length === 0) { html = viewTrips(); bind = bindCommon; }
  else if (parts[0] === 'now') { html = viewNow(); tab = 'now'; bind = bindCommon; nowTimer = setInterval(() => { if (location.hash.startsWith('#/now')) render(); }, 30000); }
  else if (parts[0] === 'packing') { html = viewPackingHome(); tab = 'packing'; bind = () => { view.addEventListener('click', e => { if (e.target.closest('[data-act="new-tpl"]')) { const t = { id: uid(), name: 'New template', items: [] }; S.state.templates.push(t); S.save(); location.hash = `#/template/${t.id}`; } }); }; }
  else if (parts[0] === 'template') { const t = S.state.templates.find(x => x.id === parts[1]); tab = 'packing'; html = t ? viewTemplate(t) : notFound(); bind = t && (() => bindTemplate(t)); }
  else if (parts[0] === 'settings') { html = viewSettings(); tab = 'settings'; bind = bindSettings; }
  else if (parts[0] === 'new') { html = tripForm(null); bind = () => bindTripForm(null); }
  else if (parts[0] === 'trip') {
    const trip = S.getTrip(parts[1]);
    if (!trip) html = notFound();
    else if (!parts[2]) { html = viewTrip(trip); bind = () => bindCommon(trip); }
    else if (parts[2] === 'edit') { html = tripForm(trip); bind = () => bindTripForm(trip); }
    else if (parts[2] === 'notes' && !parts[3]) { html = viewTripNotes(trip); bind = () => bindNotes(trip, null); }
    else if (parts[2] === 'notes') {
      const n = (trip.notes || []).find(x => x.id === parts[3]);
      html = n ? viewNote(trip, n) : notFound(); bind = n && (() => bindNotes(trip, n));
    }
    else if (parts[2] === 'packing') { html = viewTripPacking(trip); bind = () => bindTripPacking(trip); tab = 'trips'; }
    else if (parts[2] === 'import') { if (importDraft && importDraft.tripId !== trip.id) importDraft = null; html = viewImport(trip); bind = () => bindImport(trip); }
    else if (parts[2] === 'item') {
      if (parts[3] === 'new') { html = itemForm(trip, null, q.get('date')); bind = () => bindItemForm(trip, null); }
      else {
        const it = trip.items.find(i => i.id === parts[3]);
        if (!it) html = notFound();
        else if (parts[4] === 'edit') { html = itemForm(trip, it); bind = () => bindItemForm(trip, it); }
        else { html = viewItem(trip, it); bind = () => bindCommon(trip, it); }
      }
    }
  } else html = notFound();

  view.innerHTML = html;
  hydrateIcons(view);
  setTab(tab);
  bind && bind();
}


function bindCommon(trip, it) {
  view.addEventListener('click', e => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'hide-install') { localStorage.setItem('wayfarer.hideInstall', '1'); render(); }
    if (act === 'share-trip' && trip) shareTrip(trip);
    if (act === 'driver') {
      const target = it || pickNowTrip().trip?.items.find(x => x.id === a.dataset.id);
      if (target) showDriver(target);
    }
    if (act === 'copy-conf' && it) copyText(it.confirmation, 'Confirmation code copied');
    if (act === 'copy') copyText(a.dataset.text, 'Copied');
  });
}


/* ================= Boot ================= */
function scrollAfterRoute() {
  const anchor = location.hash.match(/#d-(\d{4}-\d{2}-\d{2})$/);
  if (anchor) setTimeout(() => document.getElementById(`d-${anchor[1]}`)?.scrollIntoView({ block: 'start' }), 30);
  else window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => { render(); scrollAfterRoute(); });
window.addEventListener('online', () => location.hash.startsWith('#/settings') && render());
window.addEventListener('offline', () => location.hash.startsWith('#/settings') && render());
document.addEventListener('visibilitychange', () => { if (!document.hidden && location.hash.startsWith('#/now')) render(); });

applyTheme();
hydrateIcons(document);
S.requestPersistence();
render();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(err => console.warn('Offline mode unavailable', err));
}

// Exposed for quick checks in the browser console
window.wayfarer = { state: S.state, render };
