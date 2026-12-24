import { Injectable, NgZone, OnDestroy } from '@angular/core';
import { Observable, BehaviorSubject, Subject } from 'rxjs';

import { Item } from '../gear/item';
import { Affix } from '../affixes/affix';
import { AffixRank } from '../affixes/affix-rank.enum';
import { OPPOSITE_GOALS } from '../affixes/opposite-goals';

import { GearDbService, SetBonusThreshold } from '../gear/gear-db.service';
import { ParamsAdapter, QueryParamsListener, QueryParamsService } from '../build/query-params.service';
import { QueryParamRecord } from '../build/query-param-types';
import {
  getStoredActiveTab,
  getStoredCollapsedTrackedAffixGroups,
  getStoredTrackedAffixGroupMode,
  storeActiveTab,
  storeCollapsedTrackedAffixGroups,
  storeTrackedAffixGroupMode
} from './planner-view-state-storage';
import {
  BANNED_KEY, craftKey, FILIGREE_KEY, itemBonusKey, mlKey, NONGEAR_KEY, TRACKED_KEY
} from '../build/build-param-keys';
import { bannedAffixNamesIn } from '../affixes/banned-affixes';
import { AffixService } from '../affixes/affix.service';
import { AffixAvailabilityService } from '../affixes/affix-availability.service';
import { EssenceCraftingService } from '../gear/essence-crafting.service';
import { ItemBonusService } from '../gear/item-bonus.service';
import { ITEM_BONUS_KINDS, ItemBonusKind } from '../gear/item-bonus';
import { CraftableOption } from '../gear/craftable-option';
import { emptiesOffhand, limitsOffhandToRuneArms, slotsFromParams } from './slots-from-params';
import { perfCount, perfMeasure, perfStart } from '../shared/perf-trace';
import { CoveredBonusType, moderateValueThreshold } from '../affixes/tracked-affix-derivation';
import { ExternalAffixEntry, parseExternalAffixEntries } from '../affixes/external-affix';
import { affixTypeKey } from '../affixes/affix-type-key';
import { FILIGREE_TRACKING_MIN_LEVEL, MAX_FILIGREE_SLOTS_AFFIX } from '../affixes/filigree-affix';
import { FiligreeDbService } from '../gear/filigree-db.service';
import { FILIGREE_ONLY_BONUS_TYPES } from '../gear/filigree';
import { FiligreeLoadoutService } from './filigree-loadout.service';
import {
  AffixSource, bestValueFor, BuildView, compoundBonusTypes, countSets, equippedItemBonusTypes, externalValuesFor, setBonusesOf, sourcesFor,
  valuesForAffixType
} from '../affixes/build-totals';
import { expandTrackedAffixNames } from '../affixes/tracked-affix-family';
import {
  BuildCraft, makeSuggestionScorer, SuggestionScorer, SuggestionScorerOptions, utilityWeightFactor, withSuggestedCrafting
} from './suggestion-scorer';
import { combineBonusTypeValues, isSummedBonusType } from '../affixes/summed-bonus-types';
import { plainGearText } from '../build/gear-text';

/** Minimal shape of the browser's IdleDeadline, used without a lib.dom dependency. */
interface IdleWorkDeadline {
  timeRemaining(): number;
}

/**
 * Runs `work` when the browser is idle (falling back to setTimeout on
 * engines without requestIdleCallback, e.g. Safari) rather than as soon as
 * possible, so it never competes with rendering the way a chain of
 * setTimeout(0) calls can. Given a timeout, the browser runs it anyway once
 * that long has passed without a genuine idle period, so a busy page doesn't
 * indefinitely starve the warmup of the chance to ever make progress. `work`
 * gets the real IdleDeadline (or a synthetic one good for ~5ms on the
 * setTimeout fallback) so callers can drain as much as actually fits in the
 * slice instead of assuming a fixed batch size.
 */
function scheduleIdleWork(work: (deadline: IdleWorkDeadline) => void, timeoutMs = 50): void {
  const w = window as unknown as {
    requestIdleCallback?: (cb: (deadline: IdleWorkDeadline) => void, opts?: { timeout: number }) => number
  };
  if (w.requestIdleCallback) {
    w.requestIdleCallback(work, { timeout: timeoutMs });
  } else {
    const deadline = performance.now() + 5;
    setTimeout(() => work({ timeRemaining: () => Math.max(0, deadline - performance.now()) }), 0);
  }
}

// Bonus per equipped piece of a set that is the *only* source of an uncovered
// tracked need. Small on purpose: it should reorder pieces within a slot, not
// swamp the affix-value signal.
const SET_PIECE_NUDGE = 0.6;

export interface VisibleSetBonus {
  setName: string;
  pieces: number;
  tiers: Array<SetBonusThreshold>;
  /** A filigree set, counted over the weapon's and artifact's filigrees; absent for a gear set. */
  filigree?: boolean;
}

export interface EquippedItemEvent {
  slot: string;
  itemName: string;
}

/** Something not yet equipped - a previewed item, a crafting option, an augment - ranked as if it were. */
export interface RankCandidate {
  /** The equipment slot it would replace, or null when it is added without replacing anything. */
  slot: string | null;
  /** Every affix it would contribute, the one being ranked among them, with affix groups flattened. */
  activeAffixes: Affix[];
  /** The sets it would count as a piece of. */
  sets: string[];
}

export interface AsEquippedRanking {
  rank: AffixRank;
  /** Set when the swap would lower the build's best value: the value it would lose. */
  downgradeFrom?: number;
}

export type TrackedAffixGroupMode = 'category' | 'slots';

export interface TrackedAffixViewState {
  groupMode: TrackedAffixGroupMode;
  collapsed: string[];
}

export type PlannerTab = 'equipment' | 'affixes';

@Injectable({
  providedIn: 'root'
})
export class EquippedService implements QueryParamsListener, OnDestroy {
  // null means the slot is empty.
  private slots: Map<string, BehaviorSubject<Item | null>>;
  private importantAffixes: Set<string>;
  /** Affixes the player has banned (BANNED_KEY): never tracked at the same time. */
  private bannedAffixes = new Set<string>();
  private bannedAffixesSubject = new BehaviorSubject<ReadonlySet<string>>(new Set<string>());
  private externalAffixes: ExternalAffixEntry[] = [];
  private externalAffixesSubject = new BehaviorSubject<ExternalAffixEntry[]>([]);
  private nextExternalAffixId = 1;

  private coveredAffixes: BehaviorSubject<Map<string, CoveredBonusType[]>>;
  private activeSetBonuses = new BehaviorSubject<Array<[string, Array<Affix>]>>([]);
  private visibleSetBonuses = new BehaviorSubject<Array<VisibleSetBonus>>([]);
  private importantAffixesSubject = new BehaviorSubject<Set<string>>(new Set<string>());
  private equippedItemSubject = new Subject<EquippedItemEvent>();

  // Planner view state, persisted in localStorage - see planner-view-state-storage.ts.
  private activeMainTab: PlannerTab = 'equipment';
  private plannerTabSubject = new BehaviorSubject<PlannerTab>('equipment');
  private trackedAffixGroupMode: TrackedAffixGroupMode = 'category';
  private collapsedTrackedAffixGroups = new Set<string>();
  private trackedAffixViewSubject = new BehaviorSubject<TrackedAffixViewState>({
    groupMode: 'category',
    collapsed: [],
  });
  private batchingDerivedStateUpdates = false;
  private derivedStateDirty = false;
  private importantAffixesDirty = false;

