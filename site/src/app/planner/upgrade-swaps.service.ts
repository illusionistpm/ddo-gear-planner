import { Injectable } from '@angular/core';

import { BuildCompareService } from '../compare/build-compare.service';
import { GearDbService } from '../gear/gear-db.service';
import { Item } from '../gear/item';
import { BuildModel, buildModelOf } from './build-snapshot';
import { carryAugments } from './carried-augments';
import { EquippedService } from './equipped.service';
import { FiligreeLoadoutService } from './filigree-loadout.service';
import { withSuggestedCrafting } from './suggestion-scorer';
import { AffixChange, evaluateSwap, TotalsCache, withCachedActiveAffixes } from './upgrade-swaps';

/**
 * How many of a slot's candidates, best first by the suggestion drawer's score, are checked against
 * the build. Checking is exact but costs a build's worth of totals each; the drawer's score only picks
 * which to check, and never decides whether a swap is an upgrade.
 */
export const CANDIDATES_PER_SLOT = 30;

/** One item swap and what it does to the tracked affixes. */
export interface UpgradeSwap {
  slot: string;
  /** What the slot holds now. */
  current: Item;
  /**
   * What would go in, ready to equip: the current item's augments (carryAugments), the crafting the
   * drawer would suggest for its other systems, and the slot's bonuses.
   */
  item: Item;
  /** Augment slots the item has that the current one doesn't ("Yellow Augment Slot"), left empty. */
  emptySlots: string[];
  raised: AffixChange[];
  /** Empty for an upgrade; one affix for a trade. */
  lowered: AffixChange[];
  /** The suggestion drawer's score for the item, less the current item's: the order swaps are listed in. */
  scoreGain: number;
  after: BuildModel;
}

export interface UpgradeSearch {
  /** The build as it is. */
  before: BuildModel;
  /** Upgrades (nothing tracked lower) and trades that lower one tracked affix, best first. */
  swaps: UpgradeSwap[];
}

/**
 * Looks for single-item swaps that make the build better on its tracked affixes: for each filled slot,
 * the drawer's best-scored candidates, each with the current item's augments and the drawer's crafting
 * for the rest, compared with the
 * build as the compare page compares two builds. Weapons and offhands are swapped only for their own
 * type, which the build's feats chose.
 */
@Injectable({ providedIn: 'root' })
export class UpgradeSwapsService {
  constructor(
    private readonly equipped: EquippedService,
    private readonly gearDB: GearDbService,
    private readonly filigree: FiligreeLoadoutService,
    private readonly compare: BuildCompareService
  ) { }

  /**
   * The swaps for the build as it is now. Yields to the browser between slots, so the page stays
   * responsive; returns null once `cancelled()` says the answer is no longer wanted.
   */
  async find(cancelled: () => boolean = () => false): Promise<UpgradeSearch | null> {
    const plain = this.compare.swapDeps();
    const deps = { ...plain, affixSvc: withCachedActiveAffixes(plain.affixSvc) };
    const before = this.currentModel();
    const beforeTotals = new TotalsCache(before, deps);
    const swaps: UpgradeSwap[] = [];
    const slots = this.equipped.getSlotsSnapshot();
    for (const [slot, current] of slots) {
      if (!current) {
        continue;
      }
      await nextTask();
      if (cancelled()) {
        return null;
      }
      const scorer = this.equipped.getSuggestionScorer(slot);
      const currentScore = scorer(current);
      const candidates = this.candidatesFor(slot, current)
        .map(item => ({ item, score: scorer(item) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, CANDIDATES_PER_SLOT);
      for (const { item, score } of candidates) {
        const copy = withSuggestedCrafting(item, scorer.suggestedCrafting(item));
        const emptySlots = carryAugments(copy, current);
        // As equipping it would: the slot keeps its Mythic Boost, Reaper bonus and Curse.
        copy.bonuses = { ...current.bonuses, ...copy.bonuses };
        const outcome = evaluateSwap(before, beforeTotals, slot, copy, deps);
        if (outcome.raised.length && outcome.lowered.length <= 1) {
          swaps.push({ slot, current, item: copy, emptySlots, ...outcome, scoreGain: score - currentScore });
        }
      }
    }
    swaps.sort((a, b) => a.lowered.length - b.lowered.length || b.scoreGain - a.scoreGain);
    return { before, swaps };
  }

  /** The planner's build as the compare page models a saved one. */
  currentModel(): BuildModel {
    return buildModelOf({
      slots: this.equipped.getSlotsSnapshot(),
      filigreeLoadout: this.filigree.getLoadout(),
      externalEntries: this.equipped.getExternalAffixesSnapshot(),
      tracked: new Set(this.equipped.getImportantAffixes()),
      unknownItems: [],
    }, this.compare.swapDeps());
  }

  /** What may replace `current`: the drawer's list for the slot, less banned gear and other weapon types. */
  private candidatesFor(slot: string, current: Item): Item[] {
    const sameType = (slot === 'Weapon' || slot === 'Offhand') && !!current.type;
    return this.equipped.getCompatibleGearForSlot(slot, this.gearDB.getFilteredGearBySlot(slot) ?? [])
      .filter(item => item.name !== current.name && !item.isGeneratedEssenceCraftingBlank())
      .filter(item => !sameType || item.type === current.type)
      .filter(item => !this.equipped.bannedAffixesOf(item).length);
  }
}

function nextTask(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve));
}
