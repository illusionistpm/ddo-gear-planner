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

  it('leaves the average off a range shorter than two weeks', () => {
    const fixture = render(POINTS);

    expect(fixture.nativeElement.querySelector('path.trend')).toBeNull();
    expect(fixture.nativeElement.querySelector('.chart-key')).toBeNull();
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
