import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';

import { CloseRequestService } from '../shared/close-request.service';
import { WhatsNewPart, WhatsNewService } from '../shared/whats-new.service';

/** How many of the unseen items the card lists before "and N more". */
export const WHATS_NEW_CARD_LIMIT = 3;

/**
 * "New since your last visit", in the planner's corner: the What's new items
 * added since the newest one this browser was shown (WhatsNewService), until
 * the player closes it or follows it to the full page. Held back while a drawer,
 * dialog, sheet or popup is open, so it never lands on top of what the player opened.
 */
@Component({
  selector: 'app-whats-new-card',
  templateUrl: './whats-new-card.component.html',
  styleUrls: ['./whats-new-card.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [AsyncPipe]
})
export class WhatsNewCardComponent implements OnInit {
  readonly whatsNew = inject(WhatsNewService);
  readonly closeRequests = inject(CloseRequestService);
  readonly limit = WHATS_NEW_CARD_LIMIT;

  ngOnInit(): void {
    this.whatsNew.check();
  }

  iconOf(part: WhatsNewPart): string | null {
    return 'icon' in part ? part.icon : null;
  }

  textOf(part: WhatsNewPart): string {
    return 'text' in part ? part.text : '';
  }
}
