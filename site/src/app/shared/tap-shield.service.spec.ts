import { TestBed } from '@angular/core/testing';

import { CloseRequestService } from './close-request.service';
import { TapShieldService } from './tap-shield.service';

describe('TapShieldService', () => {
  let service: TapShieldService;

  beforeEach(() => {
    service = TestBed.inject(TapShieldService);
  });

  afterEach(() => document.querySelectorAll('.tap-shield').forEach(shield => shield.remove()));

  it('covers the page until released, and can be released twice', () => {
    const release = service.raise(() => undefined);
    expect(document.querySelectorAll('body > .tap-shield').length).toBe(1);

    release();
    release();
    expect(document.querySelector('.tap-shield')).toBeNull();
  });

  it('closes the popup on a tap, and keeps the tap from reaching the page', () => {
    const onTap = vi.fn();
    const pageClick = vi.fn();
    document.addEventListener('click', pageClick);
    service.raise(onTap);

    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    document.querySelector('.tap-shield')!.dispatchEvent(click);

    expect(onTap).toHaveBeenCalledTimes(1);
    expect(pageClick).not.toHaveBeenCalled();
    expect(click.defaultPrevented).toBe(true);
    document.removeEventListener('click', pageClick);
  });

  it('is an open overlay until released, closed by Escape like the others', () => {
    const closeRequests = TestBed.inject(CloseRequestService);
    const onTap = vi.fn();
    const release = service.raise(onTap);
    expect(closeRequests.anyOpen()).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(onTap).toHaveBeenCalledTimes(1);

    release();
    expect(closeRequests.anyOpen()).toBe(false);
  });

  it('dims the page only when asked to (on a phone, by the stylesheet)', () => {
    service.raise(() => undefined);
    service.raise(() => undefined, { dimOnPhone: true });

    expect([...document.querySelectorAll('.tap-shield')].map(shield => shield.classList.contains('tap-shield-dim-phone')))
      .toEqual([false, true]);
  });
});
