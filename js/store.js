import { uid, isDate, isTime, toMin, deviceTz, addDays } from './util.js';
import { DEFAULT_TEMPLATES } from './packing.js';

const KEY = 'wayfarer.v1';
const listeners = new Set();

function blank() {
  return {
    version: 1,
    settings: { theme: 'sage', mode: 'auto', me: '' },
    trips: [],
    templates: DEFAULT_TEMPLATES.map(t => ({ ...t, id: uid(), items: t.items.map(i => ({ ...i })) })),
    // Set once this phone's trips live in a shared family space (see sync.js).
    cloudFamilyId: '',
    // Changes made while the cloud was not reachable yet: keys from flatten().
    pending: { upserts: [], deletes: [] },
    updatedAt: Date.now(),
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return blank();
    const s = JSON.parse(raw);
    return { ...blank(), ...s, settings: { ...blank().settings, ...(s.settings || {}) } };
  } catch (e) {
    console.warn('Could not read saved data', e);
    return blank();
  }
}

export const state = load();

/* ---------- Who is using the app, and what they may do ---------- */
// Filled in by sync.js when someone signs in with Google.
export const session = { user: null, role: '', family: null, status: 'local' };
export function me() {
  if (session.user) return { uid: session.user.uid, name: session.user.name };
  return { uid: 'local', name: state.settings.me || 'Me' };
}
export const canEdit = () => !session.user || session.role === 'owner' || session.role === 'editor';
export const isOwner = () => !session.user || session.role === 'owner';

/* ---------- Change tracking ----------
   Every trip, itinerary item, note, packing item and template is an "entity".
   On each save we compare entities with how they looked at the last save. Anything new or
   changed is stamped with who changed it and when, and handed to the cloud sync. */
const META = ['createdBy', 'createdAt', 'updatedBy', 'updatedAt'];
const LOCAL_ONLY = ['items', 'notes', 'packing', 'imports', 'lastPackedFor'];
const strip = (o, drop) => { const c = {}; for (const k in o) if (!drop.includes(k)) c[k] = o[k]; return c; };

// Map of key -> {col, id, obj, data}. Keys look like "trips/<id>", "entries/<id>", "templates/<id>".
export function flatten() {
  const out = new Map();
  for (const t of state.trips) {
    out.set(`trips/${t.id}`, { col: 'trips', id: t.id, obj: t, data: strip(t, LOCAL_ONLY) });
    for (const [kind, list] of [['item', t.items], ['note', t.notes || []], ['pack', t.packing]]) {
      for (const x of list) out.set(`entries/${x.id}`, { col: 'entries', id: x.id, obj: x, data: { ...x, kind, tripId: t.id } });
    }
  }
  for (const t of state.templates) out.set(`templates/${t.id}`, { col: 'templates', id: t.id, obj: t, data: { ...t } });
  return out;
}
const fingerprint = data => JSON.stringify(strip(data, META));
let last = new Map(); // key -> fingerprint at the last save or cloud update
export function rememberAll() { last = new Map([...flatten()].map(([k, e]) => [k, fingerprint(e.data)])); }

let onLocalChange = null; // set by sync.js: ({upserts, deletes}) => void
export const setLocalChangeHandler = fn => { onLocalChange = fn; };

function trackChanges() {
  const now = flatten();
  const who = me(), at = Date.now();
  const upserts = [], deletes = [];
  let added = 0; // things added together get slightly different times, so they keep their order when synced
  for (const [k, e] of now) {
    const fp = fingerprint(e.data);
    if (last.get(k) === fp) continue;
    if (!e.obj.createdBy) { e.obj.createdBy = who; e.obj.createdAt = at + added++; }
    e.obj.updatedBy = who; e.obj.updatedAt = at;
    upserts.push(k);
  }
  for (const k of last.keys()) if (!now.has(k)) deletes.push(k);
  last = new Map([...now].map(([k, e]) => [k, fingerprint(e.data)]));
  return { upserts, deletes };
}

export function persist() {
  state.updatedAt = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.warn('Could not save', e); }
}

export function save() {
  const changes = trackChanges();
  if (state.cloudFamilyId && (changes.upserts.length || changes.deletes.length)) {
    const p = state.pending;
    p.upserts = [...new Set([...p.upserts, ...changes.upserts])];
    p.deletes = [...new Set([...p.deletes.filter(k => !changes.upserts.includes(k)), ...changes.deletes])];
    p.upserts = p.upserts.filter(k => !changes.deletes.includes(k));
  }
  persist();
  if (onLocalChange) onLocalChange();
  listeners.forEach(fn => fn('local'));
}
// Used by sync.js after the family's data changed on another phone.
export function saveFromCloud() {
  rememberAll();
  persist();
  listeners.forEach(fn => fn('cloud'));
}
export const onChange = fn => listeners.add(fn);
// Tell the screens something changed that is not trip data (sign-in, family members, roles).
export const notify = (kind = 'session') => listeners.forEach(fn => fn(kind));
rememberAll();

