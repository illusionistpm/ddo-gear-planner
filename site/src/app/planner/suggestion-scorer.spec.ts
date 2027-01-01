import { AffixPackagesService } from '../affixes/affix-packages.service';
import { Affix } from '../affixes/affix';
import { AffixService } from '../affixes/affix.service';
import { TestBed } from '@angular/core/testing';

import { GearDbService } from '../gear/gear-db.service';
import { QuestService } from '../gear/quest.service';
import { CraftableInit } from '../gear/game-data-types';
import { Item } from '../gear/item';
import { EquippedService } from './equipped.service';
import { FiltersService } from './filters.service';
import { DAMAGE_PERCENT_PER_POINT, itemReachableBest, RARE_NEED_FACTOR, withSuggestedCrafting } from './suggestion-scorer';

function makeItem(name: string, slot: string, affixes: Array<{ name: string; type: string; value: number }>,
                  options: { sets?: string[]; artifact?: boolean } = {}) {
  return new Item({
    name, slot, type: 'Trinket items', ml: 30, affixes, sets: options.sets ?? [], url: '/page/' + name,
    crafting: [], quests: [], artifact: options.artifact ?? false,
  });
}

describe('EquippedService.getSuggestionScorer', () => {
  let equipped: EquippedService;
  let gearDB: GearDbService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    gearDB = TestBed.inject(GearDbService);
    equipped = TestBed.inject(EquippedService);
  });

  /** A real item in `slot` whose only augment slot is a Yellow one, carrying no Speed of its own. */
  function itemWithOnlyYellowSlot(slot: string): Item {
    const item = (gearDB.getFilteredGearBySlot(slot) ?? []).find(candidate =>
      (candidate.crafting ?? []).map(c => c.name).join('|') === 'Yellow Augment Slot'
      && !candidate.affixes.some(affix => affix.name === 'Speed'));
    expect(item).toBeTruthy();
    return new Item(item!);
  }

  /**
   * Specs about what goes in a candidate's crafting, on a near-empty build: there its Colorless and
   * coloured slots would be left empty, since the open slots will bring more.
   */
  const ALONE = { deferGenericCrafting: false };

  /** Fills every accessory and armor slot but `except` with an item that gives nothing tracked. */
  function settleAllBut(...except: string[]) {
    for (const slot of ['Armor', 'Belt', 'Boots', 'Bracers', 'Cloak', 'Gloves', 'Goggles', 'Helm', 'Necklace', 'Ring1', 'Ring2', 'Trinket']) {
      if (!except.includes(slot) && !equipped.getSlotsSnapshot().get(slot)) {
        equipped.set(makeItem(`Plain ${slot}`, slot, []));
      }
    }
  }

  const fastBoots = () => makeItem('Fast Boots', 'Boots', [{ name: 'Speed', type: 'Enhancement', value: 30 }]);
  const plainArtifact = () => makeItem('Plain Artifact', 'Trinket', [], { artifact: true });

  it('scores what a candidate adds to tracked affixes, and nothing for untracked ones', () => {
    equipped.setImportantAffixes(['Doublestrike']);
    // Equipped, so the assumed artifact's Yellow slot (a Doublestrike Topaz) doesn't cover it already.
    equipped.set(plainArtifact());
    const score = equipped.getSuggestionScorer('Boots');

    expect(score(makeItem('Striking Boots', 'Boots', [{ name: 'Doublestrike', type: 'Enhancement', value: 15 }]))).toBeGreaterThan(0);
    expect(score(makeItem('Seeking Boots', 'Boots', [{ name: 'Seeker', type: 'Enhancement', value: 15 }]))).toBe(0);
  });

  it('values a percentage bonus by the points it adds, as one goal with the points (#382)', () => {
    equipped.set(plainArtifact());
    const ring = (affix: string, type: string, value: number) => makeItem(`${affix} ${value}`, 'Ring1', [{ name: affix, type, value }]);
    const options = { rareNeedFactor: 1 };

    equipped.setImportantAffixes(['False Life']);
    let score = equipped.getSuggestionScorer('Ring1', options);
    // 15% of 2,500 hit points is 375, against 14.
    expect(score(ring('False Life (%)', 'Legendary', 15)) / score(ring('False Life', 'Quality', 14))).toBeCloseTo(375 / 14);

    equipped.setImportantAffixes(['Armor Class']);
    score = equipped.getSuggestionScorer('Ring1', options);
    // 10% of 150 Armor Class is 15; of a tank's 400, 40.
    expect(score(ring('Armor Class (%)', 'Artifact', 10)) / score(ring('Armor Class', 'Quality', 3))).toBeCloseTo(15 / 3);
    equipped.setImportantAffixes(['Armor Class', 'Incite']);
    score = equipped.getSuggestionScorer('Ring1', options);
    expect(score(ring('Armor Class (%)', 'Artifact', 10)) / score(ring('Armor Class', 'Quality', 3))).toBeCloseTo(40 / 3);
  });

  it("values +15% hit points about as much as the best Constitution or Strength (goal-scale.ts)", () => {
    equipped.set(plainArtifact());
    equipped.setImportantAffixes(['False Life', 'Constitution', 'Strength']);
    const score = equipped.getSuggestionScorer('Ring1');
    const ring = (affix: string, type: string, value: number) => makeItem(`${affix} ${value}`, 'Ring1', [{ name: affix, type, value }]);
    const hitPoints = score(ring('False Life (%)', 'Legendary', 15));
    // About 375 hit points against 250 for +15 Constitution, but Constitution is measured against the
    // best gear can reach (39, not 61 with filigree), so it scores a little higher. See PERCENT_GOAL_WEIGHTS.
    for (const attribute of ['Constitution', 'Strength']) {
      expect(hitPoints).toBeGreaterThan(0.9 * score(ring(attribute, 'Enhancement', 15)));
    }
  });

  it('gives nothing for a bonus type the player ignores', () => {
    equipped.setImportantAffixes(['Doublestrike']);
    equipped.set(plainArtifact());
    equipped.addExternalAffixIgnored('Doublestrike', 'Enhancement', 'Not worth chasing');

    expect(equipped.getSuggestionScorer('Boots')(
      makeItem('Striking Boots', 'Boots', [{ name: 'Doublestrike', type: 'Enhancement', value: 15 }]))).toBe(0);
  });

  it('assumes a minor artifact, with its Yellow slot, until one is equipped', () => {
    equipped.setImportantAffixes(['Speed']);
    // An artifact's Yellow slot could hold a Topaz of Striding, so Speed on an item adds nothing.
    expect(equipped.getSuggestionScorer('Boots')(fastBoots())).toBe(0);

    equipped.set(plainArtifact());
    expect(equipped.getSuggestionScorer('Boots')(fastBoots())).toBeGreaterThan(0);
  });

  it('does not credit a candidate for what an equipped item\'s open augment slot can carry', () => {
    equipped.setImportantAffixes(['Speed']);
    equipped.set(plainArtifact());
    equipped.set(itemWithOnlyYellowSlot('Belt'));

    expect(equipped.getSuggestionScorer('Boots')(fastBoots())).toBe(0);
  });

  it('credits a candidate\'s own empty augment slots with what they could carry', () => {
    equipped.setImportantAffixes(['Speed']);
    equipped.set(plainArtifact());

    expect(equipped.getSuggestionScorer('Belt')(itemWithOnlyYellowSlot('Belt'))).toBeGreaterThan(0);
  });

  it('credits a set-granting crafting slot with the set bonus its piece would unlock', () => {
    const lostPurposeHelm = (gearDB.getFilteredGearBySlot('Helm') ?? [])
      .find(item => (item.crafting ?? []).some(c => c.name === 'Legendary Lost Purpose'));
    expect(lostPurposeHelm).toBeTruthy();
    const set = 'Legendary Forbidden Knowledge';
    const bonus = gearDB.getSetBonus(set, 3).find(affix => affix.type === 'Profane');
    expect(bonus).toBeTruthy();
    equipped.setImportantAffixes([bonus!.name]);
    equipped.set(plainArtifact());
    const without = equipped.getSuggestionScorer('Helm')(lostPurposeHelm!);

    equipped.set(makeItem('Piece One', 'Bracers', [], { sets: [set] }));
    equipped.set(makeItem('Piece Two', 'Belt', [], { sets: [set] }));
    const withTwoPieces = equipped.getSuggestionScorer('Helm')(lostPurposeHelm!);

    expect(withTwoPieces).toBeGreaterThan(without);
  });

  it('says what it would put in a candidate\'s empty crafting slots, and shows it on a copy', () => {
    equipped.setImportantAffixes(['Speed']);
    equipped.set(plainArtifact());
    const belt = itemWithOnlyYellowSlot('Belt');
    const crafts = equipped.getSuggestionScorer('Belt', ALONE).suggestedCrafting(belt);

    expect(crafts.length).toBe(1);
    expect(crafts[0].option.affixes.some(affix => affix.name === 'Speed' && affix.value === 30)).toBe(true);
    const preview = withSuggestedCrafting(belt, crafts);
    expect(preview.crafting![0].selected).toBe(crafts[0].option);
    expect(belt.crafting![0].selected?.affixes.length ?? 0).toBe(0);
  });

  it('leaves raid-only crafting out of what it suggests while raid items are hidden', () => {
    // Spell Focus Mastery's best Woeful options are Wicked Viktranium crafting, whose recipes take raid drops.
    equipped.setImportantAffixes(['Spell Focus Mastery']);
    equipped.set(plainArtifact());
    const dagger = (gearDB.getFilteredGearBySlot('Weapon') ?? []).find(item => item.name === 'Legendary Calamitous Dagger');
    expect(dagger).toBeTruthy();
    const quests = TestBed.inject(QuestService);
    const suggested = () => equipped.getSuggestionScorer('Weapon').suggestedCrafting(new Item(dagger!));

    expect(suggested().filter(craft => quests.isRaidOnly(craft.option.quests)).map(craft => craft.option.name))
      .toContain('Woeful: Exceptional Spell Focus Mastery');

    TestBed.inject(FiltersService).setShowRaidItems(false);
    const withoutRaids = suggested();
    expect(withoutRaids.filter(craft => quests.isRaidOnly(craft.option.quests))).toEqual([]);
    expect(withoutRaids.some(craft => craft.option.affixes.some(affix => affix.name === 'Spell Focus Mastery'))).toBe(true);
  });

  it('ranks a five-filigree-slot artifact above a one-slot one once Max Filigree Slots is tracked', () => {
    equipped.setImportantAffixes(['Speed', 'Heroic Inspiration']);
    const trinkets = gearDB.getFilteredGearBySlot('Trinket') ?? [];
    const voice = trinkets.find(item => item.name === 'Epic Voice of the Master');
    const hydra = trinkets.find(item => item.name === "The Hydra's Heart");
    expect(voice && hydra).toBeTruthy();
    const score = equipped.getSuggestionScorer('Trinket');

    expect(score(hydra!)).toBeGreaterThan(score(voice!));
  });

  it('can count the augment slots the open slots will bring, until the gear is settled', () => {
    equipped.setImportantAffixes(['Speed']);
    equipped.set(plainArtifact());
    // Off by default: players' builds agreed with it less.
    expect(equipped.getSuggestionScorer('Boots')(fastBoots())).toBeGreaterThan(0);
    // Ten open slots will bring Yellow slots of their own, for a Topaz of Striding.
    expect(equipped.getSuggestionScorer('Boots', { expectedAugments: true })(fastBoots())).toBe(0);

    settleAllBut('Boots');
    expect(equipped.getSuggestionScorer('Boots', { expectedAugments: true })(fastBoots())).toBeGreaterThan(0);
  });

  it('leaves a candidate\'s Colorless and coloured slots empty while the open slots will bring more', () => {
    // At 28-34 about a quarter of the items in each slot have a Yellow slot, so ten open slots bring two.
    TestBed.inject(FiltersService).setLevelRange(28, 34);
    equipped.setImportantAffixes(['Speed', 'Constitution', 'Dexterity', 'Strength', 'Accuracy', 'Deadly']);
    equipped.set(plainArtifact());
    const belt = itemWithOnlyYellowSlot('Belt');
    expect(equipped.getSuggestionScorer('Belt').suggestedCrafting(belt)).toEqual([]);

    settleAllBut('Belt');
    expect(equipped.getSuggestionScorer('Belt').suggestedCrafting(belt).length).toBe(1);
  });

  it('counts a need few items carry, and no augment, for more', () => {
    // Insight Dodge is on Goggles only; Enhancement Constitution is on a Colorless Diamond.
    equipped.setImportantAffixes(['Dodge', 'Constitution']);
    equipped.set(plainArtifact());
    const dodge = makeItem('Dodgy Goggles', 'Goggles', [{ name: 'Dodge', type: 'Insight', value: 7 }]);
    const constitution = makeItem('Hardy Goggles', 'Goggles', [{ name: 'Constitution', type: 'Enhancement', value: 15 }]);
    const score = equipped.getSuggestionScorer('Goggles');
    const flat = equipped.getSuggestionScorer('Goggles', { rareNeedFactor: 1 });

    expect(score(dodge)).toBeCloseTo(flat(dodge) * RARE_NEED_FACTOR, 6);
    expect(flat(dodge)).toBeGreaterThan(0);
    expect(score(constitution)).toBeCloseTo(flat(constitution), 6);
  });

  /** Whether the crafting `crafts` put on `item` is crafting the planner itself allows. */
  function expectLegalCrafting(item: Item, crafts: ReturnType<ReturnType<EquippedService['getSuggestionScorer']>['suggestedCrafting']>) {
    const crafted = withSuggestedCrafting(item, crafts);
    for (const { index } of crafts) {
      const craftable = crafted.crafting![index];
      expect(crafted.isCraftingSlotOpen(craftable), `${item.name}: ${craftable.name} is open`).toBe(true);
      expect(crafted.isOptionAllowed(craftable.selected), `${item.name}: ${craftable.selected.name} is allowed`).toBe(true);
    }
  }

  it('fills only the augment slot a Legendary Alchemical Tier 3 opens, of Tier 1\'s or Tier 2\'s element', () => {
    const packages = TestBed.inject(AffixPackagesService);
    const alchemical = (gearDB.getFilteredGearBySlot('Weapon') ?? []).filter(item => item.name.startsWith('Legendary Alchemical'));
    expect(alchemical.length).toBeGreaterThan(0);
    for (const profile of [['Basic', 'Melee'], ['Basic', 'Caster']]) {
      const tracked = new Set<string>(['Strength', 'Intelligence']);
      profile.forEach(name => packages.packages.get(name)?.forEach(affix => tracked.add(affix)));
      packages.spellpowerPackages.get('Fire')?.forEach(affix => tracked.add(affix));
      equipped.setImportantAffixes([...tracked]);
      const scorer = equipped.getSuggestionScorer('Weapon');
      for (const item of alchemical) {
        const crafts = scorer.suggestedCrafting(item);
        expectLegalCrafting(item, crafts);
        const slotsFilled = crafts.filter(craft => /^(Green|Orange|Purple) Augment Slot$/.test(item.crafting![craft.index].name));
        expect(slotsFilled.length).toBeLessThanOrEqual(1);
      }
    }
  });

  it('keeps Tier 1 or Tier 2 free for the element of a Tier 3 it chose first', () => {
    const TIERS = ['Legendary Alchemical Tier 1', 'Legendary Alchemical Tier 2'];
    const option = (element: string, affix: string, value: number, extra: object = {}) => ({
      name: `${element}: ${affix}`, element, affixes: [{ name: affix, type: 'Alchemical', value }], ...extra,
    });
    // Tier 3's Air option, with the Orange slot it opens, is the prize; Tiers 1 and 2 have no Air.
    const item = new Item({
      name: 'Test Alchemical Sword', slot: 'Weapon', type: 'Long Swords', ml: 29, url: '/page/Test',
      crafting: [
        { name: TIERS[0], options: [option('Fire', 'Strength', 3), option('Earth', 'Strength', 2)] },
        { name: TIERS[1], options: [option('Fire', 'Constitution', 3), option('Earth', 'Constitution', 2)] },
        { name: 'Legendary Alchemical Tier 3', options: [
          option('Air', 'Dexterity', 3, { elementFrom: TIERS, addsCrafting: ['Orange Augment Slot'] }),
          option('Fire', 'Wisdom', 1, { elementFrom: TIERS }),
        ] },
        { name: 'Orange Augment Slot', options: [{ name: 'Orange Gem', affixes: [{ name: 'Charisma', type: 'Insight', value: 10 }] }] },
      ],
    });
    equipped.setImportantAffixes(['Strength', 'Constitution', 'Dexterity', 'Wisdom', 'Charisma']);
    equipped.set(plainArtifact());
    const crafts = equipped.getSuggestionScorer('Weapon').suggestedCrafting(item);

    expectLegalCrafting(item, crafts);
    const chosen = crafts.map(craft => craft.option.name);
    expect(chosen).toContain('Air: Dexterity');
    expect(chosen).toContain('Orange Gem');
    // One tier stays empty, to be crafted Air.
    expect(chosen.filter(name => name.includes('Strength') || name.includes('Constitution')).length).toBe(1);
  });

  it('credits a weapon\'s [W] for a build that fights with weapons, and only for one', () => {
    const sword = (w: number) => new Item({
      name: `Sword ${w}`, slot: 'Weapon', type: 'Long Swords', ml: 34, url: '/page/Sword',
      affixes: [{ name: 'Doublestrike', type: 'Enhancement', value: 10 }], damage: { w, dice: '1d8+2' },
    });

    equipped.setImportantAffixes(['Doublestrike']);
    let score = equipped.getSuggestionScorer('Weapon');
    // One [W] is worth about as much as a full affix (Doublestrike 10 of ~46 is about 0.2).
    expect(score(sword(6.3)) - score(sword(4.8))).toBeGreaterThan(1);

    equipped.setImportantAffixes(['Combustion', 'Fire Lore']);
    score = equipped.getSuggestionScorer('Weapon');
    expect(score(sword(6.3))).toBe(score(sword(4.8)));
  });

  it('counts the bonus inside a weapon\'s brackets, which its [W] multiplies', () => {
    const sword = (dice: string) => new Item({
      name: `Sword ${dice}`, slot: 'Weapon', type: 'Bastard Swords', ml: 34, url: '/page/Sword', damage: { w: 5.8, dice },
    });
    equipped.setImportantAffixes(['Doublestrike']);
    const score = equipped.getSuggestionScorer('Weapon');

    // Legendary Cataclysmic over Legendary Calamitous: 5.8 more damage a hit.
    expect(score(sword('1d10+3'))).toBeGreaterThan(score(sword('1d10+2')));
    // The die itself doesn't count: weapon types aren't ranked by it.
    expect(score(sword('2d6+2'))).toBe(score(sword('1d10+2')));
  });

  it('never lifts a weapon over a shield in the Offhand for its [W]', () => {
    const doublestrike = [{ name: 'Doublestrike', type: 'Enhancement', value: 10 }];
    const shield = new Item({ name: 'Shield', slot: 'Offhand', type: 'Large shields', ml: 34, url: '/page/Shield', affixes: doublestrike });
    const weapon = new Item({
      name: 'Sword', slot: 'Weapon', type: 'Long Swords', ml: 34, url: '/page/Sword', affixes: doublestrike, damage: { w: 6.3, dice: '1d8+2' },
    });
    equipped.setImportantAffixes(['Doublestrike']);
    const score = equipped.getSuggestionScorer('Offhand');

    expect(score(weapon)).toBeLessThanOrEqual(score(shield));
  });

  describe('the value of a point', () => {
    /** Boots carrying one bonus, on a build with nothing left to augment, so the score is the bonus alone. */
    function bootsScore(name: string, type: string, value: number, options = {}) {
      settleAllBut('Boots');
      equipped.set(plainArtifact());
      const score = equipped.getSuggestionScorer('Boots', { rareNeedFactor: 1, ...options });
      return score(makeItem(`${name} Boots`, 'Boots', [{ name, type, value }]));
    }

    it('measures an affix against the best gear can reach, not the best with filigree', () => {
      equipped.setImportantAffixes(['Constitution']);
      const reachable = itemReachableBest(gearDB, 'Constitution');
      expect(reachable).toBeLessThan(gearDB.getBestValueForAffix('Constitution'));

      // No item carries a Filigree or Filigree Set bonus, so they no longer dilute what an item's is worth.
      expect(bootsScore('Constitution', 'Insight', 5) / bootsScore('Constitution', 'Insight', 5, { filigreeInBest: true }))
        .toBeCloseTo(gearDB.getBestValueForAffix('Constitution') / reachable, 5);
    });

    it('values affixes that scale weapon damage at the damage they add: 1% of damage is a point of Strength', () => {
      equipped.setImportantAffixes(['Strength', 'Deadly', 'Seeker', 'Melee Power', 'Doublestrike']);
      const strength = bootsScore('Strength', 'Insight', 4);

      // Deadly is 1 damage a hit, 1%.
      expect(bootsScore('Deadly', 'Insight', 4)).toBeCloseTo(strength, 5);
      // Melee Power multiplies a hit by (1 + power / 100), so a point adds less the more the build has: ~0.29%.
      expect(bootsScore('Melee Power', 'Profane', 14)).toBeCloseTo(strength * 14 * DAMAGE_PERCENT_PER_POINT.get('Melee Power')! / 4, 5);
      expect(bootsScore('Seeker', 'Insight', 4) / strength).toBeCloseTo(DAMAGE_PERCENT_PER_POINT.get('Seeker')!, 5);
      // A full Profane Melee Power gem, once a share of the 157 Melee Power filigree included, is worth 4 Strength now.
      expect(bootsScore('Melee Power', 'Profane', 14)).toBeGreaterThan(3 * bootsScore('Melee Power', 'Profane', 14, { damageAffixCredit: null, filigreeInBest: true }));
    });

    it('scores them as a share of their best, like any other affix, with no damage credit', () => {
      equipped.setImportantAffixes(['Deadly']);
      expect(bootsScore('Deadly', 'Insight', 4, { damageAffixCredit: null }))
        .toBeCloseTo(4 / itemReachableBest(gearDB, 'Deadly'), 5);
    });
  });

  describe('weapon effects', () => {
    const weapon = (name: string, effects: string[], crafting: CraftableInit[] = []) => new Item({
      name, slot: 'Weapon', type: 'Long Swords', ml: 34, url: '/page/' + name, damage: { w: 6, dice: '1d8+2' },
      affixes: effects.map(effect => ({ name: effect, type: 'Bool', value: 1 })), crafting,
    });
    const plain = () => weapon('Plain', []);

    it('counts crowd control and Legendary Green Steel effects for a build that fights with weapons', () => {
      equipped.setImportantAffixes(['Melee Power']);
      const score = equipped.getSuggestionScorer('Weapon');

      expect(score(weapon('Paralyzing', ['Legendary Paralysis']))).toBeGreaterThan(score(plain()));
      // Legendary Dust (35%) is worth more than a DC 100 crowd control effect (8%).
      expect(score(weapon('Dusty', ['Legendary Dust']))).toBeGreaterThan(score(weapon('Paralyzing', ['Legendary Paralysis'])));
      // Fixed damage isn't listed, so it's worth nothing.
      expect(score(weapon('Flaming', ['Flaming']))).toBe(score(plain()));
    });

    it('counts magical effects for a caster, and physical ones only for a build that fights with weapons', () => {
      equipped.setImportantAffixes(['Fire Spell Power']);
      const score = equipped.getSuggestionScorer('Weapon');

      expect(score(weapon('Ashen', ['Legendary Ash']))).toBeGreaterThan(score(plain()));
      expect(score(weapon('Dusty', ['Legendary Dust']))).toBe(score(plain()));
      // Vulnerable from weapon hits needs a build that lands them; Vacuum's comes from spells too.
      expect(score(weapon('Frostbitten', ['Frostbite']))).toBe(score(plain()));
      expect(score(weapon('Vacuum', ['Legendary Vacuum']))).toBeGreaterThan(score(plain()));
    });

    it('values Armor Destruction as the Armor-Piercing and Accuracy it comes to, for builds tracking them', () => {
      equipped.setImportantAffixes(['Melee Power', 'Armor-Piercing', 'Accuracy']);
      let score = equipped.getSuggestionScorer('Weapon');
      const improved = score(weapon('Improved', ['Improved Destruction']));
      expect(improved).toBeGreaterThan(score(weapon('Destruction', ['Destruction'])));
      expect(score(weapon('Destruction', ['Destruction']))).toBeGreaterThan(score(plain()));
      // The same debuff: the better one counts, once.
      expect(score(weapon('Both', ['Improved Destruction', 'Destruction']))).toBe(improved);

      equipped.setImportantAffixes(['Melee Power']);
      score = equipped.getSuggestionScorer('Weapon');
      expect(score(weapon('Improved', ['Improved Destruction']))).toBe(score(plain()));
    });

    it('counts effects that don\'t stack once', () => {
      equipped.setImportantAffixes(['Melee Power']);
      const score = equipped.getSuggestionScorer('Weapon');

      expect(score(weapon('Twice Vulnerable', ['Legendary Vacuum', 'Frostbite']))).toBe(score(weapon('Vulnerable', ['Legendary Vacuum'])));
    });

    it('counts them only in the Weapon slot, so an Offhand weapon doesn\'t outrank a shield for them', () => {
      equipped.setImportantAffixes(['Melee Power']);
      const shield = new Item({ name: 'Shield', slot: 'Offhand', type: 'Large shields', ml: 34, url: '/page/Shield' });

      expect(equipped.getSuggestionScorer('Offhand')(weapon('Dusty', ['Legendary Dust']))).toBeLessThanOrEqual(
        equipped.getSuggestionScorer('Offhand')(shield));
    });

    it('fills a crafting slot with the option that grants an effect', () => {
      equipped.setImportantAffixes(['Melee Power']);
      const item = weapon('Craftable', [], [{ name: 'Test Slot', options: [
        { name: 'Paralysis', affixes: [{ name: 'Legendary Paralysis', type: 'Bool', value: 1 }] },
        { name: 'Flames', affixes: [{ name: 'Flaming', type: 'Bool', value: 1 }] },
      ] }]);

      expect(equipped.getSuggestionScorer('Weapon').suggestedCrafting(item).map(craft => craft.option.name)).toEqual(['Paralysis']);
    });
  });

  it('scores nothing when no affix is tracked', () => {
    equipped.setImportantAffixes([]);
    expect(equipped.getSuggestionScorer('Boots')(fastBoots())).toBe(0);
  });

  it('fills a candidate\'s crafting best first, so one slot never takes a bonus another slot outranks', () => {
    // The Mask of the Killer's Miserable slot offers Stunning +17 and its Blue slot Stunning +18,
    // both Enhancement. Slot by slot, Miserable took the +17 and Blue then outranked it.
    TestBed.inject(FiltersService).setLevelRange(30, 36);
    equipped.setImportantAffixes(['Stunning', 'Magical Sheltering', 'Constitution']);
    const mask = gearDB.findGearBySlot('Helm', 'The Mask of the Killer')!;

    const crafts = equipped.getSuggestionScorer('Helm', ALONE).suggestedCrafting(mask);
    const stunning = crafts.filter(craft => craft.option.affixes.some(affix => affix.name === 'Stunning'));

    expect(stunning.map(craft => craft.option.affixes.find(affix => affix.name === 'Stunning')!.value)).toEqual([18]);
    expect(crafts.map(craft => craft.index)).toEqual([...crafts.map(craft => craft.index)].sort((a, b) => a - b));
  });

  it('suggests no crafting the same item\'s other bonuses outrank', () => {
    // Legendary Agony's Eyes took Globe of Cursed Blood (+8 to every ability) first, then +15
    // Strength and +15 Constitution elsewhere, which left the Globe doing nothing.
    TestBed.inject(FiltersService).setLevelRange(30, 36);
    const packages = TestBed.inject(AffixPackagesService).packages;
    // A melee build's goals from the start page. Slot first, the Globe was outranked on 14 artifacts.
    equipped.setImportantAffixes([...packages.get('Basic')!, ...packages.get('Melee')!, 'Strength', 'Legendary Dust']);
    const tracked = Array.from(equipped.getImportantAffixes());
    const affixSvc = TestBed.inject(AffixService);
    const flat = (affixes: ReadonlyArray<Affix>) => affixSvc.flattenAffixGroups(affixes, true).filter(affix => tracked.includes(affix.name));

    for (const slot of gearDB.getSlots()) {
      const scorer = equipped.getSuggestionScorer(slot);
      for (const item of (gearDB.getFilteredGearBySlot(slot) ?? []).filter(candidate => candidate.artifact)) {
        const crafts = scorer.suggestedCrafting(item);
        for (const craft of crafts.filter(candidate => !candidate.option.set)) {
          const rest = [...item.affixes, ...crafts.filter(other => other !== craft).flatMap(other => other.option.affixes)];
          const best = (name: string, type: string) => Math.max(0, ...flat(rest)
            .filter(affix => affix.name === name && affix.type === type).map(affix => Number(affix.value)));
          const earns = flat(craft.option.affixes).some(affix => Number(affix.value) > best(affix.name, affix.type));
          expect(earns, `${item.name}: ${craft.option.name}`).toBe(true);
        }
      }
    }
  });
});
