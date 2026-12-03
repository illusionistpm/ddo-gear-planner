// Runs before every spec file (see `setupFiles` for the test target in angular.json).
// The unit-test builder initialises TestBed itself; this only stubs game data.

import { TestBed } from '@angular/core/testing';
import { GameDataService } from './app/gear/game-data.service';
import { useMasterworksScalingData } from './app/gear/masterworks-scaling';
import { AffixDescriptionService } from './app/affixes/affix-description.service';
import { RawCraftingData, RawEssenceCraftingData, RawFiligreeData, RawItem, RawItemBonusData, RawSetData } from './app/gear/game-data-types';
import itemsList from '@data/items.json';
import craftingListRaw from '@data/crafting.json';
import essenceCraftingList from '@data/essence-crafting.json';
import setList from '@data/sets.json';
import filigreeData from '@data/filigree.json';
import itemBonusData from '@data/item-bonuses.json';

// GameDataService loads its JSON via dynamic import() in production so the data lands
// in lazy chunks instead of the initial bundle (see game-data.service.ts). Specs
// construct services synchronously right after TestBed.configureTestingModule, so
// every testing module gets this pre-populated stand-in instead of waiting on that
// async load.
const fakeGameData: GameDataService = {
  items: itemsList as RawItem[],
  crafting: craftingListRaw as RawCraftingData,
  essenceCrafting: essenceCraftingList as RawEssenceCraftingData,
  sets: setList as RawSetData,
  filigree: filigreeData as RawFiligreeData,
  itemBonuses: itemBonusData as RawItemBonusData,
  load: () => Promise.resolve(),
} as GameDataService;
// Items read the Masterworks curves without a service; give them the stubbed data, as load() would.
useMasterworksScalingData(fakeGameData.essenceCrafting, fakeGameData.items);

const originalConfigureTestingModule = TestBed.configureTestingModule.bind(TestBed);
TestBed.configureTestingModule = (moduleDef) => {
  const result = originalConfigureTestingModule(moduleDef);
  TestBed.overrideProvider(GameDataService, { useValue: fakeGameData });
  // Loaded, with no text: a spec's affix rows look as they did before descriptions, and nothing
  // waits on the lazy chunk. A spec about descriptions gives its own with use().
  TestBed.overrideProvider(AffixDescriptionService, { useFactory: () => {
    const descriptions = new AffixDescriptionService();
    descriptions.use({});
    return descriptions;
  } });
  return result;
};

// Specs run in jsdom, which has no layout engine (Chrome under Karma did). These are the
// layout APIs ShrinkToFitDirective touches; measuring nothing is enough for the specs.
if (!Range.prototype.getBoundingClientRect) {
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
}
if (typeof ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
}

// Many specs build the whole game database (a second or more each, several times that with
// every worker busy). Jasmine never timed out a synchronous spec; Vitest's 5s default
// does, and turned CPU contention into flaky failures.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

// Jasmine removed every `spyOn` spy when its spec finished; Vitest leaves them in place,
// so a stub in one test would otherwise leak into the next.
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

// Jasmine's runner yielded to the event loop between specs; Vitest (5 as well as 4) runs
// synchronous specs back to back on microtasks alone. A setTimeout left behind by one spec's
// services then never fires while the file runs, and pins that spec's whole service graph
// until the file ends: without this, a worker on effects-table / crafting-option-picker peaks
// near 2.5GB instead of 1.4GB, and the full run gets workers OOM-killed. Yield once per spec,
// after the previous spec's TestBed teardown.
beforeEach(() => new Promise<void>(resolve => setTimeout(resolve, 0)));

// The Mythic / Reaper / Curse opt-in is a stored preference (ItemBonusSettingsService) that changes
// which bonus types every affix has: a spec that switches one on must not leave it on for the next.
afterEach(() => localStorage.removeItem('ddo-gear-planner-item-bonus-kinds'));
// The planner's What's new card fetches /whats-new.html when it opens (WhatsNewService): there is
// no server here, so answer it as offline, which the card takes quietly. Specs of the card provide
// WHATS_NEW_SOURCE instead. And no spec's "seen" record may leak into the next.
const realFetch = globalThis.fetch;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
  String(input) === '/whats-new.html'
    ? Promise.reject(new TypeError('No whats-new.html under test'))
    : realFetch(input, init)) as typeof fetch;
afterEach(() => localStorage.removeItem('ddo-gear-planner-whats-new-seen'));
