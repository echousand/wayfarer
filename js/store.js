import { uid, isDate, isTime, toMin, deviceTz } from './util.js';
import { DEFAULT_TEMPLATES } from './packing.js';

const KEY = 'wayfarer.v1';
const listeners = new Set();

function blank() {
  return {
    version: 1,
    settings: { theme: 'sage', mode: 'auto', me: '' },
    trips: [],
    templates: DEFAULT_TEMPLATES.map(t => ({ ...t, id: uid(), items: t.items.map(i => ({ ...i })) })),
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

export function save() {
  state.updatedAt = Date.now();
  localStorage.setItem(KEY, JSON.stringify(state));
  listeners.forEach(fn => fn());
}
export const onChange = fn => listeners.add(fn);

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
    color: data.color || 'sage',
    travelers: data.travelers || [],
    items: [],
    packing: [],
    notes: [],
    imports: [],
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
  trip.packing.push({ id: uid(), text, section, done: false }); save();
}
export function applyTemplate(trip, tpl) {
  const have = new Set(trip.packing.map(p => p.text.toLowerCase() + '|' + p.section));
  for (const it of tpl.items) {
    const sections = it.section === 'Each person' ? (trip.travelers.length ? trip.travelers : ['Me']) : [it.section || 'Shared'];
    for (const section of sections) {
      const k = it.text.toLowerCase() + '|' + section;
      if (!have.has(k)) { trip.packing.push({ id: uid(), text: it.text, section, done: false }); have.add(k); }
    }
  }
  save();
}

/* ---------- Backup ---------- */
export function exportAll() { return JSON.stringify(state, null, 2); }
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
    Object.assign(state, { ...blank(), ...data });
    save();
    return { type: 'all', count: data.trips.length };
  }
  throw new Error('This file is not a Wayfarer backup or trip.');
}
