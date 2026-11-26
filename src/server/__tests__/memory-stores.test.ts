import { MemoryIncidentStore } from '@/server/incident-store';
import { MemoryRateLimiter } from '@/server/rate-limit';
import { MemorySessionStore } from '@/server/session-store';
import { incidentStoreContract, rateLimiterContract, sessionStoreContract } from '@/server/testing/store-contracts';

describe('MemorySessionStore', () => sessionStoreContract(() => new MemorySessionStore()));
describe('MemoryIncidentStore', () => incidentStoreContract(() => new MemoryIncidentStore()));
describe('MemoryRateLimiter', () => rateLimiterContract(() => new MemoryRateLimiter()));
