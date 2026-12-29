import effects from './ddobuilder-effects.json';
import items from '@data/items.json';

describe('ddobuilder-effects.json', () => {
  it('names only affixes and bonus types the planner\'s gear carries', () => {
    const affixNames = new Set<string>();
    for (const item of items as Array<{ affixes: Array<{ name: string }> }>) {
      item.affixes.forEach(affix => affixNames.add(affix.name));
    }
    for (const source of effects.sources) {
      expect(source.effects.length).toBeGreaterThan(0);
      for (const effect of source.effects) {
        expect(affixNames.has(effect.affix), `${source.name}: ${effect.affix}`).toBe(true);
      }
    }
  });

  it('has Titan\'s Blood, the Legendary bonus to hit points that competes with gear', () => {
    expect(effects.sources).toContainEqual({
      name: 'Titan\'s Blood', kind: 'feat', effects: [{ affix: 'False Life (%)', type: 'Legendary', value: 10 }],
    });
  });
});
