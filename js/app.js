import { icon, hydrateIcons } from './icons.js';
import { esc, uid, isDate, isTime, addDays, dayList, fmtDay, fmtDayLong, fmtRange, fmtTime, nowIn, minutesUntil, fmtCountdown, toMin, deviceTz, daysBetween } from './util.js';
import * as S from './store.js';
import { COUNTRIES, countryName, countryTz, MAP_APPS, mapAppFor, defaultMapApp, directionsUrl } from './maps.js';
import { TYPES, TYPE_LABEL, planPrompt, bookingPrompt, parsePlan } from './importer.js';
import * as Cloud from './sync.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
let view = $('#view');
const PALETTES = ['sage', 'blush', 'lavender', 'sky', 'butter', 'peach'];
const APP_VERSION = '2.2.0';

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
const SHARED_LABEL = 'Whole family';
const secLabel = s => (s === 'Shared' ? SHARED_LABEL : s);

/* ---------- Who changed what ---------- */
const whoName = by => (!by ? '' : by.uid === S.me().uid ? 'You' : (S.session.family?.members?.[by.uid]?.name || by.name || 'Someone').split(' ')[0]);
function ago(ms) {
  if (!ms) return '';
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 1440) return `${Math.round(min / 60)}h ago`;
  if (min < 10080) return `${Math.round(min / 1440)}d ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
// "Added by Edel · Edited by Sam 2h ago"
function byline(x) {
  if (!x?.updatedBy && !x?.createdBy) return '';
  const added = x.createdBy ? `Added by ${whoName(x.createdBy)}` : '';
  const edited = x.updatedBy && x.updatedAt && x.createdAt && x.updatedAt - x.createdAt > 1000 ? `edited by ${whoName(x.updatedBy)} ${ago(x.updatedAt)}` : (added ? ago(x.createdAt) : '');
  return [added, edited].filter(Boolean).join(' · ').replace(/^edited/, 'Edited');
}
const viewOnly = () => S.canEdit() ? '' : `<div class="banner small">You can view this family's trips. Ask the owner if you need to make changes.</div>`;

