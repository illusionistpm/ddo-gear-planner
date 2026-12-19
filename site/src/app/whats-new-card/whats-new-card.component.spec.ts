import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CloseRequestService } from '../shared/close-request.service';
import { WHATS_NEW_SEEN_KEY, WHATS_NEW_SOURCE } from '../shared/whats-new.service';
import { WHATS_NEW_CARD_LIMIT, WhatsNewCardComponent } from './whats-new-card.component';

/** `count` entries, Feature 1 on 2026-12-01 and so on, listed newest first as the page does. */
function page(count: number): string {
  const items = Array.from({ length: count }, (_, i) =>
    `<li data-date="2026-12-${String(i + 1).padStart(2, '0')}"><strong>Feature ${i + 1}.</strong> Details ${i + 1}.</li>`);
  return `<ul>${items.reverse().join('')}</ul>`;
}

describe('WhatsNewCardComponent', () => {
  let fixture: ComponentFixture<WhatsNewCardComponent>;

  async function render(html: string, beforeCreate?: () => void): Promise<HTMLElement> {
    await TestBed.configureTestingModule({
      imports: [WhatsNewCardComponent],
      providers: [{ provide: WHATS_NEW_SOURCE, useValue: () => Promise.resolve(html) }]
    }).compileComponents();
    beforeCreate?.();
    fixture = TestBed.createComponent(WhatsNewCardComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  const heading = (el: HTMLElement) => el.querySelector('.whats-new-card-heading')?.textContent?.trim();

  afterEach(() => vi.useRealTimers());

  it('lists what is new since the last visit, newest first, with a way to the full page', async () => {
    localStorage.setItem(WHATS_NEW_SEEN_KEY, '2026-12-01|Feature 1');
    const el = await render(page(3));

    expect(heading(el)).toBe('New since your last visit');
    expect([...el.querySelectorAll('.whats-new-card-list li')].map(li => li.textContent?.trim()))
      .toEqual(['Feature 3. Details 3.', 'Feature 2. Details 2.']);
    const link = el.querySelector<HTMLAnchorElement>('.whats-new-card-link')!;
    expect([link.getAttribute('href'), link.target]).toEqual(['/whats-new.html', '_blank']);
  });

  it('shows the icon an entry names a control by', async () => {
    localStorage.setItem(WHATS_NEW_SEEN_KEY, '2026-11-30|Before them all');
    const el = await render(`<ul><li data-date="2026-12-01"><strong>Report it.</strong> Click the
      <i class="fas fa-flag" aria-hidden="true"></i> flag.</li></ul>`);
    const item = el.querySelector('.whats-new-card-list li')!;

    expect(item.textContent?.replace(/\s+/g, ' ').trim()).toBe('Report it. Click the flag.');
    expect(item.querySelector('i.fas.fa-flag.whats-new-card-icon')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('waits while a drawer, dialog or sheet is open, and shows once it closes', async () => {
    localStorage.setItem(WHATS_NEW_SEEN_KEY, '2026-12-01|Feature 1');
    let release = () => { };
    const el = await render(page(2), () => release = TestBed.inject(CloseRequestService).listen(() => undefined));

    expect(el.querySelector('.whats-new-card')).toBeNull();

    release();
    fixture.detectChanges();
    expect(el.querySelector('.whats-new-card')).not.toBeNull();
  });

  it('lists a few, and counts the rest', async () => {
    localStorage.setItem(WHATS_NEW_SEEN_KEY, '2026-11-30|Before them all');
    const el = await render(page(WHATS_NEW_CARD_LIMIT + 2));

    expect(el.querySelectorAll('.whats-new-card-list li').length).toBe(WHATS_NEW_CARD_LIMIT);
    expect(el.querySelector('.whats-new-card-more')?.textContent?.trim()).toBe('And 2 more.');
  });

  it('goes away for good once dismissed', async () => {
    localStorage.setItem(WHATS_NEW_SEEN_KEY, '2026-11-30|Before them all');
    const el = await render(page(2));
    el.querySelector<HTMLButtonElement>('.whats-new-card-ok')!.click();
    fixture.detectChanges();

    expect(el.querySelector('.whats-new-card')).toBeNull();
    expect(localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBe('2026-12-02|Feature 2');
  });

  it('while the card is new, catches a first visit up, under a heading that fits', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 15));
    const el = await render(page(2));

    expect(heading(el)).toBe('What\'s new in the planner');
    expect(el.querySelectorAll('.whats-new-card-list li').length).toBe(2);
  });

  it('after that, shows a first visit nothing', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 0, 3));
    const el = await render(page(2));

    expect(el.querySelector('.whats-new-card')).toBeNull();
  });
});
