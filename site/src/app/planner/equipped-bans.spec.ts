import { TestBed } from '@angular/core/testing';

import { Affix } from '../affixes/affix';
import { AffixService } from '../affixes/affix.service';
import { bannedAffixNamesIn } from '../affixes/banned-affixes';
import { BANNED_KEY, TRACKED_KEY } from '../build/build-param-keys';
import { QueryParamRecord } from '../build/query-param-types';
import { GearDbService } from '../gear/gear-db.service';
import { Item } from '../gear/item';
import { rankArtifacts } from './artifact-ranking';
import { EquippedService } from './equipped.service';

/** Banned affixes: kept apart from the tracked ones, carried in the build's params, and never suggested. */

function paramsOf(record: Record<string, string | string[]>) {
  return {
    keys: Object.keys(record),
    get: (key: string) => { const value = record[key]; return Array.isArray(value) ? value[0] ?? null : value ?? null; },
    getAll: (key: string) => { const value = record[key]; return Array.isArray(value) ? value : value === undefined ? [] : [value]; },
  };
}

const THREAT_DECREASE = 'Solar Gem of Threat Decrease (Legendary)';

describe('EquippedService bans', () => {
  let equipped: EquippedService;
  let gearDB: GearDbService;

  /** The params the service last handed QueryParamsService for the URL. */
  const urlParams = () => (equipped['params'].getValue() ?? {}) as QueryParamRecord;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    gearDB = TestBed.inject(GearDbService);
    equipped = TestBed.inject(EquippedService);
  });

  it('untracks an affix it bans, and unbans one it tracks: never both', () => {
    equipped.setImportantAffixes(['Incite', 'Doublestrike']);

    expect(equipped.banAffix('Incite')).toBe(true);
    expect(equipped.isImportantAffix('Incite')).toBe(false);
    expect(equipped.isBannedAffix('Incite')).toBe(true);
    expect(equipped.isImportantAffix('Doublestrike')).toBe(true);

    equipped.addImportantAffix('Incite');
    expect(equipped.isBannedAffix('Incite')).toBe(false);
    expect(equipped.isImportantAffix('Incite')).toBe(true);

    equipped.banAffix('Diversion');
    equipped.setImportantAffixes(['Diversion']);
    expect(equipped.getBannedAffixes().size).toBe(0);
  });

  it('carries bans in the build params, and restores them from a URL', () => {
    equipped.setImportantAffixes(['Doublestrike']);
    equipped.banAffix('Incite');
    expect(urlParams()[BANNED_KEY]).toEqual(['Incite']);
    expect(urlParams()[TRACKED_KEY]).toEqual(['Doublestrike']);

    equipped.unbanAffix('Incite');
    expect(urlParams()[BANNED_KEY]).toEqual([]);

    equipped.updateFromParams(paramsOf({ tracked: ['Doublestrike'], banned: ['Incite', 'Mystic Incite'] }));
    expect([...equipped.getBannedAffixes()]).toEqual(['Incite', 'Mystic Incite']);
    expect(urlParams()[BANNED_KEY]).toEqual(['Incite', 'Mystic Incite']);
  });

  it('reads a URL from before bans, or one tracking what it bans, without losing a goal', () => {
    equipped.banAffix('Incite');
    equipped.updateFromParams(paramsOf({ tracked: ['Doublestrike'] }));
    expect(equipped.getBannedAffixes().size).toBe(0);

    equipped.updateFromParams(paramsOf({ tracked: ['Incite'], banned: ['Incite', 'Diversion'] }));
    expect(equipped.isImportantAffix('Incite')).toBe(true);
    expect([...equipped.getBannedAffixes()]).toEqual(['Diversion']);
  });

  it('finds a banned affix inside an affix group: banning Diversion catches Occultation', () => {
    const affixSvc = TestBed.inject(AffixService);
    const occultation = new Affix({ name: 'Occultation', type: 'Bool', value: 1 });

    expect(bannedAffixNamesIn([occultation], new Set(['Diversion']), affixSvc)).toEqual(['Diversion']);
    expect(bannedAffixNamesIn([occultation], new Set(['Incite']), affixSvc)).toEqual([]);
  });

  describe('in the suggestion scorer', () => {
    /** A real item whose crafting includes a Sun Augment Slot, as the gear database has it. */
    function itemWithSunSlot(): Item {
      const item = gearDB.getSlots().flatMap(slot => gearDB.getFilteredGearBySlot(slot) ?? [])
        .find(candidate => (candidate.crafting ?? []).some(craftable => craftable.name === 'Sun Augment Slot'));
      expect(item).toBeTruthy();
      return item!;
    }
    const carries = (option: { affixes: ReadonlyArray<Affix> }, name: string) => option.affixes.some(affix => affix.name === name);

    it('never puts a crafting option with a banned affix in a candidate\'s slots', () => {
      // The Threat Decrease gem gives Diversion, Distant Diversion and Mystic Diversion together.
      equipped.setImportantAffixes(['Diversion']);
      const item = itemWithSunSlot();
      const suggested = () => equipped.getSuggestionScorer(item.slot, { deferGenericCrafting: false }).suggestedCrafting(new Item(item));

      expect(suggested().map(craft => craft.option.name)).toContain(THREAT_DECREASE);

      equipped.banAffix('Mystic Diversion');
      const crafts = suggested();
      expect(crafts.map(craft => craft.option.name)).not.toContain(THREAT_DECREASE);
      expect(crafts.filter(craft => carries(craft.option, 'Mystic Diversion'))).toEqual([]);
    });

    it('never puts one in the build\'s own empty slots either (Auto fill)', () => {
      equipped.setImportantAffixes(['Diversion']);
      equipped.set(new Item(itemWithSunSlot()));

      expect(equipped.planEmptyCrafting().map(craft => craft.option.name)).toContain(THREAT_DECREASE);

      equipped.banAffix('Mystic Diversion');
      expect(equipped.planEmptyCrafting().filter(craft => carries(craft.option, 'Mystic Diversion'))).toEqual([]);
    });
  });

  it('leaves minor artifacts with a banned affix out of the artifact ranking', async () => {
    equipped.setImportantAffixes(['Doublestrike', 'Melee Power']);
    const before = await rankArtifacts(equipped, gearDB);
    const withIncite = before.filter(entry => entry.item.affixes.some(affix => affix.name === 'Incite'));
    // Only a test of the ban if some artifact carries Incite.
    expect(withIncite.length).toBeGreaterThan(0);

    equipped.banAffix('Incite');
    const after = await rankArtifacts(equipped, gearDB);
    expect(after.some(entry => entry.item.affixes.some(affix => affix.name === 'Incite'))).toBe(false);
    expect(after.length).toBe(before.length - withIncite.length);
  });
});
