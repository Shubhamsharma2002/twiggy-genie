// City centres (mean of the restaurants' coordinates in the dataset).
// Used as the default delivery address when a user has no precise lat/lng.
export const CITY_CENTERS = {
  Bengaluru: { lat: 12.968, lng: 77.5871 },
  Mumbai: { lat: 19.059, lng: 72.8782 },
  Delhi: { lat: 28.6225, lng: 77.2146 },
  Hyderabad: { lat: 17.3892, lng: 78.4804 },
  Pune: { lat: 18.5116, lng: 73.8745 },
  Chennai: { lat: 13.0689, lng: 80.2747 },
};
export const CITIES = Object.keys(CITY_CENTERS);

const ALIASES = { bangalore: 'Bengaluru', bengaluru: 'Bengaluru', bombay: 'Mumbai', madras: 'Chennai', 'new delhi': 'Delhi' };

export function normalizeCity(input) {
  if (!input) return null;
  const k = String(input).trim().toLowerCase();
  if (ALIASES[k]) return ALIASES[k];
  return CITIES.find((c) => c.toLowerCase() === k) || null;
}
