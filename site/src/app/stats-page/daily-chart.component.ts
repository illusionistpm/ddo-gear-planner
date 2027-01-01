import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Input,
  OnChanges,
  OnDestroy,
  ViewChild
} from '@angular/core';
import { ChartEvent, DailyPoint } from './stats.model';

const HEIGHT = 168;
const MARGIN = { top: 10, right: 8, bottom: 22, left: 40 };
const MAX_BAR_WIDTH = 24;
const BAR_GAP = 2;
const CORNER = 4;
const FALLBACK_WIDTH = 560;
/** The strip above the plot that holds event labels, when a marked day is in range. */
const EVENT_ROW = 16;
/**
 * The trend lines' windows, in days: a week, so weekday and weekend swings
 * cancel out, and a month, for the direction under the week-to-week noise.
 */
export const TREND_WINDOWS = [7, 30] as const;
/** A trend line waits for a full window and this many days more, or it is too short to say anything. */
const MIN_TREND_RUN = 7;

interface Trend {
  window: number;
  /** The average on each drawn day, or null where there isn't one. */
  values: (number | null)[];
  path: string;
}

interface Bar {
  path: string;
}

interface Tick {
  y: number;
  label: string;
}

interface EventMark {
  x: number;
  label: string;
  /** The label sits to the line's right, or to its left past the plot's middle, so it stays inside the card. */
  anchor: 'start' | 'end';
  labelX: number;
}

interface XLabel {
  x: number;
  label: string;
  anchor: 'start' | 'middle' | 'end';
}

/** 'Dec 12', from a UTC day. */
export function shortDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function longDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/**
 * The trailing mean of each `window` values: null until a full window has
 * passed, so the line doesn't start with a day or two standing for a week.
 */
export function movingAverage(values: number[], window: number): (number | null)[] {
  let total = 0;
  return values.map((value, i) => {
    total += value;
    if (i >= window) {
      total -= values[i - window];
    }
    return i >= window - 1 ? total / window : null;
  });
}

/**
 * A round number at or above `max`, for the top of the axis. With
 * `integers`, one whose half is whole too, as a count's middle gridline must
 * be: 30 rather than 25 (a 12.5 midpoint), 2 rather than 1.
 */
export function niceMax(max: number, integers = false): number {
  if (max <= 0) {
    return integers ? 2 : 1;
  }
  const magnitude = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    const top = Number((step * magnitude).toPrecision(12));
    if (top >= max && (!integers || Number.isInteger(top / 2))) {
      return top;
    }
  }
  return 10 * magnitude;
}

/**
 * One daily series, as columns (counts) or a line (rates and averages), on
 * the owner's stats page. A single hue, so no legend for the series: the
 * card's title names it. Once there are enough days, 7-day and 30-day moving
 * averages are drawn over it as trend lines, with a key. Hovering, or the
 * arrow keys once focused, reads out a day and its averages.
 */
@Component({
  selector: 'app-daily-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './daily-chart.component.html',
  styleUrl: './daily-chart.component.css'
})
export class DailyChartComponent implements OnChanges, AfterViewInit, OnDestroy {
  @Input({ required: true }) points: DailyPoint[] = [];
  @Input() kind: 'bar' | 'line' = 'bar';
  /** What one unit is, for the tooltip: 'sign-ups', 'clicks'. */
  @Input() unit = '';
  @Input() format: (value: number) => string = value => value.toLocaleString('en-US');
  /** For a line whose axis reads best from a fixed top (a CTR's 100% is no use; a position's is). */
  @Input() maxValue?: number;
  /** The days just before `points`: averaged into the trend lines, so they reach the left edge, but not drawn. */
  @Input() lead: DailyPoint[] = [];
  /** The day still being counted, left out of the averages: a part of a day would always read as a dip. */
  @Input() partialDay: string | null = null;
  /** Days to mark with a line and a label; those outside the range are left out. */
  @Input() events: ChartEvent[] = [];

  @ViewChild('frame', { static: true }) frame!: ElementRef<HTMLElement>;

  readonly margin = MARGIN;
  /** The marked days in range, drawn. */
  marks: EventMark[] = [];
  /** The marked days in range, by day, for the tooltip. */
  private eventsByDay = new Map<string, ChartEvent>();
  width = FALLBACK_WIDTH;
  bars: Bar[] = [];
  linePath = '';
  /** The moving averages there are enough days for, shortest window first. */
  trends: Trend[] = [];
  ticks: Tick[] = [];
  xLabels: XLabel[] = [];
  band = 0;
  active: number | null = null;

  private yMax = 1;
  private resizeObserver?: ResizeObserver;