  private params: BehaviorSubject<QueryParamRecord | null>;

  private setOnlyUncoveredSets?: Set<string>;
  private openAugmentSlotsCache = new Map<string, Set<string>>();
  private suppliableSlotsCache = new Map<string, Set<string>>();
  private bestEquippedValueCache = new Map<string, number>();
  private availabilityWarmupToken = 0;

  // Each slot's item, kept in step with the slot subjects: what the stacking rules iterate,
  // on the gear list's hot ranking path, without reading every subject each time.
  private readonly slotValues = new Map<string, Item | null>();
  // The build as the stacking rules in build-totals.ts read it, over the live slots.
  private readonly view: BuildView = {
    items: () => this.slotValues,
    setBonuses: () => this.activeSetBonuses.getValue(),
    externalEntries: () => this.externalAffixes,
    filigreeFor: (affixName, bonusType) => this.filigree.getContributionsFor(affixName, bonusType),
  };

  constructor(
    private gearList: GearDbService,
    private queryParams: QueryParamsService,
    private affixSvc: AffixService,
    private essenceCrafting: EssenceCraftingService,
    private availability: AffixAvailabilityService,
    private ngZone: NgZone,
    private filigreeDb: FiligreeDbService,
    private filigree: FiligreeLoadoutService,
    private itemBonuses: ItemBonusService
  ) {
    this.coveredAffixes = new BehaviorSubject<Map<string, CoveredBonusType[]>>(new Map<string, CoveredBonusType[]>());

    this.importantAffixes = new Set();

    this.slots = new Map<string, BehaviorSubject<Item | null>>();
    for (const slot of gearList.getSlots()) {
      this.slots.set(slot, new BehaviorSubject<Item | null>(null));
    }

    this.params = new BehaviorSubject<QueryParamRecord | null>(null);

    this.activeMainTab = getStoredActiveTab();
    this.plannerTabSubject.next(this.activeMainTab);
    this.trackedAffixGroupMode = getStoredTrackedAffixGroupMode();
    this.collapsedTrackedAffixGroups = getStoredCollapsedTrackedAffixGroups();
    this._emitTrackedAffixViewState();

    this.queryParams.registerOwnedSlots(gearList.getSlots());
    this.queryParams.register(this, this.params);
    this.queryParams.subscribe(this);

    for (const [slot, subject] of this.slots) {
      subject.subscribe(item => {
        // The first subscriber, so the stacking rules read the new item from here on.
        this.slotValues.set(slot, item);
        this.refreshDerivedStateAfterSlotChange();
      });
    }

    this.filigree.connectSlots(() => this.getSlotsSnapshot());
    this.filigree.edits().subscribe(() => {
      this.refreshDerivedState();
      this._updateRouterState();
    });

    // GearDbService subscribed first, so its filtered gear is already current when this runs.
    let filigreeTracked = this.isFiligreeTrackingActive();
    this.gearList.filters.getItemFilters().subscribe(() => {
      // Both caches are derived from the filtered gear (which augments and sets exist),
      // not just from what's equipped, so a filter change invalidates them too.
      this.setOnlyUncoveredSets = undefined;
      this.openAugmentSlotsCache.clear();
      this.suppliableSlotsCache.clear();
      const nowTracked = this.isFiligreeTrackingActive();
      if (nowTracked !== filigreeTracked) {
        filigreeTracked = nowTracked;
        this._updateCoveredAffixes(false);
      }
    });
    // A Mythic / Reaper / Curse system switched on or off: its bonus type joins or leaves every affix.
    this.gearList.getBonusTypesChanged().subscribe(() => this._updateCoveredAffixes(false));
  }

  updateFromParams(params: ParamsAdapter) {
    return perfMeasure('EquippedService.updateFromParams', () => {
      this.beginDerivedStateBatch();

      try {
        this.setImportantAffixes(params.getAll(TRACKED_KEY));
        this.setBannedAffixes(params.getAll(BANNED_KEY));
        this._restoreExternalAffixesFromParam(params.get(NONGEAR_KEY));
        this.filigree.restore(params.get(FILIGREE_KEY));
        this.refreshDerivedStateAfterSlotChange();

        for (const [slot, item] of slotsFromParams(params, this.gearList, this.essenceCrafting, this.itemBonuses)) {
          this.setSlot(slot, item);
        }
      } finally {
        this.endDerivedStateBatch();
      }

      this._updateRouterState();
    });
  }

  private beginDerivedStateBatch() {
    this.batchingDerivedStateUpdates = true;
    this.derivedStateDirty = false;
    this.importantAffixesDirty = false;
  }

  private endDerivedStateBatch() {
    const shouldEmitImportantAffixes = this.importantAffixesDirty;
    const shouldRefreshDerivedState = this.derivedStateDirty || shouldEmitImportantAffixes;

    this.batchingDerivedStateUpdates = false;
    this.derivedStateDirty = false;
    this.importantAffixesDirty = false;

    if (shouldEmitImportantAffixes) {
      this.importantAffixesSubject.next(new Set(this.importantAffixes));
    }

    if (shouldRefreshDerivedState) {
      this.refreshDerivedState();
    }
  }

  private refreshDerivedStateAfterSlotChange() {
    if (this.batchingDerivedStateUpdates) {
      this.derivedStateDirty = true;
      return;
    }

    this.refreshDerivedState();
  }

  private emitImportantAffixesChanged() {
    if (this.batchingDerivedStateUpdates) {
      this.importantAffixesDirty = true;
      return;
    }

    this.importantAffixesSubject.next(new Set(this.importantAffixes));
    this._updateCoveredAffixes();
  }

  private refreshDerivedState() {
    // Active set bonuses must be recomputed first: covered affix values are
    // derived from them (a set can supply an affix-group bonus like
    // "Spell Critical Damage" that resolves onto tracked member affixes).
    this.filigree.refreshContributions();
    this._updateActiveSetBonuses();
    this._updateCoveredAffixes(false);
  }

  _updateRouterState() {
    const done = perfStart('EquippedService._updateRouterState');
    const params: Record<string, string | number | Array<string>> = {};
    let craftingIdx = 0;
    for (const kv of this.slots) {
      const slot = kv[0];
      const item = kv[1].getValue();
      // An empty slot has no key at all - never `params[slot] = undefined`,
      // which a later paramsAdapterFromRecord would turn into a null slot name.
      if (item) {
        params[slot] = item.name;

        if (item.isEssenceCrafted()) {
          params[mlKey(slot)] = item.ml;
        }

        for (const kind of ITEM_BONUS_KINDS) {
          const bonus = item.bonuses[kind];
          if (bonus) {
            params[itemBonusKey(kind, slot)] = bonus.name;
          }
        }

        if (item.crafting) {
          for (const crafting of item.crafting) {
            if (!item.isCraftingSlotOpen(crafting)) {
              continue;
            }
            if (crafting.selected.affixes.length || crafting.selected.set || crafting.selected.name || crafting.selectedCraftingSystemName) {
              params[craftKey(craftingIdx, 'slot')] = slot;
              params[craftKey(craftingIdx, 'system')] = crafting.name;
              params[craftKey(craftingIdx, 'selected')] = crafting.getSelectedParamDescription();
              craftingIdx++;
            }
          }
        }
      }
    }

    params[TRACKED_KEY] = Array.from(this.importantAffixes);
    params[BANNED_KEY] = Array.from(this.bannedAffixes);

    if (this.externalAffixes.length) {
      params[NONGEAR_KEY] = JSON.stringify(this.externalAffixes);
    }

    const filigree = this.filigree.serialize();
    if (filigree) {
      params[FILIGREE_KEY] = filigree;
    }

    this.params.next(params);
    done({ keys: Object.keys(params).length });
  }

