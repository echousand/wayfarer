import { addDays, isDate, fmtDay } from './util.js';
import { countryName, guessItemCountry } from './maps.js';

export const TYPES = ['flight', 'drive', 'train', 'hotel', 'food', 'activity', 'other'];
export const TYPE_LABEL = { flight: 'Flight', drive: 'Drive', train: 'Train', hotel: 'Stay', food: 'Food', activity: 'Activity', other: 'Other', home: 'Home' };

const FIELDS = `date (YYYY-MM-DD, or "" if the exact date is not known), day (trip day number: 1, 2, 3...), time (HH:MM, 24-hour, or "" if unknown), endDate (YYYY-MM-DD or ""), endTime (HH:MM or ""), type (one of: flight, drive, train, hotel, food, activity, other), title (short), place (name of the place), address (full street address), localAddress (the address in the local language and script, for example Chinese characters in China, or ""), confirmation (booking or confirmation code, or ""), notes (short, or "")`;

export function planPrompt(trip) {
  const where = [trip.destination, countryName(trip.country)].filter(Boolean).join(', ');
  return `Turn the travel plan below into JSON for my family trip app.
Trip: ${trip.name}${where ? ` (${where})` : ''}${isDate(trip.startDate) ? `, ${trip.startDate} to ${trip.endDate || trip.startDate}` : ''}.

Reply with ONLY a JSON array in one code block. One object per plan item, with these keys:
${FIELDS}.

Rules: use local times at the destination. ${isDate(trip.startDate) ? `If the plan says "Day 1", Day 1 is ${trip.startDate}.` : 'Exact dates are not set yet, so leave date empty and fill in day.'} If a time is vague (like "morning"), leave time empty and put the word in notes. Do not invent bookings or confirmation codes.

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
  if (/\b(flight|fly|flies|airport|depart|departs|departure|boarding|airline|landing|lands at|land at|in flight|layover|pvg|pek|pkx)\b/.test(s)) return 'flight';
  if (/\b(train|rail|metro|subway|bullet|maglev)\b/.test(s)) return 'train';
  if (/\b(drive|road trip|taxi|didi|uber|rental car|car rental|transfer|transit|travel from|van ride)\b/.test(s)) return 'drive';
  if (/\b(hotel|check[ -]?in|check[ -]?out|airbnb|hostel|resort|stay)\b/.test(s)) return 'hotel';
  if (/\b(breakfast|lunch|dinner|brunch|restaurant|cafe|café|coffee|eat|food|dumpling|tea house|bar)\b/.test(s)) return 'food';
  if (/\b(car|pick[ -]?up)\b/.test(s)) return 'drive';
  return 'activity';
}

function normType(t, text) {
  const s = String(t || '').toLowerCase().trim();
  if (TYPES.includes(s)) return s;
  const map = {
    lodging: 'hotel', accommodation: 'hotel', stay: 'hotel', 'check-in': 'hotel', checkin: 'hotel',
    restaurant: 'food', meal: 'food', dining: 'food', 'food & drink': 'food', 'food and drink': 'food', breakfast: 'food', lunch: 'food', dinner: 'food',
    car: 'drive', transport: 'drive', transportation: 'drive', taxi: 'drive', 'car rental': 'drive', rideshare: 'drive', transfer: 'drive',
    transit: 'train', rail: 'train', subway: 'train', metro: 'train', bus: 'drive', ferry: 'other',
    sightseeing: 'activity', tour: 'activity', attraction: 'activity', shopping: 'activity', sight: 'activity', excursion: 'activity', event: 'activity',
    admin: 'other', 'docs & logistics': 'other', logistics: 'other', documents: 'other', note: 'other',
    air: 'flight', plane: 'flight', airline: 'flight',
  };
  return map[s] || guessType(text);
}

// "Day 3", 3 or "3" -> 3
const dayNum = v => { const m = String(v ?? '').trim().match(/^(?:day\s*)?(\d{1,3})$/i); return m ? +m[1] : 0; };

function normItem(o, trip) {
  if (typeof o === 'string') o = { title: o };
  const title = String(o.title || o.name || o.activity || o.event || o.summary || o.place || o.location || '').trim();
  if (!title) return null;
  const n = dayNum(o.day ?? o.dayNumber ?? o.day_number);
  const date = normDate(o.date || o.startDate || o.start_date, trip) || (n && isDate(trip.startDate) ? addDays(trip.startDate, n - 1) : normDate(o.day, trip));
  const day = date ? 0 : n;
  const place = o.place || o.location || o.venue || '';
  return {
    type: normType(o.type || o.category || o.kind, `${title} ${o.notes || o.description || ''}`),
    title,
    date,
    ...(day ? { day } : {}),
    time: normTime(o.time || o.start || o.startTime || o.start_time),
    endDate: normDate(o.endDate, trip),
    endTime: normTime(o.endTime || o.end || o.end_time),
    place: String(typeof place === 'object' ? place.name || '' : place).trim(),
    address: String(o.address || (typeof place === 'object' ? place.address || '' : '')).trim(),
    localAddress: String(o.localAddress || o.local_address || '').trim(),
    confirmation: String(o.confirmation || o.confirmationCode || '').trim(),
    notes: [o.notes, o.description, o.details, o.tips].filter(v => typeof v === 'string' && v.trim()).map(v => v.trim()).join(' · '),
    ...(o.country ? { country: String(o.country).toUpperCase() } : {}),
  };
}

/* ---------- Parsing ---------- */
// Fix what breaks JSON when it is copied from a chat or a phone: curly quotes, trailing commas,
// comments, and "..." placeholders.
function repairJson(t) {
  return t
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"').replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/,\s*\.\.\.\s*(?=[\]}])/g, '').replace(/^\s*\.\.\.\s*,?\s*$/gm, '')
    .replace(/,(\s*[\]}])/g, '$1');
}

// Every {...} in the text, read on its own. Used when the whole thing will not parse
// (most often because the AI's answer was cut off), so the complete items still come through.
function salvageObjects(t) {
  const out = [];
  const stack = [];
  let inStr = false, esc = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '{') stack.push(i);
    else if (ch === '}' && stack.length) {
      const start = stack.pop();
      try {
        const o = JSON.parse(repairJson(t.slice(start, i + 1)));
        const isItem = o && (o.title || o.name || o.activity || o.event) && !LIST_KEYS.some(k => Array.isArray(o[k]));
        if (isItem) {
          // pick up the day or date of the day this item sits in, if it was written before the item
          const before = t.slice(0, start);
          const day = [...before.matchAll(/"(?:day|dayNumber)"\s*:\s*"?(?:day\s*)?(\d{1,3})"?/gi)].pop();
          const date = [...before.matchAll(/"date"\s*:\s*"(\d{4}-\d{2}-\d{2})"/g)].pop();
          const ctx = {};
          if (stack.length && day && day.index > (stack.at(-1) ?? 0)) ctx.day = +day[1];
          if (stack.length && date && date.index > (stack.at(-1) ?? 0)) ctx.date = date[1];
          out.push({ ...ctx, ...o });
        }
      } catch { /* not a complete object */ }
    }
  }
  return out;
}

export const looksLikeJson = text => /^\s*(```(?:json)?\s*)?[\[{]/i.test(text);

function tryJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  // An answer that was cut off has an opening ``` but no closing one.
  const body = (fenced ? fenced[1] : text.replace(/^\s*```(?:json)?/i, '')).trim();
  const candidates = [body];
  const a = body.indexOf('['), b = body.lastIndexOf(']');
  if (a >= 0 && b > a) candidates.push(body.slice(a, b + 1));
  const c = body.indexOf('{'), d = body.lastIndexOf('}');
  if (c >= 0 && d > c) candidates.push(body.slice(c, d + 1));
  for (const cand of [...candidates, ...candidates.map(repairJson)]) {
    try {
      const items = flattenPlan(JSON.parse(cand));
      if (items && items.length) return { items, complete: !(/^[\[{]/.test(body) && !/[\]}]\s*$/.test(body)) };
    } catch { /* try next */ }
  }
  if (looksLikeJson(body) || /"(title|name)"\s*:/.test(body)) {
    const items = salvageObjects(body);
    if (items.length) return { items, complete: false };
    return { items: [], complete: false };
  }
  return null;
}

// AI tools shape itineraries many ways. Accept the common ones:
//   [ {...}, ... ]                                   a flat list of items
//   { items | stops | events | activities | itinerary: [...] }
//   { days: [ { day: 1, date, items | activities | stops | schedule: [...] } ] }
//   { trip: { ... any of the above ... } }
const LIST_KEYS = ['items', 'stops', 'events', 'activities', 'schedule', 'plan', 'itinerary', 'itineraryItems', 'entries', 'segments', 'bookings'];
const DAY_KEYS = ['days', 'itinerary', 'dailyPlans', 'daily_plan', 'plan'];
function flattenPlan(v, inherited = {}) {
  if (Array.isArray(v)) {
    const out = [];
    for (const x of v) {
      if (x && typeof x === 'object' && !Array.isArray(x) && LIST_KEYS.some(k => Array.isArray(x[k]))) {
        // a day: { day: 2, date: ..., activities: [...] }
        const key = LIST_KEYS.find(k => Array.isArray(x[k]));
        const ctx = { ...inherited };
        if (x.date) ctx.date = x.date;
        if (x.day !== undefined || x.dayNumber !== undefined) ctx.day = x.day ?? x.dayNumber;
        out.push(...flattenPlan(x[key], ctx));
      } else if (x && typeof x === 'object') out.push({ ...inherited, ...x });
      else if (typeof x === 'string' && x.trim()) out.push({ ...inherited, title: x.trim() });
    }
    return out;
  }
  if (v && typeof v === 'object') {
    if (v.kind === 'wayfarer-trip' && v.trip) return v.trip.items || [];
    if (v.trip && typeof v.trip === 'object') return flattenPlan(v.trip, inherited);
    for (const k of [...DAY_KEYS, ...LIST_KEYS]) if (Array.isArray(v[k])) return flattenPlan(v[k], inherited);
    if (v.title || v.name) return [{ ...inherited, ...v }];
  }
  return null;
}

const PERIOD = '(?:early |late )?(?:morning|afternoon|evening|night|midday|lunch ?time|all day)';
const VAGUE = new RegExp(`^(${PERIOD}(?:\\s*(?:\\/|or|and|to|-)\\s*${PERIOD})?)\\b\\s*[:\\-–—]?\\s*`, 'i');
const T = '\\d{1,2}(?:[:.]\\d{2})?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)?';
const TIME_LEAD = new RegExp(`^(${T})(?:\\s*(?:-|–|—|to)\\s*(${T}))?\\s*[:\\-–—|)]?\\s+`, 'i');
const ZERO_WIDTH = /[​-‍⁠﻿]/g;
const TZ_NAME = /\b((?:America|Asia|Europe|Africa|Australia|Pacific|Atlantic|Indian)\/[A-Za-z_]+)/;
const AIRPORTS = {
  DFW: 'Dallas Fort Worth International Airport', HKG: 'Hong Kong International Airport',
  PEK: 'Beijing Capital International Airport', PKX: 'Beijing Daxing International Airport',
  SHA: 'Shanghai Hongqiao International Airport', PVG: 'Shanghai Pudong International Airport',
  CGO: 'Zhengzhou Xinzheng International Airport', CAN: 'Guangzhou Baiyun International Airport',
  SZX: "Shenzhen Bao'an International Airport", TPE: 'Taiwan Taoyuan International Airport',
  NRT: 'Narita International Airport', HND: 'Haneda Airport', ICN: 'Incheon International Airport',
  LAX: 'Los Angeles International Airport', SFO: 'San Francisco International Airport', IAH: 'George Bush Intercontinental Airport',
  ORD: "O'Hare International Airport", JFK: 'John F. Kennedy International Airport', SEA: 'Seattle-Tacoma International Airport',
};

// "Thu, Apr 8, 2027 (America/Chicago)" -> {date, tz}; null if the line is not just a date.
function headingDate(line, trip) {
  const tz = (line.match(TZ_NAME) || [])[1] || '';
  const core = line.replace(/\(.*\)\s*$/, '').replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s*/i, '').replace(/[:\s]+$/, '').trim();
  if (!core || core.length > 22) return null;
  if (!/^([a-z]{3,9}\.?\s+\d{1,2}(st|nd|rd|th)?(,?\s*\d{4})?|\d{4}-\d{1,2}-\d{1,2})$/i.test(core)) return null;
  const date = normDate(core, trip);
  return date ? { date, tz } : null;
}

// "Beijing (Apr 10–13, 2027 — Asia/Shanghai, GMT+8)": a section title, not a plan item.
function isSectionHeading(line) {
  if (line.length > 100) return false;
  return /\((?:[^()]*\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\s*[–-]\s*(?:[a-z]{3,9}\.?\s+)?\d{1,2}\b[^()]*)\)\s*:?$/i.test(line);
}

function shapeItem(line, base) {
  const notes = [];
  let text = line.replace(/\s*\((?:America|Asia|Europe|Africa|Australia|Pacific|Atlantic)\/[A-Za-z_]+\)/g, '').replace(/\s+/g, ' ').trim().replace(/\.$/, '');
  // a booking code like (2I7YO6): letters and digits, 5 to 8 long
  let confirmation = '';
  text = text.replace(/\s*\(([A-Z0-9]{5,8})\)/g, (m, c) => (/\d/.test(c) && /[A-Z]/.test(c) && !confirmation ? (confirmation = c, '') : m));
  // trailing explanation in brackets goes to notes
  const tail = text.match(/^(.{8,}?)\s*\(([^()]{12,})\)\s*([,.;].*)?$/);
  if (tail) { text = tail[1] + (tail[3] ? tail[3] : ''); notes.push(tail[2]); }
  let title = text, more = '';
  const split = text.match(/^(.{6,80}?)(?:\s+[–—-]\s+|:\s+|\.\s+)(.+)$/);
  if (split) { title = split[1]; more = split[2]; }
  if (title.length > 72) {
    const cut = title.slice(14).search(/, | — | – /);
    if (cut >= 0) { more = [title.slice(14 + cut + 2).trim(), more].filter(Boolean).join(' · '); title = title.slice(0, 14 + cut); }
  }
  const type = guessType(text);
  let place = '';
  if (type === 'flight' || /airport/i.test(text)) {
    const code = [...text.matchAll(/\b([A-Z]{3})\b/g)].map(m => m[1]).find(c => AIRPORTS[c]);
    if (code && AIRPORTS[code]) place = `${AIRPORTS[code]} (${code})`;
  }
  return {
    type, title: title.replace(/[.:,]$/, '').trim(), ...base, endDate: '', place, address: '', localAddress: '', confirmation,
    notes: [base.notes, more, ...notes].filter(Boolean).join(' · '),
  };
}

function parseText(text, trip) {
  const out = [];
  let date = '', tz = '', dayN = 0;
  const lines = text.replace(ZERO_WIDTH, '').split(/\r?\n/).map(raw => raw
    .replace(/\*\*/g, '')
    .replace(/^\s*(?:[#>*\-•·]+\s*|\d+[.)]\s+)/, '')
    // "16:05 (GMT+8) – 17:50 (CDT)" -> "16:05 – 17:50"
    .replace(/(\d{1,2}[:.]\d{2})\s*\((?:GMT|UTC)?\s*[+-]?\d{0,2}[A-Z]{0,4}\)/g, '$1')
    .trim());
  // If the plan has dated headings, anything before the first one is a summary, not plan items.
  const firstHead = lines.findIndex(l => headingDate(l, trip) || /^day\s*\d{1,3}\b/i.test(l));
  for (let i = Math.max(firstHead, 0); i < lines.length; i++) {
    let line = lines[i];
    if (!line) continue;
    const dayHead = line.match(/^day\s*(\d{1,3})\b\s*[:\-–—(,]?\s*(.*)$/i);
    if (dayHead) {
      const fromParen = normDate(dayHead[2], trip);
      date = fromParen || (isDate(trip.startDate) ? addDays(trip.startDate, +dayHead[1] - 1) : '');
      dayN = date ? 0 : +dayHead[1];
      continue;
    }
    const head = headingDate(line, trip);
    if (head) { date = head.date; dayN = 0; if (head.tz) tz = head.tz; continue; }
    if (isSectionHeading(line)) { const z = (line.match(TZ_NAME) || [])[1]; if (z) tz = z; continue; }

    let time = '', endTime = '', notes = '';
    const v = line.match(VAGUE);
    if (v) { notes = v[1][0].toUpperCase() + v[1].slice(1).toLowerCase(); line = line.slice(v[0].length); }
    const t = line.match(TIME_LEAD);
    if (t && normTime(t[1])) { time = normTime(t[1]); endTime = normTime(t[2]); line = line.slice(t[0].length); }
    if (!line) continue;
    const item = shapeItem(line, { date, time, endTime, notes });
    if (tz) item.tz = tz;
    if (dayN && !item.date) item.day = dayN;
    out.push(item);
  }
  return out;
}

/* TripIt-style export: blocks of "Activity Information" / "Hotel Information"
   with "Key : value" lines, ending in "***" / "End of ... Information". */
const BLOCK_HEAD = /^\s*(activity|hotel|flight|lodging|car rental|rail|restaurant|transportation)\s+information\s*$/im;

function parseBlocks(text, trip) {
  const out = [];
  const lines = text.split(/\r?\n/);
  let cur = null;
  const flush = () => {
    if (!cur) return;
    const f = cur.fields, g = (...keys) => { for (const k of keys) if (f[k]) return f[k]; return ''; };
    const tbd = v => (/^(tbd|n\/a|none|-)$/i.test(v.trim()) ? '' : v.trim());
    const kind = cur.kind;
    const conf = tbd(g('booking confirmation #', 'confirmation #', 'confirmation number', 'confirmation'));
    const notes = g('notes', 'description');
    if (kind === 'hotel' || kind === 'lodging') {
      const name = g('property name', 'hotel name', 'name');
      if (name) out.push({
        type: 'hotel', title: name, date: normDate(g('check-in date', 'check in date', 'start date'), trip), time: normTime(g('check-in time')),
        endDate: normDate(g('check-out date', 'check out date', 'end date'), trip), endTime: normTime(g('check-out time')),
        place: name, address: g('address', 'location'), localAddress: '', confirmation: conf, notes,
      });
    } else {
      const title = g('activity name', 'name', 'title', 'airline', 'restaurant name') || kind;
      const start = normDate(g('start date', 'date', 'departure date'), trip);
      const end = normDate(g('end date', 'arrival date'), trip);
      out.push({
        type: guessType(title), title, date: start, time: normTime(g('start time', 'departure time', 'time')),
        endDate: end && end !== start ? end : '', endTime: normTime(g('end time', 'arrival time')),
        place: g('location', 'venue'), address: g('address'), localAddress: '', confirmation: conf, notes,
      });
    }
    cur = null;
  };
  for (const line of lines) {
    const head = line.match(BLOCK_HEAD);
    if (head && !/^\s*end of/i.test(line)) { flush(); cur = { kind: head[1].toLowerCase(), fields: {} }; continue; }
    if (/^\s*(\*\*\*|end of .*information)\s*$/i.test(line)) { flush(); continue; }
    if (!cur) continue;
    const kv = line.match(/^\s*([^:]{2,40}?)\s*:\s*(.*)$/);
    if (kv) { cur.last = kv[1].toLowerCase(); cur.fields[cur.last] = kv[2].trim(); }
    else if (cur.last && line.trim()) cur.fields[cur.last] += ' ' + line.trim();
  }
  flush();
  return out;
}

function decodeEntities(t) {
  return t.replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' }[e]));
}

function tagCountries(items, trip) {
  return items.map(it => {
    if (!it.country) {
      // For a flight or train from A to B, directions go to A, so A decides the map app.
      const from = s => (/ to /i.test(s || '') ? s.split(/ to /i)[0] : s || '');
      const moving = it.type === 'flight' || it.type === 'train';
      const text = moving ? (it.place && /airport/i.test(it.place) ? it.place : from(it.place) || from(it.title)) : [it.title, it.place, it.address, it.notes].join(' ');
      const c = guessItemCountry(text, trip.country || '');
      if (c && c !== trip.country) it.country = c;
    }
    return it;
  });
}

// Returns {items, format} where format says how it was read.
export function parsePlan(text, trip) {
  text = decodeEntities(text).replace(ZERO_WIDTH, '');
  const r = parseInner(text, trip);
  r.items = tagCountries(r.items, trip);
  return r;
}

function parseInner(text, trip) {
  if (BLOCK_HEAD.test(text) && /:\s/.test(text)) {
    const items = parseBlocks(text, trip);
    if (items.length) return { items, format: 'blocks' };
  }
  const json = tryJson(text);
  // JSON is never read line by line: that turns every "key": value into an item.
  if (json) return { items: json.items.map(o => normItem(o || {}, trip)).filter(Boolean), format: json.complete ? 'json' : 'json-partial' };
  return { items: parseText(text, trip), format: 'text' };
}

export const describeDate = d => d ? fmtDay(d) : 'No date';
