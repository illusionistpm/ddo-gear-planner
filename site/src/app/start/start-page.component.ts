import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnInit, Type } from '@angular/core';
import { AppUpdateService } from '../shared/app-update.service';

/**
 * Where a visit to the bare site starts (/start): your builds, or a guided
 * new one. Only the header is here; the page itself (StartFlowComponent)
 * loads when it's first visited, keeping it out of the planner's initial load.
 */
@Component({
  selector: 'app-start-page',
  templateUrl: './start-page.component.html',
  styleUrls: ['./start-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class StartPageComponent implements OnInit {
  body: Type<unknown> | null = null;
  loadFailed = false;

  constructor(readonly updates: AppUpdateService, private readonly cdr: ChangeDetectorRef) { }

  ngOnInit(): void {
    this.loadBody();
  }

  async loadBody(): Promise<void> {
    this.loadFailed = false;
    const loaded = await this.updates.loadOnDemand('start_page', () => import('./start-flow.component'));
    if (loaded) {
      this.body = loaded.StartFlowComponent;
    } else {
      this.loadFailed = true;
    }
    this.cdr.markForCheck();
  }
}
