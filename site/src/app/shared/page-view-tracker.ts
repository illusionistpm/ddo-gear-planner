import { Injectable, OnDestroy } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription, filter } from 'rxjs';

import { AnalyticsService } from './analytics.service';

/** Query keys a landing page keeps in its page_location: campaign tags and ad click ids, which GA attributes visits by. */
const ATTRIBUTION_KEY = /^(utm_\w+|gclid|gbraid|wbraid|dclid|fbclid|msclkid|srsltid)$/;

/** A URL's path, without its query string or fragment, as written. */
export function pathOf(url: string): string {
  return url.split(/[?#]/, 1)[0] || '/';
}

/** The attribution params in a query string (`?a=1&utm_source=x`), as a query string; '' when it has none. */
export function attributionQueryOf(search: string): string {
  const kept = new URLSearchParams();
  new URLSearchParams(search).forEach((value, key) => {
    if (ATTRIBUTION_KEY.test(key)) {
      kept.append(key, value);
    }
  });
  const query = kept.toString();
  return query ? `?${query}` : '';
}

/**
 * Sends GA's page_view, once per page: when the route path changes, not the
 * query string. index.html's config sends none itself (send_page_view:
 * false), and GA's enhanced measurement must not send them on history
 * changes either - every edit pushes a history entry (undo is browser
 * history), so it counted each one as a page view.
 *
 * The page_location carries no build data: a build's query string can run to
 * kilobytes and is no page of its own. The landing page keeps its campaign
 * tags, which GA reads from it.
 */
@Injectable({ providedIn: 'root' })
export class PageViewTracker implements OnDestroy {
  private subscription?: Subscription;
  private lastPath: string | null = null;
  private lastLocation: string | null = null;

  constructor(private readonly router: Router, private readonly analytics: AnalyticsService) { }

  start(): void {
    if (this.subscription) {
      return;
    }
    // Read before the first navigation ends, which can redirect (/ to /start) and drop the query.
    const landingQuery = attributionQueryOf(window.location.search);
    this.subscription = this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd)
    ).subscribe(event => {
      const path = pathOf(event.urlAfterRedirects);
      if (path === this.lastPath) {
        return;
      }
      const location = `${window.location.origin}${path}${this.lastPath === null ? landingQuery : ''}`;
      this.analytics.track('page_view', {
        page_location: location,
        page_title: document.title,
        // The first one leaves GA its own: document.referrer, where the visit came from.
        page_referrer: this.lastLocation
      });
      this.lastPath = path;
      this.lastLocation = location;
    });
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
  }
}
