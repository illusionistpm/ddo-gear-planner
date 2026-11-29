import { TestBed } from '@angular/core/testing';

import { GearDbService } from '../../gear/gear-db.service';
import { parseDdoBuilderFile } from './ddobuilder-file';
import { DDOBUILDER_FIXTURE } from './ddobuilder-fixture';
import { DdoBuilderImportPlan, DdoBuilderImportService } from './ddobuilder-import.service';

describe('DdoBuilderImportService', () => {
  let service: DdoBuilderImportService;
  const planSet = (index: number) => service.plan(parseDdoBuilderFile(DDOBUILDER_FIXTURE).gearSets[index]);
  const slot = (plan: DdoBuilderImportPlan, name: string) => plan.slots.find(entry => entry.slot === name)!;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    TestBed.inject(GearDbService);
    service = TestBed.inject(DdoBuilderImportService);
  });

  it('finds an augment chosen by level at the tier DDOBuilder saved', () => {
    const cloak = slot(planSet(0), 'Cloak');
    expect(cloak.item.name).toBe('Sailcloth Cloak');
    // Index 8 of Diamond of Constitution's ladder is ML 32, +14.
    expect(cloak.augments).toEqual(['Diamond of Constitution +14']);
    expect(cloak.item.getCraftingByName('Blue Augment Slot')?.selected.name).toBe('Diamond of Constitution +14');
  });

  it("puts each augment in one of the item's own slots, under the planner's name for it", () => {
    const necklace = slot(planSet(1), 'Necklace');
    expect(necklace.augments).toContain('Diamond of Festive Dexterity +2');
    const chosen = necklace.item.crafting.map(craftable => craftable.selected.name).filter(name => name);
    expect(chosen).toEqual(['Diamond of Festive Dexterity +2']);
  });

  it('takes Mythic, Reaper and Curse augments as the item bonuses they are here', () => {
    const plan = planSet(1);
    expect(slot(plan, 'Necklace').item.bonuses.mythic?.name).toBe('Mythic +1: PRR/MRR');
    expect(slot(plan, 'Necklace').item.bonuses.curse?.name).toBe('Curse of Major Strength');
    expect(slot(plan, 'Helm').item.bonuses.reaper?.name).toBe('Reaper Helmet Enchantment');
  });

  it("lists what the planner doesn't have rather than putting something near it in its place", () => {
    const plan = planSet(1);
    expect(plan.missingItems).toEqual([{ slot: 'Goggles', name: 'Cannith Crafted Goggles' }]);
    expect(slot(plan, 'Necklace').missingAugments).toEqual(['Sapphire of Negative Healing Amplification']);
    expect(plan.missingFiligrees).toEqual(['Not A Real Filigree: +9 Nonsense']);
  });

  it("matches filigrees to the planner's names, keeping rarity", () => {
    expect(planSet(1).filigrees.artifact).toEqual([
      { name: "Snake Bite/Grandfather's Shield: Constitution", rare: true },
      { name: 'Shattered Device: Physical Resistance Rating', rare: false },
    ]);
  });

  it("leaves the game database's own items untouched", () => {
    planSet(1);
    const fresh = TestBed.inject(GearDbService).findGearBySlot('Necklace', 'Key of Rhukaan Draal')!;
    expect(fresh.crafting.every(craftable => !craftable.selected.name)).toBe(true);
    expect(fresh.bonuses).toEqual({});
  });
});