/* ---------- Rough dates while planning ---------- */
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function fmtRough(t) {
  const r = t.roughDate || '';
  let s = /^\d{4}-\d{2}$/.test(r) ? `${MONTH_NAMES[+r.slice(5) - 1]} ${r.slice(0, 4)}` : /^\d{4}$/.test(r) ? `Sometime in ${r}` : '';
  if (+t.roughDays > 0) s = s ? `${s} · about ${t.roughDays} days` : `About ${t.roughDays} days`;
  return s;
}
const fmtTripDates = t => (isDate(t.startDate) ? fmtRange(t.startDate, t.endDate) : fmtRough(t) || 'Dates not set');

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
    <div class="meta">${esc(fmtTripDates(t))}</div>
    ${t.packing.length && st !== 'past' ? `<div class="progress" title="Packing"><span style="width:${packPct(t)}%"></span></div>` : ''}
  </a>`;
}
function daysLabel(t) {
  const n = daysBetween(nowIn(t.timezone).date, t.startDate);
  return n === 1 ? 'Tomorrow' : `In ${n} days`;
}

/* ================= Views ================= */
const tripSortKey = t => t.startDate || t.roughDate || '9999';
function viewTrips() {
  const trips = [...S.state.trips].sort((a, b) => tripSortKey(a).localeCompare(tripSortKey(b)));
  const groups = { current: [], upcoming: [], planning: [], past: [] };
  trips.forEach(t => groups[tripStatus(t)].push(t));
  groups.past.reverse();
  const section = (title, list) => list.length ? `<h3>${title}</h3>${list.map(tripCard).join('')}` : '';
  return `
    <div class="topbar"><h1>Trips</h1>${S.canEdit() ? `<a class="icon-btn" href="#/new" aria-label="New trip">${icon('plus')}</a>` : ''}</div>
    ${familyBanner()}
    ${trips.length ? '' : `<div class="empty"><div class="big">No trips yet</div>${S.canEdit() ? `<p>Start with where you're going and when. Exact dates can wait.</p><a class="btn" href="#/new">${icon('plus')} New trip</a>` : '<p>When your family adds a trip, it shows up here.</p>'}</div>`}
    ${section('Now', groups.current)}${section('Coming up', groups.upcoming)}${section('Still planning', groups.planning)}${section('Past trips', groups.past)}
    ${installHint()}`;
}

function familyBanner() {
  const st = S.session.status;
  if (st === 'connecting') return `<div class="muted small sync-line">Connecting to your family…</div>`;
  if (S.session.joinedNote) { const n = S.session.joinedNote; S.session.joinedNote = ''; return `<div class="banner">${esc(n)}.</div>`; }
  return viewOnly();
}

function installHint() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone || localStorage.getItem('wayfarer.hideInstall')) return '';
  return `<div class="banner" style="margin-top:20px"><b>Tip:</b> add this app to your Home Screen so it opens full screen and keeps your trips offline. In Safari, tap the Share button, then <b>Add to Home Screen</b>.
    <div><button class="btn ghost small" data-act="hide-install" style="padding:0;min-height:32px">Got it</button></div></div>`;
}

function tripForm(trip) {
  const t = trip || { name: '', destination: '', country: 'US', startDate: '', endDate: '', roughDate: '', roughDays: '', color: PALETTES[S.state.trips.length % PALETTES.length], travelers: [], mapApp: 'auto', timezone: deviceTz() };
  const mode = isDate(t.startDate) ? 'exact' : /^\d{4}-\d{2}$/.test(t.roughDate || '') ? 'month' : /^\d{4}$/.test(t.roughDate || '') ? 'year' : trip ? 'later' : 'exact';
  const thisYear = new Date().getFullYear();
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
      <div class="field"><span>When</span>
        <div class="segmented date-mode" style="margin:0">${[['exact', 'Exact dates'], ['month', 'Month'], ['year', 'Year'], ['later', 'Not sure']].map(([m, l]) => `<a href="#" data-mode="${m}" class="${mode === m ? 'on' : ''}">${l}</a>`).join('')}</div>
        <input type="hidden" name="dateMode" value="${mode}">
      </div>
      <div class="grid2 dm dm-exact ${mode === 'exact' ? '' : 'hidden'}">
        <label class="field"><span>Leave home</span><input class="input" type="date" name="startDate" value="${esc(t.startDate)}"></label>
        <label class="field"><span>Back home</span><input class="input" type="date" name="endDate" value="${esc(t.endDate)}"></label>
      </div>
      <label class="field dm dm-month ${mode === 'month' ? '' : 'hidden'}"><span>Month</span><input class="input" type="month" name="roughMonth" value="${esc(/^\d{4}-\d{2}$/.test(t.roughDate || '') ? t.roughDate : '')}" min="${thisYear}-01"></label>
      <label class="field dm dm-year ${mode === 'year' ? '' : 'hidden'}"><span>Year</span><select class="input" name="roughYear">${[0, 1, 2, 3, 4].map(n => thisYear + n).map(y => `<option ${String(y) === String(t.roughDate) ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
      <label class="field dm dm-month dm-year dm-later ${mode === 'exact' ? 'hidden' : ''}"><span>About how many days? (optional)</span><input class="input" type="number" inputmode="numeric" min="1" max="90" name="roughDays" value="${esc(t.roughDays || '')}" placeholder="10"></label>
      <p class="muted small dm dm-month dm-year dm-later ${mode === 'exact' ? 'hidden' : ''}" style="margin-top:-6px">Plan by "Day 1, Day 2…" for now. When you pick exact dates, every day moves onto the calendar.</p>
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
      ${trip && S.isOwner() ? `<div class="row-btns" style="justify-content:center"><button type="button" class="btn danger" data-act="delete-trip">Delete trip</button></div>` : ''}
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
  f.querySelectorAll('.date-mode a').forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    const m = a.dataset.mode; f.dateMode.value = m;
    f.querySelectorAll('.date-mode a').forEach(x => x.classList.toggle('on', x === a));
    f.querySelectorAll('.dm').forEach(el => el.classList.toggle('hidden', !el.classList.contains(`dm-${m}`)));
  }));
  f.startDate.addEventListener('change', () => {
    if (!isDate(f.startDate.value)) return;
    // a trip planned as "about 10 days" gets a matching return date
    if (!f.endDate.value || f.endDate.value < f.startDate.value) f.endDate.value = +f.roughDays.value > 0 ? addDays(f.startDate.value, +f.roughDays.value - 1) : f.startDate.value;
  });
  f.addEventListener('submit', e => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(f));
    data.travelers = data.travelers.split(',').map(s => s.trim()).filter(Boolean);
    const mode = data.dateMode;
    const aboutDays = +data.roughDays || 0;
    data.roughDate = mode === 'month' ? data.roughMonth || '' : mode === 'year' ? data.roughYear || '' : '';
    data.roughDays = mode === 'exact' ? '' : data.roughDays || '';
    if (mode !== 'exact') { data.startDate = ''; data.endDate = ''; }
    delete data.dateMode; delete data.roughMonth; delete data.roughYear;
    if (data.endDate && data.startDate && data.endDate < data.startDate) data.endDate = data.startDate;
    if (mode === 'exact' && data.startDate && !data.endDate && aboutDays > 0) data.endDate = addDays(data.startDate, aboutDays - 1);
    if (trip) {
      const oldStart = trip.startDate, oldEnd = trip.endDate;
      Object.assign(trip, data);
      if (!isDate(oldStart) && isDate(trip.startDate)) S.settleDays(trip);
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
    if (confirmSheet(`Delete "${trip.name}"? ${S.session.user ? 'This removes it for the whole family.' : 'This removes it from this phone.'}`, 'Delete', () => {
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
    <div class="meta">${esc([trip.destination, countryName(trip.country)].filter(Boolean).join(', '))} · ${esc(fmtTripDates(trip))}</div>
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
  const ed = S.canEdit();
  const undated = items.filter(i => !isDate(i.date) && !(+i.day >= 1));
  // Before exact dates: plan by day number.
  const numbered = items.filter(i => !isDate(i.date) && +i.day >= 1);
  const dayCount = isDate(trip.startDate) ? 0 : Math.min(60, Math.max(+trip.roughDays || 0, ...numbered.map(i => +i.day), 0));
  const numberedBlocks = Array.from({ length: dayCount }, (_, k) => k + 1).map(n => {
    const list = numbered.filter(i => +i.day === n).sort((a, b) => (toMin(a.time) ?? -1) - (toMin(b.time) ?? -1));
    return `<section class="day" id="day-${n}">
      <div class="day-head"><span class="d">Day ${n}</span>
        ${ed ? `<a class="btn ghost small" style="margin-left:auto;min-height:32px" href="#/trip/${trip.id}/item/new?day=${n}" aria-label="Add to day ${n}">${icon('plus')}</a>` : ''}</div>
      ${list.length ? list.map(it => itemRow(trip, it)).join('') : `<div class="muted small" style="padding:0 4px 8px">Nothing planned yet.</div>`}
    </section>`;
  }).join('');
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
        ${ed ? `<a class="btn ghost small" style="margin-left:${d === now.date ? '0' : 'auto'};min-height:32px" href="#/trip/${trip.id}/item/new?date=${d}" aria-label="Add to ${esc(fmtDayLong(d))}">${icon('plus')}</a>` : ''}</div>
      ${stayLine}
      ${list.length ? list.map(it => itemRow(trip, it, { clash: !it._checkout && clashes.has(it.id), past: isPast(it), checkout: it._checkout })).join('') : `<div class="muted small" style="padding:0 4px 8px">Nothing planned yet.</div>`}
    </section>`;
  }).join('');

  return `
    <div class="topbar">${backLink('#/', 'Trips')}
      <div style="display:flex;gap:8px">
        ${ed ? `<a class="icon-btn" href="#/trip/${trip.id}/import" aria-label="Import a plan or booking">${icon('import')}</a>
        <a class="icon-btn" href="#/trip/${trip.id}/edit" aria-label="Edit trip">${icon('edit')}</a>` : ''}
      </div></div>
    ${tripHero(trip)}
    ${tripTabs(trip, 'plan')}
    ${viewOnly()}
    ${ed ? `<div class="row-btns">
      <a class="btn" href="#/trip/${trip.id}/item/new">${icon('plus')} Add</a>
      <a class="btn secondary" href="#/trip/${trip.id}/import">${icon('import')} Import AI plan or booking</a>
    </div>` : ''}
    ${clashes.size ? `<div class="banner">${clashes.size} items overlap in time. They're outlined in red below.</div>` : ''}
    ${undated.length ? `<section class="day"><div class="day-head"><span class="d">Not scheduled yet</span></div>${undated.map(it => itemRow(trip, it)).join('')}</section>` : ''}
    ${days.length ? dayBlocks : numberedBlocks || `<div class="empty"><div class="big">Add your dates</div><p>${ed ? 'Pick exact dates to see the trip day by day, or say roughly how many days it is and plan by Day 1, Day 2.' : 'The dates are not set yet.'}</p>${ed ? `<a class="btn secondary" href="#/trip/${trip.id}/edit">Set dates</a>` : ''}</div>`}
    ${recentChanges(trip)}
    ${S.session.user ? '' : `<div class="row-btns" style="justify-content:center;margin-top:24px"><button class="btn ghost" data-act="share-trip">${icon('share')} Send this trip to family</button></div>`}`;
}

// The latest additions and edits on a trip, with who made them.
function recentChanges(trip) {
  const all = [
    ...trip.items.filter(i => i.type !== 'home').map(x => ({ x, what: x.title, href: `#/trip/${trip.id}/item/${x.id}` })),
    ...(trip.notes || []).map(x => ({ x, what: `note "${x.title || 'Untitled'}"`, href: `#/trip/${trip.id}/notes/${x.id}` })),
    ...trip.packing.map(x => ({ x, what: `${x.text} (packing, ${secLabel(x.section)})`, href: `#/trip/${trip.id}/packing` })),
    { x: trip, what: 'trip details', href: S.canEdit() ? `#/trip/${trip.id}/edit` : `#/trip/${trip.id}` },
  ].filter(r => r.x.updatedBy && r.x.updatedAt).sort((a, b) => b.x.updatedAt - a.x.updatedAt).slice(0, 8);
  if (!all.length || !S.session.user) return '';
  return `<details class="card changes"><summary>Recent changes</summary><div class="list" style="margin-top:8px">
    ${all.map(({ x, what, href }) => {
      const verb = x.createdAt && x.updatedAt - x.createdAt > 1000 ? (x.done !== undefined ? 'updated' : 'edited') : 'added';
      return `<a class="li" href="${href}"><div class="grow"><b>${esc(whoName(x.updatedBy))}</b> ${verb} ${esc(what)}<div class="muted small">${esc(ago(x.updatedAt))}</div></div></a>`;
    }).join('')}</div></details>`;
}

function itemForm(trip, it, presetDate, presetDay) {
  const x = it || { type: 'activity', title: '', date: presetDate || trip.startDate || '', day: presetDay || '', time: '', endDate: '', endTime: '', place: '', address: '', localAddress: '', confirmation: '', notes: '', who: '' };
  const byDay = !isDate(trip.startDate) && !isDate(x.date);
  const maxDay = Math.max(+trip.roughDays || 0, ...trip.items.map(i => +i.day || 0), +x.day || 0, 14);
  const types = x.type === 'home' ? ['home', ...TYPES] : TYPES;
  const showLocal = trip.country !== 'US' || x.localAddress;
  return `
    <div class="topbar">${backLink(it ? `#/trip/${trip.id}/item/${it.id}` : `#/trip/${trip.id}`, it ? 'Details' : trip.name)}</div>
    <h1>${it ? 'Edit' : 'Add to trip'}</h1>
    <form id="item-form" autocomplete="off">
      <div class="types">${types.map(t => `<label><input type="radio" name="type" value="${t}" ${x.type === t ? 'checked' : ''}><span>${icon(t)}${TYPE_LABEL[t]}</span></label>`).join('')}</div>
      <label class="field"><span>Title</span><input class="input" name="title" required value="${esc(x.title)}" placeholder="Dinner at Din Tai Fung"></label>
      ${byDay ? `<div class="grid2">
        <label class="field"><span>Day of the trip</span><select class="input" name="day"><option value="">Not sure yet</option>${Array.from({ length: maxDay }, (_, k) => k + 1).map(n => `<option value="${n}" ${+x.day === n ? 'selected' : ''}>Day ${n}</option>`).join('')}</select></label>
        <label class="field"><span>Start time (local)</span><input class="input" type="time" name="time" value="${esc(x.time)}"></label>
        <span></span>
        <label class="field"><span>End time</span><input class="input" type="time" name="endTime" value="${esc(x.endTime)}"></label>
      </div>` : `<div class="grid2">
        <label class="field"><span>Date</span><input class="input" type="date" name="date" value="${esc(x.date)}"></label>
        <label class="field"><span>Start time (local)</span><input class="input" type="time" name="time" value="${esc(x.time)}"></label>
        <label class="field"><span>End date</span><input class="input" type="date" name="endDate" value="${esc(x.endDate)}"></label>
        <label class="field"><span>End time</span><input class="input" type="time" name="endTime" value="${esc(x.endTime)}"></label>
      </div>`}
      <label class="field"><span>Place</span><input class="input" name="place" value="${esc(x.place)}" placeholder="Name of the place"></label>
      <label class="field"><span>Address</span><input class="input" name="address" value="${esc(x.address)}"></label>
      <label class="field ${showLocal ? '' : 'hidden'}" id="local-field"><span>Address in local language (for taxis, e.g. Chinese)</span><input class="input" name="localAddress" value="${esc(x.localAddress)}" lang="zh"></label>
      ${showLocal ? '' : `<button type="button" class="btn ghost small" data-act="show-local" style="margin:-6px 0 10px;padding:0">+ Add address in local language</button>`}
      <label class="field"><span>Confirmation code</span><input class="input mono" name="confirmation" value="${esc(x.confirmation)}" autocapitalize="characters"></label>
      <label class="field"><span>Who's going (leave empty for everyone)</span><input class="input" name="who" value="${esc(x.who || '')}" placeholder="${esc(trip.travelers.slice(0, 2).join(' and ') || 'Everyone')}"></label>
      <label class="field"><span>Notes for this stop</span><textarea class="input" name="notes" rows="4" placeholder="Tickets are in Sam's email, bring cash, kids eat free…">${esc(x.notes)}</textarea></label>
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
    if (isDate(item.date) || !item.day) delete item.day;
    S.upsertItem(trip, item);
    toast(it ? 'Saved' : 'Added to the trip');
    if (it) { location.hash = `#/trip/${trip.id}/item/${item.id}`; return; }
    location.hash = `#/trip/${trip.id}`;
    setTimeout(() => document.getElementById(item.day ? `day-${item.day}` : `d-${item.date}`)?.scrollIntoView({ block: 'start' }), 60);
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
    ['When', [isDate(it.date) ? fmtDayLong(it.date) : +it.day >= 1 ? `Day ${it.day}` : '', fmtTime(it.time)].filter(Boolean).join(' · ') || 'Not scheduled'],
    ['Until', it.endTime || it.endDate ? [it.endDate && it.endDate !== it.date ? fmtDayLong(it.endDate) : '', fmtTime(it.endTime)].filter(Boolean).join(' · ') : ''],
    ['Time zone', it.tz && it.tz !== trip.timezone ? `${it.tz.split('/').pop().replace(/_/g, ' ')} time` : ''],
    ['Place', it.place], ['Address', it.address], ['Local address', it.localAddress],
    ['Confirmation', it.confirmation], ['Who', it.who],
  ].filter(r => r[1]);
  const ed = S.canEdit();
  const by = byline(it);
  return `
    <div class="topbar">${backLink(`#/trip/${trip.id}`, trip.name)}${ed ? `<a class="btn secondary small edit-btn" href="#/trip/${trip.id}/item/${it.id}/edit">${icon('edit')} Edit</a>` : ''}</div>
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
    <div class="card stop-notes"><div class="label">Notes</div>
      ${it.notes ? `<div class="body">${esc(it.notes).replace(/\n/g, '<br>')}</div>` : `<div class="muted small">${ed ? 'No notes yet. Tap Edit to add tips, ticket details or reminders for this stop.' : 'No notes.'}</div>`}
    </div>
    ${by && S.session.user ? `<p class="muted small byline">${esc(by)}</p>` : ''}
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
      <p class="muted small" style="margin:4px 0 10px">JSON from any AI works, and so does a plain day-by-day plan like "Day 2: 9am Yu Garden".</p>
      <textarea class="input" id="paste" rows="8" placeholder="Paste here"></textarea>
      <div class="row-btns"><button class="btn" data-act="read">Review items</button><button class="btn ghost" data-act="paste">Paste from clipboard</button>
        <label class="btn ghost" style="cursor:pointer">${icon('import')} Open a file<input type="file" id="plan-file" accept=".json,.txt,.md,application/json,text/plain" hidden></label></div>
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
  const gkey = x => x.date || (+x.day >= 1 ? `day:${String(x.day).padStart(3, '0')}` : '');
  d.items.forEach(x => (groups[gkey(x)] ||= []).push(x));
  if (clashSet) clashes = clashSet;
  const order = Object.keys(groups).sort((a, b) => (a || '~').localeCompare(b || '~'));
  const glabel = k => k.startsWith('day:') ? `Day ${+k.slice(4)}` : k ? fmtDayLong(k) : 'No date';
  return `
    <div class="topbar"><button class="back" style="background:none;border:0;cursor:pointer" data-act="cancel-review">${icon('back')}<span>Edit text</span></button></div>
    <h1>Review</h1>
    <p class="sub">${d.items.length ? `Found ${d.items.length} items${d.format === 'text' ? ' (read from plain text, so check the times)' : d.format === 'blocks' ? ' from the TripIt-style plan' : ''}. Untick anything you don't want, and fix dates or times.` : d.format.startsWith('json') ? 'This looks like JSON, but no complete items could be read from it. Ask the AI to "send the whole JSON again in one code block" and paste that.' : 'Nothing could be read from that text. Go back and try the AI prompt.'}</p>
    ${d.format === 'json-partial' && d.items.length ? `<div class="banner">The AI's answer looks cut off, so only the complete items were read. Ask it to "continue the JSON" and import the rest the same way.</div>` : ''}
    ${order.map(date => `<h3>${esc(glabel(date))}</h3><div class="list">
      ${groups[date].map(x => `<div class="li draft">
        <button class="check ${x._keep ? 'on' : ''}" data-act="toggle-draft" data-id="${x._id}" aria-label="Keep">${icon('check')}</button>
        <div class="grow">
          <div><b>${esc(x.title)}</b>${clashes.has(x._id) ? '<span class="tag clash">Overlaps</span>' : '<span class="tag new">New</span>'}${!x.date && !x.day ? '<span class="tag nodate">No date</span>' : ''}</div>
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
      keep.forEach(({ _id, _keep, ...x }) => {
        const id = uid(); ids.push(id);
        if (!isDate(x.date) && +x.day >= 1 && isDate(trip.startDate)) x.date = addDays(trip.startDate, +x.day - 1);
        if (isDate(x.date) || !x.day) delete x.day;
        trip.items.push({ ...x, id });
      });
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
  $('#plan-file')?.addEventListener('change', async e => {
    const file = e.target.files[0]; if (!file) return;
    const text = await file.text();
    // A trip file sent from this app goes through the normal trip import instead.
    if (/"kind"\s*:\s*"wayfarer-trip"/.test(text.slice(0, 200))) { toast('That is a whole trip file. Open it from Settings > Import.'); return; }
    $('#paste').value = text;
    view.querySelector('[data-act="read"]').click();
  });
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
    <p class="muted small" style="margin-top:0">General notes for the whole trip. Notes for one stop live on that stop.</p>
    ${S.canEdit() ? `<div class="row-btns"><button class="btn" data-act="new-note">${icon('plus')} New note</button></div>` : viewOnly()}
    ${notes.length ? notes.map(n => `<a class="card note-card" href="#/trip/${trip.id}/notes/${n.id}">
        <div class="name">${n.pinned ? '<span class="pill" style="margin-right:6px">Pinned</span>' : ''}${esc(n.title || 'Untitled')}</div>
        ${n.body ? `<div class="preview">${esc(n.body.slice(0, 220))}</div>` : ''}
        <div class="muted small" style="margin-top:6px">Edited${n.updatedBy && S.session.user ? ` by ${esc(whoName(n.updatedBy))}` : ''} ${esc(ago(n.updatedAt))}</div>
      </a>`).join('')
    : `<div class="empty"><div class="big">No notes yet</div><p>Keep anything that isn't a timed plan here: emergency contacts, hotel Wi-Fi, visa details, ideas for free time.</p></div>`}`;
}

function viewNote(trip, n) {
  if (!S.canEdit()) return `
    <div class="topbar">${backLink(`#/trip/${trip.id}/notes`, 'Notes')}</div>
    <h1>${esc(n.title || 'Untitled')}</h1>
    <div class="card"><div class="note-read">${esc(n.body).replace(/\n/g, '<br>') || '<span class="muted">Empty note</span>'}</div></div>
    ${byline(n) ? `<p class="muted small byline">${esc(byline(n))}</p>` : ''}
    <div class="row-btns"><button class="btn secondary" data-act="copy-note">${icon('copy')} Copy</button></div>`;
  return `
    <div class="topbar">${backLink(`#/trip/${trip.id}/notes`, 'Notes')}<span class="muted small" id="note-saved">Saved</span></div>
    <input class="input note-title" id="note-title" value="${esc(n.title)}" placeholder="Title" aria-label="Title">
    <textarea class="input note-body" id="note-body" placeholder="Write anything…" aria-label="Note">${esc(n.body)}</textarea>
    <div class="row-btns">
      <button class="btn secondary" data-act="pin-note">${n.pinned ? 'Unpin' : 'Pin to top'}</button>
      <button class="btn secondary" data-act="copy-note">${icon('copy')} Copy</button>
      <button class="btn danger" data-act="del-note">Delete</button>
    </div>
    ${byline(n) && S.session.user ? `<p class="muted small byline">${esc(byline(n))}</p>` : ''}`;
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
  if (!n || !S.canEdit()) return;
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

// Redraw everything on a packing screen except its "add an item" form, so a change from the family
// (or a tick) never clears what someone is typing, closes the keyboard, or swallows a tap on Add.
function refreshAroundForm(html) {
  const next = document.createElement('div'); next.innerHTML = html; hydrateIcons(next);
  const form = $('form', view), steady = form?.contains(document.activeElement), before = form?.getBoundingClientRect().top;
  $$('[data-part]', next).forEach(p => $(`[data-part="${p.dataset.part}"]`, view).replaceChildren(...p.childNodes));
  const now = form?.section, fresh = $('form', next)?.section;
  if (now && fresh && now !== document.activeElement && now.textContent !== fresh.textContent) {
    const picked = now.value;
    now.replaceChildren(...fresh.childNodes);
    if ([...now.options].some(o => o.value === picked)) now.value = picked;
  }
  // the list above the form grew: keep the form where it was on the screen
  if (steady) window.scrollBy(0, form.getBoundingClientRect().top - before);
}
const personOptions = (secs, picked, label) => secs.map(s => `<option value="${esc(s)}" ${s === picked ? 'selected' : ''}>${esc(label(s))}</option>`).join('');
// What to say after adding a template to a trip.
function templateNote(trip, t, n) {
  const out = S.leftOut(trip, t);
  return (n ? `Added ${n} item${n === 1 ? '' : 's'} from ${t.name}` : out.length ? `Nothing new to add from ${t.name}` : `Everything in ${t.name} is already on the list`)
    + (out.length ? `. Skipped items for ${out.join(' and ')}, not on this trip` : '');
}

function viewTripPacking(trip) {
  const secs = sectionsFor(trip);
  const done = trip.packing.filter(p => p.done).length;
  const ed = S.canEdit();
  const linked = S.usedTemplates(trip);
  return `<div data-part="list">
    <div class="topbar">${backLink('#/', 'Trips')}${ed ? `<a class="icon-btn" href="#/trip/${trip.id}/edit" aria-label="Edit trip">${icon('edit')}</a>` : ''}</div>
    ${tripHero(trip)}
    ${tripTabs(trip, 'pack')}
    ${viewOnly()}
    ${trip.packing.length ? `<div class="muted small">${done} of ${trip.packing.length} packed</div><div class="progress c-${trip.color}" style="margin-bottom:12px"><span style="width:${packPct(trip)}%"></span></div>` : ed ? `<div class="banner">Start from a template, then add anything else this trip needs. Each person gets their own list, plus one list for the whole family.${trip.travelers.length ? '' : ` <a href="#/trip/${trip.id}/edit">Add travelers</a> to get a list for each person.`}</div>` : ''}
    ${secs.map(sec => {
      const list = trip.packing.filter(p => p.section === sec);
      if (!list.length) return '';
      const n = list.filter(p => p.done).length;
      return `<h3>${esc(secLabel(sec))} <span class="muted small" style="font-weight:400">${n} of ${list.length}</span></h3><div class="list">${list.map(p => `<div class="li">
        <button class="check ${p.done ? 'on' : ''}" data-act="toggle-pack" data-id="${p.id}" aria-label="Packed" ${ed ? '' : 'disabled'}>${icon('check')}</button>
        <div class="grow ${p.done ? 'done-text' : ''}">${esc(p.text)}${p.done && S.session.user && p.updatedBy ? `<div class="muted small who-packed">packed by ${esc(whoName(p.updatedBy))}</div>` : ''}</div>
        ${ed ? `<button class="x-btn" data-act="del-pack" data-id="${p.id}" aria-label="Remove">${icon('x')}</button>` : ''}</div>`).join('')}</div>`;
    }).join('')}</div>
    ${ed ? `<form class="card" id="pack-add">
      <div class="add-row"><input class="input" name="text" placeholder="Add an item" aria-label="Item" autocomplete="off" required>
      <select class="input" name="section" aria-label="Who it is for" style="max-width:40%">${personOptions(secs, trip.lastPackedFor, secLabel)}</select></div>
      <button class="btn block" style="margin-top:10px" type="submit">Add</button>
    </form>
    <div data-part="templates"><div class="h3-row"><h3>Templates</h3><a class="small" href="#/packing?at=templates">Edit templates</a></div>
    ${linked.length ? `<div class="card small">Using ${linked.map(t => `<b>${esc(t.name)}</b>`).join(', ')}.
      <div class="row-btns" style="margin-top:8px"><button class="btn secondary small" data-act="unlink-tpl">Stop using</button><button class="btn secondary small" data-act="sync-tpl">Get new items from ${linked.length === 1 ? 'this template' : 'these templates'}</button></div>
      <div class="muted small">Adds anything added to the template since, without duplicates. If you stop using ${linked.length === 1 ? 'it' : 'them'}, the items stay on this list.</div></div>` : ''}
    <div class="row-btns">${S.state.templates.filter(t => !linked.includes(t)).map(t => `<button class="btn secondary" data-act="apply-tpl" data-id="${t.id}">+ ${esc(t.name)}</button>`).join('')}</div>
    ${trip.packing.length ? `<div class="row-btns"><button class="btn ghost" data-act="save-tpl">Save this list as a template</button><button class="btn ghost" data-act="reset-pack">Untick all</button></div>` : ''}</div>` : ''}`;
}

function bindTripPacking(trip) {
  if (!S.canEdit()) return;
  const refresh = refreshScreen = () => (S.getTrip(trip.id) === trip && S.canEdit() ? refreshAroundForm(viewTripPacking(trip)) : render());
  $('#pack-add').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target, text = f.text.value.trim();
    f.text.value = ''; f.text.focus();
    if (text) { S.addPacking(trip, text, f.section.value); refresh(); }
  });
  view.addEventListener('click', e => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'toggle-pack') { const p = trip.packing.find(x => x.id === a.dataset.id); p.done = !p.done; S.save(); refresh(); }
    if (act === 'del-pack') { S.removePacking(trip, a.dataset.id); refresh(); }
    if (act === 'apply-tpl') { const t = S.state.templates.find(x => x.id === a.dataset.id); const n = S.applyTemplate(trip, t); refresh(); toast(templateNote(trip, t, n)); }
    if (act === 'sync-tpl') { const n = S.syncTemplates(trip); refresh(); toast(n ? `Added ${n} new item${n === 1 ? '' : 's'}` : 'Already up to date'); }
    if (act === 'unlink-tpl') {
      const was = trip.templateIds; trip.templateIds = []; S.save(); refresh();
      toast('Stopped using templates. The items are still here.', { label: 'Undo', run: () => { trip.templateIds = was; S.save(); redraw(); } });
    }
    if (act === 'reset-pack') { trip.packing.forEach(p => { p.done = false; }); S.save(); refresh(); }
    if (act === 'save-tpl') saveTemplateSheet(trip);
  });
}

// Save a trip's packing list as a new template, or add its new items to one the family already has.
function saveTemplateSheet(trip) {
  const root = $('#sheet-root');
  const items = S.listAsTemplateItems(trip);
  root.innerHTML = `<div class="overlay"><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>
    <p style="font-size:17px;font-weight:600;margin-top:0">Save as a template</p>
    <form id="tpl-new"><label class="field"><span>New template name</span><input class="input" name="name" value="${esc(trip.name)} list" required></label>
      <button class="btn block" type="submit">Save new template</button></form>
    ${S.state.templates.length ? `<p class="muted small" style="margin:14px 0 6px">Or add this list's new items to a template you already have:</p>
      <div class="list">${S.state.templates.map(t => `<button class="li" data-merge="${t.id}" style="width:100%;text-align:left"><div class="grow">${esc(t.name)}<div class="muted small">${t.items.length} items</div></div>${icon('plus')}</button>`).join('')}</div>` : ''}
    <p class="muted small">Items everyone on the trip has are saved as "Each person". Items for one person stay with that person.</p>
    <button class="btn ghost block" data-cancel>Cancel</button></div></div>`;
  hydrateIcons(root);
  const close = () => { root.innerHTML = ''; };
  root.querySelector('[data-cancel]').onclick = close;
  root.querySelector('.overlay').onclick = e => { if (e.target.classList.contains('overlay')) close(); };
  root.querySelector('#tpl-new').onsubmit = e => {
    e.preventDefault();
    const tpl = { id: uid(), name: e.target.name.value.trim() || `${trip.name} list`, items };
    S.state.templates.push(tpl);
    trip.templateIds ||= []; trip.templateIds.push(tpl.id);
    S.save(); close(); redraw(); toast('Template saved');
  };
  root.querySelectorAll('[data-merge]').forEach(b => b.onclick = () => {
    const tpl = S.state.templates.find(t => t.id === b.dataset.merge);
    const n = S.mergeIntoTemplate(tpl, items);
    trip.templateIds ||= []; if (!trip.templateIds.includes(tpl.id)) { trip.templateIds.push(tpl.id); S.save(); }
    close(); redraw(); toast(n ? `Added ${n} item${n === 1 ? '' : 's'} to ${tpl.name}` : `${tpl.name} already has everything`);
  });
}

function viewPackingHome() {
  const trips = S.state.trips.filter(t => tripStatus(t) !== 'past').sort((a, b) => tripSortKey(a).localeCompare(tripSortKey(b)));
  return `<h1>Packing</h1>
    <p class="sub">Each trip has its own list, with a section for each person and one for the whole family. Templates are the family's reusable starting lists.</p>
    ${trips.length ? `<h3>Trips</h3>${trips.map(t => `<a class="card trip-card c-${t.color}" href="#/trip/${t.id}/packing">
      <div class="name">${esc(t.name)}</div><div class="meta">${t.packing.length ? `${t.packing.filter(p => p.done).length} of ${t.packing.length} packed` : 'No list yet'}</div>
      ${t.packing.length ? `<div class="progress"><span style="width:${packPct(t)}%"></span></div>` : ''}</a>`).join('')}` : `<div class="empty"><div class="big">No upcoming trips</div></div>`}
    <h3 id="templates">Templates</h3>
    <div class="list">${S.state.templates.map(t => `<a class="li" href="#/template/${t.id}"><div class="grow">${esc(t.name)}<div class="muted small">${t.items.length} items</div></div><span class="chev">${icon('chev')}</span></a>`).join('')}</div>
    ${S.canEdit() ? `<div class="row-btns"><button class="btn secondary" data-act="new-tpl">${icon('plus')} New template</button></div>` : ''}`;
}

const tplLabel = s => (s === 'Each person' || s === 'Shared' ? secLabel(s) : `Only ${s}`);
const lastTplPick = new Map(); // template id -> who the last item was for

const templateSections = t => [...new Set(['Each person', ...S.allTravelers(), ...t.items.map(i => i.section).filter(s => s !== 'Shared'), 'Shared'])];

function viewTemplate(t) {
  const ed = S.canEdit();
  const secs = templateSections(t);
  const trips = S.state.trips.filter(x => tripStatus(x) !== 'past').sort((a, b) => tripSortKey(a).localeCompare(tripSortKey(b)));
  return `<div class="topbar">${backLink('#/packing', 'Packing')}</div>
    ${ed ? `<label class="field"><span>Template name</span><input class="input" id="tpl-name" value="${esc(t.name)}"></label>` : `<h1>${esc(t.name)}</h1>`}
    <div data-part="list">${secs.map(s => { const list = t.items.filter(i => i.section === s); return list.length ? `<h3>${esc(tplLabel(s))}</h3><div class="list">${list.map(i => ed ? `<div class="li tpl-item" data-text="${esc(i.text)}"><button class="grip" data-section="${esc(s)}" aria-label="Move ${esc(i.text)}">${icon('grip')}</button>
      <button class="grow item-text" data-act="edit-ti" data-i="${t.items.indexOf(i)}">${esc(i.text)}</button><button class="x-btn" data-act="del-ti" data-i="${t.items.indexOf(i)}" aria-label="Remove">${icon('x')}</button></div>` : `<div class="li"><div class="grow">${esc(i.text)}</div></div>`).join('')}</div>` : ''; }).join('')}
    ${ed && t.items.length ? `<p class="muted small">Tap an item to change it. Drag the handle on its left to move it.</p>` : ''}</div>
    ${ed ? `<form class="card" id="tpl-add"><div class="add-row"><input class="input" name="text" placeholder="Add an item" aria-label="Item" autocomplete="off" required>
      <select class="input" name="section" aria-label="Who it is for" style="max-width:42%">${personOptions(secs, lastTplPick.get(t.id), tplLabel)}</select></div>
      <p class="muted small">"Each person" items are copied to every traveler's list. "${SHARED_LABEL}" items go on one list for everyone. Pick one person for things only they pack; trips without them skip those.</p>
      <button class="btn block" type="submit">Add</button></form>
    <div data-part="trips">${trips.length ? `<h3>Use on a trip</h3><div class="list">${trips.map(x => {
      const using = S.usedTemplates(x).includes(t);
      return `<div class="li"><div class="grow">${esc(x.name)}<div class="muted small">${using ? 'Using this template' : esc(fmtTripDates(x))}</div></div>
        <button class="btn secondary small" data-act="tpl-to-trip" data-id="${x.id}">${using ? 'Update' : 'Add'}</button></div>`;
    }).join('')}</div><p class="muted small">Adds anything missing from the trip's list. Nothing already there is removed or unticked.</p>` : ''}</div>
    <div class="row-btns" style="justify-content:center"><button class="btn danger" data-act="del-tpl">Delete template</button></div>` : ''}
    ${byline(t) && S.session.user ? `<p class="muted small byline">${esc(byline(t))}</p>` : ''}`;
}

function editTemplateItemSheet(t, item, done) {
  const root = $('#sheet-root'), { text, section } = item;
  root.innerHTML = `<div class="overlay"><form class="sheet" id="ti-edit" role="dialog" aria-modal="true" aria-label="Edit item"><div class="grab"></div>
    <label class="field"><span>Item</span><input class="input" name="text" value="${esc(text)}" autocomplete="off" required></label>
    <label class="field"><span>Who it is for</span><select class="input" name="section">${personOptions(templateSections(t), section, tplLabel)}</select></label>
    <button class="btn block" type="submit">Save</button>
    <button class="btn ghost block" type="button" data-cancel>Cancel</button></form></div>`;
  const close = () => { root.innerHTML = ''; };
  const form = $('#ti-edit');
  form.text.focus();
  root.querySelector('[data-cancel]').onclick = close;
  root.querySelector('.overlay').onclick = e => { if (e.target.classList.contains('overlay')) close(); };
  form.onsubmit = e => {
    e.preventDefault();
    const next = form.text.value.trim(); if (!next) return;
    // the family may have changed the template meanwhile, so look the item up again
    const now = S.state.templates.includes(t) && t.items.find(i => i.text === text && i.section === section);
    const to = form.section.value;
    close();
    if (!now) { redraw(); toast('Someone else just changed or removed this item'); return; }
    now.text = next; now.section = to;
    S.save(); done();
  };
}

// Drag a row by its handle, with a finger or the mouse. drop() gets the section and its texts in the new order.
function startDrag(e, drop, cancel) {
  const grip = e.target.closest('.grip'); if (!grip || e.button) return;
  const row = grip.closest('.li'), list = row.parentNode;
  let y = e.clientY, from = y + window.scrollY, going = true, moved = false;
  grip.setPointerCapture(e.pointerId);
  row.classList.add('dragging');
  const place = () => {
    const by = () => y + window.scrollY - from;
    // step past a neighbor once the row is halfway over it; the neighbor moves, so the finger keeps its grip
    for (let n; (n = row.nextElementSibling) && by() > n.offsetHeight / 2;) { from += n.offsetHeight; row.before(n); }
    for (let n; (n = row.previousElementSibling) && -by() > n.offsetHeight / 2;) { from -= n.offsetHeight; row.after(n); }
    row.style.transform = `translateY(${by()}px)`;
  };
  const frame = () => {
    if (!going || !row.isConnected) return;
    const edge = 90; // near the top or bottom of the screen, scroll along
    if (y < edge) window.scrollBy(0, -8); else if (y > window.innerHeight - edge) window.scrollBy(0, 8);
    place(); requestAnimationFrame(frame);
  };
  grip.onpointermove = ev => { if (y !== ev.clientY) { y = ev.clientY; if (!moved) { moved = true; requestAnimationFrame(frame); } } };
  const end = ok => ev => {
    if (!going) return;
    going = false; grip.onpointermove = grip.onpointerup = grip.onpointercancel = null;
    if (!row.isConnected) return;
    if (ok && moved) { y = ev.clientY; place(); drop(grip.dataset.section, $$('.li', list).map(r => r.dataset.text)); } else cancel();
  };
  grip.onpointerup = end(true); grip.onpointercancel = end(false);
}

function bindTemplate(t) {
  if (!S.canEdit()) return;
  const refresh = refreshScreen = () => {
    if (!S.state.templates.includes(t) || !S.canEdit()) { render(); return; }
    refreshAroundForm(viewTemplate(t));
    const name = $('#tpl-name'); if (name !== document.activeElement) name.value = t.name;
  };
  $('#tpl-name').addEventListener('change', e => { t.name = e.target.value.trim() || t.name; S.save(); });
  $('#tpl-add').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target, text = f.text.value.trim();
    f.text.value = ''; f.text.focus();
    if (text) { t.items.push({ text, section: f.section.value }); lastTplPick.set(t.id, f.section.value); S.save(); refresh(); }
  });
  const reorder = (section, texts) => { S.reorderTemplate(t, section, texts); refresh(); };
  view.addEventListener('pointerdown', e => startDrag(e, reorder, refresh));
  view.addEventListener('keydown', e => { // the handle also works with the arrow keys
    const grip = e.target.closest('.grip'), step = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!grip || !step) return;
    e.preventDefault();
    const row = grip.closest('.li'), rows = $$('.li', row.parentNode), i = rows.indexOf(row), texts = rows.map(r => r.dataset.text);
    if (!rows[i + step]) return;
    [texts[i], texts[i + step]] = [texts[i + step], texts[i]];
    const { section } = grip.dataset;
    reorder(section, texts);
    $$('.grip', view).filter(g => g.dataset.section === section)[i + step]?.focus();
  });
  view.addEventListener('click', e => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'edit-ti') editTemplateItemSheet(t, t.items[+a.dataset.i], refresh);
    if (a.dataset.act === 'del-ti') { t.items.splice(+a.dataset.i, 1); S.save(); refresh(); }
    if (a.dataset.act === 'tpl-to-trip') {
      const trip = S.getTrip(a.dataset.id);
      const n = S.applyTemplate(trip, t); refresh();
      toast(templateNote(trip, t, n));
    }
    if (a.dataset.act === 'del-tpl') confirmSheet(`Delete the "${t.name}" template? Trips keep their lists.`, 'Delete', () => { S.state.templates = S.state.templates.filter(x => x !== t); S.save(); location.hash = '#/packing'; });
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
    <h3>Family</h3>
    ${familySettings()}
    ${S.canEdit() ? `<div class="card">
      <p style="margin-top:0" class="small muted">${S.session.user ? 'Got a trip file or backup from before? Add it to the family here.' : 'Open a trip file someone sent you, or a backup.'}</p>
      <label class="btn secondary block" style="cursor:pointer">${icon('import')} Import a trip or backup file<input type="file" id="file-in" accept=".json,application/json" hidden></label>
    </div>` : ''}
    <h3>Backup</h3>
    <div class="card">
      <p style="margin-top:0" class="small muted">${S.session.user ? 'Your family\'s trips are saved online and on this phone, so they work offline too. A backup file is an extra copy.' : 'Everything is saved on this phone and works offline. Download a backup now and then, especially before a big trip.'}</p>
      <button class="btn secondary block" data-act="backup">Download a backup</button>
    </div>
    <h3>About</h3>
    <div class="card small muted">Little Legs Travel ${APP_VERSION} · ${S.state.trips.length} trips${S.session.user ? ' in your family' : ' on this device'}${navigator.onLine ? '' : ' · offline'}</div>`;
}

function familySettings() {
  const st = S.session.status;
  if (st === 'off') return `<div class="card"><p style="margin-top:0">Family sharing is not turned on for this copy of the app yet. Once it is, everyone signs in with Google and sees the same trips.</p>
    <p class="small muted" style="margin-bottom:0">Until then, open a trip and tap <b>Send this trip to family</b>. They save the file and import it below.</p></div>`;
  if (st === 'connecting' && !S.session.family) return `<div class="card muted">Connecting to your family…</div>`;
  if ((st === 'error' || st === 'offline') && !S.session.family) return `<div class="card"><p style="margin-top:0">${st === 'offline' ? 'You are offline. Your family will sync when you are back online.' : 'Could not reach family sharing right now.'}</p><button class="btn secondary block" data-act="retry-cloud">Try again</button></div>`;
  const f = S.session.family, me = S.session.user, owner = S.isOwner();
  if (!f || !me) return '';
  const members = Object.entries(f.members || {}).map(([uid, m]) => ({ uid, ...m, role: f.roles?.[uid] })).filter(m => m.role)
    .sort((a, b) => ['owner', 'editor', 'viewer'].indexOf(a.role) - ['owner', 'editor', 'viewer'].indexOf(b.role) || (a.name || '').localeCompare(b.name || ''));
  const invites = Object.entries(f.invites || {});
  const roleSelect = (name, value, attrs = '') => `<select class="input role-select" name="${name}" ${attrs}>${['owner', 'editor', 'viewer'].map(r => `<option value="${r}" ${r === value ? 'selected' : ''}>${Cloud.ROLE_LABEL[r]}</option>`).join('')}</select>`;
  return `<div class="card family">
    ${owner ? `<label class="field"><span>Family name</span><input class="input" id="fam-name" value="${esc(f.name)}"></label>` : `<div style="font-weight:600;font-size:17px">${esc(f.name)}</div>`}
    <div class="muted small" style="margin-bottom:10px">Signed in as ${esc(me.email)} · ${esc(Cloud.ROLE_LABEL[S.session.role] || '')}</div>
    ${members.length === 1 && !invites.length ? `<div class="banner small">Joining someone else's family? Ask them to invite <b>${esc(me.email)}</b> exactly, then reopen the app. You'll move into their family automatically.</div>` : ''}
    <div class="list">${members.map(m => `<div class="li member">
      <div class="avatar">${m.photo ? `<img src="${esc(m.photo)}" alt="" referrerpolicy="no-referrer">` : esc((m.name || m.email || '?')[0].toUpperCase())}</div>
      <div class="grow">${esc(m.name || m.email)}${m.uid === me.uid ? ' <span class="muted small">(you)</span>' : ''}<div class="muted small">${esc(m.email || '')}</div></div>
      ${owner && m.uid !== me.uid ? `${roleSelect('role', m.role, `data-uid="${m.uid}" aria-label="Role for ${esc(m.name || m.email)}"`)}<button class="x-btn" data-act="remove-member" data-uid="${m.uid}" aria-label="Remove ${esc(m.name || m.email)}">${icon('x')}</button>` : `<span class="pill">${esc(Cloud.ROLE_LABEL[m.role])}</span>`}
    </div>`).join('')}
    ${invites.map(([email, role]) => `<div class="li member invited">
      <div class="avatar">${esc(email[0].toUpperCase())}</div>
      <div class="grow">${esc(email)}<div class="muted small">Invited · ${esc(Cloud.ROLE_LABEL[role])} · joins when they sign in</div></div>
      ${owner ? `<button class="x-btn" data-act="cancel-invite" data-email="${esc(email)}" aria-label="Cancel invite">${icon('x')}</button>` : ''}
    </div>`).join('')}</div>
    ${owner ? `<form id="invite-form" style="margin-top:14px">
      <label class="field"><span>Invite someone by their Google email</span><input class="input" type="email" name="email" required placeholder="name@gmail.com" autocapitalize="off" autocomplete="off"></label>
      <div class="add-row">${roleSelect('role', 'editor')}<button class="btn" type="submit">Invite</button></div>
      <p class="muted small" style="margin-bottom:0">Send them this app's link. When they sign in with that Google account, they join right away. ${Object.entries(Cloud.ROLE_HELP).map(([r, h]) => `<b>${Cloud.ROLE_LABEL[r]}:</b> ${esc(h)}.`).join(' ')}</p>
    </form>` : ''}
    <div class="row-btns" style="margin-top:14px">${owner ? `<button class="btn secondary small" data-act="copy-link">${icon('copy')} Copy app link</button>` : ''}<button class="btn ghost small" data-act="sign-out">Sign out</button></div>
  </div>`;
}
const googleMark = () => `<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.8 6C12.3 13.6 17.6 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z"/><path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.8-6z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.4 0-11.7-4.1-13.6-9.8l-7.8 6C6.6 42.6 14.6 48 24 48z"/></svg>`;

async function cloudAction(fn, ok) {
  try { await fn(); if (ok) toast(ok); } catch (e) { toast(e.code === 'permission-denied' ? 'Only the family owner can do that' : e.message || 'Something went wrong'); }
}

function bindSettings() {
  $$('input[name="theme"]').forEach(r => r.addEventListener('change', () => { S.state.settings.theme = r.value; S.save(); applyTheme(); }));
  view.addEventListener('click', e => {
    const m = e.target.closest('a[data-mode]');
    if (m) { e.preventDefault(); S.state.settings.mode = m.dataset.mode; S.save(); applyTheme(); render(); }
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'backup') downloadBackup();
    if (act === 'retry-cloud') location.reload();
    if (act === 'sign-out') confirmSheet('Sign out? Your family\'s trips stay saved online. This phone forgets them until you sign in again.', 'Sign out', () => Cloud.signOut());
    if (act === 'remove-member') {
      const m = S.session.family.members[a.dataset.uid];
      confirmSheet(`Remove ${m?.name || 'this person'} from the family? They will no longer see your trips.`, 'Remove', () => cloudAction(() => Cloud.removeMember(a.dataset.uid), 'Removed'));
    }
    if (act === 'cancel-invite') cloudAction(() => Cloud.cancelInvite(a.dataset.email), 'Invite canceled');
    if (act === 'copy-link') copyText(location.href.split('#')[0], 'Link copied. Send it to them.');
  });
  view.addEventListener('change', e => {
    const sel = e.target.closest('select[data-uid]');
    if (sel) cloudAction(() => Cloud.setRole(sel.dataset.uid, sel.value), 'Role updated');
    if (e.target.id === 'fam-name') cloudAction(() => Cloud.renameFamily(e.target.value), 'Family name saved');
  });
  $('#invite-form')?.addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target;
    cloudAction(async () => { await Cloud.invite(f.email.value, f.role.value); }, `Invited ${f.email.value.trim()}`);
  });
  $('#file-in')?.addEventListener('change', async e => {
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

const downloadBackup = () => downloadFile(`wayfarer-backup-${new Date().toISOString().slice(0, 10)}.json`, S.exportAll());

async function shareTrip(trip) {
  const name = `${trip.name.replace(/[^\w\- ]+/g, '').trim() || 'trip'}.json`;
  const text = S.exportTrip(trip);
  const file = new File([text], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: trip.name, text: `Our trip: ${trip.name}. Open Little Legs Travel > Settings > Import to add it.` }); return; }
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

/* ================= Login screen ================= */
// All anyone sees until they are signed in and in the family (see isLocked in sync.js).
function viewLogin() {
  const st = S.session.status, me = S.session.user;
  const signIn = `<button class="btn block google-btn" data-act="sign-in">${googleMark()} Sign in with Google</button>`;
  const again = '<button class="btn block" data-act="check-again">Try again</button>';
  const signOut = '<button class="btn ghost block" data-act="sign-out">Sign out</button>';
  let body;
  if (st === 'signed-out') body = signIn;
  else if (st === 'denied' || st === 'removed') body = `<h2>${st === 'removed' ? 'You no longer have access' : 'Access denied'}</h2>
    <p>This app is private. ${me ? `<b>${esc(me.email)}</b> is not on the family's list.` : ''} If you should have access, ask the owner to invite that exact email.</p>
    ${again}${signOut}`;
  else if (st === 'offline') body = `<p>You're offline. Connect to the internet to sign in.</p>${again}`;
  else if (st === 'error') body = `<p>Something went wrong while signing you in.</p>${again}${me ? signOut : ''}`;
  else return '<div class="login" role="status"><p class="muted">Loading…</p></div>';
  const n = S.state.trips.length; // only trips that never joined a family are still here
  return `<div class="login">
    <img src="icons/icon-192.png" width="88" height="88" alt="">
    <h1>Little Legs Travel</h1>
    ${body}
    ${n ? `<p class="small muted">${n} trip${n === 1 ? ' is' : 's are'} saved only on this phone. ${n === 1 ? 'It moves' : 'They move'} into your family's trips when you sign in with an invited account.</p>
    <button class="btn ghost small" data-act="backup">Download a copy</button>` : ''}
  </div>`;
}

function bindLogin() {
  view.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'sign-in') Cloud.signIn();
    if (act === 'check-again') Cloud.checkAgain();
    if (act === 'sign-out') Cloud.signOut();
    if (act === 'backup') downloadBackup();
  });
}

