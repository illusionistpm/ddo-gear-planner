import { parseClasses, parseDdoBuilderExport } from './ddobuilder-forum-parse';
import { FixtureOptions, forumExportBbcode, toPlainText, withNoBreakSpaces } from './ddobuilder-forum-fixture';

const GEAR: FixtureOptions['gear'] = {
  setName: 'Endgame',
  items: [
    { slot: 'Helmet', item: 'Mask of Fire', augments: ['Blue: Sapphire of Dodge +12'], effects: ['Fire Spell Power +162'] },
    { slot: 'Trinket', item: 'Some Artifact', sets: ['Some Set'], filigrees: [['Angelic Wings: +1 Charisma', true], ['Celerity: +1 Dexterity', false]] },
    { slot: 'Weapon1', item: 'Staff of Things', filigrees: [['Electrocution: Electric Spell Power', false]] },
  ],
};

const FULL: FixtureOptions = {
  gear: GEAR,
  buffs: ['Bull\'s Strength', 'Greater Heroism'],
  feats: [[1, 'Sorcerer(1)', 'Force of Personality'], [3, 'Sorcerer(3)', 'Maximize Spell']],
  mrrCap: 100,
  mrr: 120,
};

describe('parseDdoBuilderExport', () => {
  const formats: Array<[string, (options: FixtureOptions) => string]> = [
    ['BBCode', options => forumExportBbcode(options)],
    ['BBCode with no-break spaces', options => withNoBreakSpaces(forumExportBbcode(options))],
    ['plain text', options => withNoBreakSpaces(toPlainText(forumExportBbcode(options)))],
    ['BBCode in a spoiler', options => `[SPOILER="Build"]\n${forumExportBbcode(options)}\n[/SPOILER]`],
  ];

  for (const [label, render] of formats) {
    describe(label, () => {
      const parsed = parseDdoBuilderExport(render(FULL))!;

      it('reads the header', () => {
        expect(parsed.level).toBe(34);
        expect(parsed.classes).toEqual([['Sorcerer', 20], ['Epic', 10], ['Legendary', 4]]);
        expect(parsed.stats).toMatchObject({
          Str: 24, Dex: 30, Con: 46, Int: 20, Wis: 18, Cha: 78,
          HP: 1906, PRR: 112, MRR: 120, AC: 212, Dodge: 17, Fort: 154, SR: 40, BAB: 17, '+Healing Amp': 40,
        });
        expect(parsed.caps).toEqual({ MRR: 100, Dodge: 25 });
      });

      it('reads saves, weapon damage and spell powers', () => {
        expect(parsed.stats).toMatchObject({ Fortitude: 61, Will: 55, Reflex: 48 });
        expect(parsed.stats).toMatchObject({
          'Melee Power': 180, 'Ranged Power': 60, Doublestrike: 45, 'Doubleshot Chance': 0, 'Fortification Bypass': 25,
        });
        expect(parsed.spellPowers).toEqual({
          Fire: { power: 1148, critChance: 41, critMultiplier: 95 },
          Cold: { power: 900, critChance: 30, critMultiplier: 80 },
        });
      });

      it('reads the gear, its augment lines and filigree', () => {
        expect(parsed.gear!.setName).toBe('Endgame');
        expect(parsed.gear!.items.map(item => [item.slot, item.item])).toEqual([
          ['Helmet', 'Mask of Fire'], ['Trinket', 'Some Artifact'], ['Weapon1', 'Staff of Things'],
        ]);
        expect(parsed.gear!.items[0].lines).toEqual([
          { label: null, text: 'Fire Spell Power +162' },
          { label: 'Blue', text: 'Sapphire of Dodge +12' },
        ]);
        expect(parsed.gear!.filigrees).toEqual([
          { index: 1, artifact: true, name: 'Angelic Wings: +1 Charisma', rare: true },
          { index: 2, artifact: true, name: 'Celerity: +1 Dexterity', rare: false },
          { index: 1, artifact: false, name: 'Electrocution: Electric Spell Power', rare: false },
        ]);
      });

      it('reads buffs and feats', () => {
        expect(parsed.buffs).toEqual(['Bull\'s Strength', 'Greater Heroism']);
        expect(parsed.feats).toEqual(['Force of Personality', 'Maximize Spell']);
        expect(parsed.sections).toEqual(['header', 'saves', 'weaponDamage', 'spellPowers', 'gear', 'feats', 'buffs']);
      });
    });
  }

  it('reads enhancement and destiny trees with the ranks taken', () => {
    const tree: FixtureOptions['enhancements'] = [['Kensei', [['Core1', 'Kensei Focus: Archery', 1], ['Tier3', 'Extra Action Boost', 3]]]];
    const enhancements = parseDdoBuilderExport(forumExportBbcode({ enhancements: tree, order: ['enhancements', 'saves'] }))!;
    expect(enhancements.enhancements).toEqual([
      { tree: 'Kensei', name: 'Kensei Focus: Archery', ranks: 1 },
      { tree: 'Kensei', name: 'Extra Action Boost', ranks: 3 },
    ]);
    expect(enhancements.sections).toContain('enhancements');
    expect(enhancements.stats.Will).toBe(55);

    const destinies = parseDdoBuilderExport(toPlainText(forumExportBbcode({
      enhancements: [['Shiradi Champion', [['Tier2', 'Good Luck', 3]]]], destinies: true,
    })))!;
    expect(destinies.enhancements).toEqual([{ tree: 'Shiradi Champion', name: 'Good Luck', ranks: 3 }]);
    expect(destinies.sections).toContain('destinies');
    expect(destinies.sections).not.toContain('enhancements');
  });

  it('finds sections in any order, and reads only the first gear set', () => {
    const parsed = parseDdoBuilderExport(forumExportBbcode({
      ...FULL,
      alternateGear: { setName: 'Leveling', items: [{ slot: 'Helmet', item: 'Old Hat' }] },
      order: ['gear', 'alternateGear', 'buffs', 'spellPowers', 'saves'],
    }))!;
    expect(parsed.gear!.setName).toBe('Endgame');
    expect(parsed.gearSetCount).toBe(2);
    expect(parsed.gear!.items.map(item => item.item)).not.toContain('Old Hat');
    expect(parsed.spellPowers.Fire!.power).toBe(1148);
    expect(parsed.stats.Will).toBe(55);
    expect(parsed.sections).not.toContain('weaponDamage');
  });

  it('reads an export copied off the rendered forum page, as tab-separated rows', () => {
    const rendered = forumExportBbcode(FULL)
      .replace(/\[TR\]/g, '').replace(/\[\/TR\]/g, '').replace(/\[TD\]/g, '').replace(/\[\/TD\]/g, '\t')
      .replace(/\[[^\]]*\]/g, '');
    const parsed = parseDdoBuilderExport(rendered)!;
    expect(parsed.stats.Will).toBe(55);
    expect(parsed.spellPowers.Fire!.power).toBe(1148);
    expect(parsed.gear!.items[0].lines).toContainEqual({ label: 'Blue', text: 'Sapphire of Dodge +12' });
  });

  it('reads an export pasted as HTML', () => {
    const html = forumExportBbcode(FULL)
      .replace(/\[TR\]/g, '<tr>').replace(/\[\/TR\]/g, '</tr>').replace(/\[TD\]/g, '<td>').replace(/\[\/TD\]/g, '</td>')
      .replace(/\[[^\]]*\]/g, '').replace(/\r\n/g, '<br>');
    const parsed = parseDdoBuilderExport(html)!;
    expect(parsed.stats.Cha).toBe(78);
    expect(parsed.spellPowers.Cold!.critChance).toBe(30);
  });

  it('tolerates dot padding from older exports', () => {
    const dotted = forumExportBbcode().replace('Str:     8    2    24', 'Str: . . 8 . .2 . 24').replace('PRR:       112', 'PRR: . . . 112');
    const parsed = parseDdoBuilderExport(dotted)!;
    expect(parsed.stats.Str).toBe(24);
    expect(parsed.stats.PRR).toBe(112);
  });

  it('is null for text that is not a DDOBuilder export', () => {
    expect(parseDdoBuilderExport('')).toBeNull();
    expect(parseDdoBuilderExport('[B]Tempest Ranger[/B]\n[B]Goals:[/B] Basic')).toBeNull();
    expect(parseDdoBuilderExport('Classes: 20 Wizard\nnothing else')).toBeNull();
  });

  it('warns about missing header stats and an unreadable Classes line', () => {
    const parsed = parseDdoBuilderExport(forumExportBbcode({ classes: '???' }).replace(/PRR:\s+112/, ''))!;
    expect(parsed.level).toBeNull();
    expect(parsed.warnings).toContain('The header has no PRR.');
    expect(parsed.warnings.some(warning => warning.includes('level is unknown'))).toBe(true);
  });
});

describe('parseClasses', () => {
  it('reads current and older class lines', () => {
    expect(parseClasses('12 Sorcerer, 8 Wizard, E10, L4')).toEqual({
      classes: [['Sorcerer', 12], ['Wizard', 8], ['Epic', 10], ['Legendary', 4]], level: 34,
    });
    expect(parseClasses('10 Epic, 8 Fighter, 6 Monk, 6 Ranger').level).toBe(30);
    expect(parseClasses('').level).toBeNull();
  });
});
