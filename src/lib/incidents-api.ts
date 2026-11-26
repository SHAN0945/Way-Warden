/** Client for /api/incidents. Fails soft like sos-api. */
import type { Incident, IncidentCategory, Point } from '@/lib/incidents';
import { apiCall } from '@/lib/sos-api';

export async function fetchNearby(here: Point): Promise<Incident[] | null> {
  const q = `lat=${here.latitude.toFixed(5)}&lng=${here.longitude.toFixed(5)}`;
  const res = await apiCall(`/api/incidents?${q}`);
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