/* ================= Router ================= */
let nowTimer;
let redrawLater = false; // a change from the family is waiting to be shown
let touched = false;     // someone has filled in part of a form on this screen
function setTab(name) { $$('.tabbar a').forEach(a => a.classList.toggle('active', a.dataset.tab === name)); }

// Set by screens that can redraw themselves around a form in use (the packing screens).
let refreshScreen = null;

function render() {
  clearInterval(nowTimer);
  refreshScreen = null; redrawLater = false; touched = false;
  // replace the view element so old listeners are dropped
  const fresh = view.cloneNode(false); view.replaceWith(fresh); view = fresh;
  const locked = Cloud.isLocked();
  document.body.classList.toggle('locked', locked);
  if (locked) {
    importDraft = null; $('#sheet-root').innerHTML = ''; // nothing from the family stays behind the login screen
    view.innerHTML = viewLogin(); bindLogin();
    return;
  }
  const [path, qs] = location.hash.replace(/^#/, '').split('?');
  const q = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean);
  let html = '', bind = null, tab = 'trips';
  const notFound = () => `<div class="empty"><div class="big">Not found</div><p>This trip may have been deleted.</p><a class="btn" href="#/">All trips</a></div>`;
  // People who can only view are sent from edit screens back to what they can see.
  const editRoute = parts[0] === 'new' || (parts[0] === 'trip' && (parts[2] === 'edit' || parts[2] === 'import' || (parts[2] === 'item' && (parts[3] === 'new' || parts[4] === 'edit'))));
  if (editRoute && !S.canEdit()) { location.replace(parts[0] === 'trip' ? `#/trip/${parts[1]}${parts[2] === 'item' && parts[3] !== 'new' ? `/item/${parts[3]}` : ''}` : '#/'); return; }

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
      if (parts[3] === 'new') { html = itemForm(trip, null, q.get('date'), q.get('day')); bind = () => bindItemForm(trip, null); }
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
  if (location.hash.endsWith('?at=templates')) { $('#templates')?.scrollIntoView({ block: 'start' }); return; }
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

// When the family changes something on another phone, redraw, but never under someone's fingers:
// not in the middle of a click or tap, and not while a form is being filled in.
function redraw() {
  redrawLater = false;
  if (refreshScreen) { refreshScreen(); return; }
  const y = window.scrollY; render(); window.scrollTo(0, y);
}
let pressing = false; // redrawing between press and release would swallow the click
const typing = () => { const a = document.activeElement; return a && view.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); };
const busy = () => pressing || (!refreshScreen && (touched || typing() || $('#sheet-root').children.length > 0));
const redrawWhenFree = () => { if (redrawLater && !busy()) redraw(); };
S.onChange(kind => {
  if (kind === 'local') return; // the screen that made the change redraws itself
  if (kind === 'session') applyTheme();
  if (Cloud.isLocked() !== document.body.classList.contains('locked')) { render(); window.scrollTo(0, 0); return; }
  redrawLater = true; redrawWhenFree();
});
document.addEventListener('input', e => {
  if (view.contains(e.target) && (e.target.closest('form') || e.target.matches('textarea, input:not([type])'))) touched = true;
});
document.addEventListener('submit', () => { touched = false; }, true);
document.addEventListener('focusout', () => setTimeout(redrawWhenFree, 50));
document.addEventListener('pointerdown', () => { pressing = true; }, true);
// the click itself comes just after the release
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => setTimeout(() => { pressing = false; redrawWhenFree(); }, 100), true);
Cloud.setErrorHandler(msg => msg && toast(msg));
Cloud.initCloud();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(err => console.warn('Offline mode unavailable', err));
}

// Exposed for quick checks in the browser console
window.wayfarer = { get state() { return S.state; }, session: S.session, render, cloud: Cloud };