  _set(item: Item) {
    this.setSlot(item.slot, item);
  }

  private setSlot(slot: string, item: Item | null) {
    this.slots.get(slot)?.next(item);
  }

  private getSlotValue(slot: string): Item | null {
    return this.slots.get(slot)?.getValue() ?? null;
  }

  private getMainHand() {
    return this.getSlotValue('Weapon');
  }

  private _enforceOffhandCompatibility() {
    const mainHand = this.getMainHand();
    const offhand = this.getSlotValue('Offhand');
    if (!offhand) {
      return;
    }

    if (emptiesOffhand(mainHand)) {
      this.setSlot('Offhand', null);
    } else if (limitsOffhandToRuneArms(mainHand) && !offhand.isRuneArm()) {
      this.setSlot('Offhand', null);
    }
  }

  isOffhandDisabled() {
    return emptiesOffhand(this.getMainHand());
  }

  /** True for a slot that can't take an item right now - only the Offhand, behind a two-hander. */
  isSlotDisabled(slot: string): boolean {
    return slot === 'Offhand' && this.isOffhandDisabled();
  }

  isOffhandRuneArmOnly() {
    return limitsOffhandToRuneArms(this.getMainHand());
  }

  private isOffhandCompatible(item: Item) {
    if (!item || item.slot !== 'Offhand') {
      return true;
    }

    if (this.isOffhandDisabled()) {
      return false;
    }

    return !this.isOffhandRuneArmOnly() || item.isRuneArm();
  }

  /**
   * The game allows one Minor Artifact at a time, so an artifact can't go on while a different slot already
   * holds one (replacing the artifact in its own slot is fine). A build loaded with two artifacts keeps both;
   * once one is removed, it can't be put back.
   */
  isBlockedByArtifactLimit(item: Item) {
    return !!item?.artifact
      && this.getSlotNames().some(slot => slot !== item.slot && !!this.getSlotValue(slot)?.artifact);
  }

  canEquip(item: Item) {
    return this.isOffhandCompatible(item) && !this.isBlockedByArtifactLimit(item);
  }

  getCompatibleGearForSlot(slot: string, gear: Array<Item>) {
    let compatible = gear;
    if (slot === 'Offhand') {
      if (this.isOffhandDisabled()) {
        return [];
      }

      if (this.isOffhandRuneArmOnly()) {
        compatible = gear.filter(item => item.isRuneArm());
      }
    }

    return compatible.filter(item => !this.isBlockedByArtifactLimit(item));
  }

  /**
   * The gear that fits the current main hand. It does not apply the Minor Artifact limit: the item drawers
   * still list artifacts that limit rules out, under "Excluded by equipment" (see isBlockedByArtifactLimit).
   */
  getCompatibleGear(gear: Array<Item>) {
    return gear.filter(item => this.isOffhandCompatible(item));
  }

  set(item: Item) {
    if (!this.canEquip(item)) {
      return;
    }

    const done = perfStart('EquippedService.set');
    const copy = new Item(item);
    // A different item for the slot keeps the slot's Mythic Boost, Reaper bonus and Curse: what a slot
    // can carry doesn't depend on the item, and a plan to farm one outlives trying another piece there.
    // The same item set again is an edit of it (a bonus set to None included), so it is taken as given.
    const replaced = this.getSlotValue(item.slot);
    if (replaced && replaced.name !== item.name) {
      copy.bonuses = { ...replaced.bonuses, ...copy.bonuses };
    }
    this._set(copy);
    this._enforceOffhandCompatibility();

    this._updateRouterState();
    this.equippedItemSubject.next({ slot: item.slot, itemName: item.name });
    done({ slot: item.slot, item: item.name });
  }

  /**
   * Edits to several equipped items made as one: one URL write, so one step of undo. Each item must be
   * the one already in its slot, edited (its crafting, say) - nothing here carries a replaced item's
   * bonuses over, or checks the off hand, as set() does for a new item.
   */
  setEdited(items: ReadonlyArray<Item>) {
    const edited = items.filter(item => this.getSlotValue(item.slot)?.name === item.name);
    if (!edited.length) {
      return;
    }
    this.beginDerivedStateBatch();
    try {
      edited.forEach(item => this._set(new Item(item)));
    } finally {
      this.endDerivedStateBatch();
    }
    this._updateRouterState();
    edited.forEach(item => this.equippedItemSubject.next({ slot: item.slot, itemName: item.name }));
  }

  /**
   * What the crafting slots view's Auto fill would put in the equipped gear's empty crafting slots:
   * the suggestion scorer's own fill of the build, best gain for the build goals first.
   */
  planEmptyCrafting(): BuildCraft[] {
    // A slot name no item is in, so the scorer counts every equipped item as the build.
    return this.getSuggestionScorer('').buildCrafting();
  }

  /**
   * Fills the equipped gear's empty crafting slots (planEmptyCrafting), as one edit. Returns the
   * items as they were, for an undo, and how many slots were filled.
   */
  fillEmptyCrafting(): { before: Item[]; filled: number } {
    const bySlot = new Map<string, BuildCraft[]>();
    for (const craft of this.planEmptyCrafting()) {
      bySlot.set(craft.slot, [...(bySlot.get(craft.slot) ?? []), craft]);
    }
    const before: Item[] = [];
    const after: Item[] = [];
    let filled = 0;
    for (const [slot, crafts] of bySlot) {
      const item = this.getSlotValue(slot);
      if (!item) {
        continue;
      }
      const copy = withSuggestedCrafting(item, crafts);
      const changed = crafts.filter(({ index }) =>
        copy.crafting?.[index]?.getSelectedParamDescription() !== item.crafting?.[index]?.getSelectedParamDescription()).length;
      if (changed) {
        before.push(new Item(item));
        after.push(copy);
        filled += changed;
      }
    }
    this.setEdited(after);
    return { before, filled };
  }

  /** Sets the bonus of `kind` on the item equipped in `slot`, or removes it. */
  setItemBonus(slot: string, kind: ItemBonusKind, option: CraftableOption | undefined) {
    const item = this.getSlotValue(slot);
    if (!item || item.bonuses[kind] === option) {
      return;
    }
    const copy = new Item(item);
    if (option) {
      copy.bonuses[kind] = option;
    } else {
      delete copy.bonuses[kind];
    }
    this.setSlot(slot, copy);
    this._updateRouterState();
  }

  clearSlot(slot: string) {
    this.setSlot(slot, null);
    this._updateRouterState();
  }

