export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Dates are stored as plain 'YYYY-MM-DD' strings in the destination's local time.
// We do date math in UTC so a phone's own time zone never shifts a day.
const toUTC = d => { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y, m - 1, dd); };
const fromUTC = ms => new Date(ms).toISOString().slice(0, 10);
export const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
export const isTime = t => /^\d{2}:\d{2}$/.test(t || '');
export const addDays = (d, n) => fromUTC(toUTC(d) + n * 864e5);
export const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / 864e5);

export function dayList(start, end) {
  if (!isDate(start) || !isDate(end) || end < start) return isDate(start) ? [start] : [];
  const out = []; for (let d = start; d <= end && out.length < 120; d = addDays(d, 1)) out.push(d);
  return out;
}

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const weekday = d => WD[new Date(toUTC(d)).getUTCDay()];
export const fmtDay = d => isDate(d) ? `${MO[+d.slice(5, 7) - 1]} ${+d.slice(8)}` : '';
export const fmtDayLong = d => isDate(d) ? `${weekday(d)}, ${fmtDay(d)}` : '';
export function fmtRange(a, b) {
  if (!isDate(a)) return 'Dates not set';
  if (!isDate(b) || a === b) return `${fmtDay(a)}, ${a.slice(0, 4)}`;
  const sameMonth = a.slice(0, 7) === b.slice(0, 7);
  return `${fmtDay(a)} – ${sameMonth ? +b.slice(8) : fmtDay(b)}, ${b.slice(0, 4)}`;
}
export function fmtTime(t) {
  if (!isTime(t)) return '';
  let [h, m] = t.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${ap}`;
}
export const toMin = t => isTime(t) ? (+t.slice(0, 2)) * 60 + (+t.slice(3, 5)) : null;

// Current date and time at a destination, e.g. nowIn('Asia/Shanghai') -> {date, time}
export function nowIn(tz) {
  const opts = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  let parts;
  try { parts = new Intl.DateTimeFormat('en-CA', { ...opts, timeZone: tz || undefined }).formatToParts(new Date()); }
  catch { parts = new Intl.DateTimeFormat('en-CA', opts).formatToParts(new Date()); }
  const g = t => parts.find(p => p.type === t)?.value;
  return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour')}:${g('minute')}` };
}
export const deviceTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

// Minutes from "now" (a {date,time}) until a date+time; negative if past.
export function minutesUntil(now, date, time) {
  return daysBetween(now.date, date) * 1440 + (toMin(time || '00:00') - toMin(now.time));
}
export function fmtCountdown(min) {
  if (min < 1) return 'now';
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m} min`;
}
