/**
 * Incident reports — shared by the app and the API, so no React Native imports.
 *
 * Reports are category-only (no free text) so there's nothing to moderate and no
 * way to post names or personal details.
 */

export const INCIDENT_CATEGORIES = {
  harassment: { label: 'Harassment', ttlHours: 12 },
  theft: { label: 'Theft or snatching', ttlHours: 12 },
  unsafe_crowd: { label: 'Unsafe crowd', ttlHours: 6 },
  road_hazard: { label: 'Accident or road hazard', ttlHours: 6 },
  poor_lighting: { label: 'Poor lighting', ttlHours: 24 * 14 },
  deserted: { label: 'Deserted area', ttlHours: 24 * 14 },
} as const;

export type IncidentCategory = keyof typeof INCIDENT_CATEGORIES;

export const CATEGORY_KEYS = Object.keys(INCIDENT_CATEGORIES) as IncidentCategory[];

export const isIncidentCategory = (v: unknown): v is IncidentCategory =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(INCIDENT_CATEGORIES, v);

/** What the API returns. Never includes anything about who reported it. */
export type Incident = {
  id: string;
  category: IncidentCategory;
  latitude: number;
  longitude: number;
  reportedAt: number;
  lastReportedAt: number;
  expiresAt: number;
  /** Distinct reporters. */
  reports: number;
};

export type Point = { latitude: number; longitude: number };

/** Reports are stored at ~110 m precision so they don't pinpoint where the reporter was. */
export const roundCoord = (v: number) => Math.round(v * 1000) / 1000;

/** Default and max radius the app asks the server about. */
export const NEARBY_RADIUS_M = 2000;
export const MAX_NEARBY_RADIUS_M = 5000;
/** Alert on anything this close, whichever way you're going. */
export const ALERT_CLOSE_M = 300;
/** Alert on things this far if they're in the direction you're moving. */
export const ALERT_AHEAD_M = 1000;
/** Half-width of the "ahead" cone. */
export const AHEAD_CONE_DEG = 45;

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in metres. */
export function distanceM(a: Point, b: Point): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial compass bearing from a to b, 0–360 (0 = north, 90 = east). */
export function bearingDeg(a: Point, b: Point): number {
  const p1 = rad(a.latitude);
  const p2 = rad(b.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const y = Math.sin(dLon) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Smallest angle between two bearings, 0–180. */
export function angleDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** Below this, GPS jitter swamps real movement, so no heading is inferred. */
export const MIN_HEADING_MOVE_M = 20;

/**
 * Direction of travel. Prefers the device's own heading when it's moving; otherwise
 * infers it from the previous fix. null = unknown (standing still or first fix).
 */
export function travelHeading(
  prev: Point | null,
  cur: Point & { heading?: number | null; speed?: number | null },
): number | null {
  if (cur.heading != null && cur.heading >= 0 && (cur.speed ?? 0) > 0.5) return cur.heading % 360;
  if (prev && distanceM(prev, cur) >= MIN_HEADING_MOVE_M) return bearingDeg(prev, cur);
  return null;
}

export type NearbyIncident = Incident & { distanceM: number; ahead: boolean; alert: boolean };

/** Adds distance / direction, flags what's worth an alert, sorts alerts first then nearest. */
export function annotate(incidents: Incident[], here: Point, heading: number | null): NearbyIncident[] {
  return incidents
    .map((i) => {
      const d = distanceM(here, i);
      // Very close incidents have no meaningful direction.
      const ahead = heading != null && d > 50 && angleDiff(heading, bearingDeg(here, i)) <= AHEAD_CONE_DEG;
      const alert = d <= ALERT_CLOSE_M || (ahead && d <= ALERT_AHEAD_M);
      return { ...i, distanceM: d, ahead, alert };
    })
    .sort((a, b) => Number(b.alert) - Number(a.alert) || a.distanceM - b.distanceM);
}

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return `${(m / 1000).toFixed(m < 10_000 ? 1 : 0).replace(/\.0$/, '')} km`;
}

/** e.g. "Harassment · 250 m ahead" */
export function describeIncident(i: NearbyIncident): string {
  const where = `${formatDistance(i.distanceM)}${i.ahead ? ' ahead' : ' away'}`;
  return `${INCIDENT_CATEGORIES[i.category].label} · ${where}`;
}
