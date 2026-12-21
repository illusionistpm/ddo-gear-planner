import type { AffixService } from '../affixes/affix.service';
import { affixTotalValue, AffixTotalRules } from '../affixes/build-totals';
import { MAX_FILIGREE_SLOTS_AFFIX } from '../affixes/filigree-affix';
import type { Item } from '../gear/item';
import { BuildModel, BuildModelDeps, buildModelOf } from './build-snapshot';

/**
 * Swapping one equipped item for another, judged the way the compare page judges two builds: each
 * tracked affix's total before and after (affixTotal), with no weighing of one affix against another.
 * An upgrade raises at least one tracked affix and lowers none; a trade also lowers some.
 */

/** A tracked affix a swap changes. */
export interface AffixChange {
  name: string;
  before: number;
  after: number;
  /** An on/off affix: before and after are 1 or 0. */
  checklist: boolean;
}

export interface SwapOutcome {
  raised: AffixChange[];
  lowered: AffixChange[];
  /** The build with the swap made, for the details view's comparison. */
  after: BuildModel;
}

export interface SwapDeps extends BuildModelDeps {
  affixSvc: AffixService;
  rules: AffixTotalRules;
}

/**
 * `affixSvc` with each item's active affixes worked out once: totals read them for every bonus type
 * of every affix, and a search checks hundreds of builds that share all but one item. Only for items
 * that don't change while it's in use.
 */
export function withCachedActiveAffixes(affixSvc: AffixService): AffixService {
  const cache = new WeakMap<Item, ReturnType<AffixService['getActiveAffixes']>>();
  const cached: AffixService = Object.create(affixSvc);
  cached.getActiveAffixes = (item: Item) => {
    let affixes = cache.get(item);
    if (!affixes) {
      affixes = affixSvc.getActiveAffixes(item);
      cache.set(item, affixes);
    }
    return affixes;
  };
  return cached;
}

/** `model` with `item` in `slot`, its gear and filigree sets worked out again. */
export function withSlotItem(model: BuildModel, slot: string, item: Item, deps: BuildModelDeps): BuildModel {
  const slots = new Map(model.snapshot.slots);
  slots.set(slot, item);
  return buildModelOf({ ...model.snapshot, slots }, deps);
}

/**
 * The affixes a comparison of `a` and `b` counts as tracked: what either tracks, plus Max Filigree
 * Slots when either wears a Minor Artifact (as compareBuilds does), so its summary agrees.
 */
export function comparedTrackedNames(a: BuildModel, b: BuildModel): string[] {
  const names = new Set([...a.snapshot.tracked, ...b.snapshot.tracked]);
  const hasArtifact = (model: BuildModel) => [...model.snapshot.slots.values()].some(item => item?.artifact);
  if (hasArtifact(a) || hasArtifact(b)) {
    names.add(MAX_FILIGREE_SLOTS_AFFIX);
  }
  return [...names];
}

/** Each tracked affix's total in a build, worked out once per name it's asked for. */
export class TotalsCache {
  private readonly totals = new Map<string, { checklist: boolean; total: number }>();

  constructor(private readonly model: BuildModel, private readonly deps: Pick<SwapDeps, 'affixSvc' | 'rules'>) { }

  get(name: string): { checklist: boolean; total: number } {
    let total = this.totals.get(name);
    if (!total) {
      total = affixTotalValue(this.model, this.deps.affixSvc, this.deps.rules, name);
      this.totals.set(name, total);
    }
    return total;
  }
}

/** What putting `item` in `slot` does to the tracked affixes of the build `before`. */
export function evaluateSwap(before: BuildModel, beforeTotals: TotalsCache, slot: string, item: Item, deps: SwapDeps): SwapOutcome {
  const after = withSlotItem(before, slot, item, deps);
  const raised: AffixChange[] = [];
  const lowered: AffixChange[] = [];
  for (const name of comparedTrackedNames(before, after)) {
    const was = beforeTotals.get(name);
    const now = affixTotalValue(after, deps.affixSvc, deps.rules, name);
    if (now.total === was.total) {
      continue;
    }
    const change = { name, before: was.total, after: now.total, checklist: was.checklist || now.checklist };
    (now.total > was.total ? raised : lowered).push(change);
  }
  const bySize = (x: AffixChange, y: AffixChange) => Math.abs(y.after - y.before) - Math.abs(x.after - x.before) || x.name.localeCompare(y.name);
  return { raised: raised.sort(bySize), lowered: lowered.sort(bySize), after };
}