// Ask the browser to keep our data even when storage is low.
export function requestPersistence() {
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
}

/* ---------- Trips ---------- */
export const getTrip = id => state.trips.find(t => t.id === id);

export function createTrip(data) {
  const trip = {
    id: uid(),
    name: data.name || 'New trip',
    destination: data.destination || '',
    country: data.country || 'US',
    mapApp: data.mapApp || 'auto',
    timezone: data.timezone || deviceTz(),
    startDate: data.startDate || '',
    endDate: data.endDate || data.startDate || '',
    // While planning: 'YYYY-MM' or 'YYYY' instead of exact dates, and roughly how many days.
    roughDate: data.startDate ? '' : (data.roughDate || ''),
    roughDays: data.startDate ? '' : (data.roughDays || ''),
    color: data.color || 'sage',
    travelers: data.travelers || [],
    items: [],
    packing: [],
    notes: [],
    imports: [],
    templateIds: [],
    createdAt: Date.now(),
  };
  if (isDate(trip.startDate)) {
    trip.items.push({ id: uid(), type: 'home', title: 'Leave home', date: trip.startDate, time: '' });
    trip.items.push({ id: uid(), type: 'home', title: 'Arrive home', date: trip.endDate || trip.startDate, time: '' });
  }
  state.trips.push(trip);
  save();
  return trip;
}

// When a trip gets exact dates, items planned as "Day 3" get a real date,
// and the trip gets its "Leave home" and "Arrive home" bookends.
export function settleDays(trip) {
  if (!isDate(trip.startDate)) return;
  for (const it of trip.items) {
    if (!isDate(it.date) && +it.day >= 1) it.date = addDays(trip.startDate, +it.day - 1);
    if (isDate(it.date)) delete it.day;
  }
  if (!trip.items.some(i => i.type === 'home')) {
    trip.items.push({ id: uid(), type: 'home', title: 'Leave home', date: trip.startDate, time: '' });
    trip.items.push({ id: uid(), type: 'home', title: 'Arrive home', date: trip.endDate || trip.startDate, time: '' });
  }
  trip.roughDate = ''; trip.roughDays = '';
}

export function updateTrip(trip, data) { Object.assign(trip, data); save(); }
export function deleteTrip(id) { state.trips = state.trips.filter(t => t.id !== id); save(); }

/* ---------- Items ---------- */
export function upsertItem(trip, item) {
  const i = trip.items.findIndex(x => x.id === item.id);
  if (i >= 0) trip.items[i] = item; else trip.items.push({ ...item, id: item.id || uid() });
  save();
}
export function deleteItem(trip, id) { trip.items = trip.items.filter(x => x.id !== id); save(); }

// Order within a day: "Leave home" first, untimed next, then by time, "Arrive home" last.
function rank(it) {
  if (it.type === 'home') return /arrive/i.test(it.title) ? 99999 : -2;
  return isTime(it.time) ? toMin(it.time) : -1;
}
export const sortItems = items => [...items].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || rank(a) - rank(b));

// Items whose times overlap on the same day. Items without an end time count as 60 minutes.
export function findClashes(items) {
  const out = new Set();
  const timed = items.filter(i => i.type !== 'home' && isDate(i.date) && isTime(i.time));
  const span = i => {
    const s = toMin(i.time);
    let e = isTime(i.endTime) && (!i.endDate || i.endDate === i.date) ? toMin(i.endTime) : s + 60;
    if (i.type === 'hotel') e = s + 30; // check-in is a moment, not a block
    if (i.type === 'flight' && !isTime(i.endTime)) e = s; // a departure or landing is a moment
    return [s, e];
  };
  for (let a = 0; a < timed.length; a++) for (let b = a + 1; b < timed.length; b++) {
    const A = timed[a], B = timed[b];
    if (A.date !== B.date) continue;
    const [as, ae] = span(A), [bs, be] = span(B);
    const overlap = (as === ae || bs === be) ? (as === ae ? as > bs && as < be : bs > as && bs < ae) : (as < be && bs < ae);
    if (overlap) { out.add(A.id); out.add(B.id); }
  }
  return out;
}

