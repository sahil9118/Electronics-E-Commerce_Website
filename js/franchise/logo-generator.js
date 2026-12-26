// Deterministic, unique SVG logo generator per franchise (ElectroMart blue/orange/white branding).

const PALETTES = [
  ['#2563eb', '#0f172a', '#f97316'],
  ['#1d4ed8', '#1e3a8a', '#fb923c'],
  ['#0284c7', '#0f172a', '#f97316'],
  ['#0369a1', '#172554', '#fbbf24'],
  ['#2563eb', '#1e293b', '#ea580c'],
  ['#0ea5e9', '#1e3a8a', '#f97316']
];

const ICONS = [
  // Shopping bag + lightning bolt
  (accent) => `<path d="M16 20h24l-2 20a2.2 2.2 0 0 1-2.2 2H20.2a2.2 2.2 0 0 1-2.2-2L16 20z" fill="#fff" fill-opacity=".16" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M22 20v-2.5a6 6 0 0 1 12 0V20" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><path d="M30 23l-5.5 8.5h4.2L26.5 38 32.5 29h-4.2L30 23z" fill="${accent}"/>`,
  // Circuit chip
  (accent) => `<rect x="18" y="18" width="20" height="20" rx="5" fill="#fff" fill-opacity=".16" stroke="#fff" stroke-width="2"/><rect x="24" y="24" width="8" height="8" rx="2" fill="${accent}"/><path d="M23 13v5M33 13v5M23 38v5M33 38v5M13 23h5M13 33h5M38 23h5M38 33h5" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`,
  // Hexagon spark
  (accent) => `<polygon points="28,12 42,20 42,36 28,44 14,36 14,20" fill="#fff" fill-opacity=".16" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M29.5 20l-5.5 8h4.2l-1.8 7 6-8.4h-4.2L29.5 20z" fill="${accent}"/>`,
  // Shield bolt
  (accent) => `<path d="M28 12l14 5v10c0 9-6 14.5-14 17-8-2.5-14-8-14-17V17l14-5z" fill="#fff" fill-opacity=".16" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><circle cx="28" cy="27" r="5" fill="${accent}"/>`,
  // Cube store
  (accent) => `<polygon points="28,13 42,21 28,29 14,21" fill="#fff" fill-opacity=".28" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/><polygon points="14,21 28,29 28,43 14,35" fill="#fff" fill-opacity=".14" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/><polygon points="42,21 28,29 28,43 42,35" fill="${accent}" fill-opacity=".9" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/>`,
  // Pulse badge
  (accent) => `<circle cx="28" cy="28" r="15" fill="#fff" fill-opacity=".14" stroke="#fff" stroke-width="2"/><path d="M17 28h5l3-7 5 14 3-7h6" fill="none" stroke="${accent}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`
];

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function esc(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function generateFranchiseLogoSvg({ franchiseName = 'Franchise', franchiseId = '', address = '' } = {}, compact = false) {
  const seed = hashString(`${franchiseId}|${franchiseName}|${address}`);
  const [c1, c2, accent] = PALETTES[seed % PALETTES.length];
  const icon = ICONS[(seed >> 3) % ICONS.length](accent);
  const safeName = esc(String(franchiseName || 'ElectroMart').slice(0, 18));
  const safeCode = esc(String(franchiseId || 'PARTNER').toUpperCase().slice(0, 14));
  const gradId = `fg${seed % 99999}`;

  if (compact) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56" width="44" height="44" role="img" aria-label="${safeName}"><defs><linearGradient id="${gradId}" x1="0" y1="0" x2="56" y2="56" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect x="2" y="2" width="52" height="52" rx="14" fill="url(#${gradId})"/>${icon}</svg>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 56" width="220" height="56" role="img" aria-label="${safeName}"><defs><linearGradient id="${gradId}" x1="0" y1="0" x2="52" y2="52" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect x="4" y="4" width="48" height="48" rx="13" fill="url(#${gradId})"/>${icon}<text x="64" y="29" font-family="Inter,system-ui,-apple-system,sans-serif" font-size="18" font-weight="800" fill="#ffffff" letter-spacing="-0.3">${safeName}</text><text x="65" y="44" font-family="Inter,system-ui,-apple-system,sans-serif" font-size="9.5" font-weight="700" fill="${accent}" letter-spacing="1.6">${safeCode}</text></svg>`;
}

export function franchiseLogoDataUrl(franchise, compact = false) {
  if (franchise?.logoUrl && /^https?:\/\//i.test(franchise.logoUrl)) return franchise.logoUrl;
  const svg = generateFranchiseLogoSvg(franchise, compact);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
