import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { WHATS_NEW_LAUNCH, WHATS_NEW_SEEN_KEY, WHATS_NEW_SOURCE, WhatsNewService, entryKey, parseWhatsNew } from './whats-new.service';

/** Newest first, as the page lists them. */
const PAGE = `
  <section><h2>December</h2><ul>
    <li data-date="2026-12-02"><strong>Newest thing.</strong> It does
      something.</li>
    <li>Undated, so only on the page.</li>
  </ul></section>
  <section><h2>November</h2><ul>
    <li data-date="2026-11-05">No lead-in, just text.</li>
    <li data-date="2026-11-20"><strong>Out of order:</strong> still sorted.</li>
    <li data-date="2026-10-15"><strong>Before the launch.</strong> Old news.</li>
    <li data-date="soon"><strong>Bad date.</strong> Dropped.</li>
  </ul></section>`;

/** PAGE with another entry added at the top later on 2026-12-02, the same day as its newest. */
const SAME_DAY = PAGE.replace('<li data-date="2026-12-02">',
  '<li data-date="2026-12-02"><strong>Later that day.</strong> Another thing.</li>\n    <li data-date="2026-12-02">');

const DURING_LAUNCH = new Date(2026, 11, 10);
const AFTER_LAUNCH = new Date(2027, 0, 3);

describe('parseWhatsNew', () => {
  it('reads the dated items, newest first, splitting off a bold lead-in as the title', () => {
    expect(parseWhatsNew(PAGE).map(({ date, title, text }) => ({ date, title, text }))).toEqual([
      { date: '2026-12-02', title: 'Newest thing', text: 'It does something.' },
      { date: '2026-11-20', title: 'Out of order', text: 'still sorted.' },
      { date: '2026-11-05', title: '', text: 'No lead-in, just text.' },
      { date: '2026-10-15', title: 'Before the launch', text: 'Old news.' }
    ]);
  });

  it('keeps the icons an entry shows its controls by, where the text has them', () => {
    const [entry] = parseWhatsNew(`<li data-date="2026-12-01"><strong>Report it.</strong> Click the
      <i class="fas fa-flag" aria-hidden="true"></i> flag, or <i class="fa-solid"></i>the <em>item's</em> own.</li>`);

    expect(entry.parts).toEqual([{ text: 'Click the ' }, { icon: 'fa-flag' }, { text: " flag, or the item's own." }]);
    expect(entry.text).toBe("Click the flag, or the item's own.");
  });

  it('keeps one day\'s entries in page order, newest at the top', () => {
    expect(parseWhatsNew(SAME_DAY).slice(0, 2).map(entry => entry.title)).toEqual(['Later that day', 'Newest thing']);
  });
});

describe('WhatsNewService', () => {
  let source: ReturnType<typeof vi.fn>;

  /** A page load: checking, and waiting for the page. */
  async function visit(page: string, now = AFTER_LAUNCH): Promise<WhatsNewService> {
    TestBed.resetTestingModule();
    source = vi.fn(() => Promise.resolve(page));
    TestBed.configureTestingModule({ providers: [{ provide: WHATS_NEW_SOURCE, useValue: source }] });
    const whatsNew = TestBed.inject(WhatsNewService);
    whatsNew.check(now);
    await source.mock.results[0].value;
    await Promise.resolve();
    return whatsNew;
  }

  const titles = async (whatsNew: WhatsNewService) =>
    (await firstValueFrom(whatsNew.unseen$)).map(entry => entry.title || entry.text);

  it('after the launch, shows a first visit nothing, and records the newest entry', async () => {
    const whatsNew = await visit(PAGE);

    expect(await titles(whatsNew)).toEqual([]);
    expect(localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBe('2026-12-02|Newest thing');
  });

  it(`during the launch, shows a first visit what changed since ${WHATS_NEW_LAUNCH.since}, until Got it`, async () => {
    const whatsNew = await visit(PAGE, DURING_LAUNCH);

    expect(whatsNew.firstVisit).toBe(true);
    expect(await titles(whatsNew)).toEqual(['Newest thing', 'Out of order', 'No lead-in, just text.']);
    expect(localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBeNull();

    whatsNew.dismiss();

    expect(localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBe('2026-12-02|Newest thing');
    expect(await titles(await visit(PAGE, DURING_LAUNCH))).toEqual([]);
  });

  it('shows what was added above the entry seen last, even on the same day', async () => {
    await visit(PAGE);
    const whatsNew = await visit(SAME_DAY);

    expect(whatsNew.firstVisit).toBe(false);
    expect(await titles(whatsNew)).toEqual(['Later that day']);

    whatsNew.dismiss();

    expect(localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBe('2026-12-02|Later that day');
    expect(await titles(await visit(SAME_DAY))).toEqual([]);
  });

  it('doesn\'t count an old entry added or edited lower down as news', async () => {
    await visit(PAGE);
    const backfilled = PAGE.replace('<li data-date="2026-11-05">',
      '<li data-date="2026-11-10"><strong>Backfilled.</strong> Long ago.</li>\n    <li data-date="2026-11-05">');

    expect(await titles(await visit(backfilled.replace('still sorted', 'reworded')))).toEqual([]);
  });

  it('goes by date when the entry seen last has been renamed', async () => {
    await visit(PAGE);
    const renamed = SAME_DAY.replace('<strong>Newest thing.</strong>', '<strong>Renamed thing.</strong>');

    // Same-day entries can't be told apart without it; only later days count.
    expect(await titles(await visit(renamed))).toEqual([]);
    const nextDay = renamed.replace('<li data-date="2026-12-02"><strong>Later',
      '<li data-date="2026-12-03"><strong>Next day.</strong> New.</li>\n    <li data-date="2026-12-02"><strong>Later');
    expect(await titles(await visit(nextDay))).toEqual(['Next day']);
  });

  it('checks once a page load, however often the planner opens', async () => {
    const whatsNew = await visit(PAGE);
    whatsNew.check();

    expect(source).toHaveBeenCalledTimes(1);
  });

  it('says nothing, and records nothing, when the page can\'t be fetched', async () => {
    TestBed.configureTestingModule({ providers: [{ provide: WHATS_NEW_SOURCE, useValue: () => Promise.reject(new Error('offline')) }] });
    const whatsNew = TestBed.inject(WhatsNewService);
    whatsNew.check(DURING_LAUNCH);
    await Promise.resolve();
    await Promise.resolve();

    expect(await titles(whatsNew)).toEqual([]);
    expect(localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBeNull();
  });

  it('keeps out of the way of a browser that can\'t remember Got it', async () => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { throw new Error('quota'); };
    try {
      expect(await titles(await visit(PAGE, DURING_LAUNCH))).toEqual([]);
    } finally {
      Storage.prototype.setItem = setItem;
    }
  });
});

it('keys an entry by its date and title, or its text without one', () => {
  expect(parseWhatsNew(PAGE).map(entryKey).slice(0, 3))
    .toEqual(['2026-12-02|Newest thing', '2026-11-20|Out of order', '2026-11-05|No lead-in, just text.']);
});
