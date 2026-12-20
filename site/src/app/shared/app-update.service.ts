import { Injectable, NgZone, OnDestroy } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

import { AnalyticsService } from './analytics.service';

/** Why the planner thinks this tab is running an old deploy. */
export type UpdateReason = 'load_failed' | 'resume';

/** How long a tab must have been out of sight before its return counts as a resume. */
export const RESUME_AFTER_MS = 30 * 60 * 1000;

/** The entry script's file name in an HTML document, e.g. `main-ABC123.js`: it changes with every deploy. */
export function entryScriptOf(html: string): string | null {
  const match = /<script\b[^>]*\bsrc="(?:[^"]*\/)?(main(?:-[A-Za-z0-9]+)?\.js)"/.exec(html);
  return match ? match[1] : null;
}

/**
 * Keeps a tab that stays open for days working across deploys.
 *
 * Players leave the planner open and come back to it over days, while the
 * site redeploys whenever the nightly data update commits. A deploy replaces
 * every hashed script, and Netlify answers a request for an old one with
 * index.html (the SPA fallback), so a part of the app the tab hadn't loaded
 * yet - the filigree picker, Arrange, the start flow - can no longer load.
 * Every on-demand import goes through `loadOnDemand`, which reports that and
 * offers a reload; a tab coming back after a long time away checks for a new
 * deploy before the player hits one. The build rides in the URL, so a reload
 * loses nothing.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService implements OnDestroy {
  /** Set once a newer deploy is known to be live: the update banner shows while it is. */
  readonly offer$ = new BehaviorSubject<UpdateReason | null>(null);

  private hiddenAt: number | null = null;
  private dismissed = false;
  private reloading = false;
  private checking: Promise<boolean> | null = null;
  private readonly onVisibilityChange = () => this.visibilityChanged();

  constructor(private readonly analytics: AnalyticsService, private readonly zone: NgZone) {
    if (document.visibilityState === 'hidden') {
      this.hiddenAt = Date.now();
    }
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  ngOnDestroy(): void {
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  /** True while reloading for an update: the unsaved-work warning stays quiet, as the build is in the URL. */
  get isReloadingForUpdate(): boolean {
    return this.reloading;
  }

  /**
   * Runs an on-demand import. Null when it fails - after checking whether a
   * deploy since this tab opened is why, and offering the reload if so - so
   * the caller backs out of whatever needed it rather than throwing from a
   * click handler.
   */
  async loadOnDemand<T>(source: string, load: () => Promise<T>): Promise<T | null> {
    try {
      return await load();
    } catch {
      const stale = await this.checkForUpdate('load_failed');
      this.analytics.track('on_demand_load_failed', { source, stale });
      return null;
    }
  }

  reload(): void {
    this.analytics.track('reload_for_update', { reason: this.offer$.value ?? 'unknown' });
    this.reloading = true;
    this.reloadPage();
  }

  dismiss(): void {
    this.dismissed = true;
    this.offer$.next(null);
  }

  /** Whether the deploy now live is newer than this tab's; offers the reload if so. */
  checkForUpdate(reason: UpdateReason): Promise<boolean> {
    this.checking ??= this.isNewerDeployLive().then(newer => {
      this.checking = null;
      if (newer && !this.offer$.value && (!this.dismissed || reason === 'load_failed')) {
        this.zone.run(() => this.offer$.next(reason));
        this.analytics.track('update_available', { reason });
      }
      return newer;
    });
    return this.checking;
  }

  /** The page's own reload; a seam for specs, which can't reload jsdom. */
  protected reloadPage(): void {
    window.location.reload();
  }

  /** The live index.html; a seam for specs. */
  protected async fetchLiveIndex(): Promise<string> {
    const response = await fetch('/', { cache: 'no-store', headers: { Accept: 'text/html' } });
    if (!response.ok) {
      throw new Error(`index.html: ${response.status}`);
    }
    return response.text();
  }

  /** This tab's entry script; a seam for specs. */
  protected currentEntryScript(): string | null {
    for (const script of Array.from(document.scripts)) {
      const src = script.getAttribute('src');
      const name = src ? entryScriptOf(`<script src="${src}">`) : null;
      if (name) {
        return name;
      }
    }
    return null;
  }

  private async isNewerDeployLive(): Promise<boolean> {
    const current = this.currentEntryScript();
    if (!current) {
      return false;
    }
    try {
      const live = entryScriptOf(await this.fetchLiveIndex());
      return !!live && live !== current;
    } catch {
      return false;  // offline, say: nothing to go on
    }
  }

  private visibilityChanged(): void {
    if (document.visibilityState === 'hidden') {
      this.hiddenAt = Date.now();
      return;
    }
    const hiddenAt = this.hiddenAt;
    this.hiddenAt = null;
    if (hiddenAt === null || Date.now() - hiddenAt < RESUME_AFTER_MS) {
      return;
    }
    // GA starts a new session after 30 minutes away; this says it's the same
    // tab picked up again, and after how long.
    const hoursAway = Math.round((Date.now() - hiddenAt) / 360_000) / 10;
    this.analytics.track('tab_resume', { hours_away: hoursAway });
    void this.checkForUpdate('resume');
  }
}
