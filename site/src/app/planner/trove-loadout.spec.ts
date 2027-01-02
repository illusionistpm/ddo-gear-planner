import { TestBed } from '@angular/core/testing';

import { AffixService } from '../affixes/affix.service';
import { QueryParamsService } from '../build/query-params.service';
import { FiligreeDbService } from '../gear/filigree-db.service';
import { GearDbService } from '../gear/gear-db.service';
import { EquippedService } from './equipped.service';
import { wornLoadoutData } from './worn-loadout.service';
import { TroveWornItem } from './trove-json';
import { LoadoutData, describedBonuses, filigreeChoiceFor, filigreeIndex, translateWornLoadout } from './trove-loadout';

/** Items as Dungeon Helper 5's Trove plugin describes them (trimmed from a real character's file). */
function worn(slot: string, name: string, rest: Partial<TroveWornItem> = {}): TroveWornItem {
  return { character: 'Khalarim', account: 'HASH', slot, name, augments: [], filigrees: [], ...rest };
}

const greenSteelGloves = worn('Hands', 'Legendary Green Steel Weave Gloves', {
  minimumLevel: 26,
  augments: [
    {
      socket: 'Insert a Tier 1 Green Steel Equipment Augment here!',
      name: 'Green Steel Augment (Equipment, Tier 1, fire escalation ethereal)',
      description: 'Maximum Spell Points (151 Profane)\\nDisableDevice (22 Competence)\\nRepair (22 Competence)\\nSearch (22 Competence)\\nSpellcraft (22 Competence)\\n'
    },
    {
      socket: 'Green Steel Tier 2 Equipment Slot',
      name: 'Green Steel Augment (Equipment, Tier 2, fire escalation ethereal)',
      description: 'Maximum Spell Points (151 Insight)\\nDisableDevice (11 Insight)\\nRepair (11 Insight)\\nSearch (11 Insight)\\nSpellcraft (11 Insight)\\n'
    },
    {
      socket: 'Green Steel Tier 3 Equipment Slot',
      name: 'Green Steel Augment (Equipment, Tier 3, negative escalation ethereal)',
      description: 'Maximum Spell Points (75 Quality)\\nDisableDevice (6 Quality)\\nRepair (6 Quality)\\nSearch (6 Quality)\\nSpellcraft (6 Quality)\\n'
    }
  ]
});

const heartshard = worn('Trinket', 'Legendary Heartshard', {
  minimumLevel: 34,
  augments: [
    { socket: 'Lamordia: Melancholic Slot', name: 'Melancholic: Force Spell Crit Damage' },
    { socket: 'Colorless Augment Slot', name: 'The Master\'s Gift' },
    { socket: 'Sun Augment Slot', name: 'Solar Gem of Sneak Attack Dice (Legendary)' }
  ]
});

const helm = worn('Head', 'Legendary University Sentry\'s Helm', {
  minimumLevel: 32,
  setBonus: 'Legendary Delight of the Devourer',
  // A Green slot takes blue and yellow augments too.
  augments: [{ socket: 'Green Augment Slot', name: 'Legendary Undying Sapphire' }]
});

const crossbow = worn('Main Hand', 'Dinosaur Bone Light Crossbow', {
  minimumLevel: 31,
  augments: [
    { socket: 'Isle of Dread: Fang Slot (Weapon)', name: 'Meltfang' },
    { socket: 'Isle of Dread: Claw Slot (Weapon)', name: 'Iridiscent Claw: Force' }
  ],
  filigrees: ['Elemental Avatar: Electric Spellpower (Rare)', 'Treachery:  Intelligence', 'Eye of the Beholder/Inevitable Grave: Intelligence',
    null, 'Nothing Like This: Dexterity']
});

/** Random loot's name, and what it does: Essence Crafted, as far as the planner can tell. */
const craftedGloves = worn('Hands', 'Rapid 15 Gloves of Resistance 11', {
  minimumLevel: 32,
  sockets: ['Yellow Augment Slot', 'Colorless Augment Slot'],
  augments: [{ socket: 'Colorless Augment Slot', name: 'Diamond of Dexterity +11' }],
  effects: ['Insightful Strength +6', 'Resistance +11', 'Melee Alacrity +15%', 'Symphony of the Fey']
});

