import {
  angleDiff,
  annotate,
  bearingDeg,
  describeIncident,
  distanceM,
  formatDistance,
  isIncidentCategory,
  roundCoord,
  travelHeading,
  type Incident,
} from '@/lib/incidents';

// India Gate, New Delhi. At this latitude 0.001° lat ≈ 111 m, 0.001° lng ≈ 98 m.
const HERE = { latitude: 28.6129, longitude: 77.2295 };
const north = (m: number) => ({ latitude: HERE.latitude + m / 111_195, longitude: HERE.longitude });
const south = (m: number) => ({ latitude: HERE.latitude - m / 111_195, longitude: HERE.longitude });

const inc = (id: string, p: { latitude: number; longitude: number }): Incident => ({
  id,
  category: 'harassment',
  ...p,
  reportedAt: 0,
  lastReportedAt: 0,
  expiresAt: 1,
  reports: 1,
});

describe('geometry', () => {
  it('distanceM is accurate at city scale', () => {
    expect(distanceM(HERE, north(500))).toBeCloseTo(500, 0);
    expect(distanceM(HERE, HERE)).toBe(0);
  });

  it('bearingDeg points the right way', () => {
    expect(bearingDeg(HERE, north(100))).toBeCloseTo(0, 0);
    expect(bearingDeg(HERE, south(100))).toBeCloseTo(180, 0);
    expect(bearingDeg(HERE, { ...HERE, longitude: HERE.longitude + 0.01 })).toBeCloseTo(90, 0);
  });

  it('angleDiff wraps around north', () => {
    expect(angleDiff(350, 10)).toBe(20);
    expect(angleDiff(10, 350)).toBe(20);
    expect(angleDiff(0, 180)).toBe(180);
  });

  it('roundCoord keeps 3 decimals', () => {
    expect(roundCoord(28.61294)).toBe(28.613);
    expect(roundCoord(-0.0004)).toBe(-0);
  });
});

describe('travelHeading', () => {
  it('uses the device heading while moving', () => {
    expect(travelHeading(null, { ...HERE, heading: 270, speed: 1.4 })).toBe(270);
  });
  it('ignores device heading when stationary, infers from movement instead', () => {
    expect(travelHeading(HERE, { ...north(50), heading: 270, speed: 0 })).toBeCloseTo(0, 0);
  });
  it('is unknown for jitter or a first fix', () => {
    expect(travelHeading(HERE, north(5))).toBeNull();
    expect(travelHeading(null, HERE)).toBeNull();
  });
});

describe('annotate', () => {
  const list = [
    inc('far-ahead', north(1500)),
    inc('ahead', north(800)),
    inc('behind', south(800)),
    inc('close-behind', south(200)),
  ];

  it('heading north: alerts for ahead within 1 km and anything within 300 m', () => {
    const out = annotate(list, HERE, 0);
    const byId = Object.fromEntries(out.map((i) => [i.id, i]));
    expect(byId['ahead']).toMatchObject({ ahead: true, alert: true });
    expect(byId['far-ahead']).toMatchObject({ ahead: true, alert: false });
    expect(byId['behind']).toMatchObject({ ahead: false, alert: false });
    expect(byId['close-behind']).toMatchObject({ ahead: false, alert: true });
    // Alerts first, nearest first.
    expect(out.map((i) => i.id)).toEqual(['close-behind', 'ahead', 'behind', 'far-ahead']);
  });

  it('without a heading only proximity alerts', () => {
    const out = annotate(list, HERE, null);
    expect(out.filter((i) => i.alert).map((i) => i.id)).toEqual(['close-behind']);
    expect(out.every((i) => !i.ahead)).toBe(true);
  });

  it('describeIncident', () => {
    const [i] = annotate([inc('a', north(800))], HERE, 0);
    expect(describeIncident(i)).toBe('Harassment · 800 m ahead');
  });
});

describe('formatDistance / isIncidentCategory', () => {
  it.each([
    [3, '10 m'],
    [246, '250 m'],
    [1000, '1 km'],
    [1040, '1 km'],
    [1549, '1.5 km'],
    [10_000, '10 km'],
    [12_400, '12 km'],
  ])('%i → %s', (m, s) => expect(formatDistance(m)).toBe(s));

  it('only accepts known categories (and not prototype keys)', () => {
    expect(isIncidentCategory('theft')).toBe(true);
    expect(isIncidentCategory('toString')).toBe(false);
    expect(isIncidentCategory(42)).toBe(false);
  });
});
