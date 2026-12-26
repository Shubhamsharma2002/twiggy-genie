// Delivery ETA = dish prep time + travel time. Travel time is distance based:
// fixed hand-off time + distance at an average city riding speed.
export const TRAVEL = { baseMinutes: 3, kmh: 25 };

export function haversineKm(a, b) {
  const R = 6371;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export const travelMinutes = (km) => Math.round(TRAVEL.baseMinutes + (km / TRAVEL.kmh) * 60);
export const etaMinutes = (prepMinutes, km) => prepMinutes + travelMinutes(km);
