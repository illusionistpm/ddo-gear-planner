import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable, Subscription } from 'rxjs';
import { distinctUntilChanged } from 'rxjs/operators';

import { deriveCraftingSlotOverview } from './crafting-slots/crafting-slot-groups';
import { CraftingSlotsViewService } from './crafting-slots/crafting-slots-view.service';
import { EquippedService } from './equipped.service';
import { ShoppingListViewService } from './shopping-list/shopping-list-view.service';

/** Slots a build can do without: most builds use no quiver, and a two-hander leaves the off hand empty. */
const OPTIONAL_SLOTS: ReadonlySet<string> = new Set(['Quiver', 'Offhand']);

/** The share of the build's crafting slots filled that counts as the augments being done. */
export const CRAFTING_FILLED_SHARE = 0.75;

/**
 * What's left to do once the gear is in, in the order it's worth doing:
 *  - `crafting`: fill the augments still missing, in the crafting slots view (where Auto fill is).
 *  - `share`: the Share menu - into DDOBuilder, or as text and a link for the forums.
 *  - `shopping`: the shopping list, to farm it.
 */
export type GearCompleteStep = 'crafting' | 'share' | 'shopping';
const STEPS: ReadonlyArray<GearCompleteStep> = ['crafting', 'share', 'shopping'];

export interface GearCompleteHint {
  /** The steps left, in order. Never empty: with none left there's no hint. */
  steps: GearCompleteStep[];
  /** Whether the player has done one of the steps since the hint came up: it's the "what's left" version. */
  progressed: boolean;
}

/** Set once the hint is done with - every step taken, or Not now. Older visits set it when the hint was a single step. */
const SHOWN_KEY = 'ddo-planner-gear-complete-hint-shown';
/** The share and shopping steps the player has taken, which don't need pointing out again. */
const LEARNED_KEY = 'ddo-planner-gear-complete-hint-learned';

/**
 * The pointer to what comes after the gear, shown when the player's own edit
 * fills the build's last slot (Quiver and Offhand aside). Not on arriving at a
 * shared build that is already full - only an equip the player makes counts.
 *
 * It's a short checklist (GearCompleteStep). The augments come first, and are
 * this build's: done once Auto fill has been used or CRAFTING_FILLED_SHARE of
 * the crafting slots hold something. While the crafting slots view is open
 * with them still to do, the hint steps aside, and comes back with what's
 * left once they're done. The Share menu and the shopping list are things to
 * learn about: once opened, from the hint or not, they're off the list for good.
 * Not now, or the last step, ends the hint for good.
 */
@Injectable({
  providedIn: 'root'
})
export class GearCompleteHintService implements OnDestroy {
  private readonly hint = new BehaviorSubject<GearCompleteHint | null>(null);
  readonly hint$: Observable<GearCompleteHint | null> = this.hint.pipe(distinctUntilChanged(sameHint));
  private readonly subscriptions = new Subscription();
  private finished = readShown();
  private readonly learned = readLearned();
  /** Since the player's edit filled the gear, this visit. */
  private active = false;
  private progressed = false;
  private autoFilled = false;
  private craftingDone = false;
  private craftingViewOpen = false;
  private shoppingListOpen = false;

  constructor(
    private readonly equipped: EquippedService,
    shoppingListView: ShoppingListViewService,
    craftingSlotsView: CraftingSlotsViewService
  ) {
    this.subscriptions.add(this.equipped.getEquippedItemEvents().subscribe(() => {
      if (!this.finished && !this.active && this.isGearComplete()) {
        this.active = true;
        // Augments already in when the gear is aren't a step taken: just not one to suggest.
        this.craftingDone = this.craftingFilledShare() >= CRAFTING_FILLED_SHARE;
      }
      this.refresh();
    }));
    this.subscriptions.add(shoppingListView.isOpen$.subscribe(open => {
      this.shoppingListOpen = open;
      if (open) {
        this.learn('shopping');
      }
      this.refresh();
    }));
    this.subscriptions.add(craftingSlotsView.isOpen$.subscribe(open => {
      this.craftingViewOpen = open;
      this.refresh();
    }));
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  /** Every slot but the optional ones holds an item. */
  isGearComplete(): boolean {
    const slots = this.equipped.getSlotsSnapshot();
    return [...slots].every(([slot, item]) => OPTIONAL_SLOTS.has(slot) || item !== null);
  }

  /** The share of the equipped gear's crafting slots that hold something: 1 with none. */
  craftingFilledShare(): number {
    const groups = deriveCraftingSlotOverview(this.equipped.getSlotsSnapshot()).groups;
    const total = groups.reduce((sum, group) => sum + group.rows.length, 0);
    const empty = groups.reduce((sum, group) => sum + group.empty, 0);
    return total ? (total - empty) / total : 1;
  }

  /** The crafting slots view's Auto fill was used: the augments step is done, whatever it managed. */
  craftingAutoFilled(): void {
    this.autoFilled = true;
    this.refresh();
  }

  /** The Share menu was opened. */
  shareOpened(): void {
    this.learn('share');
    this.refresh();
  }

  dismiss(): void {
    this.finish();
  }

  private learn(step: GearCompleteStep): void {
    if (this.learned.has(step)) {
      return;
    }
    this.learned.add(step);
    if (this.active) {
      this.progressed = true;
    }
    try {
      localStorage.setItem(LEARNED_KEY, JSON.stringify([...this.learned]));
    } catch {
      // It can come back in another visit; that's all.
    }
  }

  private refresh(): void {
    if (this.finished || !this.active) {
      this.hint.next(null);
      return;
    }
    if (!this.craftingDone && (this.autoFilled || this.craftingFilledShare() >= CRAFTING_FILLED_SHARE)) {
      this.craftingDone = true;
      this.progressed = true;
    }
    const steps = STEPS.filter(step => step === 'crafting' ? !this.craftingDone : !this.learned.has(step));
    if (!steps.length) {
      this.finish();
      return;
    }
    // Out of the way while the player is at what it points to.
    const busy = this.shoppingListOpen || (this.craftingViewOpen && steps[0] === 'crafting');
    this.hint.next(busy ? null : { steps, progressed: this.progressed });
  }

  private finish(): void {
    this.finished = true;
    this.hint.next(null);
    try {
      localStorage.setItem(SHOWN_KEY, '1');
    } catch {
      // It can come back in another visit; that's all.
    }
  }
}

function sameHint(a: GearCompleteHint | null, b: GearCompleteHint | null): boolean {
  return a === b || (!!a && !!b && a.progressed === b.progressed && a.steps.join() === b.steps.join());
}

function readShown(): boolean {
  try {
    return localStorage.getItem(SHOWN_KEY) === '1';
  } catch {
    return false;
  }
}

function readLearned(): Set<GearCompleteStep> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(LEARNED_KEY) ?? '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((step): step is GearCompleteStep => STEPS.includes(step)) : []);
  } catch {
    return new Set();
  }
}