  /**
   * Puts slots back as they were, for Undo: each holds the item given (or
   * nothing) exactly as it was, crafting choices included. No compatibility
   * rules run - the caller restores a combination that was worn together.
   */
  restoreSlots(slots: ReadonlyArray<readonly [string, Item | null]>) {
    for (const [slot, item] of slots) {
      this.setSlot(slot, item);
    }
    this._updateRouterState();
  }

  getSlot(slot: string) {
    const val = this.slots.get(slot);
    if (val) {
      return val.asObservable();
    }

    return null;
  }

  getSlots() {
    const slots = new Map<string, Observable<Item | null>>();
    for (const pair of this.slots.entries()) {
      slots.set(pair[0], pair[1].asObservable());
    }

    return slots;
  }

  getEquippedItemEvents() {
    return this.equippedItemSubject.asObservable();
  }

  getSlotsSnapshot(): Map<string, Item | null> {
    const slots = new Map<string, Item | null>();
    for (const pair of this.slots.entries()) {
      slots.set(pair[0], pair[1].value);
    }

    return slots;
  }

  getEquippedItemCount(): number {
    let count = 0;
    for (const subject of this.slots.values()) {
      if (subject.value) {
        count++;
      }
    }
    return count;
  }

  isBuildEmpty(): boolean {
    return this.getEquippedItemCount() === 0;
  }

  getSlotNames() {
    const slots = new Array<string>();
    for (const slot of this.slots.keys()) {
      slots.push(slot);
    }

    return slots;
  }

  getCoveredAffixes() {
    return this.coveredAffixes.asObservable();
  }

  getActiveSets() {
    perfCount('EquippedService.getActiveSets');
    return countSets(this.slotValues);
  }

  private _updateActiveSetBonuses() {
    const { setBonuses, visibleSets } = setBonusesOf(this.getActiveSets(), this.filigree.getSetPieces(),
      this.gearList, this.filigreeDb);
    this.activeSetBonuses.next(setBonuses);
    this.visibleSetBonuses.next(visibleSets);
  }

  getActiveSetBonuses() {
    return this.activeSetBonuses.getValue();
  }

  getActiveSetBonusesObservable() {
    return this.activeSetBonuses.asObservable();
  }

  getVisibleSetBonusesObservable() {
    return this.visibleSetBonuses.asObservable();
  }

  /**
   * Every value the build gets for an affix type, best first. With a `candidate`, the build as it
   * would be once the candidate replaced its slot: that slot's item left out, and set bonuses
   * recounted with the candidate's sets. The candidate's own affixes are not included.
   */
  private getValuesForAffixType(affixName: string, bonusType: string, candidate?: RankCandidate) {
    return valuesForAffixType(this.view, this.affixSvc, affixName, bonusType,
      candidate ? { skipSlot: candidate.slot, setBonuses: this.getSetBonusesWith(candidate) } : {});
  }

  /** The set bonuses the build would have once `candidate` replaced its slot. */
  private getSetBonusesWith(candidate: RankCandidate): Array<[string, Array<Affix>]> {
    return [...countSets(this.slotValues, candidate.slot, candidate.sets)]
      .map(([set, pieces]) => [set, this.gearList.getSetBonus(set, pieces)]);
  }

  /** What the build gets from one bonus type of an affix: its best value, or the sum of all of them for a summed type. */
  private _getBestValueForAffixType(affixName: string, bonusType: string) {
    return bestValueFor(this.view, this.affixSvc, affixName, bonusType);
  }

  getCurrentValueForAffixType(affixName: string, bonusType: string) {
    return this._getBestValueForAffixType(affixName, bonusType);
  }

  /** The sources the build's value for this bonus type comes from: those at the best value, or every one for a summed type. */
  getSourcesForAffixType(affixName: string, bonusType: string): AffixSource[] {
    return sourcesFor(this.view, this.affixSvc, affixName, bonusType);
  }

  /**
   * The affix's total across all slots and non-gear values, with `testSlot` holding `testItem` (null for
   * empty) instead of its real item. Non-gear values are in the baseline so gear isn't credited for a
   * bonus a spell or trance already gives, and a bonus type the player ignores adds nothing either way.
   */
  private _getTotalValueForAffixTestingItem(affixName: string, testSlot: string, testItem: Item | null) {
    const bestByType = new Map<string, number>();
    const offer = (bonusType: string, value: number) => {
      if (this.isAffixTypeIgnored(affixName, bonusType)) {
        return;
      }
      if (isSummedBonusType(bonusType)) {
        bestByType.set(bonusType, (bestByType.get(bonusType) ?? 0) + value);
      } else if ((bestByType.get(bonusType) ?? 0) < value) {
        bestByType.set(bonusType, value);
      }
    };

    for (const slot of this.slots) {
      const item = slot[0] === testSlot ? testItem : slot[1].getValue();
      if (item) {
        for (const affix of this.affixSvc.getActiveAffixes(item)) {
          if (this.affixSvc.resolvesToAffix(affix.name, affixName)) {
            offer(affix.type, affix.value);
          }
        }
      }
    }

    for (const entry of externalValuesFor(this.externalAffixes, this.affixSvc, affixName)) {
      offer(entry.bonusType, entry.value);
    }

    for (const entry of this.filigree.getContributionsFor(affixName)) {
      offer(entry.affix.type, entry.affix.value);
    }

    return Array.from(bestByType.values()).reduce((acc, val) => acc + val, 0);
  }

  hasItem(slot: string): boolean {
    return this.getSlotValue(slot) !== null;
  }

  isEquipped(item: Item) {
    if (!item) {
      return false;
    }
    return item.name === this.getSlotValue(item.slot)?.name;
  }

  /** A slot that can't take a suggested item: already filled, or disabled. */
  isLocked(slot: string) {
    return this.hasItem(slot) || this.isSlotDisabled(slot);
  }

  getUnlockedSlots() {
    const unlockedSlots = new Set<string>();
    for (const slot of this.getSlotNames()) {
      if (!this.isLocked(slot)) {
        unlockedSlots.add(slot);
      }
    }
    return unlockedSlots;
  }

  /**
   * The earlier suggestion score, which the drawer used before scorer v2 (getSuggestionScorer). Kept as
   * the baseline the suggestion harness (src/app/suggestion-eval) compares against.
   */
  getScore(item: Item) {
    let score = 0;
    // Slots still open to gear, plus the one this candidate would take. Scarcity
    // is measured against these so filled keystone slots stop counting and the
    // suggestions converge on a final set.
    const openSlots = this.getUnlockedSlots();
    openSlots.add(item.slot);
    const equippedSetCounts = this.getActiveSets();

    for (const affix of this.affixSvc.getActiveAffixes(item)) {
      if (this.importantAffixes.has(affix.name)) {
        const valWithNewItem = this._getTotalValueForAffixTestingItem(affix.name, item.slot, item);
        const valWithCurItem = this._getTotalValueForAffixTestingItem(affix.name, item.slot, null);

        const improvement = valWithNewItem - valWithCurItem;

        const bestVal = this.gearList.getBestValueForAffix(affix.name);

        const affixWeight = this.gearList.getAffixWeight(affix.name, bestVal);

        // Once equipped gear already covers this bonus type to the moderate
        // threshold, stop letting scarcity boost yet another source of it.
        const scarcity = this._isAffixTypeSufficient(affix.name, affix.type)
          ? 1
          : this.availability.getScarcityWeight(
              affix.name, affix.type, openSlots, equippedSetCounts,
              this.getSlotsStillAbleToSupply(affix.name, affix.type)
            );

        score += improvement / bestVal * affixWeight * scarcity;
      }
    }

    score += this._getSetCoverageNudge(item);

    return score;
  }

