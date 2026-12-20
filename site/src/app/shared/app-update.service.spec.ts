import { MockInstance } from 'vitest';
import { Injectable } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AnalyticsService } from './analytics.service';
import { AppUpdateService, RESUME_AFTER_MS, entryScriptOf } from './app-update.service';

/** The service with its page, network and reload stubbed. */
@Injectable()
class TestAppUpdateService extends AppUpdateService {
  current: string | null = 'main-OLD.js';
  live: string | Error = '<script src="main-OLD.js" type="module"></script>';
  reloads = 0;
  fetches = 0;

  protected override reloadPage(): void {
    this.reloads++;
  }

  protected override async fetchLiveIndex(): Promise<string> {
    this.fetches++;
    if (this.live instanceof Error) {
      throw this.live;
    }
    return this.live;
  }

  protected override currentEntryScript(): string | null {
    return this.current;
  }
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('entryScriptOf', () => {
  it("reads a built index.html's entry script, wherever it's served from", () => {
    expect(entryScriptOf('<script src="polyfills-A1.js" type="module"></script><script src="main-B2C3.js" type="module"></script>'))
      .toBe('main-B2C3.js');
    expect(entryScriptOf('<script type="module" src="/main-XYZ.js"></script>')).toBe('main-XYZ.js');
  });

  it('is null without one', () => {
    expect(entryScriptOf('<p>Not found</p>')).toBeNull();
    expect(entryScriptOf('<script src="https://www.googletagmanager.com/gtag/js?id=G-1"></script>')).toBeNull();
  });
});

describe('AppUpdateService', () => {
  let service: TestAppUpdateService;
  let track: MockInstance<AnalyticsService['track']>;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [{ provide: AppUpdateService, useClass: TestAppUpdateService }] });
    track = vi.spyOn(TestBed.inject(AnalyticsService), 'track').mockReturnValue(undefined);
    service = TestBed.inject(AppUpdateService) as TestAppUpdateService;
  });

  afterEach(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    vi.restoreAllMocks();
  });

  it('passes a load that works straight through', async () => {
    expect(await service.loadOnDemand('picker', async () => 42)).toBe(42);
    expect(service.fetches).toBe(0);
    expect(service.offer$.value).toBeNull();
  });

  it('offers a reload when a load fails because a newer deploy is live', async () => {
    service.live = '<script src="main-NEW.js" type="module"></script>';

    expect(await service.loadOnDemand('picker', () => Promise.reject(new TypeError('Failed to fetch dynamically imported module')))).toBeNull();

    expect(service.offer$.value).toBe('load_failed');
    expect(track).toHaveBeenCalledWith('update_available', { reason: 'load_failed' });
    expect(track).toHaveBeenCalledWith('on_demand_load_failed', { source: 'picker', stale: true });
  });

  it("offers nothing when a load fails on the same deploy (a dropped connection, say)", async () => {
    expect(await service.loadOnDemand('picker', () => Promise.reject(new Error('offline')))).toBeNull();
    expect(service.offer$.value).toBeNull();
    expect(track).toHaveBeenCalledWith('on_demand_load_failed', { source: 'picker', stale: false });
  });

  it("offers nothing when it can't reach the live page", async () => {
    service.live = new Error('offline');
    expect(await service.checkForUpdate('resume')).toBe(false);
    expect(service.offer$.value).toBeNull();
  });

  it('reloads on Reload, keeping the unsaved-work warning quiet', () => {
    service.offer$.next('resume');
    expect(service.isReloadingForUpdate).toBe(false);

    service.reload();

    expect(service.reloads).toBe(1);
    expect(service.isReloadingForUpdate).toBe(true);
    expect(track).toHaveBeenCalledWith('reload_for_update', { reason: 'resume' });
  });

  it('keeps a dismissed offer away on a resume, but not once a load fails', async () => {
    service.live = '<script src="main-NEW.js" type="module"></script>';
    await service.checkForUpdate('resume');
    service.dismiss();

    await service.checkForUpdate('resume');
    expect(service.offer$.value).toBeNull();

    await service.checkForUpdate('load_failed');
    expect(service.offer$.value).toBe('load_failed');
  });

  it('counts a return after a long time away, and checks for a new deploy', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    setVisibility('hidden');
    now.mockReturnValue(1_000_000 + 3 * 60 * 60 * 1000);
    service.live = '<script src="main-NEW.js" type="module"></script>';

    setVisibility('visible');
    await vi.waitFor(() => expect(service.offer$.value).toBe('resume'));

    expect(track).toHaveBeenCalledWith('tab_resume', { hours_away: 3 });
  });

  it('leaves a short time away alone', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    setVisibility('hidden');
    now.mockReturnValue(1_000_000 + RESUME_AFTER_MS - 1);

    setVisibility('visible');

    expect(service.fetches).toBe(0);
    expect(track).not.toHaveBeenCalled();
  });
});
