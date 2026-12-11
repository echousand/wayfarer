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
  ['XX', 'Other', ''],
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
export const mapAppFor = trip => (!trip.mapApp || trip.mapApp === 'auto') ? defaultMapApp(trip.country) : trip.mapApp;

// What to search for: in China the Chinese address works best, elsewhere the normal address.
function query(item, app) {
  const local = (item.localAddress || '').trim();
  const addr = (item.address || '').trim();
  const place = (item.place || item.title || '').trim();
  if ((app === 'amap' || app === 'apple') && local) return local;
  return addr || [place, ''].join('').trim() || local;
}

export function directionsUrl(item, trip, appOverride) {
  const app = appOverride || mapAppFor(trip);
  const q = encodeURIComponent(query(item, app));
  if (!q) return '';
  switch (app) {
    case 'apple': return `https://maps.apple.com/?daddr=${q}`;
    case 'amap': return `https://uri.amap.com/search?keyword=${q}&callnative=1&src=wayfarer`;
    case 'naver': return `https://map.naver.com/p/search/${q}`;
    default: return `https://www.google.com/maps/dir/?api=1&destination=${q}`;
  }
}