  /**
   * A scorer for the suggestion drawer of `slot`: what each candidate would add to the build's tracked
   * affixes, counting augments and assuming a minor artifact (see suggestion-scorer.ts). Built once per
   * drawer, since filling the build's own augment slots is the costly part. `options` overrides the
   * weighting, for the suggestion harness's comparisons.
   */
  getSuggestionScorer(slot: string, options: SuggestionScorerOptions = {}): SuggestionScorer {
    return makeSuggestionScorer({
      weightFactor: utilityWeightFactor,
      ...options,
      view: this.view,
      affixSvc: this.affixSvc,
      gearDB: this.gearList,
      slots: this.slotValues,
      // Max Filigree Slots too while the planner tracks it itself (Minor Artifact levels): it ranks
      // artifacts, and a one-slot artifact falls far behind a five-slot one at cap.
      tracked: this.isFiligreeTrackingActive() ? new Set([...this.importantAffixes, MAX_FILIGREE_SLOTS_AFFIX]) : this.importantAffixes,
      isIgnored: (affixName, bonusType) => this.isAffixTypeIgnored(affixName, bonusType),
      isBanned: this.bannedAffixes.size ? affixes => this.bannedAffixesIn(affixes).length > 0 : undefined,
      maxLevel: this.gearList.getMaxLevelFilter(),
      hiddenPacks: this.gearList.getHiddenPacks(),
      showRaidItems: options.showRaidItems ?? this.gearList.getShowRaidItems(),
    }, slot);
  }

  /**
   * True once currently equipped gear supplies at least 3/4 of the best
   * available value for this affix + bonus type — matching the effects table's
   * "moderate value" threshold. Past that point the need is handled.
   */
  private _isAffixTypeSufficient(affixName: string, bonusType: string): boolean {
    const best = Math.max(this.gearList.getBestValueForAffixType(affixName, bonusType),
      this.getBestEquippedValueForAffixType(affixName, bonusType));
    if (best <= 0) {
      return false;
    }
    return this.getCurrentValueForAffixType(affixName, bonusType) >= moderateValueThreshold(best);
  }

  /**
   * Rewards a candidate for belonging to a set that is the only source of a
   * still-uncovered tracked need, so set pieces surface in slot suggestions even
   * though the set bonus itself never appears among the item's own affixes.
   */
  private _getSetCoverageNudge(item: Item): number {
    const sets = item.getSets();
    if (!sets || !sets.length) {
      return 0;
    }
    const setOnly = this._getSetOnlyUncoveredSets();
    if (!setOnly.size) {
      return 0;
    }
    let matches = 0;
    for (const setName of sets) {
      if (setOnly.has(setName)) {
        matches++;
      }
    }
    return Math.min(matches, 2) * SET_PIECE_NUDGE;
  }

  private _getSetOnlyUncoveredSets(): Set<string> {
    if (this.setOnlyUncoveredSets) {
      return this.setOnlyUncoveredSets;
    }
    const result = new Set<string>();
    const openSlots = this.getUnlockedSlots();
    const equippedSetCounts = this.getActiveSets();
    for (const [affixName, types] of this.coveredAffixes.getValue()) {
      for (const entry of types) {
        if (entry.value || entry.bonusType === 'Bool') {
          continue;
        }
        // Remaining-slot aware: a bonus type whose last item slot just got
        // filled now counts as set-only too — and only if that set can still
        // reach its threshold.
        const info = this.availability.getRemainingAvailability(
          affixName, entry.bonusType, openSlots, equippedSetCounts,
          this.getSlotsStillAbleToSupply(affixName, entry.bonusType)
        );
        if (info.tier === 'set-only') {
          for (const source of info.setSources) {
            result.add(source.setName);
          }
        }
      }
    }
    this.setOnlyUncoveredSets = result;
    return result;
  }

  /**
   * The most of (affixName, bonusType) an equipped item has or can be crafted to - natively or
   * from one of its own crafting systems, chosen or not; 0 if none can. The item filters don't
   * apply: they decide which gear is offered, and this is already equipped, so its crafting is
   * in play even when the filters hide its source (a raid item's crafting is raid-only). The
   * coloured augment slots are left out, as the availability index leaves them out: which
   * augments exist is the filters' call (getSlotsWithOpenAugmentForAffixType). Memoised until
   * the next equipped-gear change.
   */
  getBestEquippedValueForAffixType(affixName: string, bonusType: string): number {
    const key = affixTypeKey(affixName, bonusType);
    const cached = this.bestEquippedValueCache.get(key);
    if (cached !== undefined) {
      return cached;
    }
    let best = 0;
    for (const item of this.slotValues.values()) {
      best = Math.max(best, Number(item?.getValue(affixName, bonusType, this.affixSvc) ?? 0));
    }
    this.bestEquippedValueCache.set(key, best);
    return best;
  }

  /**
   * Slots whose equipped item can still supply (affixName, bonusType) without
   * giving up a choice already made: a free augment slot that can host such an
   * augment (getSlotsWithOpenAugmentForAffixType), or one of the item's own
   * crafting systems, still empty, with an option granting it. The item filters
   * don't apply to the latter (see getBestEquippedValueForAffixType). Memoised as
   * getSlotsWithOpenAugmentForAffixType is.
   */
  getSlotsStillAbleToSupply(affixName: string, bonusType: string): Set<string> {
    const key = affixTypeKey(affixName, bonusType);
    const cached = this.suppliableSlotsCache.get(key);
    if (cached) {
      return cached;
    }
    const slots = new Set(this.getSlotsWithOpenAugmentForAffixType(affixName, bonusType));
    for (const [slotName, item] of this.slotValues) {
      if (item && !slots.has(slotName) && this.hasOpenCraftingFor(item, affixName, bonusType)) {
        slots.add(slotName);
      }
    }
    this.suppliableSlotsCache.set(key, slots);
    return slots;
  }

  private hasOpenCraftingFor(item: Item, affixName: string, bonusType: string): boolean {
    return (item.crafting ?? []).some(craftable =>
      !craftable.isColoredAugmentSystem
      && !craftable.selected?.affixes.length
      && item.isCraftingSlotOpen(craftable)
      && !!craftable.getBestMatchingOption(affixName, bonusType, this.affixSvc, option => item.isOptionAllowed(option)));
  }

