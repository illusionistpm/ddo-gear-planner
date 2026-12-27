import { goalScale, pointsPerPercent } from './goal-scale';

describe('goal scale', () => {
  const best: Record<string, number> = { 'False Life': 200, 'False Life (%)': 20, 'Armor Class': 150, 'Armor Class (%)': 15, 'Strength': 24 };
  const bestOf = (affix: string) => best[affix] ?? 0;
  const weightOf = (affix: string) => affix === 'Strength' ? 4 : 1;
  const tracks = (...affixes: string[]) => (affix: string) => affixes.includes(affix);

  it('turns a percent into the points it adds at cap, more of them for a tank', () => {
    expect(pointsPerPercent('False Life', false, 34)).toBe(25);
    expect(pointsPerPercent('False Life', true, 36)).toBe(40);
    expect(pointsPerPercent('Armor Class', false, 34)).toBe(1.5);
    expect(pointsPerPercent('Armor Class', true, 34)).toBe(4);
    expect(pointsPerPercent('Strength', true, 34)).toBe(0);
  });

  it('counts fewer points to a percent at lower levels', () => {
    expect(pointsPerPercent('False Life', false, 17)).toBe(6.25);
    expect(pointsPerPercent('Armor Class', false, 17)).toBe(0.75);
  });

  it('measures points and percent against one best total', () => {
    const isTracked = tracks('False Life', 'False Life (%)', 'Armor Class', 'Armor Class (%)');
    const scale = (affix: string) => goalScale(affix, bestOf, weightOf, isTracked, 34);

    // 200 points, and 20% at 25 points each, over hit points' weight of 2.
    expect(scale('False Life')).toBeCloseTo(350);
    expect(scale('False Life (%)')).toBeCloseTo(14);
    // The best of both together is worth the goal's weight.
    expect(200 / scale('False Life') + 20 / scale('False Life (%)')).toBeCloseTo(2);
    expect(scale('Armor Class')).toBe(172.5);
    // A percent is worth its points: 1.5 Armor Class.
    expect(scale('Armor Class') / scale('Armor Class (%)')).toBeCloseTo(1.5);
  });

  it("uses a tank's totals for a build that tracks Incite", () => {
    const isTracked = tracks('Armor Class', 'Armor Class (%)', 'Incite');
    expect(goalScale('Armor Class', bestOf, weightOf, isTracked, 34)).toBe(210);
  });

  it('measures any other affix, or one tracked without its companion, against its own best', () => {
    expect(goalScale('Strength', bestOf, weightOf, tracks('Strength'), 34)).toBe(6);
    expect(goalScale('False Life', bestOf, weightOf, tracks('False Life'), 34)).toBe(200);
    expect(goalScale('Wisdom', bestOf, weightOf, tracks('Wisdom'), 34)).toBe(0);
  });
});
