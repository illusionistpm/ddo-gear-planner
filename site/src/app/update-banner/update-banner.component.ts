import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';

import { AppUpdateService } from '../shared/app-update.service';

/**
 * Offers a reload once a newer deploy is live than the one this tab is
 * running (see AppUpdateService). On every page, at the top; always in the
 * DOM, so a screen reader announces it, and taking no room until then.
 */
@Component({
  selector: 'app-update-banner',
  template: `
    <div class="update-banner" role="status" aria-live="polite" [class.active]="!!(updates.offer$ | async)">
      @if (updates.offer$ | async) {
        <span class="update-banner-message">The planner has been updated since this tab was opened.
          Reload to get the latest; your build is in the address bar, so nothing is lost.</span>
        <button type="button" class="update-banner-action" (click)="updates.reload()">Reload</button>
        <button type="button" class="update-banner-dismiss" aria-label="Dismiss" (click)="updates.dismiss()">
          <span aria-hidden="true">&times;</span>
        </button>
      }
    </div>
  `,
  styleUrls: ['./update-banner.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [AsyncPipe]
})
export class UpdateBannerComponent {
  constructor(readonly updates: AppUpdateService) { }
}
