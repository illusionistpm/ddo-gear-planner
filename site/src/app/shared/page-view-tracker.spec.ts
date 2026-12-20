import { MockInstance } from 'vitest';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { AnalyticsService } from './analytics.service';
import { PageViewTracker, attributionQueryOf, pathOf } from './page-view-tracker';

@Component({ template: '', standalone: true })
class BlankComponent { }

describe('pathOf', () => {
  it('drops the query string and the fragment', () => {
    expect(pathOf('/?b=abc#shopping-list')).toBe('/');
    expect(pathOf('/build/x1/my-build?b=abc')).toBe('/build/x1/my-build');
    expect(pathOf('/start#role')).toBe('/start');
    expect(pathOf('')).toBe('/');
  });
});

describe('attributionQueryOf', () => {
  it('keeps campaign tags and click ids, and nothing of the build', () => {
    expect(attributionQueryOf('?b=xyz&utm_source=reddit&Helm=Cap&gclid=G1')).toBe('?utm_source=reddit&gclid=G1');
    expect(attributionQueryOf('?b=xyz')).toBe('');
    expect(attributionQueryOf('')).toBe('');
  });
});

describe('PageViewTracker', () => {
  let router: Router;
  let track: MockInstance<AnalyticsService['track']>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([
        { path: '', component: BlankComponent },
        { path: 'start', component: BlankComponent },
        { path: 'build/:id', component: BlankComponent }
      ])]
    });
    track = vi.spyOn(TestBed.inject(AnalyticsService), 'track').mockReturnValue(undefined);
    router = TestBed.inject(Router);
    TestBed.inject(PageViewTracker).start();
  });

  afterEach(() => vi.restoreAllMocks());

  function pageViews() {
    return track.mock.calls.filter(([name]) => name === 'page_view').map(([, params]) => params ?? {});
  }

  it('sends one page view per route, not per edit or view change', async () => {
    await router.navigateByUrl('/start#role');
    await router.navigateByUrl('/start#sources');
    await router.navigateByUrl('/?b=one');
    await router.navigateByUrl('/?b=two');
    await router.navigateByUrl('/?b=two#shopping-list');
    await router.navigateByUrl('/build/x1?b=three');

    const origin = window.location.origin;
    expect(pageViews().map(view => view['page_location'])).toEqual([`${origin}/start`, `${origin}/`, `${origin}/build/x1`]);
  });

  it("leaves the first page's referrer to GA, and gives each later one the page before", async () => {
    await router.navigateByUrl('/start');
    await router.navigateByUrl('/');

    const [first, second] = pageViews();
    expect(first['page_referrer']).toBeNull();
    expect(second['page_referrer']).toBe(`${window.location.origin}/start`);
  });
});
