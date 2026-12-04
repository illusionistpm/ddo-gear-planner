import { TestBed } from '@angular/core/testing';

import { EquippedService } from './equipped.service';
import { AffixAvailabilityService } from '../affixes/affix-availability.service';
import { Item } from '../gear/item';
import { QueryParamsService } from '../build/query-params.service';
import { FiltersService } from './filters.service';
import { Affix } from '../affixes/affix';
import { AffixRank } from '../affixes/affix-rank.enum';
import { AffixService } from '../affixes/affix.service';
import { AffixUiService } from '../affixes/affix-ui.service';
import { CraftableOption } from '../gear/craftable-option';
import { Craftable } from '../gear/craftable';
import { ItemBonusService } from '../gear/item-bonus.service';
import { ItemBonusSettingsService } from './item-bonus-settings.service';
import { GearDbService } from '../gear/gear-db.service';

function makeParamsAdapter(record: Record<string, unknown>) {
  return {
    keys: Object.keys(record),
    get: (key: string) => {
      const value = record[key];
      return Array.isArray(value) ? (value[0] ?? null) : ((value as string | null | undefined) ?? null);
    },
    getAll: (key: string) => {
      const value = record[key];
      return Array.isArray(value) ? value : (value === undefined ? [] : [value as string]);
    }
  };
}

function makeItem(name: string, slot: string, type: string, affixes: Array<any> = [], sets: Array<string> = []) {
  return new Item({
    name,
    slot,
    type,
    ml: 1,
    affixes,
    sets,
    url: '/page/' + name.replace(/ /g, '_'),
    crafting: [],
    quests: [],
    artifact: false,
  });
}

