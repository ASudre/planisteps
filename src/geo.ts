export interface Place {
  /** Short name, empty for a plain address. */
  name: string;
  label: string;
  lat: number;
  lon: number;
}

/** OpenStreetMap search. Its usage policy forbids search-as-you-type: call it on explicit actions only. */
export async function findPlaces(query: string, headers?: Record<string, string>): Promise<Place[]> {
  const params = new URLSearchParams({ q: query, format: 'jsonv2', limit: '5' });
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, { headers });
  if (!res.ok) throw new Error('Place search is unavailable, try again later.');
  const results: { name?: string; display_name: string; lat: string; lon: string }[] = await res.json();
  return results.map((r) => ({ name: r.name ?? '', label: r.display_name, lat: Number(r.lat), lon: Number(r.lon) }));
}

/** The step with the position of its location, when it has one to look up. */
export async function locate<T extends { location: string; lat?: number; lon?: number }>(
  step: T,
  search: (query: string) => Promise<Place[]> = findPlaces,
): Promise<T> {
  if (!step.location || step.lat !== undefined) return step;
  // A failed search must not block saving: the step just stays off the map.
  const [match] = await search(step.location).catch(() => []);
  return match ? { ...step, lat: match.lat, lon: match.lon } : step;
}

/** Straight-line length of the route through the located points. */
export function distanceKm(points: { lat: number; lon: number }[]): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  return points.slice(1).reduce((total, b, i) => {
    const a = points[i];
    const h =
      Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
    return total + 2 * 6371 * Math.asin(Math.sqrt(h));
  }, 0);
}
