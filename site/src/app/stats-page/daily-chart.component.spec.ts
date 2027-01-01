import { TestBed } from '@angular/core/testing';

import { DailyChartComponent, movingAverage, niceMax } from './daily-chart.component';
import { DailyPoint } from './stats.model';

const POINTS: DailyPoint[] = [
  { day: '2026-12-11', value: 2 },
  { day: '2026-12-12', value: 0 },
  { day: '2026-12-13', value: 7 }
];

describe('DailyChartComponent', () => {
  function render(points: DailyPoint[], kind: 'bar' | 'line' = 'bar') {
    const fixture = TestBed.createComponent(DailyChartComponent);
    fixture.componentRef.setInput('points', points);
    fixture.componentRef.setInput('kind', kind);
    fixture.componentRef.setInput('unit', 'sign-ups');
    fixture.detectChanges();
    return fixture;
  }

  function key(fixture: ReturnType<typeof render>, name: string): void {
    fixture.nativeElement.querySelector('.chart-frame').dispatchEvent(new KeyboardEvent('keydown', { key: name }));
    fixture.detectChanges();
  }

  it('draws a column per day with a value, from a round axis top', () => {
    const fixture = render(POINTS);

    expect(fixture.nativeElement.querySelectorAll('path.bar')).toHaveLength(2);
    const labels = [...fixture.nativeElement.querySelectorAll('.axis-label')].map((label: Element) => label.textContent);
    expect(labels).toEqual(['0', '4', '8', 'Dec 11', 'Dec 12', 'Dec 13']);
  });

  it('reads out a day from the keyboard, starting at the latest', () => {
    const fixture = render(POINTS);

    key(fixture, 'ArrowLeft');
    expect(fixture.nativeElement.querySelector('.tooltip-day').textContent).toBe('Sun, Dec 13, 2026');
    expect(fixture.nativeElement.querySelector('.tooltip-value').textContent.trim()).toBe('7 sign-ups');

    key(fixture, 'ArrowLeft');
    expect(fixture.nativeElement.querySelector('.chart-tooltip').textContent).toContain('Dec 12');

    key(fixture, 'Escape');
    expect(fixture.nativeElement.querySelector('.chart-tooltip')).toBeNull();
  });

  it('draws a line, marking the day read out', () => {
    const fixture = render(POINTS, 'line');

    expect(fixture.nativeElement.querySelector('path.line').getAttribute('d')).toMatch(/^M[\d.]+,[\d.]+L[\d.]+,[\d.]+L/);
    key(fixture, 'Home');
    expect(fixture.nativeElement.querySelector('circle.marker')).not.toBeNull();
  });

  it('draws a 7-day average over two weeks or more, and reads it out with the day', () => {
    const fortnight = Array.from({ length: 14 }, (_, i) => ({ day: `2026-12-${String(i + 1).padStart(2, '0')}`, value: i < 7 ? 1 : 2 }));
    const fixture = render(fortnight);

    // From the seventh day on: eight points.
    expect(fixture.nativeElement.querySelector('path.trend').getAttribute('d').match(/[ML]/g)).toHaveLength(8);
    expect(fixture.nativeElement.querySelector('.chart-key').textContent).toContain('7-day average');

    key(fixture, 'End');
    expect(fixture.nativeElement.querySelector('.tooltip-trend').textContent.trim()).toBe('2 7-day average');
    key(fixture, 'ArrowLeft');
    expect(fixture.nativeElement.querySelector('.tooltip-trend').textContent.trim()).toBe('1.9 7-day average');
    key(fixture, 'Home');
    expect(fixture.nativeElement.querySelector('.tooltip-trend')).toBeNull();
  });

  it('adds a 30-day average once there are enough days', () => {
    const days = (count: number) => Array.from({ length: count }, (_, i) =>
      ({ day: new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10), value: i < 10 ? 4 : 1 }));
    const fixture = render(days(36));
    expect(fixture.nativeElement.querySelectorAll('path.trend')).toHaveLength(1);

    fixture.componentRef.setInput('points', days(37));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('path.trend-long').getAttribute('d').match(/[ML]/g)).toHaveLength(8);
    expect(fixture.nativeElement.querySelector('.chart-key').textContent).toContain('30-day average');
    key(fixture, 'End');
    expect([...fixture.nativeElement.querySelectorAll('.tooltip-trend')].map((line: Element) => line.textContent?.trim()))
      .toEqual(['1 7-day average', '1.3 30-day average']);
  });

  it('leaves the day still being counted out of the average', () => {
    const days = Array.from({ length: 15 }, (_, i) => ({ day: `2026-12-${String(i + 1).padStart(2, '0')}`, value: i < 14 ? 3 : 0 }));
    const fixture = render(days);
    fixture.componentRef.setInput('partialDay', '2026-12-15');
    fixture.detectChanges();

    key(fixture, 'End');
    expect(fixture.nativeElement.querySelector('.tooltip-trend')).toBeNull();
    key(fixture, 'ArrowLeft');
    expect(fixture.nativeElement.querySelector('.tooltip-trend').textContent.trim()).toBe('3 7-day average');
  });

  it('fits an average that starts above every day drawn', () => {
    const lead = Array.from({ length: 29 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}`, value: 50 }));
    const fixture = render(Array.from({ length: 10 }, (_, i) => ({ day: `2026-12-${String(i + 1).padStart(2, '0')}`, value: 1 })));
    fixture.componentRef.setInput('lead', lead);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelectorAll('.axis-label')[2].textContent).toBe('50');
  });

  it('leaves the average off a range shorter than two weeks', () => {
    const fixture = render(POINTS);

    expect(fixture.nativeElement.querySelector('path.trend')).toBeNull();
    expect(fixture.nativeElement.querySelector('.chart-key')).toBeNull();
  });

  function pointer(fixture: ReturnType<typeof render>, type: string, pointerType: string, clientX = 0): Event {
    const event = Object.assign(new Event(type, { cancelable: true }), { pointerType, clientX });
    fixture.nativeElement.querySelector('.chart-frame').dispatchEvent(event);
    fixture.detectChanges();
    return event;
  }

  it('reads out the day a finger presses, and keeps it once the finger lifts', () => {
    const fixture = render(POINTS);
    const frame = fixture.nativeElement.querySelector('.chart-frame') as HTMLElement;
    frame.getBoundingClientRect = () => ({ left: 0, width: 560 }) as DOMRect;
    const lastDayX = 560 - 10;

    pointer(fixture, 'pointerdown', 'touch', lastDayX);
    expect(fixture.nativeElement.querySelector('.tooltip-day').textContent).toBe('Sun, Dec 13, 2026');

    pointer(fixture, 'pointerleave', 'touch');
    expect(fixture.nativeElement.querySelector('.chart-tooltip')).not.toBeNull();
    expect(pointer(fixture, 'contextmenu', 'touch').defaultPrevented).toBe(true);
  });

  it('clears the day when a mouse leaves, and leaves its right-click menu alone', () => {
    const fixture = render(POINTS);
    key(fixture, 'End');

    pointer(fixture, 'pointerleave', 'mouse');
    expect(fixture.nativeElement.querySelector('.chart-tooltip')).toBeNull();
    expect(pointer(fixture, 'contextmenu', 'mouse').defaultPrevented).toBe(false);
  });

  it('redraws at its card\'s width as soon as it is measured, without waiting for an event', () => {
    let resized: () => void = () => undefined;
    const original = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      constructor(callback: () => void) { resized = callback; }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver;
    try {
      const fixture = render(POINTS);
      const frame = fixture.nativeElement.querySelector('.chart-frame') as HTMLElement;
      Object.defineProperty(frame, 'clientWidth', { value: 309 });

      // The observer's callback runs outside Angular: no fixture.detectChanges() here.
      resized();

      expect(fixture.nativeElement.querySelector('svg').getAttribute('width')).toBe('309');
    } finally {
      globalThis.ResizeObserver = original;
    }
  });

  it('marks an event\'s day with a labeled line, and says what it was in that day\'s tooltip', () => {
    const fixture = TestBed.createComponent(DailyChartComponent);
    fixture.componentRef.setInput('points', POINTS);
    fixture.componentRef.setInput('unit', 'sign-ups');
    fixture.componentRef.setInput('events', [
      { day: '2026-12-12', label: 'Forum post', detail: 'Posted on the forum' },
      { day: '2026-11-01', label: 'Too early', detail: 'Outside the range' }
    ]);
    fixture.detectChanges();

    const labels = [...fixture.nativeElement.querySelectorAll('.event-label')].map((label: Element) => label.textContent);
    expect(labels).toEqual(['Forum post']);
    expect(fixture.nativeElement.querySelectorAll('line.event-line')).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('.chart-frame').getAttribute('aria-label')).toContain('Marked Dec 12: Posted on the forum.');

    key(fixture, 'End');
    expect(fixture.nativeElement.querySelector('.tooltip-event')).toBeNull();
    key(fixture, 'ArrowLeft');
    expect(fixture.nativeElement.querySelector('.tooltip-event').textContent.trim()).toBe('Posted on the forum');
  });

  it('keeps its usual height when no marked day is in range', () => {
    const plain = render(POINTS);
    const plainHeight = plain.nativeElement.querySelector('svg').getAttribute('height');

    plain.componentRef.setInput('events', [{ day: '2026-12-12', label: 'Forum post', detail: 'Posted' }]);
    plain.detectChanges();

    expect(Number(plain.nativeElement.querySelector('svg').getAttribute('height'))).toBeGreaterThan(Number(plainHeight));
    plain.componentRef.setInput('events', [{ day: '2025-01-01', label: 'Old', detail: 'Long ago' }]);
    plain.detectChanges();
    expect(plain.nativeElement.querySelector('svg').getAttribute('height')).toBe(plainHeight);
  });

  it('says so when there is nothing to draw', () => {
    const fixture = render([]);

    expect(fixture.nativeElement.textContent).toContain('No data for this range yet.');
  });
});

describe('movingAverage', () => {
  it('averages each trailing window, null until the first is full', () => {
    expect(movingAverage([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4]);
    expect(movingAverage([4], 3)).toEqual([null]);
  });
});

describe('niceMax', () => {
  it('rounds an axis top up to a round multiple of a power of ten', () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(7)).toBe(8);
    expect(niceMax(13)).toBe(20);
    expect(niceMax(240)).toBe(250);
    expect(niceMax(0.3)).toBe(0.3);
    expect(niceMax(0.27)).toBe(0.3);
  });

  it('keeps a count axis\'s midpoint whole', () => {
    expect(niceMax(0, true)).toBe(2);
    expect(niceMax(1, true)).toBe(2);
    expect(niceMax(3, true)).toBe(4);
    expect(niceMax(13, true)).toBe(20);
    expect(niceMax(7, true)).toBe(8);
    expect(niceMax(24, true)).toBe(30);
    expect(niceMax(240, true)).toBe(250);
  });
});
