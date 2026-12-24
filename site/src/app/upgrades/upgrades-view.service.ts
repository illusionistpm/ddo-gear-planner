import { inject, Injectable } from '@angular/core';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';

import { isUpgradesFragment, UPGRADES_FRAGMENT } from '../build/upgrades-link';
import { EquippedService } from '../planner/equipped.service';
import { FragmentViewService } from '../planner/fragment-view';
import { AnalyticsService } from '../shared/analytics.service';

/** What opened the Upgrades view: the Equipment panel's switch, or a URL saying it's open. */
export type UpgradesEntryPoint = 'switch' | 'url';

/**
 * Whether the Equipment panel shows the Upgrades view in place of the gear cards. The URL's
 * fragment says so (upgrades-link.ts, FragmentViewService), and Back returns to the cards.
 */
@Injectable({ providedIn: 'root' })
export class UpgradesViewService extends FragmentViewService<UpgradesEntryPoint> {
  private readonly equipped = inject(EquippedService);
  private readonly analytics = inject(AnalyticsService);
  private readonly openings: Subscription;

  constructor() {
    super(UPGRADES_FRAGMENT, isUpgradesFragment);
    // However it opens, it's the Equipment panel's view: on a phone, that's the tab to be on.
    this.openings = this.isOpen$.pipe(filter(Boolean)).subscribe(() => {
      this.equipped.setActiveMainTab('equipment');
      this.analytics.track('open_upgrades', { from: this.openedFrom });
    });
  }

  override ngOnDestroy(): void {
    this.openings.unsubscribe();
    super.ngOnDestroy();
  }
}
