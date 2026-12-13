import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, Type } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';

import { ListReturnService } from '../build/list-return.service';
import { PageChromeBack } from '../page-chrome/page-chrome.component';

const ROBOTS_META = 'name="robots"';

/**
 * The site owner's usage dashboard, at /stats. Only the header is here; the
 * dashboard (StatsDashboardComponent) loads when the page is first visited,
 * as the compare page's body does, so no other page pays for it. Players
 * who wander in see that it isn't theirs - the API decides who may read it.
 */
@Component({
  selector: 'app-stats-page',
  templateUrl: './stats-page.component.html',
  styleUrls: ['../compare-page/compare-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class StatsPageComponent implements OnInit, OnDestroy {
  readonly plannerLink: PageChromeBack;
  body: Type<unknown> | null = null;
  loadFailed = false;
  private previousTitle = '';

  constructor(
    private readonly cdr: ChangeDetectorRef,
    private readonly title: Title,
    private readonly meta: Meta,
    listReturn: ListReturnService
  ) {
    this.plannerLink = { label: 'Planner', title: 'Back to the planner', url: listReturn.url };
  }

  ngOnInit(): void {
    this.previousTitle = this.title.getTitle();
    this.title.setTitle('Site stats - DDO Gear Planner');
    this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
    this.loadBody();
  }

  ngOnDestroy(): void {
    this.title.setTitle(this.previousTitle);
    this.meta.removeTag(ROBOTS_META);
  }

  async loadBody(): Promise<void> {
    this.loadFailed = false;
    try {
      const { StatsDashboardComponent } = await import('./stats-dashboard.component');
      this.body = StatsDashboardComponent;
    } catch {
      // A deploy since this page loaded can leave its chunk gone.
      this.loadFailed = true;
    }
    this.cdr.markForCheck();
  }
}
