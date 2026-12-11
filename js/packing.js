// Starter templates. "Each person" items are copied into every traveler's section.
export const DEFAULT_TEMPLATES = [
  { name: 'Essentials', items: [
    { text: 'Phone charger', section: 'Each person' },
    { text: 'Medications', section: 'Each person' },
    { text: 'Toiletries', section: 'Each person' },
    { text: 'Sunglasses', section: 'Each person' },
    { text: 'Wallet and cards', section: 'Each person' },
    { text: 'Power bank', section: 'Shared' },
    { text: 'First-aid kit', section: 'Shared' },
  ] },
  { name: 'International', items: [
    { text: 'Passport', section: 'Each person' },
    { text: 'Visa or entry documents', section: 'Each person' },
    { text: 'Travel insurance details', section: 'Shared' },
    { text: 'Plug adapters', section: 'Shared' },
    { text: 'eSIM or roaming plan', section: 'Each person' },
    { text: 'Some local cash', section: 'Shared' },
  ] },
  { name: 'China', items: [
    { text: 'Plug adapter (type A / I)', section: 'Shared' },
    { text: 'eSIM or roaming plan that reaches Google and WhatsApp', section: 'Each person' },
    { text: 'Alipay or WeChat Pay set up with a foreign card', section: 'Each person' },
    { text: 'Hotel addresses in Chinese (add to each hotel in the app)', section: 'Shared' },
    { text: 'Amap or Apple Maps downloaded and tested', section: 'Each person' },
    { text: 'Translation app with offline Chinese', section: 'Each person' },
    { text: 'Pocket tissues and hand sanitizer', section: 'Each person' },
  ] },
  { name: 'Beach', items: [
    { text: 'Swimsuit', section: 'Each person' },
    { text: 'Reef-safe sunscreen', section: 'Shared' },
    { text: 'Hat', section: 'Each person' },
    { text: 'Sandals', section: 'Each person' },
    { text: 'Beach bag', section: 'Shared' },
  ] },
  { name: 'Cold weather', items: [
    { text: 'Warm coat', section: 'Each person' },
    { text: 'Gloves and hat', section: 'Each person' },
    { text: 'Thermal layers', section: 'Each person' },
    { text: 'Lip balm', section: 'Each person' },
  ] },
  { name: 'Road trip', items: [
    { text: 'Driver license', section: 'Each person' },
    { text: 'Car charger and cables', section: 'Shared' },
    { text: 'Snacks and water', section: 'Shared' },
    { text: 'Offline maps downloaded', section: 'Shared' },
    { text: 'Roadside assistance number', section: 'Shared' },
  ] },
];
