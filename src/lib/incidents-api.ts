/** Client for /api/incidents. Fails soft like sos-api. */
import { roundCoord, type Incident, type IncidentCategory, type Point } from '@/lib/incidents';
import { apiCall } from '@/lib/sos-api';

/**
 * Your location is rounded to ~110 m before it's sent: plenty for a 2 km
 * search, and less precise than where you actually are.
 */
export async function fetchNearby(here: Point): Promise<Incident[] | null> {
  const res = await apiCall('/api/incidents/nearby', {
    method: 'POST',
    body: JSON.stringify({ location: { latitude: roundCoord(here.latitude), longitude: roundCoord(here.longitude) } }),
  });
  if (!res?.ok) return null;
  try {
    const data = await res.json();
    return Array.isArray(data.incidents) ? data.incidents : null;
  } catch {
    return null;
  }
}

export type ReportResult =
  | { ok: true; incident: Incident; merged: boolean }
  | { ok: false; reason: 'rate-limited' | 'error' };

export type GoneResult =
  | { ok: true; cleared: boolean }
  | { ok: false; reason: 'rate-limited' | 'error' };

/** "No longer there". A 404 means it already expired or was cleared — same outcome. */
export async function voteGone(id: string): Promise<GoneResult> {
  const res = await apiCall(`/api/incidents/${encodeURIComponent(id)}/gone`, { method: 'POST' });
  if (!res) return { ok: false, reason: 'error' };
  if (res.status === 404) return { ok: true, cleared: true };
  if (res.status === 429) return { ok: false, reason: 'rate-limited' };
  if (!res.ok) return { ok: false, reason: 'error' };
  try {
    const data = await res.json();
    return { ok: true, cleared: !!data.cleared };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

export async function reportIncident(category: IncidentCategory, here: Point): Promise<ReportResult> {
  const res = await apiCall('/api/incidents', {
    method: 'POST',
    body: JSON.stringify({ category, location: { latitude: here.latitude, longitude: here.longitude } }),
  });
  if (!res) return { ok: false, reason: 'error' };
  if (res.status === 429) return { ok: false, reason: 'rate-limited' };
  if (!res.ok) return { ok: false, reason: 'error' };
  try {
    const data = await res.json();
    return { ok: true, incident: data.incident, merged: !!data.merged };
  } catch {
    return { ok: false, reason: 'error' };
  }
}
