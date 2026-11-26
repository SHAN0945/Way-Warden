/**
 * Where incident reports live. Same pattern as session-store.ts: a memory
 * implementation here, a Redis one in redis-stores.ts, one shared contract.
 */
import { distanceM, type Incident, type Point } from '@/lib/incidents';

/** Server-side record. `reporters` and `goneVoters` never leave the server. */
export type StoredIncident = Incident & {
  /** Opaque per-reporter keys, for counting distinct reporters. */
  reporters: string[];
  /** Same kind of keys, for people who said it's no longer there. */
  goneVoters: string[];
};

/** Like SessionUpdater: return the replacement or null; may run more than once. */
export type IncidentUpdater = (current: StoredIncident) => StoredIncident | null;

export interface IncidentStore {
  add(incident: StoredIncident, now: number): Promise<void>;
  /** An unexpired incident by id, or null. */
  get(id: string, now: number): Promise<StoredIncident | null>;
  /**
   * Atomic read-modify-write of an unexpired incident. Setting expiresAt ≤ now
   * removes it. Returns the stored incident afterwards, or null if missing/expired.
   */
  update(id: string, now: number, fn: IncidentUpdater): Promise<StoredIncident | null>;
  /** Unexpired incidents within radiusM of center (at most MAX_NEAR, nearest first). */
  near(center: Point, radiusM: number, now: number): Promise<StoredIncident[]>;
}

/** Upper bound on what one lookup returns before the service sorts and trims. */
export const MAX_NEAR = 500;
/** Bounds memory; the oldest-expiring reports are dropped first. */
export const MAX_STORED_INCIDENTS = 10_000;

export class MemoryIncidentStore implements IncidentStore {
  private items = new Map<string, StoredIncident>();

  async add(i: StoredIncident, now: number) {
    this.items.set(i.id, structuredClone(i));
    if (this.items.size > MAX_STORED_INCIDENTS) this.prune(now);
  }

  async get(id: string, now: number) {
    const i = this.items.get(id);
    return i && i.expiresAt > now ? structuredClone(i) : null;
  }

  // No await between read and write: atomic within one JS process.
  async update(id: string, now: number, fn: IncidentUpdater) {
    const i = this.items.get(id);
    if (!i || i.expiresAt <= now) return null;
    const next = fn(structuredClone(i));
    if (!next) return structuredClone(i);
    if (next.expiresAt <= now) {
      this.items.delete(id);
      return null;
    }
    this.items.set(id, structuredClone(next));
    return structuredClone(next);
  }

  async near(center: Point, radiusM: number, now: number) {
    const out: { i: StoredIncident; d: number }[] = [];
    for (const i of this.items.values()) {
      if (i.expiresAt <= now) continue;
      const d = distanceM(center, i);
      if (d <= radiusM) out.push({ i, d });
    }
    return out
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_NEAR)
      .map(({ i }) => structuredClone(i));
  }

  private prune(now: number) {
    for (const [id, i] of this.items) if (i.expiresAt <= now) this.items.delete(id);
    if (this.items.size <= MAX_STORED_INCIDENTS) return;
    const byExpiry = [...this.items.values()].sort((a, b) => a.expiresAt - b.expiresAt);
    for (const i of byExpiry.slice(0, this.items.size - MAX_STORED_INCIDENTS)) this.items.delete(i.id);
  }
}
