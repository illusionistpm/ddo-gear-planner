import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable, Subscription } from 'rxjs';

import { EquippedService } from './equipped.service';
import { ShoppingListViewService } from './shopping-list/shopping-list-view.service';

/** Slots a build can do without: most builds use no quiver, and a two-hander leaves the off hand empty. */
const OPTIONAL_SLOTS: ReadonlySet<string> = new Set(['Quiver', 'Offhand']);

const SHOWN_KEY = 'ddo-planner-gear-complete-hint-shown';

/**
 * The once-only pointer to the shopping list, shown when the player's own edit
 * fills the build's last slot (Quiver and Offhand aside): that is when a list
 * of everything to farm, and where, has something to say. Not on arriving at a
 * shared build that is already full - only an equip the player makes counts -
 * and never again once shown, dismissed, or the list has been opened anyway.
 */
@Injectable({
  providedIn: 'root'
})
export class GearCompleteHintService implements OnDestroy {
  private readonly pending = new BehaviorSubject(false);
  readonly pending$: Observable<boolean> = this.pending.asObservable();
  private readonly subscriptions = new Subscription();
  private done = readShown();

  constructor(
    private readonly equipped: EquippedService,
    shoppingListView: ShoppingListViewService
  ) {
    this.subscriptions.add(this.equipped.getEquippedItemEvents().subscribe(() => {
      if (!this.done && this.isGearComplete()) {
        this.pending.next(true);
      }
    }));
    this.subscriptions.add(shoppingListView.isOpen$.subscribe(open => {
      if (open) {
        this.dismiss();
      }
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

  dismiss(): void {
    this.done = true;
    this.pending.next(false);
    try {
      localStorage.setItem(SHOWN_KEY, '1');
    } catch {
      // It can come back in another visit; that's all.
    }
  }
}

function readShown(): boolean {
  try {
    return localStorage.getItem(SHOWN_KEY) === '1';
  } catch {
    return false;
  }
}