/* ---------- Packing ---------- */
export function addPacking(trip, text, section = 'Shared') {
  trip.packing.push({ id: uid(), text, section, done: false });
  trip.lastPackedFor = section; // the next item starts with the same person, on this phone only
  save();
}
const sameText = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
// Which of the trip's lists a template item goes on. An item for one person is left out when they are not on the trip.
function listsFor(trip, it) {
  const sec = it.section || 'Shared';
  if (sec === 'Each person') return trip.travelers.length ? trip.travelers : ['Me'];
  if (sec === 'Shared' || sec === 'Me' || !trip.travelers.length) return [sec];
  return trip.travelers.filter(n => sameText(n, sec)).slice(0, 1);
}
// People a template has items for who are not on this trip.
export const leftOut = (trip, tpl) => [...new Set(tpl.items.filter(it => !listsFor(trip, it).length).map(it => it.section))];
// Everyone who can be picked for a template item: the travelers on the family's trips.
export function allTravelers() {
  const names = [];
  for (const n of state.trips.flatMap(t => t.travelers)) if (!names.some(x => sameText(x, n))) names.push(n);
  return names;
}
// The templates a trip still uses: ones it was started from that still have an item on its list.
export function usedTemplates(trip) {
  const texts = new Set(trip.packing.map(p => p.text.trim().toLowerCase()));
  return (trip.templateIds || []).map(id => state.templates.find(t => t.id === id))
    .filter(t => t && t.items.some(i => texts.has(i.text.trim().toLowerCase())));
}
export function removePacking(trip, id) {
  trip.packing = trip.packing.filter(x => x.id !== id);
  trip.templateIds = usedTemplates(trip).map(t => t.id);
  save();
}
// Adds a template's items to a trip, skipping anything already on the list. Returns how many were added.
// The trip remembers the template, so later changes to the template can be pulled in with syncTemplates.
export function applyTemplate(trip, tpl, { remember = true, quiet = false } = {}) {
  const have = new Set(trip.packing.map(p => p.text.trim().toLowerCase() + '|' + p.section));
  let added = 0;
  for (const it of tpl.items) {
    for (const section of listsFor(trip, it)) {
      const k = it.text.trim().toLowerCase() + '|' + section;
      if (!have.has(k)) { trip.packing.push({ id: uid(), text: it.text, section, done: false }); have.add(k); added++; }
    }
  }
  if (remember) { trip.templateIds ||= []; if (!trip.templateIds.includes(tpl.id)) trip.templateIds.push(tpl.id); }
  if (!quiet) save();
  return added;
}
export function syncTemplates(trip) {
  let added = 0;
  const used = usedTemplates(trip);
  for (const tpl of used) added += applyTemplate(trip, tpl, { quiet: true });
  trip.templateIds = used.map(t => t.id);
  save();
  return added;
}

// A trip's list as template items. An item every traveler has becomes "Each person";
// an item only some travelers have stays with those people.
export function listAsTemplateItems(trip) {
  const people = trip.travelers;
  const byText = new Map();
  for (const p of trip.packing) {
    const k = p.text.trim().toLowerCase();
    if (!byText.has(k)) byText.set(k, { text: p.text.trim(), sections: new Set() });
    byText.get(k).sections.add(p.section);
  }
  const out = [];
  for (const { text, sections } of byText.values()) {
    const everyone = people.length > 0 && people.every(n => sections.has(n));
    if (everyone) out.push({ text, section: 'Each person' });
    for (const sec of sections) if (!(everyone && people.includes(sec))) out.push({ text, section: sec });
  }
  return out;
}
// Puts one section of a template in the order of the given texts. Items not named (someone just added them) go last.
export function reorderTemplate(tpl, section, texts) {
  const rest = tpl.items.filter(i => i.section === section), sorted = [];
  for (const text of texts) { const i = rest.findIndex(x => x.text === text); if (i >= 0) sorted.push(...rest.splice(i, 1)); }
  sorted.push(...rest);
  tpl.items = tpl.items.map(i => (i.section === section ? sorted.shift() : i));
  save();
}
// Adds items to a template, skipping ones it already has. Returns how many were added.
export function mergeIntoTemplate(tpl, items) {
  const have = new Set(tpl.items.map(i => i.text.trim().toLowerCase() + '|' + i.section));
  let added = 0;
  for (const i of items) {
    const k = i.text.trim().toLowerCase() + '|' + i.section;
    if (!have.has(k)) { tpl.items.push({ text: i.text, section: i.section }); have.add(k); added++; }
  }
  save();
  return added;
}

/* ---------- Backup ---------- */
export function exportAll() { return JSON.stringify({ ...state, cloudFamilyId: '', pending: { upserts: [], deletes: [] } }, null, 2); }
export function exportTrip(trip) { return JSON.stringify({ kind: 'wayfarer-trip', version: 1, trip }, null, 2); }

export function importFile(text) {
  const data = JSON.parse(text);
  if (data.kind === 'wayfarer-trip' && data.trip) {
    const incoming = data.trip;
    const i = state.trips.findIndex(t => t.id === incoming.id);
    if (i >= 0) state.trips[i] = incoming; else state.trips.push(incoming);
    save();
    return { type: 'trip', trip: incoming, replaced: i >= 0 };
  }
  if (Array.isArray(data.trips)) {
    if (session.user) { // signed in: add the backup's trips to the family instead of replacing everything
      for (const t of data.trips) { const i = state.trips.findIndex(x => x.id === t.id); if (i >= 0) state.trips[i] = t; else state.trips.push(t); }
      save();
      return { type: 'all', count: data.trips.length };
    }
    Object.assign(state, { ...blank(), ...data, cloudFamilyId: '', pending: { upserts: [], deletes: [] } });
    save();
    return { type: 'all', count: data.trips.length };
  }
  throw new Error('This file is not a Little Legs Travel backup or trip.');
}
