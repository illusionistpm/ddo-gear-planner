import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';

import { CloseRequestService } from './close-request.service';

/** Returned by {@link TapShieldService.raise}: takes the shield down. Safe to call more than once. */
export type TapShieldRelease = () => void;

export interface TapShieldOptions {
  /** Dims the page under it on a phone, where the popup is a panel across the screen. */
  dimOnPhone?: boolean;
}

/**
 * A tap outside a popup that lives in <body> (the crafting and filigree pickers, the Auto fill
 * menu, a pinned affix popover) closes the popup and nothing else: it lands on this shield, a
 * full-screen layer just under the popups' own (z-index 1300, see styles.css), rather than on
 * whatever is underneath. Without it, ngbDropdown's "close on an outside click" let the click
 * through, so tapping away from a picker also opened a drawer or chose an item.
 *
 * The popup is also an open overlay to CloseRequestService, as MenuBackdropComponent's are: the
 * back gesture and Escape close it before anything under it, page shortcuts stay out of its way,
 * and the What's new card waits for it.
 *
 * Popups that live inside the page use MenuBackdropComponent instead, under their own z-index.
 */
@Injectable({ providedIn: 'root' })
export class TapShieldService {
  private readonly document = inject(DOCUMENT);
  private readonly closeRequests = inject(CloseRequestService);

  /** Covers the page until the returned function is called; a tap on it calls `onTap`, which should close the popup. */
  raise(onTap: () => void, options: TapShieldOptions = {}): TapShieldRelease {
    const shield = this.document.createElement('div');
    shield.className = 'tap-shield' + (options.dimOnPhone ? ' tap-shield-dim-phone' : '');
    shield.setAttribute('aria-hidden', 'true');
    // The press as well as the click: a press that started here mustn't reach a drag or swipe underneath.
    const swallow = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    shield.addEventListener('mousedown', swallow);
    shield.addEventListener('click', event => {
      swallow(event);
      onTap();
    });
    this.document.body.appendChild(shield);
    const releaseCloseRequest = this.closeRequests.listen(onTap);
    return () => {
      shield.remove();
      releaseCloseRequest();
    };
  }
}
