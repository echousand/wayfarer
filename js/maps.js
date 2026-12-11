// Countries, their usual time zone, and which map app works best there.
export const COUNTRIES = [
  ['US', 'United States', ''], ['CN', 'China', 'Asia/Shanghai'], ['HK', 'Hong Kong', 'Asia/Hong_Kong'],
  ['TW', 'Taiwan', 'Asia/Taipei'], ['JP', 'Japan', 'Asia/Tokyo'], ['KR', 'South Korea', 'Asia/Seoul'],
  ['PH', 'Philippines', 'Asia/Manila'], ['TH', 'Thailand', 'Asia/Bangkok'], ['VN', 'Vietnam', 'Asia/Ho_Chi_Minh'],
  ['SG', 'Singapore', 'Asia/Singapore'], ['MY', 'Malaysia', 'Asia/Kuala_Lumpur'], ['ID', 'Indonesia', 'Asia/Jakarta'],
  ['IN', 'India', 'Asia/Kolkata'], ['AE', 'United Arab Emirates', 'Asia/Dubai'], ['TR', 'Turkey', 'Europe/Istanbul'],
  ['GB', 'United Kingdom', 'Europe/London'], ['IE', 'Ireland', 'Europe/Dublin'], ['FR', 'France', 'Europe/Paris'],
  ['IT', 'Italy', 'Europe/Rome'], ['ES', 'Spain', 'Europe/Madrid'], ['PT', 'Portugal', 'Europe/Lisbon'],
  ['DE', 'Germany', 'Europe/Berlin'], ['NL', 'Netherlands', 'Europe/Amsterdam'], ['CH', 'Switzerland', 'Europe/Zurich'],
  ['GR', 'Greece', 'Europe/Athens'], ['IS', 'Iceland', 'Atlantic/Reykjavik'], ['CA', 'Canada', 'America/Toronto'],
  ['MX', 'Mexico', 'America/Mexico_City'], ['CR', 'Costa Rica', 'America/Costa_Rica'], ['PE', 'Peru', 'America/Lima'],
  ['BR', 'Brazil', 'America/Sao_Paulo'], ['AU', 'Australia', 'Australia/Sydney'], ['NZ', 'New Zealand', 'Pacific/Auckland'],
  ['MO', 'Macau', 'Asia/Macau'], ['XX', 'Other', ''],
];
export const countryName = code => (COUNTRIES.find(c => c[0] === code) || [, code])[1];
export const countryTz = code => (COUNTRIES.find(c => c[0] === code) || [])[2] || '';

export const MAP_APPS = {
  google: 'Google Maps',
  apple: 'Apple Maps',
  amap: 'Amap (Gaode)',
  naver: 'Naver Map',
};

// Google is blocked in mainland China; Google's directions are limited in Korea.
export function defaultMapApp(country) {
  if (country === 'CN') return 'apple';
  if (country === 'KR') return 'naver';
  return 'google';
}
// An item can sit in a different country than the trip (Hong Kong on a China trip, the home airport).
// When the trip uses the automatic choice, the item's own country wins.
export function mapAppFor(trip, item) {
  if (trip.mapApp && trip.mapApp !== 'auto') return trip.mapApp;
  return defaultMapApp((item && item.country) || trip.country);
}

// Spot places outside mainland China in imported text, so their directions open the right app.
export function guessItemCountry(text, tripCountry) {
  const s = ` ${text} `;
  if (/hong kong|\bHKG\b|kowloon|lantau|tsim sha tsui/i.test(s)) return 'HK';
  if (/macau|macao/i.test(s)) return 'MO';
  if (/taipei|taiwan/i.test(s)) return 'TW';
  if (tripCountry !== 'US' && /\b(dallas|DFW|united states|USA|los angeles|LAX|san francisco|SFO|new york|JFK|houston|IAH|chicago|ORD|seattle|SEA)\b/i.test(s)
      && !/\b(beijing|shanghai|china|PEK|PKX|PVG)\b.*\bto\b.*\b(dallas|DFW)\b/i.test(s)) return 'US';
  return '';
}

// What to search for: in China the Chinese address works best, elsewhere the normal address.
function query(item, app) {
  const local = (item.localAddress || '').trim();
  const addr = (item.address || '').trim();
  let place = (item.place || item.title || '').trim();
  // "A to B" on a flight or train: directions go to where you leave from.
  if (/^(flight|train|drive)$/.test(item.type) && / to /i.test(place)) place = place.split(/ to /i)[0].trim();
  if ((app === 'amap' || app === 'apple') && local) return local;
  return (item.type === 'flight' || item.type === 'train' ? place || addr : addr || place) || local;
}

export function directionsUrl(item, trip, appOverride) {
  const app = appOverride || mapAppFor(trip, item);
  const q = encodeURIComponent(query(item, app));
  if (!q) return '';
  switch (app) {
    case 'apple': return `https://maps.apple.com/?daddr=${q}`;
    case 'amap': return `https://uri.amap.com/search?keyword=${q}&callnative=1&src=wayfarer`;
    case 'naver': return `https://map.naver.com/p/search/${q}`;
    default: return `https://www.google.com/maps/dir/?api=1&destination=${q}`;
  }
}
