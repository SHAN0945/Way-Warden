/**
 * Request-body validation for the SOS API. Hand-rolled (no schema library) to
 * keep the server bundle small; every field the client sends is checked here.
 */
import { MAX_CONTACTS } from '@/constants/limits';
import {
  isIncidentCategory,
  MAX_NEARBY_RADIUS_M,
  NEARBY_RADIUS_M,
  type IncidentCategory,
} from '@/lib/incidents';

export type GeoPoint = { latitude: number; longitude: number; accuracy: number | null };

export type SosStartInput = {
  contacts: { name: string; phone: string }[];
  location: GeoPoint | null;
  battery: number | null;
  /** Sender's Date#getTimezoneOffset(), so SMS times show in their local time. */
  tzOffsetMin: number | null;
};

export type LocationInput = { location: GeoPoint; battery: number | null };

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const E164 = /^\+[1-9]\d{7,14}$/;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function parseLocation(v: unknown): Parsed<GeoPoint> {
  if (!isObj(v)) return { ok: false, error: 'location must be an object' };
  const { latitude, longitude, accuracy } = v;
  if (!isNum(latitude) || latitude < -90 || latitude > 90) {
    return { ok: false, error: 'latitude out of range' };
  }
  if (!isNum(longitude) || longitude < -180 || longitude > 180) {
    return { ok: false, error: 'longitude out of range' };
  }
  if (accuracy != null && (!isNum(accuracy) || accuracy < 0)) {
    return { ok: false, error: 'accuracy must be a positive number' };
  }
  return { ok: true, value: { latitude, longitude, accuracy: accuracy ?? null } };
}

/** Real offsets span UTC-12..UTC+14. */
export function parseTzOffset(v: unknown): Parsed<number | null> {
  if (v == null) return { ok: true, value: null };
  if (!isNum(v) || !Number.isInteger(v) || v < -840 || v > 720) {
    return { ok: false, error: 'tzOffsetMin must be an integer between -840 and 720' };
  }
  return { ok: true, value: v };
}

function parseBattery(v: unknown): Parsed<number | null> {
  if (v == null) return { ok: true, value: null };
  if (!isNum(v) || v < 0 || v > 1) return { ok: false, error: 'battery must be between 0 and 1' };
  return { ok: true, value: v };
}

export function parseSosStart(body: unknown): Parsed<SosStartInput> {
  if (!isObj(body)) return { ok: false, error: 'body must be a JSON object' };

  const { contacts } = body;
  if (!Array.isArray(contacts) || contacts.length === 0) {
    return { ok: false, error: 'at least one contact is required' };
  }
  if (contacts.length > MAX_CONTACTS) {
    return { ok: false, error: `at most ${MAX_CONTACTS} contacts` };
  }
  const parsedContacts: SosStartInput['contacts'] = [];
  for (const c of contacts) {
    if (!isObj(c) || typeof c.phone !== 'string' || !E164.test(c.phone)) {
      return { ok: false, error: 'each contact needs an E.164 phone number' };
    }
    const name = typeof c.name === 'string' ? c.name.trim().slice(0, 60) : '';
    parsedContacts.push({ name, phone: c.phone });
  }
  if (new Set(parsedContacts.map((c) => c.phone)).size !== parsedContacts.length) {
    return { ok: false, error: 'duplicate contact numbers' };
  }

  let location: GeoPoint | null = null;
  if (body.location != null) {
    const loc = parseLocation(body.location);
    if (!loc.ok) return loc;
    location = loc.value;
  }

  const battery = parseBattery(body.battery);
  if (!battery.ok) return battery;

  const tz = parseTzOffset(body.tzOffsetMin);
  if (!tz.ok) return tz;

  return {
    ok: true,
    value: { contacts: parsedContacts, location, battery: battery.value, tzOffsetMin: tz.value },
  };
}

export function parseLocationUpdate(body: unknown): Parsed<LocationInput> {
  if (!isObj(body)) return { ok: false, error: 'body must be a JSON object' };
  const loc = parseLocation(body.location);
  if (!loc.ok) return loc;
  const battery = parseBattery(body.battery);
  if (!battery.ok) return battery;
  return { ok: true, value: { location: loc.value, battery: battery.value } };
}

// ── Incidents ────────────────────────────────────────────────────────────────

export function parseIncidentReport(
  body: unknown,
): Parsed<{ category: IncidentCategory; location: GeoPoint }> {
  if (!isObj(body)) return { ok: false, error: 'body must be a JSON object' };
  if (!isIncidentCategory(body.category)) return { ok: false, error: 'unknown category' };
  const loc = parseLocation(body.location);
  if (!loc.ok) return loc;
  return { ok: true, value: { category: body.category, location: loc.value } };
}

/** ?lat=&lng=&radius= (radius optional, metres, capped). */
/**
 * Body of POST /api/incidents/nearby: {location: {latitude, longitude}, radius?}.
 * A POST body rather than a query string so coordinates don't end up in URL
 * access logs.
 */
export function parseNearbyRequest(body: unknown): Parsed<{ center: GeoPoint; radiusM: number }> {
  if (!isObj(body)) return { ok: false, error: 'body must be an object' };
  const loc = parseLocation(body.location);
  if (!loc.ok) return loc;
  const r = body.radius;
  const radiusM = r == null ? NEARBY_RADIUS_M : typeof r === 'number' ? r : NaN;
  if (!Number.isFinite(radiusM) || radiusM <= 0 || radiusM > MAX_NEARBY_RADIUS_M) {
    return { ok: false, error: `radius must be between 1 and ${MAX_NEARBY_RADIUS_M}` };
  }
  return { ok: true, value: { center: loc.value, radiusM } };
}