/** Sealed in Fire's power, unsealed, is only one of its effects. */
const sealedInFire = worn('Main Hand', 'Maw, the Dracolich\'s Bite', {
  minimumLevel: 33,
  effects: ['Deadly Blades', 'Increased Critical Threat Multiplier', 'Legendary Dust', 'Symphony of the Fey', '+15 Enhancement Bonus',
    'Legendary Paralysis', 'Legendary Armor-Piercing +5', 'Sealed in Fire']
});

const artifact = worn('Second Finger', 'The Theurgy of Spring', {
  minimumLevel: 33,
  minorArtifact: true,
  augments: [{ socket: 'Yellow Augment Slot', name: 'Topaz of Spell Penetration +9' }],
  filigrees: ['Elemental Avatar: Wisdom (Rare)']
});

describe('translateWornLoadout', () => {
  let data: LoadoutData;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    data = wornLoadoutData(TestBed.inject(GearDbService), TestBed.inject(AffixService), TestBed.inject(FiligreeDbService));
  });

  it('puts each item in the planner\'s slot for it, a ring by its finger', () => {
    const result = translateWornLoadout([worn('First Finger', 'Legendary Ring of the Unlocked Mind'), artifact, heartshard,
      worn('Cosmetic Armor', 'Fancy Outfit')], data);

    expect(result.params['Ring1']).toBe('Legendary Ring of the Unlocked Mind');
    expect(result.params['Ring2']).toBe('The Theurgy of Spring');
    expect(result.params['Trinket']).toBe('Legendary Heartshard');
    expect(result.items).toBe(3);
  });

  it('puts a ring on the first finger free when the file doesn\'t say which', () => {
    const either = 'First Finger or Second Finger';
    const result = translateWornLoadout([worn(either, 'Legendary Ring of the Unlocked Mind'), worn(either, 'The Theurgy of Spring')], data);

    expect(result.params['Ring1']).toBe('Legendary Ring of the Unlocked Mind');
    expect(result.params['Ring2']).toBe('The Theurgy of Spring');
  });

  it('names what isn\'t in the planner\'s item list', () => {
    const result = translateWornLoadout([worn('Hands', 'Rapid 15 Gloves of Resistance 11')], data);

    expect(result.params['Gloves']).toBeUndefined();
    expect(result.missed).toEqual(['Gloves: Rapid 15 Gloves of Resistance 11 (not in the planner\'s item list)']);
  });

  it('reads an item it has no name for as Essence Crafted, from its effects and its augment slots', () => {
    const { params, missed, pieces } = translateWornLoadout([craftedGloves], data);

    expect(missed).toEqual([]);
    expect(params['Gloves']).toBe('Essence Crafting Gloves');
    expect(params['ml_Gloves']).toBe('32');
    expect(crafting(params)).toEqual([
      'Gloves / Prefix / Melee Alacrity15',
      'Gloves / Suffix / Resistance11',
      'Gloves / Extra / Strength6',
      'Gloves / Augment Slot 1 / Yellow Augment Slot (empty)',
      'Gloves / Augment Slot 2 / Colorless Augment Slot: Diamond of Dexterity +11'
    ]);
    expect(pieces).toBe(4);
  });

  it('reads what Sealed in Fire unsealed from the effects', () => {
    const { params, missed } = translateWornLoadout([sealedInFire], data);

    expect(missed).toEqual([]);
    expect(crafting(params)).toEqual(['Weapon / Sealed in Fire / Legendary Dust1']);
  });

  it('matches Green Steel augments by the bonuses they list', () => {
    const { params, missed } = translateWornLoadout([greenSteelGloves], data);

    expect(missed).toEqual([]);
    expect(crafting(params)).toEqual([
      'Gloves / T1 (Equipment) / Wizardry151|Astute Skills Bonus22|Spellcraft22',
      'Gloves / T2 (Equipment) / Wizardry151|Astute Skills Bonus11|Spellcraft11',
      'Gloves / T3 (Equipment) / Wizardry75|Astute Skills Bonus6|Spellcraft6'
    ]);
  });

  it('translates Lamordia, Isle of Dread and set upgrade slots, and any augment a slot takes', () => {
    const { params, missed } = translateWornLoadout([heartshard, helm, crossbow], data);

    expect(crafting(params)).toEqual([
      'Trinket / Melancholic (Accessory) / Melancholic Force Spell Crit Damage (legendary)',
      'Trinket / Sun Augment Slot / Solar Gem of Sneak Attack Dice (Legendary)',
      'Trinket / Colorless Augment Slot / The Master\'s Gift',
      'Helm / Legendary Lost Purpose / Legendary Delight of the Devourer',
      'Helm / Green Augment Slot / Legendary Undying Sapphire',
      'Weapon / Claw (Weapon) / Iridiscent Claw: Force',
      'Weapon / Fang (Weapon) / Meltfang'
    ]);
    expect(missed).toEqual(['Dinosaur Bone Light Crossbow: Nothing Like This: Dexterity']);
  });

  it('slots the weapon\'s and the artifact\'s filigrees, with how many slots each has open', () => {
    const { params } = translateWornLoadout([crossbow, artifact], data);

    expect(JSON.parse(params['filigree'])).toEqual({
      w: [['Elemental Avatar: Electric Spell Power', 1], ['Treachery: Intelligence'], ['Eye of the Beholder/The Inevitable Grave: Intelligence']],
      a: [['Elemental Avatar: Wisdom', 1]],
      wu: 5,
      au: 1
    });
  });

  it('makes a build the planner loads as it was worn', () => {
    const { params } = translateWornLoadout([craftedGloves, sealedInFire, heartshard, helm, crossbow, artifact], data);
    const equipped = TestBed.inject(EquippedService);
    const queryParams = TestBed.inject(QueryParamsService);

    queryParams.applyDecodedBuildParams(params);

    const written = queryParams.getCombinedParams() as Record<string, string>;
    expect(crafting(written).sort()).toEqual(crafting(params).sort());
    expect(written['filigree']).toBe(params['filigree']);
    expect(equipped.getSlotsSnapshot().get('Ring2')?.name).toBe('The Theurgy of Spring');
  });
});

