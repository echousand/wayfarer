import { addDays, isDate, fmtDay } from './util.js';
import { countryName } from './maps.js';

export const TYPES = ['flight', 'drive', 'train', 'hotel', 'food', 'activity', 'other'];
export const TYPE_LABEL = { flight: 'Flight', drive: 'Drive', train: 'Train', hotel: 'Stay', food: 'Food', activity: 'Activity', other: 'Other', home: 'Home' };

const FIELDS = `date (YYYY-MM-DD), time (HH:MM, 24-hour, or "" if unknown), endDate (YYYY-MM-DD or ""), endTime (HH:MM or ""), type (one of: flight, drive, train, hotel, food, activity, other), title (short), place (name of the place), address (full street address), localAddress (the address in the local language and script, for example Chinese characters in China, or ""), confirmation (booking or confirmation code, or ""), notes (short, or "")`;

export function planPrompt(trip) {
  const where = [trip.destination, countryName(trip.country)].filter(Boolean).join(', ');
  return `Turn the travel plan below into JSON for my family trip app.
Trip: ${trip.name}${where ? ` (${where})` : ''}${isDate(trip.startDate) ? `, ${trip.startDate} to ${trip.endDate || trip.startDate}` : ''}.

Reply with ONLY a JSON array in one code block. One object per plan item, with these keys:
${FIELDS}.

Rules: use local times at the destination. If the plan says "Day 1", Day 1 is ${isDate(trip.startDate) ? trip.startDate : 'the first day of the trip'}. If a time is vague (like "morning"), leave time empty and put the word in notes. Do not invent bookings or confirmation codes.

PLAN:
[paste your plan here]`;
}

export function bookingPrompt(trip) {
  return `Read the booking confirmation below and turn it into JSON for my family trip app${trip.name ? ` (trip: ${trip.name})` : ''}.

Reply with ONLY a JSON array in one code block. Keys for each object:
${FIELDS}.

Rules: a flight is one item, title like "UA 857 San Francisco to Shanghai", time = departure, endDate/endTime = arrival, both in local time; put the terminal and seat in notes. A hotel is two items: "Check in: <hotel>" and "Check out: <hotel>". A rental car is two items: pick-up and drop-off. Copy confirmation codes exactly. Do not invent anything that is not in the email.

BOOKING:
[paste the email here]`;
}

