/**
 * Where SOS sessions live. Two implementations with the same contract (see
 * server/testing/store-contracts.ts): MemorySessionStore for local dev/tests,
 * RedisSessionStore (server/redis-stores.ts) for production. server/backend.ts
 * picks one.
 */
import type { GeoPoint } from '@/server/validate';

export const MAX_TRAIL = 50;
/** Sessions stop accepting updates and stop showing location after this. */
export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
/**
 * After the TTL the record is kept a little longer so the live page can say
 * "this link has expired" instead of "not found" — then deleted, contact numbers
 * and all.
 */
export const SESSION_RETAIN_AFTER_TTL_MS = 24 * 60 * 60 * 1000;

export const sessionDeleteAt = (s: Pick<SosSession, 'startedAt'>) =>
  s.startedAt + SESSION_TTL_MS + SESSION_RETAIN_AFTER_TTL_MS;

export type LocationFix = GeoPoint & { at: number };

export type SosSession = {
  id: string;
  updateToken: string;
  startedAt: number;
  endedAt: number | null;
  contacts: { name: string; phone: string }[];
  battery: number | null;
  tzOffsetMin: number | null;
  /** Newest last, capped at MAX_TRAIL. */
  trail: LocationFix[];
};

/**
 * Called with the current session; returns the replacement, or null to leave it
 * unchanged. May be called more than once (if another writer got there first),
 * so it must not have side effects beyond the return value.
 */
export type SessionUpdater = (current: SosSession) => SosSession | null;

export interface SessionStore {
  create(session: SosSession, now: number): Promise<void>;
  get(id: string, now: number): Promise<SosSession | null>;
  /**
   * Atomic read-modify-write. Concurrent updates never overwrite each other:
   * e.g. a location post racing an "I'm safe" can't resurrect the session.
   * Returns the stored session afterwards (changed or not), or null if missing.
   */
  update(id: string, now: number, fn: SessionUpdater): Promise<SosSession | null>;
}

export class MemorySessionStore implements SessionStore {
  private sessions = new Map<string, SosSession>();

  async create(s: SosSession, now: number) {
    this.sweep(now);
    this.sessions.set(s.id, structuredClone(s));
  }

  async get(id: string, now: number) {
    const s = this.live(id, now);
    return s ? structuredClone(s) : null;
  }

  // No await between read and write, so this is atomic in a single JS process.
  async update(id: string, now: number, fn: SessionUpdater) {
    const s = this.live(id, now);
    if (!s) return null;
    const next = fn(structuredClone(s));
    if (next) this.sessions.set(id, structuredClone(next));
    return structuredClone(next ?? s);
  }

  private live(id: string, now: number) {
    const s = this.sessions.get(id);
    if (s && sessionDeleteAt(s) <= now) {
      this.sessions.delete(id);
      return undefined;
    }
    return s;
  }

  private sweep(now: number) {
    for (const [id, s] of this.sessions) if (sessionDeleteAt(s) <= now) this.sessions.delete(id);
  }
}