  constructor(private readonly cdr: ChangeDetectorRef) {}

  ngOnChanges(): void {
    this.layout();
  }

  ngAfterViewInit(): void {
    // The observer also fires once on observe(), which takes the first measurement.
    this.resizeObserver = new ResizeObserver(() => this.measure());
    this.resizeObserver.observe(this.frame.nativeElement);
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
  }

  get plotWidth(): number {
    return Math.max(0, this.width - MARGIN.left - MARGIN.right);
  }

  /** The plot's top: lower by the event strip when a marked day is in range, so the plot keeps its height. */
  get plotTop(): number {
    return MARGIN.top + (this.marks.length > 0 ? EVENT_ROW : 0);
  }

  get height(): number {
    return HEIGHT + (this.marks.length > 0 ? EVENT_ROW : 0);
  }

  get plotHeight(): number {
    return HEIGHT - MARGIN.top - MARGIN.bottom;
  }

  get baselineY(): number {
    return this.plotTop + this.plotHeight;
  }

  get activeEvent(): ChartEvent | null {
    const point = this.activePoint;
    return point ? this.eventsByDay.get(point.day) ?? null : null;
  }

  get activePoint(): DailyPoint | null {
    return this.active === null ? null : this.points[this.active] ?? null;
  }

  get activeX(): number {
    return this.active === null ? 0 : MARGIN.left + (this.active + 0.5) * this.band;
  }

  activeTrend(trend: Trend): number | null {
    return this.active === null ? null : trend.values[this.active] ?? null;
  }

  /**
   * A count's average to one decimal, as 0.4 a day would otherwise round to
   * 0; a rate or a position in the card's own format.
   */
  formatTrend(value: number): string {
    return this.points.every(point => Number.isInteger(point.value))
      ? value.toLocaleString('en-US', { maximumFractionDigits: 1 })
      : this.format(value);
  }

  get activeY(): number {
    const point = this.activePoint;
    return point ? this.yFor(point.value) : 0;
  }

  get ariaLabel(): string {
    if (this.points.length === 0) {
      return 'No data';
    }
    const first = this.points[0].day;
    const last = this.points[this.points.length - 1].day;
    const marked = [...this.eventsByDay.values()].map(event => ` Marked ${shortDay(event.day)}: ${event.detail}.`).join('');
    return `Daily chart, ${shortDay(first)} to ${shortDay(last)}.${marked} Use the arrow keys to read each day.`;
  }

  tooltipDay(point: DailyPoint): string {
    return longDay(point.day);
  }

  /** Keeps the tooltip inside the card: it flips to the left of the cursor past the middle. */
  get tooltipOnLeft(): boolean {
    return this.activeX > this.width / 2;
  }

  onPointerMove(event: PointerEvent): void {
    const rect = this.frame.nativeElement.getBoundingClientRect();
    const scale = rect.width > 0 ? this.width / rect.width : 1;
    this.setActiveFromX((event.clientX - rect.left) * scale);
  }

  /** A tap or a press picks the day under it; dragging sideways then moves along the days. */
  onPointerDown(event: PointerEvent): void {
    this.onPointerMove(event);
  }

  /**
   * A mouse leaving clears the day; a finger lifting doesn't, so a tapped
   * day stays read out until the next tap or a tap elsewhere (onBlur).
   */
  onPointerLeave(event: PointerEvent): void {
    if (event.pointerType !== 'touch') {
      this.active = null;
    }
  }

