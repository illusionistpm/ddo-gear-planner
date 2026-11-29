import { inject } from '@angular/core';
import { CanDeactivateFn } from '@angular/router';

import { isBuildShortIdRoute, isCompareRoute, isGroupRunRoute, isStartRoute, routePathOf } from './build-route';
import { NewBuildService } from '../start/new-build.service';
import { CurrentBuildService } from './current-build.service';
import { EquippedService } from '../planner/equipped.service';
import { MainComponent } from '../main/main.component';

// Single source of truth for the confirm text - MyBuildsComponent's
// newBuild()/open() show this same prompt (see confirmLeaveUnsavedChanges
// below) for the two navigations this guard itself can't cover, since
// they're both a fresh CanDeactivate-relevant transition. Previously each
// of those three call sites duplicated its own copy of this string.
export const UNSAVED_CHANGES_MESSAGE = 'You have unsaved changes. Leave without saving?';

/**
 * The one test for "leaving would lose something" - every unsaved-changes
 * prompt (this guard, AppComponent's beforeunload, MyBuildsComponent) goes
 * through it so they can't disagree. Dirty alone isn't enough: a fresh
 * scratch build is dirty before the user does anything (a fresh build
 * starts on the Basic affix package), and a build with no gear has
 * nothing in it worth a "save first?" prompt.
 */
export function hasUnsavedWork(currentBuild: CurrentBuildService, equipped: EquippedService): boolean {
  return currentBuild.value.isDirty && !equipped.isBuildEmpty();
}

/**
 * True if there's nothing unsaved to lose, or the user confirmed leaving
 * anyway. Shared by MyBuildsComponent's newBuild()/open() - see their
 * comments for why CanDeactivate itself doesn't fire for either of those
 * navigations, and unsavedChangesGuard below for the third case this
 * covers on the router's behalf.
 */
export function confirmLeaveUnsavedChanges(currentBuild: CurrentBuildService, equipped: EquippedService): boolean {
  return !hasUnsavedWork(currentBuild, equipped) || window.confirm(UNSAVED_CHANGES_MESSAGE);
}

// Covers navigating in-app away from MainComponent to a different route.
// Browser-chrome navigation (closing the tab, a hard refresh, typing a new
// URL) is covered separately by AppComponent's beforeunload listener, which
// can't be reused here since a CanDeactivate guard runs for Angular
// navigation, not browser-level unload.
//
// Note this does NOT cover switching between two builds while staying on
// the same route config (e.g. /build/:shortId -> /build/:otherShortId, as
// MyBuildsComponent's row-click does) - Angular's default RouteReuseStrategy
// reuses the component instance for that rather than deactivating it, so
// CanDeactivate never fires. That path checks isDirty itself instead - see
// MyBuildsComponent.open().
export const unsavedChangesGuard: CanDeactivateFn<MainComponent> = (_component, _currentRoute, _currentState, nextState) => {
  if (!hasUnsavedWork(inject(CurrentBuildService), inject(EquippedService))) {
    return true;
  }

  // Every route in app-routing.module.ts resolves to this same
  // MainComponent - '' and build/:shortId(/:slug) are only different route
  // *configs*, not different destinations a user could meaningfully "leave"
  // the build editor for. MainRouteReuseStrategy reuses the component
  // across all of them, which likely keeps Angular from even considering a
  // route "deactivated" for CanDeactivate purposes here in the first place -
  // this allowlist is belt-and-suspenders for that. QueryParamsService's
  // navigateWithParams crosses exactly this boundary on purpose,
  // dropping/restoring a loaded build's shortId from the URL as it goes
  // dirty/clean - confirming on every single edit would defeat the point.
  // Only prompt when the destination is genuinely outside that set (there
  // isn't one today, but this keeps the guard meaningful if one's ever
  // added).
  const nextPath = routePathOf(nextState.url);
  if (nextPath === '/' || isBuildShortIdRoute(nextPath)) {
    return true;
  }
  // A shopping list of several builds leaves the planner as it is: the build
  // stays in its root services, and the list's Planner link comes back to
  // its URL (ListReturnService). Nothing is lost by going there.
  if (isGroupRunRoute(nextPath)) {
    return true;
  }
  // So does the compare page, which reads saved builds and comes back the same way.
  if (isCompareRoute(nextPath)) {
    return true;
  }
  // Editing this build in the guided setup (NewBuildService.editBuild): it stays in the
  // planner's services, and the setup brings it back changed, or as it was.
  if (isStartRoute(nextPath) && inject(NewBuildService).isEditing()) {
    return true;
  }

  return window.confirm(UNSAVED_CHANGES_MESSAGE);
};
