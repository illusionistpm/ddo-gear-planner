import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';

import { OwnershipCheck, OwnershipCheckGroup, OwnershipCheckRow } from '../planner/shopping-list/ownership-check';
import { ShoppingListService } from '../planner/shopping-list/shopping-list.service';
import { AnalyticsService } from '../shared/analytics.service';
import { UserItemLocationTooltipPipe } from '../shared/user-item-location-tooltip.pipe';

/**
 * The shopping list's "Check what you have": every piece of the build, by gear
 * slot, each with Have it / Need it. The same ticks as the route's checkboxes
 * (ShoppingListService.setAcquired), so the route afterwards is what's left.
 * Rows the trove export found start as Have it and say where, so a piece on
 * the wrong character, or bound to one, is easy to set back to Need it.
 *
 * Standalone and loaded on first use (ShoppingListComponent.startChecking),
 * like Arrange: most visits never open it, and AppModule is eager.
 */
@Component({
  selector: 'app-ownership-check',
  templateUrl: './ownership-check.component.html',
  styleUrls: ['./ownership-check.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true
})
export class OwnershipCheckComponent implements OnInit, OnDestroy {
  /** Done: back to the route, showing what's still needed. An input, as ngComponentOutlet passes no outputs. */
  @Input() done: () => void = () => undefined;

  check: OwnershipCheck | null = null;
  private subscription?: Subscription;
  private changes = 0;

  constructor(
    private readonly shoppingList: ShoppingListService,
    private readonly analytics: AnalyticsService,
    private readonly cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.subscription = this.shoppingList.ownershipCheck$.subscribe(check => {
      this.check = check;
      this.cdr.markForCheck();
    });
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
  }

  set(row: OwnershipCheckRow, got: boolean): void {
    if (row.got !== got) {
      this.changes++;
      this.shoppingList.setAcquired([row.key], got);
    }
  }

  /** Every piece of one gear slot's at once: the item and all that goes into it. */
  setGroup(group: OwnershipCheckGroup, got: boolean): void {
    const keys = group.rows.filter(row => row.got !== got).map(row => row.key);
    if (keys.length) {
      this.changes += keys.length;
      this.shoppingList.setAcquired(keys, got);
    }
  }

  hasOwned(check: OwnershipCheck): boolean {
    return check.groups.some(group => group.rows.some(row => row.ownedLocations));
  }

  /** Where the trove has it, a line per place. */
  where(row: OwnershipCheckRow): string {
    return locationText.transform(row.ownedLocations);
  }

  allGot(group: OwnershipCheckGroup): boolean {
    return group.rows.every(row => row.got);
  }

  finish(): void {
    this.analytics.track('ownership_check_done', {
      got: this.check?.got ?? 0, total: this.check?.total ?? 0, changes: this.changes
    });
    this.done();
  }
}

const locationText = new UserItemLocationTooltipPipe();
