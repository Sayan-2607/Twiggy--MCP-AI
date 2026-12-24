import type { EtaBreakdown, Restaurant, UserProfile } from '../src/shared/types.ts';

// Approximate centroids for the 6 dataset cities (used only when user coordinates are not set)
export const CITY_CENTROIDS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

const EARTH_RADIUS_KM = 6371;
const ASSUMED_AVG_SPEED_KMH = 22; // Urban delivery average speed
const ASSUMED_BUFFER_MINUTES = 6; // Pickup + handoff + traffic buffer

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function estimateEta(
  restaurant: Pick<Restaurant, 'lat' | 'lng' | 'city'>,
  prepMinutes: number,
  user: Pick<UserProfile, 'lat' | 'lng' | 'city'>
): EtaBreakdown {
  let destLat = user.lat;
  let destLng = user.lng;
  let usedCityFallback = false;

  if (destLat === null || destLng === null) {
    const centroid = CITY_CENTROIDS[restaurant.city] ?? CITY_CENTROIDS[user.city] ?? CITY_CENTROIDS.Bengaluru;
    destLat = centroid.lat;
    destLng = centroid.lng;
    usedCityFallback = true;
  }

  const rawDist = haversineDistanceKm(restaurant.lat, restaurant.lng, destLat, destLng);
  // Guard cross-city preview distances for reasonable UI display while keeping actual calculation transparent
  const distanceKm = Math.round(rawDist * 10) / 10;
  const effectiveDistForTravel = Math.min(Math.max(rawDist, 0.8), 25);
  const travelMinutes = Math.max(5, Math.round((effectiveDistForTravel / ASSUMED_AVG_SPEED_KMH) * 60));
  const safePrep = Math.max(5, Math.round(prepMinutes));
  const totalMinutes = safePrep + travelMinutes + ASSUMED_BUFFER_MINUTES;

  return {
    prepMinutes: safePrep,
    travelMinutes,
    bufferMinutes: ASSUMED_BUFFER_MINUTES,
    totalMinutes,
    distanceKm,
    usedCityFallback,
    assumptions: usedCityFallback
      ? `Prep (${safePrep}m) + Haversine travel from ${restaurant.city} centroid at ${ASSUMED_AVG_SPEED_KMH} km/h (${travelMinutes}m) + ${ASSUMED_BUFFER_MINUTES}m handoff buffer.`
      : `Prep (${safePrep}m) + Haversine travel (${distanceKm} km at ${ASSUMED_AVG_SPEED_KMH} km/h = ${travelMinutes}m) + ${ASSUMED_BUFFER_MINUTES}m handoff buffer.`,
  };
}