  /**
   * Slots whose currently-equipped item still has a free augment slot able to
   * host an augment granting (affixName, bonusType). Filling a gear slot does
   * not consume its augment slots, so these stay available even though the slot
   * is "locked". Memoised until the next equipped-gear change.
   */
  getSlotsWithOpenAugmentForAffixType(affixName: string, bonusType: string): Set<string> {
    const key = affixTypeKey(affixName, bonusType);
    const cached = this.openAugmentSlotsCache.get(key);
    if (cached) {
      return cached;
    }

    const augmentNames = new Set<string>();
    for (const craftable of this.gearList.findAugmentsWithAffixAndType(affixName, bonusType)) {
      if (craftable.options && craftable.options.length) {
        augmentNames.add(craftable.name);
      }
    }

    const slots = new Set<string>();
    if (augmentNames.size) {
      for (const [slotName, subject] of this.slots) {
        const item = subject.getValue();
        if (!item || !item.crafting) {
          continue;
        }
        for (const craftable of item.crafting) {
          if (craftable.selected && craftable.selected.affixes.length !== 0) {
            continue; // already committed to something
          }
          const canHost = augmentNames.has(craftable.name) ||
            (craftable.hasCraftingSystemOptions() &&
              craftable.craftingSystemOptions.some(name => augmentNames.has(name)));
          if (canHost) {
            slots.add(slotName);
            break;
          }
        }
      }
    }

    this.openAugmentSlotsCache.set(key, slots);
    return slots;
  }

  private _getImportantAffixesToTypes() {
    const important = new Map<string, Map<string, number>>();
    const affixNames = [...this.importantAffixes];
    if (this.isFiligreeTrackingActive() && !this.importantAffixes.has(MAX_FILIGREE_SLOTS_AFFIX)) {
      affixNames.push(MAX_FILIGREE_SLOTS_AFFIX);
    }

    for (const affixName of affixNames) {
      const bonusTypes = new Map(this.gearList.affixToBonusTypes.get(affixName));
      // Types the level range's gear doesn't list for the affix but the build has all the same.
      const builtTypes = [...this.getEquippedItemBonusTypes(affixName), ...compoundBonusTypes(this.view, this.affixSvc, affixName)];
      for (const bonusType of builtTypes) {
        if (!bonusTypes.has(bonusType)) {
          bonusTypes.set(bonusType, 0);
        }
      }
      important.set(affixName, bonusTypes);
    }
    return important;
  }

  /**
   * The item-bonus types (Mythic, Reaper, Fortune) equipped gear supplies for an affix. GearDbService
   * offers only those whose system the player has switched on; a build that carries another (a shared
   * link, or a system since switched off) still shows it, since it counts towards the total.
   */
  private getEquippedItemBonusTypes(affixName: string): Set<string> {
    return equippedItemBonusTypes(this.view, this.affixSvc, affixName);
  }

  private isFiligreeTrackingActive() {
    return this.gearList.getMaxLevelFilter() >= FILIGREE_TRACKING_MIN_LEVEL;
  }

  /**
   * True for an affix that's tracked because of the current filters rather than because the user picked it
   * (Max Filigree Slots, once the level range reaches Minor Artifacts). It isn't in the stored tracked set, so
   * it never reaches a URL and can't be removed.
   */
  isDerivedTrackedAffix(affix: string) {
    return affix === MAX_FILIGREE_SLOTS_AFFIX && this.isFiligreeTrackingActive();
  }

  getImportantAffixes() {
    return this.importantAffixes;
  }

  getImportantAffixesObservable() {
    return this.importantAffixesSubject.asObservable();
  }

  getActiveMainTab() {
    return this.plannerTabSubject.asObservable();
  }

  setActiveMainTab(tab: PlannerTab) {
    if (this.activeMainTab === tab) {
      return;
    }
    this.activeMainTab = tab;
    this.plannerTabSubject.next(tab);
    storeActiveTab(tab);
  }

  getTrackedAffixViewState() {
    return this.trackedAffixViewSubject.asObservable();
  }

  setTrackedAffixGroupMode(mode: TrackedAffixGroupMode) {
    if (this.trackedAffixGroupMode === mode) {
      return;
    }
    this.trackedAffixGroupMode = mode;
    this._emitTrackedAffixViewState();
    storeTrackedAffixGroupMode(mode);
  }

  toggleTrackedAffixGroupCollapsed(key: string) {
    if (this.collapsedTrackedAffixGroups.has(key)) {
      this.collapsedTrackedAffixGroups.delete(key);
    } else {
      this.collapsedTrackedAffixGroups.add(key);
    }
    this._emitTrackedAffixViewState();
    storeCollapsedTrackedAffixGroups(this.collapsedTrackedAffixGroups);
  }

  private _emitTrackedAffixViewState() {
    this.trackedAffixViewSubject.next({
      groupMode: this.trackedAffixGroupMode,
      collapsed: Array.from(this.collapsedTrackedAffixGroups),
    });
  }

  /** What tracking these affixes actually tracks: each one along with its family. */
  expandTrackedAffixes(affixes: Iterable<string>) {
    return expandTrackedAffixNames(affixes, this.affixSvc);
  }

  setImportantAffixes(affixes: Array<string>) {
    this.importantAffixes = this.expandTrackedAffixes(affixes);
    // Tracking a banned affix unbans it.
    this.unbanQuietly(this.importantAffixes);
    this.emitImportantAffixesChanged();
  }

  getBannedAffixes(): ReadonlySet<string> {
    return this.bannedAffixes;
  }

  getBannedAffixesObservable(): Observable<ReadonlySet<string>> {
    return this.bannedAffixesSubject.asObservable();
  }

  isBannedAffix(affix: string): boolean {
    return this.bannedAffixes.has(affix);
  }

  /** The banned affixes among these (an item's, or a crafting option's), by name. */
  bannedAffixesIn(affixes: ReadonlyArray<Affix>): string[] {
    return bannedAffixNamesIn(affixes, this.bannedAffixes, this.affixSvc);
  }

  /** The banned affixes an item carries, by name: its own and its chosen crafting's. */
  bannedAffixesOf(item: Item): string[] {
    return this.bannedAffixes.size ? this.bannedAffixesIn(item.getActiveAffixes()) : [];
  }

  /**
   * Replaces the bans, as a build's URL or the guided setup states them. A tracked affix
   * can't be banned too: tracking wins, so a link from before bans can never lose a goal.
   */
  setBannedAffixes(affixes: Iterable<string>) {
    const next = new Set(Array.from(affixes, affix => this.affixSvc.getCanonicalName(affix))
      .filter(affix => !!affix && !this.importantAffixes.has(affix)));
    if (next.size === this.bannedAffixes.size && [...next].every(affix => this.bannedAffixes.has(affix))) {
      return;
    }
    this.bannedAffixes = next;
    this.bannedAffixesSubject.next(new Set(this.bannedAffixes));
    if (!this.batchingDerivedStateUpdates) {
      this._updateRouterState();
    }
  }

  /**
   * Bans an affix: items and crafting options carrying it leave the suggestions. A tracked
   * affix stops being tracked. Returns whether anything changed.
   */
  banAffix(affix: string): boolean {
    const name = this.affixSvc.getCanonicalName(affix);
    if (!name || this.bannedAffixes.has(name)) {
      return false;
    }
    this.bannedAffixes.add(name);
    this.bannedAffixesSubject.next(new Set(this.bannedAffixes));
    // Untracking updates the URL, bans and all; otherwise it's done here.
    if (!this.removeImportantAffixes([name]).length) {
      this._updateRouterState();
    }
    return true;
  }

  unbanAffix(affix: string): boolean {
    if (!this.bannedAffixes.delete(affix)) {
      return false;
    }
    this.bannedAffixesSubject.next(new Set(this.bannedAffixes));
    this._updateRouterState();
    return true;
  }