/* ---------- Normalizing ---------- */
export function normTime(v) {
  if (!v) return '';
  const s = String(v).trim().toLowerCase();
  if (/^(noon|midday)$/.test(s)) return '12:00';
  if (s === 'midnight') return '00:00';
  const m = s.match(/^(\d{1,2})(?:[:.h](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/);
  if (!m) return '';
  let h = +m[1]; const min = m[2] ? +m[2] : 0; const ap = m[3]?.[0];
  if (!m[2] && !ap && s.length > 2) return '';
  if (ap === 'p' && h < 12) h += 12;
  if (ap === 'a' && h === 12) h = 0;
  if (h > 23 || min > 59) return '';
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function normDate(v, trip) {
  if (!v) return '';
  const s = String(v).trim();
  if (isDate(s)) return s;
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const day = s.match(/^day\s*(\d{1,3})$/i);
  if (day && isDate(trip.startDate)) return addDays(trip.startDate, +day[1] - 1);
  const md = s.toLowerCase().match(/([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?/);
  if (md && MONTHS.includes(md[1])) {
    const year = md[3] || (trip.startDate || new Date().toISOString()).slice(0, 4);
    return `${year}-${String(MONTHS.indexOf(md[1]) + 1).padStart(2, '0')}-${md[2].padStart(2, '0')}`;
  }
  return '';
}

export function guessType(text) {
  const s = text.toLowerCase();
  if (/\b(flight|fly|flies|airport|depart|departs|boarding|airline|land|lands|landing|pvg|pek|pkx)\b/.test(s)) return 'flight';
  if (/\b(train|rail|metro|subway|bullet|maglev)\b/.test(s)) return 'train';
  if (/\b(hotel|check[ -]?in|check[ -]?out|airbnb|hostel|resort|stay)\b/.test(s)) return 'hotel';
  if (/\b(breakfast|lunch|dinner|brunch|restaurant|cafe|café|coffee|eat|food|dumpling|tea house|bar)\b/.test(s)) return 'food';
  if (/\b(drive|car|road|taxi|didi|uber|rental|pick[ -]?up)\b/.test(s)) return 'drive';
  return 'activity';
}

function normType(t, text) {
  const s = String(t || '').toLowerCase();
  if (TYPES.includes(s)) return s;
  const map = { lodging: 'hotel', accommodation: 'hotel', stay: 'hotel', restaurant: 'food', meal: 'food', dining: 'food', car: 'drive', transport: 'drive', transit: 'train', sightseeing: 'activity', tour: 'activity' };
  return map[s] || guessType(text);
}

function normItem(o, trip) {
  const title = String(o.title || o.name || o.activity || o.place || '').trim();
  if (!title) return null;
  return {
    type: normType(o.type || o.category, `${title} ${o.notes || ''}`),
    title,
    date: normDate(o.date || o.day, trip),
    time: normTime(o.time || o.start || o.startTime),
    endDate: normDate(o.endDate, trip),
    endTime: normTime(o.endTime || o.end),
    place: String(o.place || o.location || '').trim(),
    address: String(o.address || '').trim(),
    localAddress: String(o.localAddress || o.local_address || '').trim(),
    confirmation: String(o.confirmation || o.confirmationCode || '').trim(),
    notes: String(o.notes || o.description || '').trim(),
  };
}

/* ---------- Parsing ---------- */
function tryJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fenced ? fenced[1] : text).trim();
  const candidates = [body];
  const a = body.indexOf('['), b = body.lastIndexOf(']');
  if (a >= 0 && b > a) candidates.push(body.slice(a, b + 1));
  const c = body.indexOf('{'), d = body.lastIndexOf('}');
  if (c >= 0 && d > c) candidates.push(body.slice(c, d + 1));
  for (const cand of candidates) {
    try {
      const v = JSON.parse(cand);
      if (Array.isArray(v)) return v;
      if (v && Array.isArray(v.items)) return v.items;
      if (v && typeof v === 'object' && (v.title || v.name)) return [v];
    } catch { /* try next */ }
  }
  return null;
}

const VAGUE = /^(morning|afternoon|evening|night|late night|early morning|midday|lunch ?time|all day)\b\s*[:\-–—]?\s*/i;
const TIME_LEAD = /^(\d{1,2}(?:[:.]\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?)(?:\s*[-–—to]+\s*(\d{1,2}(?:[:.]\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?))?\s*[:\-–—|)]?\s+/i;

function parseText(text, trip) {
  const out = [];
  let date = '';
  for (let raw of text.split(/\r?\n/)) {
    let line = raw.replace(/\*\*/g, '').replace(/^\s*(?:[#>*\-•·]+\s*|\d+[.)]\s+)/, '').trim();
    if (!line) continue;
    // "Day 2" / "Day 2 – Shanghai" / "Day 2 (June 4):"
    const dayHead = line.match(/^day\s*(\d{1,3})\b\s*[:\-–—(,]?\s*(.*)$/i);
    if (dayHead) {
      const fromParen = normDate(dayHead[2], trip);
      date = fromParen || (isDate(trip.startDate) ? addDays(trip.startDate, +dayHead[1] - 1) : '');
      continue;
    }
    // A line that is only a date heading
    const onlyDate = normDate(line.replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s*/i, '').replace(/[:\-–—].*$/, ''), trip);
    if (onlyDate && line.length <= 32) { date = onlyDate; continue; }

    let time = '', endTime = '', notes = '';
    const v = line.match(VAGUE);
    if (v) { notes = v[1][0].toUpperCase() + v[1].slice(1).toLowerCase(); line = line.slice(v[0].length); }
    const t = line.match(TIME_LEAD);
    if (t && normTime(t[1])) { time = normTime(t[1]); endTime = normTime(t[2]); line = line.slice(t[0].length); }
    if (!line) continue;
    let title = line, more = '';
    const split = line.match(/^(.{6,80}?)(?:\s+[–—-]\s+|:\s+|\.\s+)(.+)$/);
    if (split) { title = split[1]; more = split[2]; }
    out.push({
      type: guessType(line), title: title.replace(/[.:]$/, ''), date, time, endDate: '', endTime,
      place: '', address: '', localAddress: '', confirmation: '', notes: [notes, more].filter(Boolean).join(' · '),
    });
  }
  return out;
}

// Returns {items, format} where format says how it was read.
export function parsePlan(text, trip) {
  const json = tryJson(text);
  if (json) return { items: json.map(o => normItem(o || {}, trip)).filter(Boolean), format: 'json' };
  return { items: parseText(text, trip), format: 'text' };
}

export const describeDate = d => d ? fmtDay(d) : 'No date';
