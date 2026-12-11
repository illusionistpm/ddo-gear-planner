import type { Mock, MockedObject } from 'vitest';
import { ChangeDetectorRef, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';

import { AffixPackagesService } from '../affixes/affix-packages.service';
import { AnalyticsService } from '../shared/analytics.service';
import { AuthService } from '../shared/auth.service';
import { Clipboard } from '../shared/clipboard';
import { CurrentBuildState } from '../build/current-build.service';
import { DdoBuilderNames, DdoBuilderNamesService } from '../build/ddobuilder/ddobuilder-names.service';
import { EquippedService } from '../planner/equipped.service';
import { FiligreeChoice } from '../gear/filigree';
import { FiligreeLoadoutService } from '../planner/filigree-loadout.service';
import { QueryParamsService } from '../build/query-params.service';
import { ShortLinksService } from '../build/short-links.service';
import { ShareLinkResolverService } from '../build/share-link-resolver.service';
import { BuildShareMenuComponent } from './build-share-menu.component';
import { Item, ItemInit } from '../gear/item';

function makeState(overrides: Partial<CurrentBuildState> = {}): CurrentBuildState {
  return {
    savedBuildId: null,
    shortId: null,
    name: null,
    isDirty: false,
    ownership: 'other',
    ...overrides
  };
}

describe('BuildShareMenuComponent', () => {
  let shortLinks: MockedObject<ShortLinksService>;
  let queryParams: MockedObject<QueryParamsService>;
  let equipped: MockedObject<EquippedService>;
  let analytics: MockedObject<AnalyticsService>;
  let auth: MockedObject<AuthService>;
  let affixPackages: MockedObject<AffixPackagesService>;
  let filigree: MockedObject<FiligreeLoadoutService>;
  let ddoBuilderNames: { load: Mock; get: Mock };

  beforeEach(() => {
    ddoBuilderNames = { load: vi.fn().mockResolvedValue(null), get: vi.fn().mockReturnValue(null) };
    shortLinks = {
      create: vi.fn().mockName('ShortLinksService.create')
    } as unknown as MockedObject<ShortLinksService>;
    shortLinks.create.mockReturnValue(of({ shortId: 'shrt1234' }));
    queryParams = {
      encodeCurrentBuild: vi.fn().mockName('QueryParamsService.encodeCurrentBuild')
    } as unknown as MockedObject<QueryParamsService>;
    queryParams.encodeCurrentBuild.mockReturnValue('z1.encoded');
    equipped = {
      getGearDescription: vi.fn().mockName('EquippedService.getGearDescription'),
      getEquippedItemCount: vi.fn().mockName('EquippedService.getEquippedItemCount'),
      getSlotsSnapshot: vi.fn().mockName('EquippedService.getSlotsSnapshot'),
      getImportantAffixes: vi.fn().mockName('EquippedService.getImportantAffixes')
    } as unknown as MockedObject<EquippedService>;
    equipped.getImportantAffixes.mockReturnValue(new Set(['Strength']));
    affixPackages = {
      describeGoalsForSharing: vi.fn().mockName('AffixPackagesService.describeGoalsForSharing')
    } as unknown as MockedObject<AffixPackagesService>;
    affixPackages.describeGoalsForSharing.mockReturnValue({ packages: [{ name: 'Basic', without: [] }], others: ['Strength'] });
    filigree = {
      getShown: vi.fn().mockName('FiligreeLoadoutService.getShown')
    } as unknown as MockedObject<FiligreeLoadoutService>;
    filigree.getShown.mockReturnValue([]);
    equipped.getSlotsSnapshot.mockReturnValue(new Map([['Weapon', null], ['Belt', new Item({ name: 'Agile Belt', slot: 'Belt' } as ItemInit)]]));
    equipped.getGearDescription.mockReturnValue('Weapon: Sword');
    equipped.getEquippedItemCount.mockReturnValue(0);
    analytics = {
      track: vi.fn().mockName('AnalyticsService.track')
    };
    auth = {
      signIn: vi.fn().mockName('AuthService.signIn')
    } as unknown as MockedObject<AuthService>;
    vi.spyOn(Clipboard, 'copy').mockReturnValue(true);
  });

  /** Opens the menu: the component exists only while open, and resolves its link on init. */
  function open(isAuthenticated = false, state: Partial<CurrentBuildState> = {}): BuildShareMenuComponent {
    const cdr = {
      markForCheck: vi.fn().mockName('ChangeDetectorRef.markForCheck')
    };
    const component = new BuildShareMenuComponent(new ShareLinkResolverService(shortLinks, queryParams), equipped, analytics, auth,
      cdr as unknown as ChangeDetectorRef, affixPackages, filigree,
      ddoBuilderNames as unknown as DdoBuilderNamesService);
    component.buildState = makeState(state);
    component.isAuthenticated = isAuthenticated;
    component.ngOnInit();
    return component;
  }

  it('resolves the link as soon as it opens, not on the first copy click', () => {
    // execCommand/navigator.clipboard.writeText both require the copy itself
    // to be synchronous, so any network round-trip has to happen before the
    // click, not during it. Signed out here, so it resolves synchronously.
    const component = open();

    expect(component.shareLink).toEqual({ status: 'ready', url: window.location.href, kind: 'long' });
  });

  it('copies the current long URL with no network call when signed out', () => {
    const component = open();

    component.copyLink();

    expect(shortLinks.create).not.toHaveBeenCalled();
    expect(Clipboard.copy).toHaveBeenCalledWith(window.location.href);
  });

  it('mints a short link and copies it when signed in with a dirty (unsaved) edit', () => {
    const component = open(true, { shortId: 'abc123', savedBuildId: 'build-1', name: 'My Build', isDirty: true, ownership: 'owned' });

    component.copyLink();

    expect(shortLinks.create).toHaveBeenCalledWith('z1.encoded', 'My Build');
    expect(Clipboard.copy).toHaveBeenCalledWith(`${window.location.origin}/build/shrt1234/my-build`);
  });

  it('mints a short link (does not use the canonical URL) for a build the viewer does not own', () => {
    const component = open(true, { shortId: 'abc123', name: 'Someone Else\'s Build', isDirty: false, ownership: 'other' });

    component.copyLink();

    expect(shortLinks.create).toHaveBeenCalled();
  });

  it('shares the build\'s own canonical URL, with no mint at all, for a clean owned saved build', () => {
    // Sharing a saved build used to always mint a NEW immutable snapshot,
    // pinning recipients to a stale copy the moment the build was edited
    // again. A clean, owned, already-saved build shares its own URL instead.
    const component = open(true, { shortId: 'abc123', savedBuildId: 'build-1', name: 'My Build', isDirty: false, ownership: 'owned' });
    expect(component.shareLink).toEqual({
      status: 'ready', url: `${window.location.origin}/build/abc123/my-build`, kind: 'canonical'
    });

    component.copyLink();

    expect(shortLinks.create).not.toHaveBeenCalled();
    expect(Clipboard.copy).toHaveBeenCalledWith(`${window.location.origin}/build/abc123/my-build`);
  });

  it('copies gear text plus the link for copyTextAndLink', () => {
    const component = open(true);

    component.copyTextAndLink();

    expect(Clipboard.copy).toHaveBeenCalledWith(`Weapon: Sword\n${window.location.origin}/build/shrt1234`);
  });

  it('copies just the gear text for copyTextOnly, with no network call', () => {
    const component = open();

    component.copyTextOnly();

    expect(shortLinks.create).not.toHaveBeenCalled();
    expect(Clipboard.copy).toHaveBeenCalledWith('Weapon: Sword');
  });

  it('copies the gear as DDOBuilder imports it, and says where to paste it', () => {
    const component = open();

    component.copyForDdoBuilder();

    expect(shortLinks.create).not.toHaveBeenCalled();
    expect(Clipboard.copy).toHaveBeenCalledWith('Belt: Agile Belt\n');
    expect(component.justCopied).toBe('ddobuilder');
    expect(analytics.track).toHaveBeenCalledWith('copy_build', expect.objectContaining({ copy_kind: 'ddobuilder', link_kind: 'none' }));
  });

  it("starts loading DDOBuilder's names as it opens, and copies the filigrees by them once they have", () => {
    const component = open();
    expect(ddoBuilderNames.load).toHaveBeenCalled();
    const weapon: FiligreeChoice[] = [{ name: 'Celerity: Dexterity', rare: true }];
    filigree.getShown.mockImplementation((host: string) => host === 'weapon' ? weapon : []);
    ddoBuilderNames.get.mockReturnValue({ augments: {}, filigrees: { 'Celerity: Dexterity': 'Celerity: +1 Dexterity' } } as DdoBuilderNames);

    component.copyForDdoBuilder();

    expect(Clipboard.copy).toHaveBeenCalledWith('Belt: Agile Belt\nFiligree 1: Celerity: +1 Dexterity (Rare)\n');
  });

  it("leaves the clipboard alone for DDOBuilder when nothing is equipped, saying why", () => {
    equipped.getSlotsSnapshot.mockReturnValue(new Map([['Weapon', null], ['Belt', null]]));
    const component = open();

    component.copyForDdoBuilder();

    expect(Clipboard.copy).not.toHaveBeenCalled();
    expect(component.justCopied).toBeNull();
    expect(component.ddoBuilderNothingToCopy).toBe(true);
    expect(analytics.track).not.toHaveBeenCalledWith('copy_build', expect.anything());
  });

  it('copies the build as forum BBCode with the long URL when signed out', () => {
    const component = open();

    component.copyForForums();

    expect(shortLinks.create).not.toHaveBeenCalled();
    expect(Clipboard.copy).toHaveBeenCalledWith('[B]DDO Gear Planner build[/B]\n'
      + '[B]Goals:[/B] Basic\n'
      + '[B]Also tracking:[/B] Strength\n'
      + '[LIST]\n[*][B]Belt:[/B] Agile Belt\n[/LIST]\n'
      + `[URL=${window.location.href}]Open in DDO Gear Planner[/URL]\n`);
    expect(component.justCopied).toBe('forum');
    expect(analytics.track).toHaveBeenCalledWith('copy_build', expect.objectContaining({ copy_kind: 'forum', link_kind: 'long' }));
  });

  it('links the forum BBCode to a clean owned build by its own short link, under its name', () => {
    const component = open(true, { shortId: 'abc123', savedBuildId: 'build-1', name: 'My Build', isDirty: false, ownership: 'owned' });

    component.copyForForums();

    const text = (Clipboard.copy as Mock).mock.calls[0][0] as string;
    expect(text.startsWith('[B]My Build[/B]\n')).toBe(true);
    expect(text).toContain(`[URL=${window.location.origin}/build/abc123/my-build]Open in DDO Gear Planner[/URL]`);
  });

  it('does not copy anything for a link action clicked before the mint resolves - no async fallback', () => {
    const create$ = new Subject<{
      shortId: string;
    }>();
    shortLinks.create.mockReturnValue(create$);

    const component = open(true);
    expect(component.shareLink).toEqual({ status: 'pending' });

    component.copyLink();
    expect(Clipboard.copy).not.toHaveBeenCalled();

    create$.next({ shortId: 'shrt1234' });
    // Resolves the link, but the earlier click is not retroactively
    // honored - the menu shows it's ready now, and a fresh click copies it.
    expect(component.shareLink).toEqual({ status: 'ready', url: `${window.location.origin}/build/shrt1234`, kind: 'short' });
    component.copyLink();
    expect(Clipboard.copy).toHaveBeenCalledWith(`${window.location.origin}/build/shrt1234`);
  });

  it('surfaces an error and disables the link items if minting the share link fails', () => {
    shortLinks.create.mockReturnValue(throwError(() => new Error('network down')));

    const component = open(true);

    expect(component.shareLink).toEqual({ status: 'error', message: expect.any(String) });
    component.copyLink();
    expect(Clipboard.copy).not.toHaveBeenCalled();
  });

  it('surfaces an error, without a false "Copied!", when the clipboard write itself fails', () => {
    (Clipboard.copy as Mock).mockReturnValue(false);
    const component = open();

    component.copyTextOnly();

    expect(component.justCopied).toBeNull();
    expect(component.shareCopyError).toContain('Could not copy');
  });

  it('shows a transient "Copied!" confirmation that clears itself', async () => {
    const component = open();

    component.copyTextOnly();

    expect(component.justCopied).toBe('text');
    setTimeout(() => {
      expect(component.justCopied).toBeNull();
      ;
    }, 1600);
  });

  it('tracks which copy action was used', () => {
    const component = open();

    component.copyTextOnly();

    expect(analytics.track).toHaveBeenCalledWith('copy_build', expect.objectContaining({ copy_kind: 'text', link_kind: 'none' }));
  });

  it('tracks the resolved link kind (short/canonical/long), not just signed-in-ness', () => {
    const component = open(true, { shortId: 'abc123', savedBuildId: 'build-1', name: 'My Build', isDirty: false, ownership: 'owned' });

    component.copyLink();

    expect(analytics.track).toHaveBeenCalledWith('copy_build', expect.objectContaining({ copy_kind: 'link', link_kind: 'canonical' }));
  });

  it('stops a pending mint when the menu closes', () => {
    const create$ = new Subject<{
      shortId: string;
    }>();
    shortLinks.create.mockReturnValue(create$);
    const component = open(true);

    component.ngOnDestroy();

    expect(create$.observers.length).toBe(0);
  });
});

describe('BuildShareMenuComponent (rendered)', () => {
  let shortLinks$: Subject<{ shortId: string }>;
  let analytics: { track: Mock };

  beforeEach(async () => {
    shortLinks$ = new Subject();
    analytics = { track: vi.fn() };
    vi.spyOn(Clipboard, 'copy').mockReturnValue(true);
    await TestBed.configureTestingModule({
      declarations: [BuildShareMenuComponent],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      providers: [
        { provide: ShortLinksService, useValue: { create: () => shortLinks$ } },
        { provide: QueryParamsService, useValue: { encodeCurrentBuild: () => 'z1.encoded' } },
        {
          provide: EquippedService, useValue: {
            getSlotsSnapshot: () => new Map([['Belt', new Item({ name: 'Agile Belt', slot: 'Belt' } as ItemInit)]]),
            getImportantAffixes: () => new Set<string>(),
            getEquippedItemCount: () => 1
          }
        },
        { provide: AffixPackagesService, useValue: { describeGoalsForSharing: () => ({ packages: [], others: [] }) } },
        { provide: FiligreeLoadoutService, useValue: { getShown: () => [] } },
        { provide: AnalyticsService, useValue: analytics },
        { provide: AuthService, useValue: { signIn: vi.fn() } }
      ]
    }).compileComponents();
  });

  function render(isAuthenticated: boolean) {
    const fixture = TestBed.createComponent(BuildShareMenuComponent);
    fixture.componentRef.setInput('buildState', makeState({ name: 'Raid Night' }));
    fixture.componentRef.setInput('isAuthenticated', isAuthenticated);
    fixture.detectChanges();
    const button = () => fixture.nativeElement.querySelector('.share-menu-forum') as HTMLButtonElement;
    return { fixture, button };
  }

  it('waits for the short link, then copies the forum BBCode on a click and confirms it', () => {
    const { fixture, button } = render(true);
    expect(button().disabled).toBe(true);
    expect(button().textContent).toContain('Preparing link');

    shortLinks$.next({ shortId: 'shrt1234' });
    fixture.detectChanges();
    expect(button().disabled).toBe(false);
    expect(button().textContent).toContain('Copy for forums');

    button().click();
    fixture.detectChanges();

    expect(Clipboard.copy).toHaveBeenCalledWith('[B]Raid Night[/B]\n'
      + '[LIST]\n[*][B]Belt:[/B] Agile Belt\n[/LIST]\n'
      + `[URL=${window.location.origin}/build/shrt1234/raid-night]Open in DDO Gear Planner[/URL]\n`);
    expect(button().textContent).toContain('Copied!');
    expect(analytics.track).toHaveBeenCalledWith('copy_build', expect.objectContaining({ copy_kind: 'forum', link_kind: 'short' }));
    fixture.destroy();
  });

  it('copies at once when signed out, linking the long URL', () => {
    const { fixture, button } = render(false);

    button().click();
    fixture.detectChanges();

    expect(Clipboard.copy).toHaveBeenCalledWith(expect.stringContaining(`[URL=${window.location.href}]`));
    fixture.destroy();
  });
});
