import { Injectable, InjectionToken, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

/** A run of an entry's text, or one of the Font Awesome icons it shows a control by ('fa-flag'). */
export type WhatsNewPart = { text: string } | { icon: string };

/** One dated item from whats-new.html: its bold lead-in, if it has one, and the rest. */
export interface WhatsNewEntry {
  /** YYYY-MM-DD, from the item's data-date. */
  date: string;
  title: string;
  /** The rest as plain text, icons left out. */
  text: string;
  /** The rest as the card shows it: text, with the icons where the page has them. */
  parts: WhatsNewPart[];
}

/** The newest What's new entry this browser has been shown, as its entryKey(). */
export const WHATS_NEW_SEEN_KEY = 'ddo-gear-planner-whats-new-seen';

/**
 * While the card is new, a browser with no record - a first-time visitor, or
 * any player from before the card existed - is shown what has changed since
 * `since`, rather than nothing. From `until` on, a first visit shows nothing
 * and only records the newest entry. Delete once `until` has passed.
 */
export const WHATS_NEW_LAUNCH = { since: '2026-11-01', until: '2027-01-03' } as const;

/** An entry's date and its bold title (or, without one, its text). */
export function entryKey(entry: WhatsNewEntry): string {
  return `${entry.date}|${entry.title || entry.text}`;
}

/**
 * Fetches the What's new page. The static page is the only copy of the
 * changelog: the card reads its dated items rather than keeping a list of
 * its own that could drift from it.
 */
export const WHATS_NEW_SOURCE = new InjectionToken<() => Promise<string>>('WHATS_NEW_SOURCE', {
  providedIn: 'root',
  factory: () => () => fetch('/whats-new.html').then(response =>
    response.ok ? response.text() : Promise.reject(new Error(`What's new: HTTP ${response.status}`)))
});

/** An icon's own class ('fa-flag'), not a style class like 'fas'. */
const ICON_CLASS = /^fa-(?!solid$|regular$|brands$)[a-z0-9-]+$/;

/** The text and icons under `node`, in order; markup other than an icon keeps only its text. */
function partsOf(node: Node): WhatsNewPart[] {
  if (node.nodeType === Node.TEXT_NODE) {
    return [{ text: node.textContent ?? '' }];
  }
  if (node instanceof Element && node.tagName === 'I') {
    const icon = [...node.classList].find(name => ICON_CLASS.test(name));
    return icon ? [{ icon }] : [];
  }
  return [...node.childNodes].flatMap(partsOf);
}

/** Runs of text joined, whitespace collapsed as the page shows it, and the ends trimmed. */
function tidy(parts: WhatsNewPart[]): WhatsNewPart[] {
  const joined: WhatsNewPart[] = [];
  for (const part of parts) {
    const last = joined[joined.length - 1];
    if ('text' in part && last && 'text' in last) {
      last.text += part.text;
    } else {
      joined.push({ ...part });
    }
  }
  joined.forEach(part => 'text' in part && (part.text = part.text.replace(/\s+/g, ' ')));
  const first = joined[0];
  const last = joined[joined.length - 1];
  if (first && 'text' in first) first.text = first.text.trimStart();
  if (last && 'text' in last) last.text = last.text.trimEnd();
  return joined.filter(part => !('text' in part) || part.text);
}

/** whats-new.html's dated items (`<li data-date="YYYY-MM-DD">`), newest first. */
export function parseWhatsNew(html: string): WhatsNewEntry[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
  return [...doc.querySelectorAll<HTMLLIElement>('li[data-date]')]
    .map(li => {
      const lead = li.querySelector(':scope > strong:first-child');
      const title = squash(lead?.textContent).replace(/[.:]$/, '');
      lead?.remove();
      const parts = tidy(partsOf(li));
      const text = squash(parts.map(part => 'text' in part ? part.text : '').join(''));
      return { date: li.dataset['date'] ?? '', title, text, parts };
    })
    .filter(entry => /^\d{4}-\d{2}-\d{2}$/.test(entry.date))
    .sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * "New since your last visit": the What's new items above the newest one this
 * browser was shown. The page lists entries newest first, so that is exactly
 * what was added since, however many ship on one day. Old entries added or
 * edited lower down don't count as news. A first visit records the newest
 * entry and shows nothing - except during WHATS_NEW_LAUNCH.
 */
@Injectable({ providedIn: 'root' })
export class WhatsNewService {
  private readonly source = inject(WHATS_NEW_SOURCE);
  private readonly unseen = new BehaviorSubject<WhatsNewEntry[]>([]);
  readonly unseen$ = this.unseen.asObservable();
  /** Whether what's shown is the launch's catch-up for a browser with no record, not news since a visit. */
  firstVisit = false;
  private checked = false;
  /** The newest entry on the page, as last fetched: what Got it records. */
  private newest: WhatsNewEntry | undefined;

  /** Once per page load; the planner calls it when it opens. `now` is for specs. */
  check(now: Date = new Date()): void {
    if (this.checked) {
      return;
    }
    this.checked = true;
    this.source()
      .then(html => {
        const entries = parseWhatsNew(html);
        this.newest = entries[0];
        const seen = readSeen();
        if (seen === null) {
          // Only where Got it can be remembered: otherwise it would be back on every load.
          if (localDate(now) < WHATS_NEW_LAUNCH.until && canStore()) {
            this.firstVisit = true;
            this.unseen.next(entries.filter(entry => entry.date >= WHATS_NEW_LAUNCH.since));
          } else {
            this.recordNewest();
          }
          return;
        }
        const at = entries.findIndex(entry => entryKey(entry) === seen);
        // The entry seen last has since been renamed or removed: go by its date instead.
        const seenDate = seen.slice(0, 10);
        this.unseen.next(at >= 0 ? entries.slice(0, at) : entries.filter(entry => entry.date > seenDate));
      })
      // Offline, or the page moved: the card is a nicety, so say nothing.
      .catch(() => undefined);
  }

  /** Records the newest entry as seen, those past the card's few included. */
  dismiss(): void {
    if (this.unseen.value.length) {
      this.recordNewest();
    }
    this.unseen.next([]);
  }

  private recordNewest(): void {
    if (this.newest) {
      writeSeen(entryKey(this.newest));
    }
  }
}

/** The day, where the player is, as YYYY-MM-DD. */
function localDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function canStore(): boolean {
  try {
    localStorage.setItem(WHATS_NEW_SEEN_KEY + '-probe', '1');
    localStorage.removeItem(WHATS_NEW_SEEN_KEY + '-probe');
    return true;
  } catch {
    return false;
  }
}

/** null when nothing (readable) is stored: a first visit. */
function readSeen(): string | null {
  try {
    const seen = localStorage.getItem(WHATS_NEW_SEEN_KEY);
    return seen && /^\d{4}-\d{2}-\d{2}\|/.test(seen) ? seen : null;
  } catch {
    return null;
  }
}

function writeSeen(key: string): void {
  try {
    localStorage.setItem(WHATS_NEW_SEEN_KEY, key);
  } catch { /* storage unavailable: the card can't remember, so it stays quiet */ }
}
