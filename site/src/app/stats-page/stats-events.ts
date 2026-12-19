import { ChartEvent } from './stats.model';

/**
 * Things the owner did that should show on every chart on /stats, so a jump
 * after one reads as its effect rather than noise. A day is UTC, as the
 * charts' are: an evening in US time is often already the next UTC day, and
 * that day's bar is the first the event can show in.
 */
export const STATS_EVENTS: ChartEvent[] = [
  // 8:52 PM ET on Dec 3 is 01:52 UTC on Dec 4.
  { day: '2026-12-04', label: 'Forum post', detail: 'DDO forum post, Dec 3, 8:52 PM ET' }
];
