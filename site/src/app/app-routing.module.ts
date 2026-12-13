import { NgModule } from '@angular/core';
import { RouteReuseStrategy, RouterModule, Routes } from '@angular/router';
import { MainComponent } from './main/main.component';
import { StillNeededPageComponent } from './still-needed-page/still-needed-page.component';
import { GroupRunPageComponent } from './group-run-page/group-run-page.component';
import { ComparePageComponent } from './compare-page/compare-page.component';
import { MainRouteReuseStrategy } from './build/main-route-reuse-strategy';
import { redirectLegacyRouteToRootGuard } from './build/redirect-legacy-route.guard';
import { unsavedChangesGuard } from './build/unsaved-changes.guard';
import { startRedirectGuard } from './build/start-redirect.guard';
import { StartPageComponent } from './start/start-page.component';
import { StatsPageComponent } from './stats-page/stats-page.component';

const routes: Routes = [
  { path: '', component: MainComponent, canActivate: [startRedirectGuard], canDeactivate: [unsavedChangesGuard] },
  // Where a visit to the bare site starts: your builds, or a guided new one.
  // The setup's step rides in the fragment.
  { path: 'start', component: StartPageComponent },
  // Legacy deep links: 'main' and 'affixes' (the affix builder used to be
  // its own page) were canonical routes while hash-routed (#/main,
  // #/affixes) - now that they're visible path segments, redirect to the
  // clean root instead of surfacing them. `children: []` is required: the
  // router rejects a route with neither a component nor children (NG04014),
  // even one that always redirects via a guard.
  { path: 'main', canActivate: [redirectLegacyRouteToRootGuard], children: [] },
  { path: 'affixes', canActivate: [redirectLegacyRouteToRootGuard], children: [] },
  // shortId is the canonical lookup key; slug is a cosmetic, unvalidated copy
  // of the build name kept in the URL for readability only.
  { path: 'build/:shortId', component: MainComponent, canDeactivate: [unsavedChangesGuard] },
  { path: 'build/:shortId/:slug', component: MainComponent, canDeactivate: [unsavedChangesGuard] },
  // A friend's view of what a saved build still needs; see build-route.ts.
  { path: 'still-needed/:shortId', component: StillNeededPageComponent },
  { path: 'still-needed/:shortId/:slug', component: StillNeededPageComponent },
  // A shopping list of several builds, yours and friends', shopped for as
  // one. The invite token rides in the fragment (see groups.service.ts's
  // groupPath).
  { path: 'list/:shortId', component: GroupRunPageComponent },
  // Two saved builds side by side; see build-route.ts's isCompareRoute.
  { path: 'compare', component: ComparePageComponent },
  { path: 'compare/:a', component: ComparePageComponent },
  { path: 'compare/:a/:b', component: ComparePageComponent },
  // The site owner's usage dashboard; the API answers only the owner.
  { path: 'stats', component: StatsPageComponent }
];

@NgModule({
  imports: [RouterModule.forRoot(routes, { useHash: false })],
  exports: [RouterModule],
  providers: [
    { provide: RouteReuseStrategy, useClass: MainRouteReuseStrategy }
  ]
})
export class AppRoutingModule { }
