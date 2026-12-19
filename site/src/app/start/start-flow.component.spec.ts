import { ApplicationRef, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { BehaviorSubject, of } from 'rxjs';

import { BuildSummary } from '../build/build';
import { BuildUrlCodecService } from '../build/build-url-codec.service';
import { BuildsService } from '../build/builds.service';
import { QueryParamsService } from '../build/query-params.service';
import { EquippedService } from '../planner/equipped.service';
import { AffixPackagesService } from '../affixes/affix-packages.service';
import { GearDbService } from '../gear/gear-db.service';
import { FiltersService } from '../planner/filters.service';
import { ItemBonusSettingsService } from '../planner/item-bonus-settings.service';
import { AffixDescriptionService } from '../affixes/affix-description.service';
import { AuthService } from '../shared/auth.service';
import { StartFlowComponent } from './start-flow.component';
import { NewBuildService } from './new-build.service';
import { startNewBuild } from './start-new-build';

@Component({ template: 'planner', standalone: true })
class PlannerStubComponent { }

describe('StartFlowComponent', () => {
  let harness: RouterTestingHarness;
  let signedIn: BehaviorSubject<boolean>;
  let builds: BuildSummary[];
  const signIn = vi.fn();

  const el = () => harness.routeNativeElement as HTMLElement;
  const click = async (selector: string, text?: string) => {
    const target = Array.from(el().querySelectorAll<HTMLElement>(selector))
      .find(candidate => text === undefined || candidate.textContent?.trim().includes(text));
    expect(target, `${selector} ${text ?? ''}`).toBeTruthy();
    target!.click();
    await settle();
  };
  const settle = async () => {
    await TestBed.inject(ApplicationRef).whenStable();
    harness.detectChanges();
  };
  const decodedUrl = () => {
    const url = TestBed.inject(Router).parseUrl(TestBed.inject(Router).url);
    return TestBed.inject(BuildUrlCodecService).decode(url.queryParamMap.get('b')!)!;
  };

  beforeEach(async () => {
    sessionStorage.clear();
    localStorage.removeItem('ddo-gear-planner-open-planner-directly');
    localStorage.removeItem('ddo-gear-planner-new-build-packs');
    signedIn = new BehaviorSubject(false);
    builds = [];
    signIn.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: PlannerStubComponent },
          { path: 'start', component: StartFlowComponent }
        ]),
        { provide: AuthService, useValue: { isLoading$: of(false), isAuthenticated$: signedIn, signIn } },
        { provide: BuildsService, useValue: { listMine: () => of(builds) } }
      ]
    });
    // The level range is set by the steps; the trance default reads gear at it.
    TestBed.inject(FiltersService);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/start');
  });

  afterEach(() => {
    sessionStorage.clear();
    localStorage.removeItem('ddo-gear-planner-open-planner-directly');
    localStorage.removeItem('ddo-gear-planner-new-build-packs');
  });

  it('asks a signed-out visitor to sign in, next to the ways to start', async () => {
    expect(el().querySelector('.start-sign-in')).not.toBeNull();
    expect(el().querySelector('.start-guided')).not.toBeNull();
    expect(el().querySelector('.start-blank')).not.toBeNull();

    await click('.start-sign-in');

    expect(signIn).toHaveBeenCalled();
  });

  it('lists a signed-in player\'s builds, most recently changed first, each opening the build', async () => {
    builds = [
      { id: '1', shortId: 'aaaa1111', name: 'Old tank', updatedAt: '2026-01-01T00:00:00Z' },
      { id: '2', shortId: 'bbbb2222', name: 'New caster', updatedAt: '2026-11-01T00:00:00Z' }
    ];
    signedIn.next(true);
    await settle();

    const links = Array.from(el().querySelectorAll<HTMLAnchorElement>('.start-build'));
    expect(links.map(link => link.querySelector('.start-build-name')?.textContent)).toEqual(['New caster', 'Old tank']);
    expect(links[0].getAttribute('href')).toBe('/build/bbbb2222/new-caster');
    expect(el().querySelector('.start-sign-in')).toBeNull();
  });

  it('offers no "skip the start page" setting', () => {
    expect(el().querySelector('input[type="checkbox"]')).toBeNull();
  });

  it('walks a melee build through the steps with the URL held, then hands it to the planner', async () => {
    const router = TestBed.inject(Router);
    await click('.start-guided');
    expect(router.url).toBe('/start#role');

    await click('.start-role-melee');
    await click('.start-next');
    expect(router.url).toBe('/start#sources');
    await click('.start-next');
    expect(router.url).toBe('/start#weapons');
    await click('.start-weapon-chip', 'One-handed');
    // Two-handers leave the off hand empty: nothing to ask, and no offhand filter.
    expect(el().querySelector('.start-offhand-two-handed')).not.toBeNull();
    expect(el().querySelector('.start-offhand-any')).toBeNull();
    await click('.start-next');
    await click('.start-armor-docent');
    await click('.start-next');
    // No ability is ticked for the player: builds use too many to guess.
    expect(el().querySelectorAll('.start-ability[aria-pressed="true"]').length).toBe(0);
    await click('.start-ability', 'Strength');
    await click('.start-tactic', 'Stunning');
    await click('.start-next');
    await click('.start-trance-class');
    await click('.start-next');
    await click('.start-green-steel', 'Dust');

    expect(router.url).toBe('/start#extras');

    await click('.start-finish-now');

    expect(router.url.startsWith('/?b=')).toBe(true);
    const params = decodedUrl();
    expect(params['tracked']).toEqual(expect.arrayContaining(['Dodge', 'Melee Power', 'Strength', 'Stunning', 'Legendary Dust']));
    expect(params['hiddentypes']).toEqual(expect.stringContaining('Long Bows'));
    expect(params['hiddentypes']).toEqual(expect.stringContaining('Long Swords'));
    expect(params['hiddentypes']).toEqual(expect.stringContaining('Heavy armor'));
    expect(params['hiddentypes']).not.toEqual(expect.stringContaining('Great Swords'));
    expect(params['hiddentypes']).not.toEqual(expect.stringContaining('Docents'));
    expect(params['hiddentypes']).not.toEqual(expect.stringContaining('Tower shields'));
    const trance = TestBed.inject(EquippedService).getExternalAffixesSnapshot().filter(entry => entry.label === 'Trance');
    expect(trance.map(entry => `${entry.affixName} ${entry.bonusType} ${entry.kind}`)).toEqual([
      'Deadly Insight value', 'Accuracy Insight ignored', 'Stunning Insight ignored'
    ]);
    expect(TestBed.inject(NewBuildService).consumeHandOff()).toBe(true);
  });

  it('sets up a tank who fights in melee: threat increase and no threat reduction, melee weapons only', async () => {
    await click('.start-guided');
    await click('.start-role-melee');
    await click('.start-role-tank');
    expect(el().querySelector('.start-role-tank')?.getAttribute('aria-checked')).toBe('true');
    await click('.start-finish-now');

    const tracked = decodedUrl()['tracked'] as string[];
    expect(tracked).toEqual(expect.arrayContaining(['Melee Power', 'Incite', 'Intimidate', 'Armor Class']));
    expect(tracked).not.toContain('Diversion');
    expect(decodedUrl()['hiddentypes']).toEqual(expect.stringContaining('Long Bows'));
    expect(decodedUrl()['hiddentypes']).not.toEqual(expect.stringContaining('Long Swords'));
  });

  it('starts planning from the first step, on Basic and nothing else', async () => {
    await click('.start-guided');
    await click('.start-finish-now');

    const tracked = decodedUrl()['tracked'] as string[];
    expect(tracked).toContain('Dodge');
    expect(tracked).not.toContain('Melee Power');
    expect(decodedUrl()['hiddentypes']).toBeUndefined();
  });

  it('keeps one bright button, Next, in the footer\'s corner, and Start planning there on the summary', async () => {
    await click('.start-guided');
    await click('.start-role-ranged');
    const footer = () => el().querySelector('.start-footer')!;

    expect(Array.from(footer().querySelectorAll('.start-primary')).map(button => button.textContent?.trim())).toEqual(['Next']);
    expect(footer().querySelector('.start-plan')).toBeNull();

    await click('.start-progress-step', 'Summary');

    expect(Array.from(footer().querySelectorAll('.start-primary')).map(button => button.textContent?.trim())).toEqual(['Start planning']);
    expect(el().querySelector('.start-finish-now')).toBeNull();
    await click('.start-plan');
    expect(TestBed.inject(Router).url.startsWith('/?b=')).toBe(true);
  });

  it('offers a second weapon for two-weapon fighting: shields, orbs and rune arms go, weapons stay', async () => {
    await click('.start-guided');
    await click('.start-role-melee');
    await click('.start-progress-step', 'Weapons');
    await click('.start-offhand-weapon');
    await click('.start-finish-now');

    const hidden = String(decodedUrl()['hiddentypes']).split(',');
    expect(hidden).toEqual(expect.arrayContaining(['Tower shields', 'Orbs', 'Rune Arms']));
    expect(hidden).not.toContain('Long Swords');
    expect(hidden).not.toContain('Kukris');
  });

  it('sorts melee weapons by damage type and hands, with exotics a box of their own', async () => {
    await click('.start-guided');
    await click('.start-role-melee');
    await click('.start-progress-step', 'Weapons');

    expect(Array.from(el().querySelectorAll('.start-weapon-chip')).map(chip => chip.textContent?.trim())).toEqual(['Slashing', 'Piercing', 'Bludgeoning', 'One-handed', 'Two-handed']);
    expect(el().querySelector<HTMLInputElement>('.start-exotics')?.checked).toBe(true);
    expect(el().querySelector('.start-weapon-summary')?.textContent).toContain('Every weapon');
    // The single weapons are folded away.
    expect(el().querySelector('.start-weapon-details')?.hasAttribute('open')).toBe(false);
  });

  describe('the weapon chips', () => {
    const allowed = () => Array.from(el().querySelectorAll('.start-weapon-type[aria-pressed="true"]'))
      .map(chip => chip.textContent?.replace('*', '').trim());
    const chip = (label: string) => Array.from(el().querySelectorAll('.start-weapon-chip'))
      .find(candidate => candidate.textContent?.trim() === label)!;

    beforeEach(async () => {
      await click('.start-guided');
      await click('.start-role-melee');
      await click('.start-progress-step', 'Weapons');
    });

    it('narrow to the weapons that fit every row: slashing two-handers', async () => {
      await click('.start-weapon-chip', 'Piercing');
      await click('.start-weapon-chip', 'Bludgeoning');
      await click('.start-weapon-chip', 'One-handed');

      expect(allowed()).toEqual(['Falchions', 'Great Axes', 'Great Swords']);
      expect(el().querySelector('.start-weapon-summary')?.textContent?.trim()).toBe('Chosen: Falchions, Great Axes, Great Swords');
      expect(el().querySelector('.start-weapon-details summary')?.textContent).toContain('3 of 28');
    });

    it('add back only what fits the other rows, and leave exotics out when the box is clear', async () => {
      await click('.start-exotics');
      await click('.start-weapon-chip', 'Slashing');
      await click('.start-weapon-chip', 'Bludgeoning');
      await click('.start-weapon-chip', 'Slashing');

      expect(allowed()).toEqual(['Battle Axes', 'Falchions', 'Great Axes', 'Great Swords', 'Hand Axes', 'Long Swords',
        'Scimitars', 'Sickles', 'Daggers', 'Heavy Picks', 'Light Picks', 'Rapiers', 'Short Swords']);
      // Two-handed lost its last weapon to Bludgeoning, not to the player: it stayed on.
      expect(chip('Two-handed').getAttribute('aria-pressed')).toBe('true');
      expect(chip('Slashing').getAttribute('aria-pressed')).toBe('true');
    });

    it('keep a damage type on when the hands chosen have none of it, and bring it back with them', async () => {
      await click('.start-weapon-chip', 'One-handed');
      expect(chip('Piercing').getAttribute('aria-pressed')).toBe('true');
      await click('.start-weapon-chip', 'One-handed');

      expect(allowed()).toEqual(expect.arrayContaining(['Daggers', 'Rapiers', 'Long Swords']));
    });

    it('add a damage type the other chips leave nothing of, regardless of them: piercing, with only Two-handed on', async () => {
      await click('.start-weapon-chip', 'Piercing');
      await click('.start-weapon-chip', 'One-handed');
      expect(chip('Piercing').getAttribute('aria-pressed')).toBe('false');
      await click('.start-weapon-chip', 'Piercing');

      expect(allowed()).toEqual(expect.arrayContaining(['Daggers', 'Rapiers', 'Great Swords']));
      expect(allowed()).not.toContain('Long Swords');
      expect(chip('One-handed').classList).toContain('partial');
    });

    it('show a single weapon switched off in the fold as a part-way chip', async () => {
      await click('.start-weapon-type', 'Rapiers');

      expect(chip('Piercing').classList).toContain('partial');
      expect(chip('Piercing').getAttribute('aria-pressed')).toBe('false');
      expect(chip('Slashing').classList).not.toContain('partial');
      await click('.start-weapon-chip', 'Piercing');
      expect(allowed()).toContain('Rapiers');
    });

    it('take the exotics back when the box is ticked again, as the chips allow', async () => {
      await click('.start-weapon-chip', 'Two-handed');
      await click('.start-exotics');
      expect(allowed()).not.toContain('Khopeshes');
      await click('.start-exotics');

      expect(allowed()).toEqual(expect.arrayContaining(['Khopeshes', 'Kukris', 'Bastard Swords']));
      expect(allowed()).not.toContain('Great Axes');
    });
  });

  it('starts levelling at 1-20', async () => {
    await click('.start-guided');
    await click('.start-chip', 'Leveling');

    const inputs = Array.from(el().querySelectorAll<HTMLInputElement>('.start-levels input'));
    expect(inputs.map(input => input.value)).toEqual(['1', '20']);
  });

  it('says what each Green Steel effect does', async () => {
    TestBed.inject(AffixDescriptionService).use({
      'Legendary Dust': { '*': 'Your attacks reduce enemy PRR. Then more.' },
      'Legendary Ooze': { '*': 'Your attacks summon oozes.(Note: which ooze varies.)' }
    });
    await click('.start-guided');
    await click('.start-role-melee');
    await click('.start-progress-step', 'Extras');

    const effects = Array.from(el().querySelectorAll('.start-green-steel-effect')).map(effect => effect.textContent?.trim());
    expect(effects).toEqual(['Your attacks reduce enemy PRR.', 'Your attacks summon oozes.']);
  });

  it('names battle trances by where they come from, links the wiki, and estimates Deadly', async () => {
    await click('.start-guided');
    await click('.start-role-melee');
    await click('.start-progress-step', 'Trance');

    expect(el().querySelector('.start-trance-universal')?.getAttribute('aria-checked')).toBe('true');
    expect(el().querySelector('.start-trance-class')?.textContent).toContain('Accuracy');
    expect(el().querySelector<HTMLAnchorElement>('.start-wiki-link')?.href).toBe('https://ddowiki.com/page/Battle_Trance');
    expect(el().querySelector('.start-trance-gives')?.textContent).toContain('estimate');
    expect(el().querySelector('input')).toBeNull();
  });

  it('marks the steps already seen, wherever the player goes back to', async () => {
    await click('.start-guided');
    await click('.start-role-melee');
    await click('.start-next');
    await click('.start-next');
    await click('.start-progress-step', 'Role');

    const visited = Array.from(el().querySelectorAll('.start-progress-step.done .start-progress-label')).map(label => label.textContent);
    expect(visited).toEqual(['Gear sources', 'Weapons']);
  });

  it('has no "skip" links, and never blocks Next: no role ticked is an answer too', async () => {
    await click('.start-guided');

    for (let i = 0; i < 5; i++) {
      expect(el().querySelector('.start-skip')).toBeNull();
      expect(el().querySelector<HTMLButtonElement>('.start-next')!.disabled).toBe(false);
      await click('.start-next');
    }
  });

  it('shows artifacts as the planner shows gear, and equips the one chosen', async () => {
    await click('.start-guided');
    await click('.start-role-melee');
    await click('.start-progress-step', 'Artifact');
    for (let i = 0; i < 50 && !el().querySelector('.start-artifact'); i++) {
      await new Promise(resolve => setTimeout(resolve, 20));
      await settle();
    }

    const first = el().querySelector('.start-artifact')!;
    expect(first.querySelector('app-gear-description')).not.toBeNull();
    const name = first.querySelector('.start-artifact-name')!.textContent!.trim();
    (first.querySelector('.start-artifact-use') as HTMLButtonElement).click();
    await settle();

    const equipped = TestBed.inject(EquippedService);
    expect(equipped.getSlotNames().some(slot => {
      let item: { name: string } | null = null;
      equipped.getSlot(slot)?.subscribe(value => item = value).unsubscribe();
      return (item as { name: string } | null)?.name === name;
    })).toBe(true);
  });

  it('asks a caster only about the offhand, and offers a trance only to melee and ranged builds', async () => {
    await click('.start-guided');
    await click('.start-role-caster');
    await click('.start-progress-step', 'Offhand');
    expect(el().textContent).toContain('What goes in your off hand?');
    expect(el().textContent).not.toContain('Which weapons?');

    expect(Array.from(el().querySelectorAll('.start-progress-label')).map(label => label.textContent)).not.toContain('Trance');
  });

  it('starts a new build from scratch, though Back from the planner finds the answers', async () => {
    await click('.start-guided');
    await click('.start-role-ranged');
    await click('.start-finish-now');
    expect(TestBed.inject(Router).url.startsWith('/?b=')).toBe(true);

    await startNewBuild(TestBed.inject(Router));
    await settle();

    expect(TestBed.inject(Router).url).toBe('/start#role');
    expect(el().querySelector('.start-role-ranged')?.getAttribute('aria-checked')).toBe('false');
    expect(TestBed.inject(EquippedService).getImportantAffixes().has('Ranged Power')).toBe(false);
  });

  it('starts over from the landing\'s Guided setup, after a setup in the same visit', async () => {
    await click('.start-guided');
    await click('.start-role-melee');
    await click('.start-back');
    expect(TestBed.inject(Router).url).toBe('/start');

    await click('.start-guided');

    expect(el().querySelector('.start-role-melee')?.getAttribute('aria-checked')).toBe('false');
  });

  it('brings the answers back after leaving the setup and returning', async () => {
    await click('.start-guided');
    await click('.start-role-ranged');
    await click('.start-next');

    await harness.navigateByUrl('/');
    await harness.navigateByUrl('/start#role');
    await settle();

    expect(el().querySelector('.start-role-ranged')?.getAttribute('aria-checked')).toBe('true');
    expect(TestBed.inject(EquippedService).getImportantAffixes().has('Ranged Power')).toBe(true);
  });

  describe('gear sources', () => {
    const packCheckbox = (name: string) => Array.from(el().querySelectorAll<HTMLLabelElement>('.pack-filter-option label'))
      .find(label => label.textContent?.trim().startsWith(name))!.previousElementSibling as HTMLInputElement;
    const tickedPacks = () => Array.from(el().querySelectorAll<HTMLInputElement>('.pack-filter-option input')).filter(box => box.checked).length;

    async function ownTwoPacks(): Promise<void> {
      await click('.start-packs-owned');
      // Untick everything, then tick two.
      for (const group of Array.from(el().querySelectorAll<HTMLInputElement>('.pack-group-title input'))) {
        if (group.checked || group.indeterminate) {
          group.click();
          await settle();
          if (group.checked) {
            group.click();
            await settle();
          }
        }
      }
      packCheckbox('Free Quests').click();
      await settle();
      packCheckbox('The Lost Gatekeepers').click();
      await settle();
    }

    it('hides raid items and the packs not owned in the build it hands over', async () => {
      await click('.start-guided');
      await click('.start-role-melee');
      await click('.start-next');
      expect(TestBed.inject(Router).url).toBe('/start#sources');

      await click('.start-show-raid');
      await ownTwoPacks();
      expect(tickedPacks()).toBe(2);
      await click('.start-finish-now');

      const params = decodedUrl();
      expect(params['raids']).toBe('false');
      expect(params['rare']).toBe('true');
      const hidden = String(params['hiddenpacks']).split(',');
      expect(hidden).toContain('Demon Sands');
      expect(hidden).not.toContain('The Lost Gatekeepers');
      expect(hidden).not.toContain('__NO_PACK__');
    });

    it('starts the next new build on the packs picked last time', async () => {
      await click('.start-guided');
      await click('.start-progress-step', 'Gear sources');
      await ownTwoPacks();

      // A new tab's setup: no answers, the remembered packs.
      sessionStorage.clear();
      await harness.navigateByUrl('/');
      await harness.navigateByUrl('/start#sources');
      await settle();

      expect(el().querySelector('.start-packs-owned')?.getAttribute('aria-checked')).toBe('true');
      expect(el().querySelector('.start-packs-remembered')).not.toBeNull();
      expect(tickedPacks()).toBe(2);

      await click('.start-packs-all');
      expect(TestBed.inject(NewBuildService).rememberedPacks()).toBeNull();
    });

    it('folds the advanced bonuses away, and switches them for every build, shown in the summary', async () => {
      localStorage.removeItem('ddo-gear-planner-item-bonus-kinds');
      await click('.start-guided');
      await click('.start-progress-step', 'Gear sources');
      const advanced = el().querySelector<HTMLDetailsElement>('.start-advanced')!;
      expect(advanced.open).toBe(false);

      await click('.start-bonus-system[data-bonus-kind="reaper"]');

      expect(TestBed.inject(ItemBonusSettingsService).isEnabled('reaper')).toBe(true);
      await click('.start-progress-step', 'Summary');
      const row = Array.from(el().querySelectorAll('.start-summary-row')).find(r => r.textContent?.includes('Advanced bonuses'));
      expect(row?.textContent).toContain('Reaper Bonuses');

      // Already on, it opens unfolded next time.
      await click('.start-progress-step', 'Gear sources');
      expect(el().querySelector<HTMLDetailsElement>('.start-advanced')!.open).toBe(true);
      localStorage.removeItem('ddo-gear-planner-item-bonus-kinds');
    });

    it('warns on the Green Steel step that raid weapons are hidden', async () => {
      await click('.start-guided');
      await click('.start-role-melee');
      await click('.start-progress-step', 'Gear sources');
      await click('.start-show-raid');
      await click('.start-progress-step', 'Extras');

      expect(el().querySelector('.start-raids-hidden')).not.toBeNull();
    });
  });

  it('asks a build with no role ticked every question: all weapons, spell power, tactics and a trance', async () => {
    await click('.start-guided');

    await click('.start-progress-step', 'Weapons');
    expect(Array.from(el().querySelectorAll('.start-weapon-group')).map(heading => heading.textContent)).toEqual(['Melee', 'Ranged']);
    expect(Array.from(el().querySelectorAll('.start-weapon-chip')).map(chip => chip.textContent?.trim()))
      .toEqual(['Slashing', 'Piercing', 'Bludgeoning', 'One-handed', 'Two-handed', 'Bows', 'Crossbows', 'Thrown']);
    await click('.start-progress-step', 'Stats');
    expect(el().textContent).toContain('Spell power');
    expect(el().textContent).toContain('Tactics');
    expect(Array.from(el().querySelectorAll('.start-progress-label')).map(label => label.textContent)).toContain('Trance');
    await click('.start-progress-step', 'Extras');
    expect(el().querySelectorAll('.start-green-steel').length).toBe(4);
  });

  it('lets a hybrid tick several roles, and asks what each of them needs', async () => {
    await click('.start-guided');
    await click('.start-role-melee');
    await click('.start-role-caster');
    expect(el().querySelectorAll('.start-choice[aria-checked="true"]').length).toBe(2);

    await click('.start-progress-step', 'Weapons');
    expect(Array.from(el().querySelectorAll('.start-weapon-chip')).map(chip => chip.textContent?.trim()))
      .toEqual(['Slashing', 'Piercing', 'Bludgeoning', 'One-handed', 'Two-handed']);
    await click('.start-progress-step', 'Stats');
    expect(el().textContent).toContain('Spell power');
    expect(el().textContent).toContain('Tactics');
    await click('.start-progress-step', 'Summary');
    expect(el().querySelector('.start-summary')?.textContent).toContain('Melee + Caster');

    await click('.start-plan');
    const tracked = decodedUrl()['tracked'] as string[];
    expect(tracked).toEqual(expect.arrayContaining(['Melee Power', 'Spellcraft', 'Legendary Dust']));
  });

  it('ticks Trapping beside the roles', async () => {
    await click('.start-guided');
    await click('.start-role-ranged');
    await click('.start-role-trapping');
    expect(el().querySelector('.start-role-trapping')?.getAttribute('aria-checked')).toBe('true');
    expect(el().querySelector('input[type="checkbox"]')).toBeNull();

    await click('.start-progress-step', 'Summary');
    expect(el().querySelector('.start-summary')?.textContent).toContain('Ranged + Trapping');
    await click('.start-plan');
    expect(decodedUrl()['tracked']).toEqual(expect.arrayContaining(['Disable Device', 'Ranged Power']));
  });

  it('bans the threat a melee build makes', async () => {
    await click('.start-guided');
    await click('.start-role-melee');

    await click('.start-progress-step', 'Summary');
    await click('.start-plan');
    expect(decodedUrl()['banned']).toEqual(['Incite']);
    expect(decodedUrl()['tracked']).not.toContain('Incite');
  });

  it('lets the tank rule win for a melee tank: Diversion banned, Incite allowed', async () => {
    await click('.start-guided');
    await click('.start-role-melee');
    await click('.start-role-tank');
    expect(el().querySelector('.start-role-tank')?.getAttribute('aria-checked')).toBe('true');

    await click('.start-progress-step', 'Summary');
    expect(el().querySelector('.start-summary')?.textContent).toContain('Melee + Tank');
    await click('.start-plan');
    expect(decodedUrl()['banned']).toEqual(['Diversion']);
    expect(decodedUrl()['tracked']).toContain('Incite');
    const equipped = TestBed.inject(EquippedService);
    expect(equipped.isBannedAffix('Incite')).toBe(false);
  });

  describe('editing a build', () => {
    async function openMeleeBuildInSetup(): Promise<string> {
      await harness.navigateByUrl('/');
      // As AppComponent does on loading the planner: the build's params start being followed.
      TestBed.inject(QueryParamsService).applyDecodedBuildParams({});
      const equipped = TestBed.inject(EquippedService);
      const packages = TestBed.inject(AffixPackagesService);
      packages.addPackage('Basic');
      packages.addPackage('Melee');
      // A goal no answer gives: kept through the edit.
      equipped.addImportantAffixes(['Strength', 'Evocation Focus']);
      const boots = TestBed.inject(GearDbService).getFilteredGearBySlot('Boots')![0];
      equipped.set(boots);
      await TestBed.inject(NewBuildService).editBuild();
      await settle();
      return boots.name;
    }
    const bootsWorn = () => TestBed.inject(EquippedService).getSlotsSnapshot().get('Boots')?.name;

    it('starts from the build as it stands, and updates it in place, gear and hand-added goals kept', async () => {
      const boots = await openMeleeBuildInSetup();

      expect(TestBed.inject(Router).url).toBe('/start#role');
      expect(el().querySelector('.start-role-melee')?.getAttribute('aria-checked')).toBe('true');
      expect(el().querySelectorAll('.start-progress-step.done').length).toBeGreaterThan(3);
      expect(bootsWorn()).toBe(boots);

      // From melee to ranged: untick one, tick the other.
      await click('.start-role-melee');
      await click('.start-role-ranged');
      await click('.start-progress-step', 'Summary');
      expect(el().querySelector('.start-plan')?.textContent?.trim()).toBe('Update build');
      await click('.start-plan');

      const tracked = decodedUrl()['tracked'] as string[];
      expect(tracked).toEqual(expect.arrayContaining(['Ranged Power', 'Evocation Focus']));
      expect(tracked).not.toContain('Melee Power');
      expect(bootsWorn()).toBe(boots);
    });

    it('keeps a ban added by hand, and leaves a role\'s ban lifted if the player lifted it', async () => {
      await harness.navigateByUrl('/');
      TestBed.inject(QueryParamsService).applyDecodedBuildParams({});
      const equipped = TestBed.inject(EquippedService);
      TestBed.inject(AffixPackagesService).addPackage('Basic');
      TestBed.inject(AffixPackagesService).addPackage('Melee');
      // As the setup would have, then the player's own changes: Incite lifted, Mystic Diversion added.
      equipped.banAffix('Mystic Diversion');
      await TestBed.inject(NewBuildService).editBuild();
      await settle();

      await click('.start-role-ranged');
      await click('.start-progress-step', 'Summary');
      await click('.start-plan');

      expect(decodedUrl()['banned']).toEqual(['Distant Incite', 'Mystic Diversion']);
    });

    it('puts the build back as it was on Cancel', async () => {
      const boots = await openMeleeBuildInSetup();
      await click('.start-role-ranged');
      await click('.start-next');
      expect(TestBed.inject(EquippedService).getImportantAffixes().has('Ranged Power')).toBe(true);

      await click('.start-cancel-edit');

      const tracked = TestBed.inject(EquippedService).getImportantAffixes();
      expect(tracked.has('Melee Power')).toBe(true);
      expect(tracked.has('Ranged Power')).toBe(false);
      expect(bootsWorn()).toBe(boots);
      expect(TestBed.inject(Router).url.startsWith('/start')).toBe(false);
    });

    it('opens a build no role fits with no role ticked, every question open', async () => {
      await harness.navigateByUrl('/');
      TestBed.inject(QueryParamsService).applyDecodedBuildParams({});
      TestBed.inject(AffixPackagesService).addPackage('Basic');
      TestBed.inject(EquippedService).addImportantAffixes(['Melee Power', 'Spellcraft', 'Charisma']);
      await TestBed.inject(NewBuildService).editBuild();
      await settle();

      expect(el().querySelectorAll('.start-choice[aria-checked="true"]').length).toBe(0);
      expect(Array.from(el().querySelectorAll('.start-progress-label')).map(label => label.textContent)).toContain('Trance');
    });

    it('cancels from Back on the first step', async () => {
      await openMeleeBuildInSetup();
      await click('.start-back');

      expect(TestBed.inject(Router).url.startsWith('/start')).toBe(false);
    });

    it('is forgotten by a new build', async () => {
      await openMeleeBuildInSetup();
      // New build is in the planner's menus.
      await harness.navigateByUrl('/');

      await startNewBuild(TestBed.inject(Router));
      await settle();

      expect(TestBed.inject(NewBuildService).isEditing()).toBe(false);
      expect(el().querySelector('.start-cancel-edit')).toBeNull();
    });
  });
});