  /** Takes these off the bans without a URL update of its own: for a tracking change, which makes one. */
  private unbanQuietly(affixes: Iterable<string>): boolean {
    let changed = false;
    for (const affix of affixes) {
      changed = this.bannedAffixes.delete(affix) || changed;
    }
    if (changed) {
      this.bannedAffixesSubject.next(new Set(this.bannedAffixes));
    }
    return changed;
  }

  private _restoreExternalAffixesFromParam(raw: string | null) {
    const entries = parseExternalAffixEntries(raw, this.affixSvc);

    this.externalAffixes = entries;
    this.nextExternalAffixId = entries.reduce((max, entry) => Math.max(max, Number(entry.id) || 0), 0) + 1;
    this.externalAffixesSubject.next(this.externalAffixes);
  }

  addImportantAffix(affix: string) {
    return this.addImportantAffixes([affix]);
  }

  /**
   * Tracks several affixes (and their companions) with a single recompute, rather than one per affix.
   * A goal drops its opposite (OPPOSITE_GOALS): tracking Incite stops tracking Diversion. Within
   * one call, the later of two opposites wins.
   */
  addImportantAffixes(affixes: Iterable<string>) {
    const requested = Array.from(this.expandTrackedAffixes(affixes));
    const unbanned = this.unbanQuietly(requested);
    const addedAffixes = requested
      .filter((trackedAffix, i) => !requested.slice(i + 1).includes(OPPOSITE_GOALS.get(trackedAffix) ?? ''))
      .filter(trackedAffix => !this.importantAffixes.has(trackedAffix));
    if (!addedAffixes.length && unbanned) {
      this._updateRouterState();
    }
    if (addedAffixes.length) {
      for (const trackedAffix of addedAffixes) {
        this.importantAffixes.delete(OPPOSITE_GOALS.get(trackedAffix) ?? '');
        this.importantAffixes.add(trackedAffix);
      }
      this.importantAffixesSubject.next(new Set(this.importantAffixes));
      this._updateCoveredAffixes();
    }
    return addedAffixes;
  }

  removeImportantAffix(affix: string) {
    return this.removeImportantAffixes([affix]);
  }

  removeImportantAffixes(affixes: Iterable<string>) {
    const removedAffixes = Array.from(this.expandTrackedAffixes(affixes))
      .filter(trackedAffix => this.importantAffixes.has(trackedAffix));
    if (removedAffixes.length) {
      for (const trackedAffix of removedAffixes) {
        this.importantAffixes.delete(trackedAffix);
      }
      this.importantAffixesSubject.next(new Set(this.importantAffixes));
      this._updateCoveredAffixes();
    }
    return removedAffixes;
  }

  toggleImportantAffix(affix: string) {
    if (this.isImportantAffix(affix)) {
      this.removeImportantAffix(affix);
    } else {
      this.addImportantAffix(affix);
    }
  }

  /** The live build as the stacking rules (build-totals.ts) read it. */
  getBuildView(): BuildView {
    return this.view;
  }

  getExternalAffixesObservable(): Observable<ExternalAffixEntry[]> {
    return this.externalAffixesSubject.asObservable();
  }

  getExternalAffixesSnapshot(): ExternalAffixEntry[] {
    return this.externalAffixes;
  }

  getExternalAffixesForType(affixName: string, bonusType: string): ExternalAffixEntry[] {
    return this.externalAffixes.filter(entry => entry.affixName === affixName && entry.bonusType === bonusType);
  }

  addExternalAffixValue(affixName: string, bonusType: string, value: number, label: string): string {
    return this._addExternalAffix({
      id: String(this.nextExternalAffixId++),
      affixName,
      bonusType,
      kind: 'value',
      value,
      label
    });
  }

  addExternalAffixIgnored(affixName: string, bonusType: string, label: string): string {
    return this._addExternalAffix({
      id: String(this.nextExternalAffixId++),
      affixName,
      bonusType,
      kind: 'ignored',
      value: 0,
      label
    });
  }

  private _addExternalAffix(entry: ExternalAffixEntry): string {
    // Only one external entry per (affixName, bonusType) - a new one replaces
    // whatever was there before rather than stacking up duplicates.
    this.externalAffixes = [
      ...this.externalAffixes.filter(existing => existing.affixName !== entry.affixName || existing.bonusType !== entry.bonusType),
      entry
    ];
    this._emitExternalAffixesChanged();
    return entry.id;
  }

  /** Replaces every non-gear entry at once, as one edit: the DDOBuilder import's. */
  replaceExternalAffixes(entries: ReadonlyArray<Omit<ExternalAffixEntry, 'id'>>) {
    this.externalAffixes = entries.map(entry => ({ ...entry, id: String(this.nextExternalAffixId++) }));
    this._emitExternalAffixesChanged();
  }

  removeExternalAffix(id: string) {
    const before = this.externalAffixes.length;
    this.externalAffixes = this.externalAffixes.filter(entry => entry.id !== id);
    if (this.externalAffixes.length !== before) {
      this._emitExternalAffixesChanged();
    }
  }

  isAffixTypeIgnored(affixName: string, bonusType: string): boolean {
    return this.externalAffixes.some(entry =>
      entry.affixName === affixName && entry.bonusType === bonusType && entry.kind === 'ignored');
  }

  private _emitExternalAffixesChanged() {
    this.externalAffixesSubject.next(this.externalAffixes);
    this._updateCoveredAffixes();
  }

  isImportantAffix(affix: string) {
    perfCount('EquippedService.isImportantAffix');
    return this.importantAffixes.has(affix) || this.isDerivedTrackedAffix(affix);
  }

  getAffixRanking(affix: Affix) {
    perfCount('EquippedService.getAffixRanking');
    // The crafting guys are being passed in too, and they aren't actually affixes. Will have to sort that out.
    if (!affix) {
      return AffixRank.Irrelevant;
    }

    // A penalty only matters to an affix the build tracks - otherwise it would turn options red
    // (or tracked bonuses Mixed) over an affix nobody asked about.
    if (!this.importantAffixes.has(affix.name)) {
      return AffixRank.Irrelevant;
    }

    if (affix.type === 'Penalty') {
      return AffixRank.Penalty;
    }

    const values = this.getValuesForAffixType(affix.name, affix.type);

    // Values of a summed type add up rather than competing, so one never outranks or ties another
    // (ranked against the total, a +5 beside another +5 would read as outranked): one the build
    // already counts is part of the best, and any other would add to it.
    if (isSummedBonusType(affix.type)) {
      return values.some(entry => entry.value === affix.value) ? AffixRank.Best : AffixRank.BetterThanBest;
    }

    if (values.length === 0 || affix.value > values[0].value) {
      return AffixRank.BetterThanBest;
    } else if (affix.value === values[0].value) {
      if (values.length === 1 || affix.value > values[1].value) {
        return AffixRank.Best;
      } else {
        return AffixRank.BestTied;
      }
    } else {
      return AffixRank.Outranked;
    }
  }

