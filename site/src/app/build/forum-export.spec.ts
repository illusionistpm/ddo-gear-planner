import { TestBed } from '@angular/core/testing';

import { GearDbService } from '../gear/gear-db.service';
import { Item } from '../gear/item';
import { escapeBbCode, ForumBuild, forumBuildText } from './forum-export';

function makeItem(name: string, slot: string, artifact = false) {
  return new Item({
    name, slot, type: slot, ml: 1, affixes: [], sets: [], url: '', crafting: [], quests: [], artifact,
  });
}

describe('forumBuildText', () => {
  let gearDb: GearDbService;
  const build = (overrides: Partial<ForumBuild>): ForumBuild => ({
    name: 'Tempest Ranger',
    goalPackages: [],
    otherGoals: [],
    slots: new Map(),
    filigree: { weapon: [], artifact: [] },
    url: 'https://example.test/build/abc123/tempest-ranger',
    ...overrides,
  });

  beforeEach(() => {
    TestBed.configureTestingModule({});
    gearDb = TestBed.inject(GearDbService);
  });

  it('writes the name, the goals, each equipped item with its chosen augments, and the link', () => {
    const necklace = gearDb.findGearBySlot('Necklace', 'Key of Rhukaan Draal')!;
    expect(necklace.getCraftingByName('Blue Augment Slot')!.selectByParamDescription('Diamond of Constitution +14')).toBe(true);
    const slots = new Map<string, Item | null>([
      ['Weapon', null],
      ['Cloak', gearDb.findGearBySlot('Cloak', 'Sailcloth Cloak')!],
      ['Necklace', necklace],
      ['Trinket', null],
    ]);

    expect(forumBuildText(build({ goalPackages: [{ name: 'Basic', without: [] }, { name: 'Ranged', without: [] }], otherGoals: ['Doublestrike', 'Dexterity'], slots }))).toBe(
      '[B]Tempest Ranger[/B]\n'
      + '[B]Goals:[/B] Basic, Ranged\n'
      + '[B]Also tracking:[/B] Doublestrike, Dexterity\n'
      + '[LIST]\n'
      + '[*][B]Cloak:[/B] Sailcloth Cloak\n'
      + '[*][B]Necklace:[/B] Key of Rhukaan Draal\n'
      + '[LIST]\n'
      + '[*]Blue Augment Slot: Diamond of Constitution +14\n'
      + '[/LIST]\n'
      + '[/LIST]\n'
      + '[URL=https://example.test/build/abc123/tempest-ranger]Open in DDO Gear Planner[/URL]\n');
  });

  it('gives packages, with any goals taken out of them, and single goals a line each, leaving out either when it is empty', () => {
    expect(forumBuildText(build({ goalPackages: [{ name: 'Melee', without: ['Deception', 'Improved Deception'] }] }))).toBe('[B]Tempest Ranger[/B]\n'
      + '[B]Goals:[/B] Melee (without Deception, Improved Deception)\n'
      + '[URL=https://example.test/build/abc123/tempest-ranger]Open in DDO Gear Planner[/URL]\n');
    expect(forumBuildText(build({ otherGoals: ['Sundering', 'Dexterity'] }))).toBe('[B]Tempest Ranger[/B]\n'
      + '[B]Also tracking:[/B] Sundering, Dexterity\n'
      + '[URL=https://example.test/build/abc123/tempest-ranger]Open in DDO Gear Planner[/URL]\n');
  });

  it('leaves out empty slots, and with no gear and no goals writes just the name and the link', () => {
    const slots = new Map<string, Item | null>([['Weapon', null], ['Belt', null]]);

    expect(forumBuildText(build({ name: null, slots, url: 'https://example.test/?b=z1.abc' }))).toBe(
      '[B]DDO Gear Planner build[/B]\n'
      + '[URL=https://example.test/?b=z1.abc]Open in DDO Gear Planner[/URL]\n');
  });

  it('lists a crafted item\'s chosen options, not its unchosen ones', () => {
    const belt = gearDb.findGearBySlot('Belt', 'Baron Aubrecker\'s Monogrammed Belt')!;
    const slots = new Map<string, Item | null>([['Belt', belt]]);

    expect(forumBuildText(build({ slots }))).toContain('[LIST]\n[*][B]Belt:[/B] Baron Aubrecker\'s Monogrammed Belt\n[/LIST]\n');

    const craftable = belt.getCraftingByName('Dolorous (Accessory)')!;
    craftable.selected = craftable.options.find(option => option.describe() === 'Dolorous Accuracy (heroic)')!;
    expect(forumBuildText(build({ slots }))).toContain('[LIST]\n'
      + '[*][B]Belt:[/B] Baron Aubrecker\'s Monogrammed Belt\n'
      + '[LIST]\n[*]Dolorous (Accessory): Dolorous Accuracy (heroic)\n[/LIST]\n'
      + '[/LIST]\n');
  });

  it('puts the filigrees under the weapon and the minor artifact holding them', () => {
    const slots = new Map<string, Item | null>([
      ['Weapon', makeItem('Sentient Bow', 'Weapon')],
      ['Offhand', null],
      ['Trinket', makeItem('Minor Artifact Trinket', 'Trinket', true)],
    ]);
    const filigree = {
      weapon: [{ name: 'Celerity: Dexterity', rare: true }, { name: 'Wind: Doublestrike', rare: false }],
      artifact: [{ name: 'Vigor: Constitution', rare: false }],
    };

    expect(forumBuildText(build({ slots, filigree }))).toContain(
      '[LIST]\n'
      + '[*][B]Weapon:[/B] Sentient Bow\n'
      + '[LIST]\n[*]Filigree: Celerity: Dexterity (Rare)\n[*]Filigree: Wind: Doublestrike\n[/LIST]\n'
      + '[*][B]Trinket:[/B] Minor Artifact Trinket\n'
      + '[LIST]\n[*]Filigree: Vigor: Constitution\n[/LIST]\n'
      + '[/LIST]\n');
  });

  it('uses whichever link it is given: a short link or the long ?b= URL, brackets encoded', () => {
    expect(forumBuildText(build({ url: 'https://example.test/build/shrt1234' })))
      .toContain('[URL=https://example.test/build/shrt1234]Open in DDO Gear Planner[/URL]');
    expect(forumBuildText(build({ url: 'https://example.test/?b=z1.a[b]c' })))
      .toContain('[URL=https://example.test/?b=z1.a%5Bb%5Dc]Open in DDO Gear Planner[/URL]');
  });

  it('escapes brackets and line breaks that would break the BBCode', () => {
    const slots = new Map<string, Item | null>([['Ring1', makeItem('Ring of [B]old', 'Ring')]]);

    const text = forumBuildText(build({ name: 'My [URL=x]build[/URL]\nv2', goalPackages: [{ name: 'Melee', without: ['[B]Deception'] }], otherGoals: ['[I]Dodge'], slots }));

    expect(text).toContain('[B]My [PLAIN][[/PLAIN]URL=x]build[PLAIN][[/PLAIN]/URL] v2[/B]\n');
    expect(text).toContain('[B]Goals:[/B] Melee (without [PLAIN][[/PLAIN]B]Deception)\n');
    expect(text).toContain('[B]Also tracking:[/B] [PLAIN][[/PLAIN]I]Dodge\n');
    expect(text).toContain('[*][B]Ring1:[/B] Ring of [PLAIN][[/PLAIN]B]old\n');
  });
});

describe('escapeBbCode', () => {
  it('leaves text with no opening bracket alone', () => {
    expect(escapeBbCode('Sword of Shadow +5] :)')).toBe('Sword of Shadow +5] :)');
  });

  it('shows every opening bracket as written', () => {
    expect(escapeBbCode('[[b]]')).toBe('[PLAIN][[/PLAIN][PLAIN][[/PLAIN]b]]');
  });
});
