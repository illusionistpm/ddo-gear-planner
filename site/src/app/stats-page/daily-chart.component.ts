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
import { DailyPoint } from './stats.model';

const HEIGHT = 168;
const MARGIN = { top: 10, right: 8, bottom: 22, left: 40 };
const MAX_BAR_WIDTH = 24;
const BAR_GAP = 2;
const CORNER = 4;
const FALLBACK_WIDTH = 560;

interface Bar {
  path: string;
}

interface Tick {
  y: number;
  label: string;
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
 * the owner's stats page. A single hue, so no legend: the card's title names
 * it. Hovering, or the arrow keys once focused, reads out a day.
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

  @ViewChild('frame', { static: true }) frame!: ElementRef<HTMLElement>;

  readonly height = HEIGHT;
  readonly margin = MARGIN;
  width = FALLBACK_WIDTH;
  bars: Bar[] = [];
  linePath = '';
  ticks: Tick[] = [];
  xLabels: XLabel[] = [];
  band = 0;
  active: number | null = null;

  private resizeObserver?: ResizeObserver;

  constructor(private readonly cdr: ChangeDetectorRef) {}

  ngOnChanges(): void {
    this.layout();
  }

  ngAfterViewInit(): void {
    this.measure();
    this.resizeObserver = new ResizeObserver(() => this.measure());
    this.resizeObserver.observe(this.frame.nativeElement);
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
  }

  get plotWidth(): number {
    return Math.max(0, this.width - MARGIN.left - MARGIN.right);
  }

  get plotHeight(): number {
    return HEIGHT - MARGIN.top - MARGIN.bottom;
  }

  get baselineY(): number {
    return MARGIN.top + this.plotHeight;
  }

  get activePoint(): DailyPoint | null {
    return this.active === null ? null : this.points[this.active] ?? null;
  }

  get activeX(): number {
    return this.active === null ? 0 : MARGIN.left + (this.active + 0.5) * this.band;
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
    return `Daily chart, ${shortDay(first)} to ${shortDay(last)}. Use the arrow keys to read each day.`;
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

  onPointerLeave(): void {
    this.active = null;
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

  private measure(): void {
    const width = this.frame.nativeElement.clientWidth || FALLBACK_WIDTH;
    if (width !== this.width) {
      this.width = width;
      this.layout();
      this.cdr.markForCheck();
    }
  }

  private yMax(): number {
    if (this.maxValue !== undefined) {
      return this.maxValue;
    }
    const values = this.points.map(point => point.value);
    return niceMax(Math.max(0, ...values), values.every(value => Number.isInteger(value)));
  }

  private yFor(value: number): number {
    return MARGIN.top + this.plotHeight * (1 - value / this.yMax());
  }

  private layout(): void {
    const n = this.points.length;
    this.band = n > 0 ? this.plotWidth / n : 0;
    const yMax = this.yMax();
    this.ticks = [0, yMax / 2, yMax].map(value => ({ y: this.yFor(value), label: this.format(value) }));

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