  /**
   * Ranks an affix as it would be once `candidate` is equipped, replacing whatever is in its slot,
   * so teal/blue/amber mean the same as they do on equipped gear. BetterThanBest is kept for an
   * upgrade: the best value after the swap and higher than the build's best today. A value that
   * would be the best after the swap but is lower than today's is a downgrade, shown Outranked.
   * Set bonuses are recounted for the swap, so replacing a set piece can lose its set's bonus.
   */
  getAffixRankingAsEquipped(affix: Affix, candidate: RankCandidate): AsEquippedRanking {
    perfCount('EquippedService.getAffixRankingAsEquipped');
    // Today's ranking: how the value compares with the build as it is now.
    const rankNow = this.getAffixRanking(affix);
    // Filigree stays where it is when gear is swapped, so a filigree bonus ranks as it does today. (Weighing
    // it against the total below would count it twice: once as the build's, once as the candidate's.)
    if (rankNow === AffixRank.Irrelevant || rankNow === AffixRank.Penalty || FILIGREE_ONLY_BONUS_TYPES.has(affix.type)) {
      return { rank: rankNow };
    }

    const own = candidate.activeAffixes
      .filter(candidateAffix => candidateAffix.name === affix.name && candidateAffix.type === affix.type)
      .map(candidateAffix => candidateAffix.value);
    if (!own.includes(affix.value)) {
      own.push(affix.value);
    }
    const after = this.getValuesForAffixType(affix.name, affix.type, candidate)
      .map(entry => entry.value)
      .concat(own);

    // A summed type has no best value to beat, only a total to raise or lower.
    if (isSummedBonusType(affix.type)) {
      const totalNow = this._getBestValueForAffixType(affix.name, affix.type);
      const totalAfter = combineBonusTypeValues(affix.type, after);
      if (totalAfter > totalNow) {
        return { rank: AffixRank.BetterThanBest };
      }
      return totalAfter === totalNow ? { rank: AffixRank.Best } : { rank: AffixRank.Outranked, downgradeFrom: totalNow };
    }

    const best = Math.max(...after);
    if (affix.value < best) {
      return { rank: AffixRank.Outranked };
    }

    if (rankNow === AffixRank.BetterThanBest) {
      return { rank: AffixRank.BetterThanBest };
    }
    if (rankNow === AffixRank.Outranked) {
      return { rank: AffixRank.Outranked, downgradeFrom: this._getBestValueForAffixType(affix.name, affix.type) };
    }
    return { rank: after.filter(value => value === best).length > 1 ? AffixRank.BestTied : AffixRank.Best };
  }

  /**
   * The build with `item` in its slot in place of whatever is there, measured as the build's own
   * totals are, so sets are recounted and a compound counts through its parts: for one bonus type of
   * an affix, its value (the best, or the sum for a summed type) and what supplies it. The set
   * bonuses are worked out once, for any number of affixes.
   */
  measureWith(item: Item): {
    value: (affixName: string, bonusType: string) => number;
    sources: (affixName: string, bonusType: string) => AffixSource[];
  } {
    const items = new Map(this.slotValues).set(item.slot, item);
    const { setBonuses } = setBonusesOf(countSets(items), this.filigree.getSetPieces(), this.gearList, this.filigreeDb);
    const view: BuildView = { ...this.view, items: () => items, setBonuses: () => setBonuses };
    return {
      value: (affixName, bonusType) => bestValueFor(view, this.affixSvc, affixName, bonusType),
      sources: (affixName, bonusType) => sourcesFor(view, this.affixSvc, affixName, bonusType)
    };
  }

  private _updateCoveredAffixes(updateRouterState = true) {
    // affixName => Array of {bonusType, Array of {slot: value}}
    this.setOnlyUncoveredSets = undefined;
    this.openAugmentSlotsCache.clear();
    this.suppliableSlotsCache.clear();
    this.bestEquippedValueCache.clear();
    const newMap = new Map<string, CoveredBonusType[]>();

    const importantAffixes = this._getImportantAffixesToTypes();
    for (const affix of importantAffixes) {
      const affixName = affix[0];
      const affixTypes = affix[1];

      const array: CoveredBonusType[] = [];
      for (const type of affixTypes.keys()) {
        const bestVal = this._getBestValueForAffixType(affixName, type);
        array.push({ bonusType: type, value: bestVal });
      }
      newMap.set(affixName, array);
    }

    this.coveredAffixes.next(newMap);
    // Warm AffixAvailabilityService's per-(affix, bonusType) cache off the
    // critical path (URL restore / toggling a tracked affix), instead of
    // letting getScore() pay for the first-ever lookup synchronously mid-click
    // when a slot's suggestions are scored.
    this._scheduleAvailabilityWarmup(importantAffixes);
    if (updateRouterState) {
      this._updateRouterState();
    }
  }

  /**
   * Populates AffixAvailabilityService's per-(affix, bonusType) cache, so URL
   * restore / toggling a tracked affix doesn't block a long synchronous task
   * (the page can still paint) while still (usually) finishing well before
   * the player opens a slot. Each idle slice drains pairs while genuine idle
   * time remains rather than doing a fixed batch size - now that
   * GearDbService answers each pair from a precomputed index, a single pair
   * is cheap enough that one-per-callback would just leave most of a typical
   * idle slice unused and take many more ticks (and more wall-clock time) to
   * finish than necessary; but a pair's cost isn't zero (findSetsWithAffixAndType
   * / findAugmentsWithAffixAndType aren't indexed), so it's still checked
   * per-pair rather than assumed away. A newer call supersedes an in-flight
   * one via the token, so a rapid affix toggle doesn't pile up redundant work.
   */
  // Only ever destroyed with a spec's TestBed. A warmup still rescheduling itself would pin the
  // spec's whole service graph and game data until it finished, and a few of those exhaust the heap.
  ngOnDestroy() {
    this.availabilityWarmupToken++;
  }

  private _scheduleAvailabilityWarmup(importantAffixes: Map<string, Map<string, number>>) {
    const pairs: Array<[string, string]> = [];
    for (const [affixName, types] of importantAffixes) {
      for (const type of types.keys()) {
        pairs.push([affixName, type]);
      }
    }
    if (!pairs.length) {
      return;
    }

    // Fixed one-time cost (build the item/augment lookup indexes), paid up
    // front rather than left to land inside whichever pair below happens to
    // be queried first - see warmAvailabilityIndexes' doc comment.
    this.gearList.warmAvailabilityIndexes();

    const token = ++this.availabilityWarmupToken;
    let index = 0;
    const runSlice = (deadline: IdleWorkDeadline) => {
      if (token !== this.availabilityWarmupToken) {
        return;
      }
      // Always take at least one pair, deadline or not - under sustained load
      // timeRemaining() can read ~0 on every tick, and without this floor the
      // loop would keep rescheduling forever without ever making progress.
      let processedOne = false;
      while (index < pairs.length && (!processedOne || deadline.timeRemaining() > 0)) {
        const [affixName, type] = pairs[index++];
        this.availability.getAvailability(affixName, type);
        processedOne = true;
      }
      if (index < pairs.length) {
        scheduleIdleWork(runSlice);
      }
    };
    // Run outside Angular's zone: each getAvailability call is plain reads with
    // no UI-bound state change, but requestIdleCallback is zone-patched, so
    // without this every single idle tick would otherwise trigger a full
    // change-detection pass over the whole gear list / tracked-affix sidebar -
    // dozens of ticks' worth of avoidable re-rendering was the majority of the
    // remaining "paint after URL restore" stall.
    this.ngZone.runOutsideAngular(() => scheduleIdleWork(runSlice));
  }

  public getGearDescription() {
    return plainGearText(this.getSlotsSnapshot());
  }
}