describe('EquippedService', () => {
  const viewStateKeys = [
    'ddo-gear-planner-active-tab',
    'ddo-gear-planner-tracked-affix-group-mode',
    'ddo-gear-planner-tracked-affix-collapsed'
  ];

  beforeEach(() => {
    for (const key of viewStateKeys) {
      localStorage.removeItem(key);
    }
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    for (const key of viewStateKeys) {
      localStorage.removeItem(key);
    }
  });

  it('should be created', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    expect(service).toBeTruthy();
  });

  it('drops a goal\'s opposite when it is tracked: threat increase and threat reduction', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    service.addImportantAffix('Diversion');
    expect(service.addImportantAffix('Incite')).toEqual(['Incite']);
    expect(service.isImportantAffix('Diversion')).toBe(false);

    service.addImportantAffix('Diversion');
    expect(service.isImportantAffix('Incite')).toBe(false);

    // Both at once: the later wins.
    service.setImportantAffixes([]);
    expect(service.addImportantAffixes(['Diversion', 'Melee Power', 'Incite'])).toEqual(['Melee Power', 'Incite']);
    expect(service.isImportantAffix('Diversion')).toBe(false);
  });

  it('tracks percent variants when the base affix is selected', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    expect(service.addImportantAffix('Armor Class')).toEqual(['Armor Class', 'Armor Class (%)']);
    service.addImportantAffix('False Life');

    expect(service.isImportantAffix('Armor Class')).toBe(true);
    expect(service.isImportantAffix('Armor Class (%)')).toBe(true);
    expect(service.isImportantAffix('False Life')).toBe(true);
    expect(service.isImportantAffix('False Life (%)')).toBe(true);

    expect(service.removeImportantAffix('Armor Class')).toEqual(['Armor Class', 'Armor Class (%)']);

    expect(service.isImportantAffix('Armor Class')).toBe(false);
    expect(service.isImportantAffix('Armor Class (%)')).toBe(false);
    expect(service.isImportantAffix('False Life (%)')).toBe(true);
  });

  it('expands tracked affixes loaded from query params', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    service.setImportantAffixes(['Armor Class']);

    expect(Array.from(service.getImportantAffixes()).sort()).toEqual(['Armor Class', 'Armor Class (%)']);
  });

  it('canonicalizes synonymized tracked affixes loaded from query params', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    service.setImportantAffixes(['Devotion']);

    expect(service.isImportantAffix('Positive Spell Power')).toBe(true);
    expect(service.isImportantAffix('Devotion')).toBe(false);
  });

  it('loads tracked affixes and non-gear entries saved under an immunity\'s old name as "Immunity to X"', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    service.updateFromParams(makeParamsAdapter({
      tracked: ['Blindness Immunity', 'Web Immunity'],
      nongear: JSON.stringify([
        { id: '1', affixName: 'Petrification Immunity', bonusType: 'Bool', kind: 'value', value: 1, label: 'Gnome' }
      ])
    }));

    expect(service.isImportantAffix('Immunity to Blindness')).toBe(true);
    expect(service.isImportantAffix('Immunity to Web')).toBe(true);
    expect(service.isImportantAffix('Blindness Immunity')).toBe(false);
    expect(service.getExternalAffixesForType('Immunity to Petrification', 'Bool').map(entry => entry.affixName))
      .toEqual(['Immunity to Petrification']);
  });

  it('does not track universal spell power when a specific spell power is selected', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    const addedAffixes = service.addImportantAffix('Light Spell Power');

    expect(addedAffixes).toEqual(['Light Spell Power']);
    expect(service.isImportantAffix('Light Spell Power')).toBe(true);
    expect(service.isImportantAffix('Universal Spell Power')).toBe(false);
  });

  it('does not expand universal spell power into its components when selected', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    const addedAffixes = service.addImportantAffix('Universal Spell Power');

    expect(addedAffixes).toEqual(['Universal Spell Power']);
    expect(service.isImportantAffix('Universal Spell Power')).toBe(true);
    expect(service.isImportantAffix('Fire Spell Power')).toBe(false);
  });

  it('does not expand spell lore into its components when selected', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    const addedAffixes = service.addImportantAffix('Spell Lore');

    expect(addedAffixes).toEqual(['Spell Lore']);
    expect(service.isImportantAffix('Spell Lore')).toBe(true);
    expect(service.isImportantAffix('Force Lore')).toBe(false);
  });

  it('empties and disables offhand when equipping a non-crossbow two-handed weapon', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    service.set(makeItem('Test Shield', 'Offhand', 'Large shields'));
    service.set(makeItem('Test Great Sword', 'Weapon', 'Great Swords'));

    expect(service.hasItem('Offhand')).toBe(false);
    expect(service.isOffhandDisabled()).toBe(true);
    expect(service.isSlotDisabled('Offhand')).toBe(true);
    expect(service.isSlotDisabled('Weapon')).toBe(false);
    expect(service.canEquip(makeItem('Test Rune Arm', 'Offhand', 'Rune Arms'))).toBe(false);
    expect(service.isLocked('Offhand')).toBe(true);
    expect(service.getUnlockedSlots().has('Offhand')).toBe(false);
  });

  it('counts equipped items, not empty slots', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    expect(service.getEquippedItemCount()).toBe(0);
    expect(service.isBuildEmpty()).toBe(true);

    service.set(makeItem('Test Shield', 'Offhand', 'Large shields'));
    service.set(makeItem('Test Ring', 'Ring1', 'Jewelry'));
    expect(service.getEquippedItemCount()).toBe(2);

    // A two-hander evicts the offhand, emptying that slot.
    service.set(makeItem('Test Great Sword', 'Weapon', 'Great Swords'));
    expect(service.getEquippedItemCount()).toBe(2);

    service.clearSlot('Ring1');
    service.clearSlot('Weapon');
    expect(service.getEquippedItemCount()).toBe(0);
    expect(service.isBuildEmpty()).toBe(true);
  });

  it('omits empty slots from the params it publishes, rather than an undefined-valued key', () => {
    // Regression test: empty slots once wrote params[slot] = undefined, which
    // survived as a real key; re-applying that record fed a null name into
    // canonicalizeGeneratedCraftedItemName, which throws - and an uncaught
    // error inside route.paramMap's subscribe callback silently kills that
    // subscription until a hard reload.
    const service: EquippedService = TestBed.inject(EquippedService);
    const queryParams: QueryParamsService = TestBed.inject(QueryParamsService);
    // EquippedService's live-edit subscription to QueryParamsService's
    // combined-params tracking only wires up once initialPageLoad flips
    // false (see QueryParamsService.applyParamsToListeners) - a real page
    // load does this via the URL-decode pipeline; trigger it directly here.
    queryParams.applyDecodedBuildParams({});

    service.set(makeItem('Test Shield', 'Offhand', 'Large shields'));
    // 'Weapon' (and every other slot) is deliberately left empty.

    const combined = queryParams.getCombinedParams();

    expect(combined['Offhand']).toBe('Test Shield');
    expect('Weapon' in combined).toBe(false);
    expect(() => service.updateFromParams({
      keys: Object.keys(combined),
      get: (key: string) => {
        const value = (combined as Record<string, unknown>)[key];
        return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
      },
      getAll: (key: string) => {
        const value = (combined as Record<string, unknown>)[key];
        return Array.isArray(value) ? value : (value === undefined ? [] : [value]);
      }
    })).not.toThrow();
  });

  it('ignores an ml_<slot> param for a slot with no equipped item', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    service.updateFromParams(makeParamsAdapter({ ml_Weapon: '15' }));

    expect(service.getSlotsSnapshot().get('Weapon')).toBeNull();
  });

  it('does not include an unequipped slot\'s set membership in getActiveSets()', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    service.set(makeItem('Devourer Gloves', 'Gloves', 'Gloves', [], ['Devourer of Souls']));
    // Every other slot is deliberately left empty.

    expect(service.getActiveSets().get('Devourer of Souls')).toBe(1);
  });

  it('lists set bonuses by pieces equipped, then by name, whatever slots they are in', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    service.set(makeItem('Mid Belt', 'Belt', 'Belt', [], ['Mid Set']));
    service.set(makeItem('Alpha Boots', 'Boots', 'Boots', [], ['Alpha Set']));
    service.set(makeItem('Zulu Gloves', 'Gloves', 'Gloves', [], ['Zulu Set']));
    service.set(makeItem('Zulu Goggles', 'Goggles', 'Goggles', [], ['Zulu Set']));

    let setNames: string[] = [];
    service.getVisibleSetBonusesObservable().subscribe(bonuses => setNames = bonuses.map(bonus => bonus.setName)).unsubscribe();

    expect(setNames).toEqual(['Zulu Set', 'Alpha Set', 'Mid Set']);
  });

  it('labels an empty slot "empty" in the shared text description, not "undefined"', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    service.set(makeItem('Test Shield', 'Offhand', 'Large shields'));
    // Every other slot is deliberately left empty.

    const description = service.getGearDescription();

    expect(description).toContain('Offhand: Test Shield');
    expect(description).toContain('Weapon: empty');
    expect(description).not.toContain('undefined');
  });

  it('describes every slot, crafting slots and their choices included, in the shared plain text', () => {
    // Pins "Copy text only" / "Copy text + link" byte for byte, empty and
    // unchosen crafting slots included, so the text can't drift when its walk
    // over the gear is shared with other exports.
    const service: EquippedService = TestBed.inject(EquippedService);
    const gearDb = TestBed.inject(GearDbService);
    const necklace = gearDb.findGearBySlot('Necklace', 'Key of Rhukaan Draal')!;
    expect(necklace.getCraftingByName('Blue Augment Slot')!.selectByParamDescription('Diamond of Constitution +14')).toBe(true);
    service.set(necklace);
    service.set(gearDb.findGearBySlot('Cloak', 'Sailcloth Cloak')!);

    expect(service.getGearDescription()).toBe(
      'Weapon: empty\nOffhand: empty\nArmor: empty\nBelt: empty\nBoots: empty\nBracers: empty\n'
      + 'Cloak: Sailcloth Cloak\n - Blue Augment Slot: \n'
      + 'Gloves: empty\nGoggles: empty\nHelm: empty\n'
      + 'Necklace: Key of Rhukaan Draal\n - Green Augment Slot: \n - Yellow Augment Slot: \n'
      + ' - Blue Augment Slot: Diamond of Constitution +14\n'
      + 'Ring1: empty\nRing2: empty\nTrinket: empty\nQuiver: empty\n');
  });

  it('keeps rune arms equipped with crossbows and filters offhand choices to rune arms', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    const runeArm = makeItem('Test Rune Arm', 'Offhand', 'Rune Arms');
    const shield = makeItem('Test Shield', 'Offhand', 'Large shields');

    service.set(runeArm);
    service.set(makeItem('Test Heavy Crossbow', 'Weapon', 'Heavy Crossbows'));

    expect(service.getSlotsSnapshot().get('Offhand')?.name).toBe('Test Rune Arm');
    expect(service.isOffhandDisabled()).toBe(false);
    expect(service.isOffhandRuneArmOnly()).toBe(true);
    expect(service.canEquip(runeArm)).toBe(true);
    expect(service.canEquip(shield)).toBe(false);
    expect(service.getCompatibleGearForSlot('Offhand', [runeArm, shield])).toEqual([runeArm]);
    expect(service.getCompatibleGear([runeArm, shield])).toEqual([runeArm]);
    expect(service.getUnlockedSlots().has('Offhand')).toBe(false);
  });

  it('evicts non-rune offhands when equipping a crossbow', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    service.set(makeItem('Test Shield', 'Offhand', 'Large shields'));
    service.set(makeItem('Test Great Crossbow', 'Weapon', 'Great Crossbows'));

    expect(service.hasItem('Offhand')).toBe(false);
    expect(service.isOffhandDisabled()).toBe(false);
    expect(service.isOffhandRuneArmOnly()).toBe(true);
  });

  it('reports the equipped item currently supplying an affix type', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    service.set(makeItem('Weak Gloves', 'Gloves', 'Gloves', [
      { name: 'Strength', type: 'Enhancement', value: 5 },
    ]));
    service.set(makeItem('Strong Belt', 'Belt', 'Belts', [
      { name: 'Strength', type: 'Enhancement', value: 10 },
    ]));

    expect(service.getSourcesForAffixType('Strength', 'Enhancement')).toEqual([{
        kind: 'item',
        slot: 'Belt',
        itemName: 'Strong Belt',
        affixName: 'Strength',
        bonusType: 'Enhancement',
        value: 10,
      }]);
  });

  it('lets a manual external value outrank a weaker gear source and be removed again', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    service.set(makeItem('Weak Gloves', 'Gloves', 'Gloves', [
      { name: 'Deadly', type: 'Insightful', value: 5 },
    ]));

    const id = service.addExternalAffixValue('Deadly', 'Insightful', 20, 'Trance');

    expect(service.getCurrentValueForAffixType('Deadly', 'Insightful')).toBe(20);
    expect(service.getSourcesForAffixType('Deadly', 'Insightful')).toEqual([{
        kind: 'external',
        slot: 'Non-gear',
        itemName: 'Trance',
        affixName: 'Deadly',
        bonusType: 'Insightful',
        value: 20,
      }]);

    service.removeExternalAffix(id);

    expect(service.getCurrentValueForAffixType('Deadly', 'Insightful')).toBe(5);
  });

  it('counts an external affix-group entry towards each of its member affixes', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    service.set(makeItem('Stunning Gloves', 'Gloves', 'Gloves', [
      { name: 'Stunning', type: 'Insight', value: 3 },
    ]));
    service.addExternalAffixValue('Combat Mastery', 'Insight', 5, 'Trance');

    expect(service.getCurrentValueForAffixType('Stunning', 'Insight')).toBe(5);
    expect(service.getSourcesForAffixType('Stunning', 'Insight')).toEqual([{
        kind: 'external',
        slot: 'Non-gear',
        itemName: 'Trance',
        affixName: 'Combat Mastery',
        bonusType: 'Insight',
        value: 5,
      }]);
    // An entry only counts at its own bonus type.
    expect(service.getCurrentValueForAffixType('Stunning', 'Enhancement')).toBe(0);
  });

  it('ranks an external affix-group entry against itself rather than as an upgrade', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    const affixUi = TestBed.inject(AffixUiService);
    service.addImportantAffixes(['Stunning']);

    service.addExternalAffixValue('Combat Mastery', 'Insight', 5, 'Trance');

    const entryAsAffix = new Affix({ name: 'Combat Mastery', type: 'Insight', value: 5 });
    expect(affixUi.getClassForAffix(entryAsAffix)).toBe(AffixRank[AffixRank.Best]);
  });

  it('replaces the existing external entry for a type instead of stacking a second one', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    const firstId = service.addExternalAffixValue('Deadly', 'Insightful', 10, 'Trance');
    const secondId = service.addExternalAffixIgnored('Deadly', 'Insightful', 'Not chasing');

    expect(service.getExternalAffixesForType('Deadly', 'Insightful')).toEqual([{
        id: secondId,
        affixName: 'Deadly',
        bonusType: 'Insightful',
        kind: 'ignored',
        value: 0,
        label: 'Not chasing',
      }]);
    expect(service.isAffixTypeIgnored('Deadly', 'Insightful')).toBe(true);
    expect(firstId).not.toBe(secondId);
  });

  it('records an ignored external affix without contributing to its value', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    const id = service.addExternalAffixIgnored('Concentration', 'Insight', 'Not worth chasing');

    expect(service.getCurrentValueForAffixType('Concentration', 'Insight')).toBe(0);
    expect(service.getExternalAffixesForType('Concentration', 'Insight')).toEqual([{
        id,
        affixName: 'Concentration',
        bonusType: 'Insight',
        kind: 'ignored',
        value: 0,
        label: 'Not worth chasing',
      }]);

    service.removeExternalAffix(id);

    expect(service.getExternalAffixesForType('Concentration', 'Insight')).toEqual([]);
  });

  it('counts an equipped item\'s ignored bonus type at its full value', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    service.set(makeItem('Focus Ring', 'Ring1', 'Rings', [{ name: 'Concentration', type: 'Insight', value: 4 }]));

    service.addExternalAffixIgnored('Concentration', 'Insight', 'Not worth chasing');

    expect(service.getCurrentValueForAffixType('Concentration', 'Insight')).toBe(4);
  });

  it('counts Dragon\'s Edge\'s fortification bypass as Armor-Piercing, at the percent its rank gives', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    // Real game data: Dragon's Edge 7 is 23% bypass, which the data builder makes its value,
    // and compound_affixes.json passes through to Armor-Piercing.
    service.set(service['gearList'].findGearBySlot('Weapon', 'Legendary The Dragon Dagger') as Item);

    expect(service.getCurrentValueForAffixType('Armor-Piercing', 'Enhancement')).toBe(23);
    expect(service.getCurrentValueForAffixType('Dragon\'s Edge', 'Enhancement')).toBe(23);
  });

  it('gives an item\'s affix group to its members at their component values, but a non-gear group at its full value', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    // Riposte's Armor Class is half its value rounded up, its saves half rounded down.
    service.set(makeItem('Riposte Gloves', 'Gloves', 'Gloves', [{ name: 'Riposte', type: 'Insight', value: 5 }]));

    expect(service.getCurrentValueForAffixType('Armor Class', 'Insight')).toBe(3);
    expect(service.getCurrentValueForAffixType('Will Save', 'Insight')).toBe(2);
    expect(service.getSourcesForAffixType('Armor Class', 'Insight')).toEqual([{
      kind: 'item', slot: 'Gloves', itemName: 'Riposte Gloves', affixName: 'Armor Class', bonusType: 'Insight', value: 3,
    }]);

    service.addExternalAffixValue('Riposte', 'Insight', 5, 'Stance');

    expect(service.getCurrentValueForAffixType('Armor Class', 'Insight')).toBe(5);
    expect(service.getCurrentValueForAffixType('Will Save', 'Insight')).toBe(5);
  });

  it('emits an event when an item is equipped', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    const events: Array<{
      slot: string;
      itemName: string;
    }> = [];
    const subscription = service.getEquippedItemEvents().subscribe(event => events.push(event));

    service.set(makeItem('Flashy Gloves', 'Gloves', 'Gloves'));
    subscription.unsubscribe();

    expect(events).toEqual([{ slot: 'Gloves', itemName: 'Flashy Gloves' }]);
  });

  describe('one Minor Artifact at a time', () => {
    function artifact(name: string, slot: string, type: string) {
      return new Item({
        name, slot, type, ml: 30, affixes: [], sets: [], url: '/page/' + name.replace(/ /g, '_'),
        crafting: [], quests: [], artifact: true,
      });
    }

    it('refuses a second artifact in another slot', () => {
      const service: EquippedService = TestBed.inject(EquippedService);
      service.set(artifact('Artifact Ring', 'Ring1', 'Rings'));

      const boots = artifact('Artifact Boots', 'Boots', 'Boots');
      expect(service.isBlockedByArtifactLimit(boots)).toBe(true);
      expect(service.canEquip(boots)).toBe(false);

      service.set(boots);
      expect(service.hasItem('Boots')).toBe(false);
    });

    it('allows swapping the artifact in its own slot, and any ordinary item', () => {
      const service: EquippedService = TestBed.inject(EquippedService);
      service.set(artifact('Artifact Ring', 'Ring1', 'Rings'));

      expect(service.canEquip(artifact('Other Artifact Ring', 'Ring1', 'Rings'))).toBe(true);
      expect(service.canEquip(makeItem('Plain Boots', 'Boots', 'Boots'))).toBe(true);
    });

    it('allows an artifact again once the equipped one is removed', () => {
      const service: EquippedService = TestBed.inject(EquippedService);
      service.set(artifact('Artifact Ring', 'Ring1', 'Rings'));
      service.clearSlot('Ring1');

      expect(service.canEquip(artifact('Artifact Boots', 'Boots', 'Boots'))).toBe(true);
    });

    it('leaves a build that already has two artifacts alone, but will not take one back once removed', () => {
      const service: EquippedService = TestBed.inject(EquippedService);
      const ring = artifact('Artifact Ring', 'Ring1', 'Rings');
      const boots = artifact('Artifact Boots', 'Boots', 'Boots');
      // How a URL restore fills slots: it bypasses set(), so an old link with two artifacts still loads.
      (service as any)._set(ring);
      (service as any)._set(boots);

      expect(service.hasItem('Ring1')).toBe(true);
      expect(service.hasItem('Boots')).toBe(true);

      service.clearSlot('Boots');
      expect(service.canEquip(boots)).toBe(false);
    });

    it('drops blocked artifacts from slot suggestions but not from the drawer-facing list', () => {
      const service: EquippedService = TestBed.inject(EquippedService);
      service.set(artifact('Artifact Ring', 'Ring1', 'Rings'));
      const blocked = artifact('Artifact Boots', 'Boots', 'Boots');
      const plain = makeItem('Plain Boots', 'Boots', 'Boots');

      expect(service.getCompatibleGearForSlot('Boots', [blocked, plain])).toEqual([plain]);
      expect(service.getCompatibleGear([blocked, plain])).toEqual([blocked, plain]);
    });
  });

  describe('filigree slots tracking', () => {
    function coveredNames(service: EquippedService) {
      let covered = new Map<string, Array<any>>();
      service.getCoveredAffixes().subscribe(map => (covered = map)).unsubscribe();
      return Array.from(covered.keys());
    }

    it('tracks Max Filigree Slots without storing it while the level range reaches 20', () => {
      const service: EquippedService = TestBed.inject(EquippedService);
      TestBed.inject(FiltersService).setLevelRange(1, 20);
      service.setImportantAffixes(['Strength']);

      expect(coveredNames(service)).toContain('Max Filigree Slots');
      expect(service.isImportantAffix('Max Filigree Slots')).toBe(true);
      expect(service.isDerivedTrackedAffix('Max Filigree Slots')).toBe(true);
      expect(Array.from(service.getImportantAffixes())).toEqual(['Strength']);
    });

    it('drops it when the level range stops short of 20, and brings it back', () => {
      const service: EquippedService = TestBed.inject(EquippedService);
      const filters = TestBed.inject(FiltersService);
      service.setImportantAffixes(['Strength']);

      filters.setLevelRange(1, 19);
      expect(coveredNames(service)).not.toContain('Max Filigree Slots');
      expect(service.isImportantAffix('Max Filigree Slots')).toBe(false);
      expect(service.isDerivedTrackedAffix('Max Filigree Slots')).toBe(false);

      filters.setLevelRange(1, 25);
      expect(coveredNames(service)).toContain('Max Filigree Slots');
    });

    it('does not derive any other affix', () => {
      const service: EquippedService = TestBed.inject(EquippedService);

      expect(service.isDerivedTrackedAffix('Strength')).toBe(false);
    });
  });

  it('recomputes which equipped items can host an augment when the item filters change', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    const filters = TestBed.inject(FiltersService);
    const gearDb = (service as any).gearList;

    // Which augments exist depends on the filtered gear: none at 33-36, one from level 1.
    let minLevel = 1;
    filters.getItemFilters().subscribe(f => (minLevel = f.levelRange[0]));
    const augment = { name: 'Blue Augment Slot', options: [{}] };
    vi.spyOn(gearDb, 'findAugmentsWithAffixAndType').mockImplementation(
      () => (minLevel === 1 ? [augment] : []));

    const ring = makeItem('Augment Ring', 'Ring1', 'Ring');
    (ring as any).crafting = [{
      name: 'Blue Augment Slot', selected: null,
      hasCraftingSystemOptions: () => false, craftingSystemOptions: []
    }];
    service.set(ring);

    filters.setLevelRange(33, 36);
    expect(service.getSlotsWithOpenAugmentForAffixType('Heroic Inspiration', 'Bool').size).toBe(0);

    filters.setLevelRange(1, 36);
    expect(Array.from(service.getSlotsWithOpenAugmentForAffixType('Heroic Inspiration', 'Bool'))).toEqual(['Ring1']);
  });

  it('reports set-granted affix-group bonuses on the tracked member affixes', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    const setName = 'Legendary Delight of the Devourer';

    service.addImportantAffix('Kinetic Intensity');

    service.set(makeItem('Devourer Gloves', 'Gloves', 'Gloves', [], [setName]));
    service.set(makeItem('Devourer Belt', 'Belt', 'Belts', [], [setName]));
    service.set(makeItem('Devourer Boots', 'Boots', 'Boots', [], [setName]));

    expect(service.getCurrentValueForAffixType('Kinetic Intensity', 'Legendary')).toBe(15);

    let covered = new Map<string, Array<any>>();
    service.getCoveredAffixes().subscribe(map => (covered = map)).unsubscribe();
    const legendary = covered.get('Kinetic Intensity')?.find(type => type.bonusType === 'Legendary');
    expect(legendary?.value).toBe(15);
  });

  it('ranks a candidate on a scarce bonus type above an equal one on a common bonus type', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    const availability = TestBed.inject(AffixAvailabilityService);
    service.setImportantAffixes(['Strength']);

    vi.spyOn(availability, 'getScarcityWeight').mockImplementation((_affixName: string, bonusType: string) => bonusType === 'Profane' ? 2.2 : 1);

    const commonItem = makeItem('Common Belt', 'Belt', 'Belt', [{ name: 'Strength', type: 'Enhancement', value: 6 }]);
    const scarceItem = makeItem('Scarce Belt', 'Belt', 'Belt', [{ name: 'Strength', type: 'Profane', value: 6 }]);

    expect(service.getScore(scarceItem)).toBeGreaterThan(service.getScore(commonItem));
  });

  describe('scoring against non-gear entries', () => {
    let service: EquippedService;
    const insightBelt = makeItem('Insight Belt', 'Belt', 'Belt', [{ name: 'Stunning', type: 'Insight', value: 5 }]);

    beforeEach(() => {
      service = TestBed.inject(EquippedService);
      vi.spyOn(TestBed.inject(AffixAvailabilityService), 'getScarcityWeight').mockReturnValue(1);
      service.setImportantAffixes(['Stunning']);
    });

    it('gives no credit for a bonus a non-gear entry already supplies, including through an affix group', () => {
      expect(service.getScore(insightBelt)).toBeGreaterThan(0);

      service.addExternalAffixValue('Combat Mastery', 'Insight', 5, 'Trance');

      expect(service.getScore(insightBelt)).toBe(0);
    });

    it('gives no credit for a bonus type the player ignores', () => {
      service.addExternalAffixIgnored('Stunning', 'Insight', 'Not chasing');

      expect(service.getScore(insightBelt)).toBe(0);
    });

    it('credits every bonus type an item supplies for the affix, not just its first', () => {
      const twoTypeBelt = makeItem('Two-type Belt', 'Belt', 'Belt', [
        { name: 'Stunning', type: 'Insight', value: 5 },
        { name: 'Stunning', type: 'Enhancement', value: 5 },
      ]);
      service.addExternalAffixValue('Stunning', 'Insight', 5, 'Trance');

      expect(service.getScore(twoTypeBelt)).toBeGreaterThan(0);
    });
  });

  it('stops applying scarcity once equipped gear covers the type to the moderate threshold', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    const availability = TestBed.inject(AffixAvailabilityService);
    service.setImportantAffixes(['Strength']);

    vi.spyOn(service, 'getCurrentValueForAffixType').mockReturnValue(10);
    vi.spyOn((service as any).gearList, 'getBestValueForAffixType').mockReturnValue(10);
    const scarcitySpy = vi.spyOn(availability, 'getScarcityWeight').mockReturnValue(2.2);

    const scarceItem = makeItem('Scarce Belt', 'Belt', 'Belt', [{ name: 'Strength', type: 'Profane', value: 6 }]);
    service.getScore(scarceItem);

    expect(scarcitySpy).not.toHaveBeenCalled();
  });

  it('nudges a set piece up when the set is the only source of an uncovered tracked need', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    const availability = TestBed.inject(AffixAvailabilityService);
    service.setImportantAffixes(['Strength']);

    vi.spyOn(availability, 'getScarcityWeight').mockReturnValue(1);
    vi.spyOn(availability, 'getRemainingAvailability').mockImplementation((affixName: string, bonusType: string) => ({
      affixName,
      bonusType,
      slots: [],
      slotCount: 0,
      augmentSlots: [],
      itemCount: 0,
      setSources: [{ setName: 'Test Set', threshold: 3, value: 5 }],
      augmentCount: 0,
      hasItemSource: false,
      hasAugmentSource: false,
      hasSetSource: true,
      remainingSlots: [],
      remainingSlotCount: 0,
      eliminated: false,
      tier: 'set-only' as const,
      scarcityWeight: 1,
      bestValue: 0,
    }));

    const setPiece = makeItem('Set Belt', 'Belt', 'Belt', [], ['Test Set']);
    const plainPiece = makeItem('Plain Belt', 'Belt', 'Belt', []);

    expect(service.getScore(setPiece)).toBeGreaterThan(service.getScore(plainPiece));
  });

  it('persists named crafting choices that do not add affixes', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    const item = service['gearList'].findGearBySlot('Weapon', 'Essence Crafting Melee');
    const augmentSlot = item?.getCraftingByName('Augment Slot 1');

    augmentSlot?.selectByParamDescription('Red Augment Slot (empty)');
    service.set(item as Item);

    const params = service['params'].getValue()!;
    expect(params['craft_0_system']).toBe('Augment Slot 1');
    expect(params['craft_0_selected']).toBe('Red Augment Slot (empty)');
  });

  it('restores augments that an old link put in a raid item\'s coloured augment slots', () => {
    // Saved builds and shared links name the crafting system an augment went in.
    // Epic Deific Diadem's upgrade slots were once modelled as plain Blue and Green
    // Augment Slots, so those links must keep restoring the same augments.
    const service: EquippedService = TestBed.inject(EquippedService);

    service.updateFromParams(makeParamsAdapter({
      Helm: 'Epic Deific Diadem',
      craft_0_slot: 'Helm',
      craft_0_system: 'Blue Augment Slot',
      craft_0_selected: 'Golem\'s Heart',
      craft_1_slot: 'Helm',
      craft_1_system: 'Green Augment Slot',
      craft_1_selected: 'Brightbane Emerald',
    }));

    const helm = service.getSlotsSnapshot().get('Helm');
    const selectedAugments = (helm?.crafting ?? [])
      .map(craftable => craftable.selected?.getParamDescription())
      .filter(description => !!description);
    expect(helm?.name).toBe('Epic Deific Diadem');
    expect(selectedAugments).toContain('Golem\'s Heart');
    expect(selectedAugments).toContain('Brightbane Emerald');
  });

  it('persists and restores an augment chosen in a raid item\'s augment upgrade slot', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    const diadem = service['gearList'].findGearBySlot('Helm', 'Epic Deific Diadem') as Item;
    diadem.getCraftingByName('Upgradeable - Primary Augment')?.selectByParamDescription('Blue Augment Slot: Golem\'s Heart');
    service.set(diadem);
    const params = { ...service['params'].getValue()! };

    expect(params['craft_0_system']).toBe('Upgradeable - Primary Augment');
    expect(params['craft_0_selected']).toBe('Blue Augment Slot: Golem\'s Heart');

    service.set(service['gearList'].findGearBySlot('Helm', 'Epic Deific Diadem') as Item);
    service.updateFromParams(makeParamsAdapter(params));

    const primary = service.getSlotsSnapshot().get('Helm')?.getCraftingByName('Upgradeable - Primary Augment');
    expect(primary?.selectedCraftingSystemName).toBe('Blue Augment Slot');
    expect(primary?.selected.getParamDescription()).toBe('Golem\'s Heart');
  });

  it('does not persist planner view state to params - it lives in localStorage instead', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    service.setActiveMainTab('affixes');
    service.setTrackedAffixGroupMode('slots');
    service.toggleTrackedAffixGroupCollapsed('Defense');
    service.toggleTrackedAffixGroupCollapsed('set-only');

    expect(localStorage.getItem('ddo-gear-planner-active-tab')).toBe('affixes');
    expect(localStorage.getItem('ddo-gear-planner-tracked-affix-group-mode')).toBe('slots');
    expect(localStorage.getItem('ddo-gear-planner-tracked-affix-collapsed')).toBe('filigree,item-bonuses,Defense,set-only');
  });

  it('ignores tab/taGroup/taCollapsed if a URL still carries them (legacy links)', () => {
    const service: EquippedService = TestBed.inject(EquippedService);

    service.updateFromParams({
      keys: ['tracked', 'tab', 'taGroup', 'taCollapsed'],
      get: (key: string) => ({ tab: 'affixes', taGroup: 'slots', taCollapsed: 'set-only,2' } as Record<string, string>)[key] ?? null,
      getAll: () => [],
    });

    let tab: string | undefined;
    service.getActiveMainTab().subscribe(value => (tab = value)).unsubscribe();

    expect(tab).toBe('equipment');
  });

  it('restores planner view state from localStorage on construction', () => {
    localStorage.setItem('ddo-gear-planner-active-tab', 'affixes');
    localStorage.setItem('ddo-gear-planner-tracked-affix-group-mode', 'slots');
    localStorage.setItem('ddo-gear-planner-tracked-affix-collapsed', 'set-only,2');

    const service: EquippedService = TestBed.inject(EquippedService);

    let tab: string | undefined;
    service.getActiveMainTab().subscribe(value => (tab = value)).unsubscribe();
    let state: {
      groupMode: string;
      collapsed: string[];
    } | undefined;
    service.getTrackedAffixViewState().subscribe(value => (state = value)).unsubscribe();

    expect(tab).toBe('affixes');
    expect(state?.groupMode).toBe('slots');
    expect([...(state?.collapsed ?? [])].sort()).toEqual(['2', 'filigree', 'item-bonuses', 'set-only']);
  });

  describe('ranking as if equipped', () => {
    const strength = (value: number) => new Affix({ name: 'Strength', type: 'Enhancement', value });
    let service: EquippedService;

    beforeEach(() => {
      service = TestBed.inject(EquippedService);
      service.addImportantAffix('Strength');
      service.set(makeItem('Belt', 'Belt', 'Belts', [{ name: 'Strength', type: 'Enhancement', value: 5 }]));
      service.set(makeItem('Gloves', 'Gloves', 'Gloves', [{ name: 'Strength', type: 'Enhancement', value: 3 }]));
    });

    it('ranks an augment that adds a value the build already has as tied', () => {
      expect(service.getAffixRankingAsEquipped(strength(5), { slot: null, activeAffixes: [strength(5)], sets: [] }))
        .toEqual({ rank: AffixRank.BestTied });
    });

    it('ranks an upgrade over the build as better than best', () => {
      expect(service.getAffixRankingAsEquipped(strength(6), { slot: null, activeAffixes: [strength(6)], sets: [] }))
        .toEqual({ rank: AffixRank.BetterThanBest });
    });

    it('leaves the replaced slot out, so an equal value from it is still the best', () => {
      expect(service.getAffixRankingAsEquipped(strength(5), { slot: 'Belt', activeAffixes: [strength(5)], sets: [] }))
        .toEqual({ rank: AffixRank.Best });
    });

    it('ranks a value below the one it replaces as a downgrade', () => {
      expect(service.getAffixRankingAsEquipped(strength(4), { slot: 'Belt', activeAffixes: [strength(4)], sets: [] }))
        .toEqual({ rank: AffixRank.Outranked, downgradeFrom: 5 });
    });

    it('counts the candidate\'s other affixes, so a stronger one of its own outranks it', () => {
      expect(service.getAffixRankingAsEquipped(strength(6), { slot: 'Gloves', activeAffixes: [strength(6), strength(7)], sets: [] }))
        .toEqual({ rank: AffixRank.Outranked });
    });

    it('matches today\'s ranking for the equipped item itself', () => {
      expect(service.getAffixRankingAsEquipped(strength(3), { slot: 'Gloves', activeAffixes: [strength(3)], sets: [] }))
        .toEqual({ rank: service.getAffixRanking(strength(3)) });
    });
  });

  describe('what a crafting option adds', () => {
    const strengthOption = (value: number) =>
      new CraftableOption({ name: `Strength +${value}`, affixes: [{ name: 'Strength', type: 'Enhancement', value }] });
    const dexterity = new CraftableOption({ name: 'Dexterity +5', affixes: [{ name: 'Dexterity', type: 'Enhancement', value: 5 }] });
    let service: EquippedService;
    let affixUi: AffixUiService;
    let item: Item;
    let craft: Craftable;

    const changes = (option: CraftableOption) => affixUi.getCraftingOptionChanges(option, { item, craft });

    beforeEach(() => {
      service = TestBed.inject(EquippedService);
      affixUi = TestBed.inject(AffixUiService);
      service.addImportantAffix('Strength');
      service.set(makeItem('Belt', 'Belt', 'Belts', [{ name: 'Strength', type: 'Enhancement', value: 10 }]));
      item = makeItem('Gloves', 'Gloves', 'Gloves');
      craft = new Craftable('Colorless Augment Slot', [strengthOption(4), strengthOption(12), dexterity]);
      craft.selected = new CraftableOption({ name: '' });
      item.crafting = [craft];
      service.set(item);
    });

    it('is only what it adds over the build\'s other sources', () => {
      expect(changes(strengthOption(12))).toEqual([{ name: 'Strength', type: 'Enhancement', before: 10, after: 12, beforeSources: ['Belt (Belt)'] }]);
      expect(changes(strengthOption(4))).toEqual([{ name: 'Strength', type: 'Enhancement', before: 10, after: 10, beforeSources: ['Belt (Belt)'] }]);
    });

    it('is measured against the current choice: nothing for it, and what switching away would lose', () => {
      const chosen = strengthOption(12);
      craft.selected = chosen;
      service.set(item);

      expect(changes(chosen)).toEqual([{ name: 'Strength', type: 'Enhancement', before: 12, after: 12, beforeSources: ['Strength +12 (this item)'] }]);
      expect(changes(strengthOption(4))).toEqual([{ name: 'Strength', type: 'Enhancement', before: 12, after: 10, beforeSources: ['Strength +12 (this item)'] }]);
    });

    it('leaves out what the current choice gives when the option is for something else', () => {
      service.addImportantAffix('Dexterity');
      craft.selected = strengthOption(12);
      service.set(item);

      expect(changes(dexterity)).toEqual([{ name: 'Dexterity', type: 'Enhancement', before: 0, after: 5, beforeSources: [] }]);
      expect(changes(new CraftableOption({ name: '' }))).toEqual([]);
    });

    it('counts a tracked compound the option would complete through its parts', () => {
      TestBed.inject(AffixService).affixGroups.set('Radiance Lore', ['Light Lore', 'Alignment Lore']);
      service.addImportantAffix('Radiance Lore');
      service.set(makeItem('Belt', 'Belt', 'Belts', [{ name: 'Alignment Lore', type: 'Insight', value: 10 }]));
      const lightLore = new CraftableOption({ name: 'Light Lore +8', affixes: [{ name: 'Light Lore', type: 'Insight', value: 8 }] });

      expect(changes(lightLore)).toEqual([{ name: 'Radiance Lore', type: 'Insight', before: 0, after: 8, beforeSources: [] }]);
    });

    it('leaves out affixes the build doesn\'t track', () => {
      expect(changes(dexterity)).toEqual([]);
    });
  });

  // Brutal Blows gives +3 Artifact Strength at three pieces.
  describe('ranking a set augment as if chosen', () => {
    const brutalBlows = new CraftableOption({ name: 'Set Augment: Brutal Blows', set: 'Brutal Blows' });
    let service: EquippedService;
    let affixUi: AffixUiService;

    function withAugment(name: string, slot: string, selected: CraftableOption | null) {
      const item = makeItem(name, slot, slot);
      const craft = new Craftable('Colorless Augment Slot', [brutalBlows]);
      craft.selected = selected ?? new CraftableOption({ name: '' });
      item.crafting = [craft];
      return { item, craft };
    }

    function rank(item: Item, craft: Craftable) {
      return affixUi.rankCraftingOption(brutalBlows, item.slot, false, { item, craft }).className;
    }

    function tooltip(item: Item, craft: Craftable) {
      // Why the option ranks as it does, as if chosen in the slot: the chosen option's row tooltip.
      return affixUi.getCraftingOptionRankTooltip(brutalBlows, item.slot, affixUi.candidateFor(item, craft, brutalBlows));
    }

    beforeEach(() => {
      service = TestBed.inject(EquippedService);
      affixUi = TestBed.inject(AffixUiService);
      service.addImportantAffix('Strength');
    });

    it('is tied when another item already gives the set bonus\'s value', () => {
      service.set(makeItem('Belt', 'Belt', 'Belts', [{ name: 'Strength', type: 'Artifact', value: 3 }]));
      const { item, craft } = withAugment('Gloves', 'Gloves', null);

      expect(rank(item, craft)).toBe('BestTied');
      expect(tooltip(item, craft)).toContain('Tied with Belt (Belt)');
    });

    it('adds, for a set short of pieces, what the set would give with them', () => {
      const { item, craft } = withAugment('Gloves', 'Gloves', null);
      const ranking = affixUi.rankCraftingOption(brutalBlows, item.slot, false, { item, craft });

      expect(ranking.completeSetPieces).toBe(3);
      expect(ranking.changes).toEqual([{ name: 'Strength', type: 'Artifact', before: 0, after: 3, beforeSources: [] }]);
    });

    it('adds what the set really gives once it would have its pieces', () => {
      for (const slot of ['Belt', 'Boots']) {
        service.set(makeItem(slot, slot, slot, [], ['Brutal Blows']));
      }
      const { item, craft } = withAugment('Gloves', 'Gloves', null);
      const ranking = affixUi.rankCraftingOption(brutalBlows, item.slot, false, { item, craft });

      expect(ranking.completeSetPieces).toBeNull();
      expect(ranking.changes).toEqual([{ name: 'Strength', type: 'Artifact', before: 0, after: 3, beforeSources: [] }]);
    });

    it('is tied when the set is already complete without it', () => {
      for (const slot of ['Belt', 'Boots', 'Cloak']) {
        service.set(makeItem(slot, slot, slot, [], ['Brutal Blows']));
      }
      const { item, craft } = withAugment('Gloves', 'Gloves', null);

      expect(rank(item, craft)).toBe('BestTied');
      expect(tooltip(item, craft)).toContain('Tied with Brutal Blows set bonus');
    });

    it('is the best value when it is the piece that completes the set', () => {
      for (const slot of ['Belt', 'Boots']) {
        service.set(makeItem(slot, slot, slot, [], ['Brutal Blows']));
      }
      const { item, craft } = withAugment('Gloves', 'Gloves', brutalBlows);
      service.set(item);

      expect(rank(item, craft)).toBe('Best');
      expect(affixUi.getClassForCraftable(craft, affixUi.candidateFor(item))).toBe('Best');
    });

    it('is an upgrade when nothing gives the bonus yet', () => {
      const { item, craft } = withAugment('Gloves', 'Gloves', null);

      expect(rank(item, craft)).toBe('BetterThanBest');
    });
  });

  it('recounts set bonuses when a preview would replace a set piece', () => {
    const service = TestBed.inject(EquippedService);
    service.addImportantAffix('Strength');
    for (const slot of ['Belt', 'Boots', 'Cloak']) {
      service.set(makeItem(slot, slot, slot, [], ['Brutal Blows']));
    }
    const strength = new Affix({ name: 'Strength', type: 'Artifact', value: 3 });

    // Replacing the cloak breaks the set, so the preview's +3 is the only one left.
    expect(service.getAffixRankingAsEquipped(strength, { slot: 'Cloak', activeAffixes: [strength], sets: [] }))
      .toEqual({ rank: AffixRank.Best });
  });

  describe('ranking a penalty', () => {
    const penalty = new Affix({ name: 'Hide', type: 'Penalty', value: -6 });

    it('ignores a penalty to an affix that is not tracked', () => {
      const service = TestBed.inject(EquippedService);

      expect(service.getAffixRanking(penalty)).toBe(AffixRank.Irrelevant);
    });

    it('ranks a penalty to a tracked affix as a penalty', () => {
      const service = TestBed.inject(EquippedService);
      service.addImportantAffix('Hide');

      expect(service.getAffixRanking(penalty)).toBe(AffixRank.Penalty);
    });

    // Command groups several skills with a -6 Hide penalty; the penalty alone used to turn
    // augments granting it red for builds tracking none of them.
    it('does not rank an affix group as a penalty for an untracked penalty inside it', () => {
      const service = TestBed.inject(EquippedService);
      const command = new CraftableOption({ name: 'Brightbane Emerald', affixes: [{ name: 'Command', type: 'Insight', value: 4 }] });

      expect(TestBed.inject(AffixUiService).getClassForCraftingOption(command)).toBe('Irrelevant');

      service.addImportantAffix('Hide');
      expect(TestBed.inject(AffixUiService).getClassForCraftingOption(command)).toBe('Penalty');
    });
  });

  // Two values of one bonus type don't stack: only the best counts.
  describe('a bonus type that does not stack', () => {
    const strength = (value: number) => new Affix({ name: 'Strength', type: 'Enhancement', value });
    let service: EquippedService;

    beforeEach(() => {
      service = TestBed.inject(EquippedService);
      vi.spyOn(TestBed.inject(AffixAvailabilityService), 'getScarcityWeight').mockReturnValue(1);
      service.setImportantAffixes(['Strength']);
      service.set(makeItem('Belt', 'Belt', 'Belts', [{ name: 'Strength', type: 'Enhancement', value: 5 }]));
      service.set(makeItem('Gloves', 'Gloves', 'Gloves', [{ name: 'Strength', type: 'Enhancement', value: 3 }]));
    });

    it('is worth its best value', () => {
      expect(service.getCurrentValueForAffixType('Strength', 'Enhancement')).toBe(5);
    });

    it('ranks the best value as best and a weaker one as outranked', () => {
      expect(service.getAffixRanking(strength(5))).toBe(AffixRank.Best);
      expect(service.getAffixRanking(strength(3))).toBe(AffixRank.Outranked);
    });

    it('ranks a value equal to the best as tied', () => {
      service.set(makeItem('Gloves', 'Gloves', 'Gloves', [{ name: 'Strength', type: 'Enhancement', value: 5 }]));

      expect(service.getAffixRanking(strength(5))).toBe(AffixRank.BestTied);
    });

    it('gives an item no credit for a value below the best and credit for one above it', () => {
      const weakBracers = makeItem('Weak Bracers', 'Bracers', 'Bracers', [{ name: 'Strength', type: 'Enhancement', value: 4 }]);
      const strongBracers = makeItem('Strong Bracers', 'Bracers', 'Bracers', [{ name: 'Strength', type: 'Enhancement', value: 7 }]);

      expect(service.getScore(weakBracers)).toBe(0);
      expect(service.getScore(strongBracers)).toBeGreaterThan(0);
    });

    it('is covered at its best value, beside the other types game data has for the affix', () => {
      let covered = new Map<string, Array<{ bonusType: string; value: number }>>();
      service.getCoveredAffixes().subscribe(map => (covered = map)).unsubscribe();

      const types = covered.get('Strength') ?? [];
      expect(types.find(type => type.bonusType === 'Enhancement')?.value).toBe(5);
      expect(types.map(type => type.bonusType).sort())
        .toEqual([...(service as any).gearList.affixToBonusTypes.get('Strength').keys()].sort());
    });
  });

  // Mythic and Reaper bonuses stack: every source counts (issue #266).
  describe('a bonus type that stacks', () => {
    const mythicPrr = (value: number) => new Affix({ name: 'Physical Sheltering', type: 'Mythic', value });
    let service: EquippedService;

    beforeEach(() => {
      service = TestBed.inject(EquippedService);
      vi.spyOn(TestBed.inject(AffixAvailabilityService), 'getScarcityWeight').mockReturnValue(1);
      service.setImportantAffixes(['Physical Sheltering']);
      service.set(makeItem('Boots', 'Boots', 'Boots', [{ name: 'Physical Sheltering', type: 'Mythic', value: 3 }]));
      service.set(makeItem('Cloak', 'Cloak', 'Cloak', [{ name: 'Physical Sheltering', type: 'Mythic', value: 1 }]));
    });

    function covered() {
      let map = new Map<string, Array<{ bonusType: string; value: number }>>();
      service.getCoveredAffixes().subscribe(value => (map = value)).unsubscribe();
      return map;
    }

    it('is worth the sum of its values', () => {
      expect(service.getCurrentValueForAffixType('Physical Sheltering', 'Mythic')).toBe(4);
    });

    it('names every source, not just the best', () => {
      expect(service.getSourcesForAffixType('Physical Sheltering', 'Mythic').map(source => [source.slot, source.value]))
        .toEqual([['Boots', 3], ['Cloak', 1]]);
    });

    it('ranks every value as counting, however small', () => {
      expect(service.getAffixRanking(mythicPrr(1))).toBe(AffixRank.Best);
    });

    it('ranks a value the build does not have as adding to the total', () => {
      expect(service.getAffixRanking(mythicPrr(2))).toBe(AffixRank.BetterThanBest);
    });

    it('ranks a candidate by what it does to the total', () => {
      expect(service.getAffixRankingAsEquipped(mythicPrr(1), { slot: 'Bracers', activeAffixes: [mythicPrr(1)], sets: [] }))
        .toEqual({ rank: AffixRank.BetterThanBest });
      expect(service.getAffixRankingAsEquipped(mythicPrr(1), { slot: 'Cloak', activeAffixes: [mythicPrr(1)], sets: [] }))
        .toEqual({ rank: AffixRank.Best });
      expect(service.getAffixRankingAsEquipped(mythicPrr(2), { slot: 'Boots', activeAffixes: [mythicPrr(2)], sets: [] }))
        .toEqual({ rank: AffixRank.Outranked, downgradeFrom: 4 });
    });

    it('gives an item credit for a value below the best', () => {
      const bracers = makeItem('Bracers', 'Bracers', 'Bracers', [{ name: 'Physical Sheltering', type: 'Mythic', value: 1 }]);

      expect(service.getScore(bracers)).toBeGreaterThan(0);
    });

    it('is not offered once nothing equipped supplies it, for a player who hasn\'t switched its system on', () => {
      service.clearSlot('Boots');
      service.clearSlot('Cloak');

      expect((service as any).gearList.getBestValueForAffixType('Physical Sheltering', 'Mythic')).toBe(0);
      expect(covered().get('Physical Sheltering')?.some(type => type.bonusType === 'Mythic')).toBe(false);
    });

    it('is offered at its best total from every slot, with nothing equipped, once its system is on', () => {
      service.clearSlot('Boots');
      service.clearSlot('Cloak');

      TestBed.inject(ItemBonusSettingsService).setEnabled('mythic', true);

      expect((service as any).gearList.getBestValueForAffixType('Physical Sheltering', 'Mythic')).toBeGreaterThan(4);
      expect(covered().get('Physical Sheltering')?.find(type => type.bonusType === 'Mythic')?.value).toBe(0);
      expect(covered().get('Physical Sheltering')?.some(type => type.bonusType === 'Reaper')).toBe(false);

      TestBed.inject(ItemBonusSettingsService).setEnabled('mythic', false);

      expect(covered().get('Physical Sheltering')?.some(type => type.bonusType === 'Mythic')).toBe(false);
    });
  });

  // The opt-in systems (ItemBonusSettingsService) and the shortcuts for setting them across the build.
  describe('Mythic Boosts, Reaper bonuses and Curses', () => {
    let service: EquippedService;
    let bonuses: ItemBonusService;
    const bonusNames = (slot: string) => Object.fromEntries(
      Object.entries(service.getSlotsSnapshot().get(slot)?.bonuses ?? {}).map(([kind, option]) => [kind, option?.name]));

    beforeEach(() => {
      service = TestBed.inject(EquippedService);
      bonuses = TestBed.inject(ItemBonusService);
      vi.spyOn(TestBed.inject(AffixAvailabilityService), 'getScarcityWeight').mockReturnValue(1);
    });

    it('offers Fortune at a curse\'s best value once Curses are on', () => {
      const gearList = (service as any).gearList;
      expect(gearList.getBestValueForAffixType('Strength', 'Fortune')).toBe(0);

      TestBed.inject(ItemBonusSettingsService).setEnabled('curse', true);

      expect(gearList.getBestValueForAffixType('Strength', 'Fortune')).toBe(2);
      expect(gearList.getBestValueForAffixType('Physical Sheltering', 'Mythic')).toBe(0);
    });

    it('keeps a slot\'s bonuses when a different item goes into it', () => {
      service.set(makeItem('Old Helm', 'Helm', 'Helm', []));
      service.setItemBonus('Helm', 'mythic', bonuses.find('mythic', 'Helm', 'Mythic +3: PRR/MRR'));

      service.set(makeItem('New Helm', 'Helm', 'Helm', []));

      expect(service.getSlotsSnapshot().get('Helm')?.name).toBe('New Helm');
      expect(bonusNames('Helm')).toEqual({ mythic: 'Mythic +3: PRR/MRR' });
    });

    it('takes the same item set again as it is given, so a bonus can be removed', () => {
      service.set(makeItem('Old Helm', 'Helm', 'Helm', []));
      service.setItemBonus('Helm', 'mythic', bonuses.find('mythic', 'Helm', 'Mythic +3: PRR/MRR'));

      service.set(makeItem('Old Helm', 'Helm', 'Helm', []));

      expect(bonusNames('Helm')).toEqual({});
    });
  });

  it('covers a Fortune bonus, which does not stack, at its best value', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    service.setImportantAffixes(['Strength']);
    service.set(makeItem('Belt', 'Belt', 'Belts', [{ name: 'Strength', type: 'Fortune', value: 1 }]));
    service.set(makeItem('Gloves', 'Gloves', 'Gloves', [{ name: 'Strength', type: 'Fortune', value: 2 }]));

    let map = new Map<string, Array<{ bonusType: string; value: number }>>();
    service.getCoveredAffixes().subscribe(value => (map = value)).unsubscribe();

    expect(map.get('Strength')?.find(type => type.bonusType === 'Fortune')?.value).toBe(2);
  });

  it('covers a Fortune bonus only while equipped gear supplies it, since game data has no such type', () => {
    const service: EquippedService = TestBed.inject(EquippedService);
    service.setImportantAffixes(['Strength']);
    const fortune = () => {
      let map = new Map<string, Array<{ bonusType: string; value: number }>>();
      service.getCoveredAffixes().subscribe(value => (map = value)).unsubscribe();
      return map.get('Strength')?.some(type => type.bonusType === 'Fortune');
    };

    expect((service as any).gearList.getBestValueForAffixType('Strength', 'Fortune')).toBe(0);
    expect(fortune()).toBe(false);

    service.set(makeItem('Belt', 'Belt', 'Belts', [{ name: 'Strength', type: 'Fortune', value: 1 }]));
    expect(fortune()).toBe(true);
  });
});
