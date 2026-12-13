import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Meta, Title } from '@angular/platform-browser';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';

import { ListReturnService } from '../build/list-return.service';
import { AuthService } from '../shared/auth.service';
import { StatsDashboardComponent } from './stats-dashboard.component';
import { StatsPageComponent } from './stats-page.component';

describe('StatsPageComponent', () => {
  it('loads the dashboard on first visit, kept out of search, and restores the title on leaving', async () => {
    await TestBed.configureTestingModule({
      declarations: [StatsPageComponent],
      // app-page-chrome is PageChromeComponent's to test.
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ListReturnService, useValue: { url: '/' } },
        { provide: AuthService, useValue: { isAuthenticated$: of(false), user$: of(null), signIn: () => undefined } }
      ]
    }).compileComponents();
    const title = TestBed.inject(Title);
    const meta = TestBed.inject(Meta);
    title.setTitle('Planner');
    const fixture = TestBed.createComponent(StatsPageComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Loading…');
    expect(meta.getTag('name="robots"')?.content).toBe('noindex, nofollow');
    expect(title.getTitle()).toBe('Site stats - DDO Gear Planner');

    await fixture.componentInstance.loadBody();
    fixture.detectChanges();

    expect(fixture.debugElement.query(debug => debug.componentInstance instanceof StatsDashboardComponent)).not.toBeNull();
    fixture.destroy();
    expect(title.getTitle()).toBe('Planner');
    expect(meta.getTag('name="robots"')).toBeNull();
  });
});