describe('describedBonuses', () => {
  const data = { canonicalAffix: (name: string) => name };

  it('reads each line\'s bonus, splitting run-together names', () => {
    expect(describedBonuses('Maximum Spell Points (151 Profane)\\nDisableDevice (22 Competence)\\n', data)).toEqual([
      { name: 'Wizardry', value: 151, type: 'Profane' },
      { name: 'Disable Device', value: 22, type: 'Competence' }
    ]);
  });

  it('is null for a description that isn\'t a list of bonuses', () => {
    expect(describedBonuses('Slotted Effect: Your attacks deal Fire damage.', data)).toBeNull();
  });
});

describe('filigreeChoiceFor', () => {
  const index = filigreeIndex(['Elemental Avatar: Electric Spell Power', 'Eye of the Beholder/The Inevitable Grave: Intelligence']);

  it('reads the rare copy, and the game\'s spellings of the names', () => {
    expect(filigreeChoiceFor('Elemental Avatar: Electric Spellpower (Rare)', index))
      .toEqual({ name: 'Elemental Avatar: Electric Spell Power', rare: true });
    expect(filigreeChoiceFor('Eye of the Beholder/Inevitable Grave:  Intelligence', index))
      .toEqual({ name: 'Eye of the Beholder/The Inevitable Grave: Intelligence', rare: false });
  });

  it('is undefined for one the data doesn\'t have', () => {
    expect(filigreeChoiceFor('Nothing Like This: Dexterity', index)).toBeUndefined();
  });
});

/** The crafting a build's params choose, as "slot / system / selected", in order. */
function crafting(params: Record<string, string>): string[] {
  const chosen: string[] = [];
  for (let index = 0; params[`craft_${index}_slot`]; index++) {
    chosen.push(`${params[`craft_${index}_slot`]} / ${params[`craft_${index}_system`]} / ${params[`craft_${index}_selected`]}`);
  }
  return chosen;
}