  onKeydown(event: KeyboardEvent): void {
    if (this.points.length === 0) {
      return;
    }
    const last = this.points.length - 1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      const step = event.key === 'ArrowRight' ? 1 : -1;
      this.active = this.active === null ? last : Math.min(last, Math.max(0, this.active + step));
      event.preventDefault();
    } else if (event.key === 'Home' || event.key === 'End') {
      this.active = event.key === 'Home' ? 0 : last;
      event.preventDefault();
    } else if (event.key === 'Escape') {
      this.active = null;
    }
  }

  /** A long press is a press on a day, not a call for the browser's menu. A mouse's right-click is left alone. */
  onContextMenu(event: Event): void {
    if ((event as PointerEvent).pointerType === 'touch') {
      event.preventDefault();
    }
  }

  onBlur(): void {
    this.active = null;
  }

  private setActiveFromX(x: number): void {
    if (this.points.length === 0 || this.band <= 0) {
      this.active = null;
      return;
    }
    const index = Math.floor((x - MARGIN.left) / this.band);
    this.active = Math.min(this.points.length - 1, Math.max(0, index));
  }

  /**
   * Runs in the ResizeObserver's callback, which zone.js doesn't patch, so
   * nothing re-renders after it on its own: markForCheck() alone left every
   * chart at FALLBACK_WIDTH, overflowing its card, until a hover ran change
   * detection. detectChanges() renders the new width there and then.
   */
  private measure(): void {
    const width = this.frame.nativeElement.clientWidth || FALLBACK_WIDTH;
    if (width !== this.width) {
      this.width = width;
      this.layout();
      this.cdr.detectChanges();
    }
  }

  private axisTop(): number {
    if (this.maxValue !== undefined) {
      return this.maxValue;
    }
    const values = this.points.map(point => point.value);
    // The averages too: after a busy spell before the range, they start above every day in it.
    const averages = this.trends.flatMap(trend => trend.values.map(value => value ?? 0));
    return niceMax(Math.max(0, ...values, ...averages), values.every(value => Number.isInteger(value)));
  }

  private averages(window: number): (number | null)[] {
    const complete = [...this.lead, ...this.points].filter(point => point.day !== this.partialDay);
    if (complete.length < window + MIN_TREND_RUN) {
      return [];
    }
    const averages = movingAverage(complete.map(point => point.value), window);
    const byDay = new Map(complete.map((point, i) => [point.day, averages[i]]));
    return this.points.map(point => byDay.get(point.day) ?? null);
  }

  private yFor(value: number): number {
    return this.plotTop + this.plotHeight * (1 - value / this.yMax);
  }

  private layout(): void {
    const n = this.points.length;
    this.band = n > 0 ? this.plotWidth / n : 0;
    // First, since the plot's top depends on whether any are in range.
    const index = new Map(this.points.map((point, i) => [point.day, i]));
    const inRange = this.events.filter(event => index.has(event.day));
    this.eventsByDay = new Map(inRange.map(event => [event.day, event]));
    this.marks = inRange.map(event => {
      const x = MARGIN.left + (index.get(event.day)! + 0.5) * this.band;
      const anchor = x > MARGIN.left + this.plotWidth / 2 ? 'end' as const : 'start' as const;
      return { x, label: event.label, anchor, labelX: anchor === 'start' ? x + 4 : x - 4 };
    });
    this.trends = TREND_WINDOWS
      .map(window => ({ window, values: this.averages(window), path: '' }))
      .filter(trend => trend.values.some(value => value !== null));
    this.yMax = this.axisTop();
    this.ticks = [0, this.yMax / 2, this.yMax].map(value => ({ y: this.yFor(value), label: this.format(value) }));

    if (this.kind === 'bar') {
      const barWidth = Math.max(1, Math.min(MAX_BAR_WIDTH, this.band - BAR_GAP));
      this.bars = this.points.map((point, i) => {
        const x = MARGIN.left + i * this.band + (this.band - barWidth) / 2;
        const top = this.yFor(point.value);
        const h = this.baselineY - top;
        if (h <= 0) {
          return { path: '' };
        }
        // Rounded at the data end, square at the baseline.
        const r = Math.min(CORNER, barWidth / 2, h);
        return {
          path: `M${x},${this.baselineY}V${top + r}Q${x},${top} ${x + r},${top}H${x + barWidth - r}Q${x + barWidth},${top} ${x + barWidth},${top + r}V${this.baselineY}Z`
        };
      });
      this.linePath = '';
    } else {
      this.bars = [];
      this.linePath = this.points
        .map((point, i) => `${i === 0 ? 'M' : 'L'}${MARGIN.left + (i + 0.5) * this.band},${this.yFor(point.value)}`)
        .join('');
    }

    for (const trend of this.trends) {
      trend.path = trend.values
        .map((value, i) => value === null ? '' : `${MARGIN.left + (i + 0.5) * this.band},${this.yFor(value)}`)
        .filter(point => point !== '')
        .map((point, i) => `${i === 0 ? 'M' : 'L'}${point}`)
        .join('');
    }

    this.xLabels = n === 0 ? [] : [
      { x: MARGIN.left, label: shortDay(this.points[0].day), anchor: 'start' as const },
      ...(n > 2 && this.plotWidth > 360
        ? [{ x: MARGIN.left + (Math.floor(n / 2) + 0.5) * this.band, label: shortDay(this.points[Math.floor(n / 2)].day), anchor: 'middle' as const }]
        : []),
      ...(n > 1 ? [{ x: MARGIN.left + this.plotWidth, label: shortDay(this.points[n - 1].day), anchor: 'end' as const }] : [])
    ];
    if (this.active !== null && this.active >= n) {
      this.active = null;
    }
  }
}
