import { NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription, combineLatest } from 'rxjs';

import { AffixDescriptionService } from '../affixes/affix-description.service';
import { AffixPackagesService, DAMAGE_BOOSTS } from '../affixes/affix-packages.service';
import { FILIGREE_TRACKING_MIN_LEVEL, getMaxFiligreeSlots } from '../affixes/filigree-affix';
import { GearDescriptionComponent } from '../gear-description/gear-description.component';
import { BuildSummary } from '../build/build';
import { gearSummaryLabel } from '../build/build-gear-summary';
import { buildPath } from '../build/build-route';
import { BuildsService } from '../build/builds.service';
import { QueryParamsService } from '../build/query-params.service';
import { PackChecklistComponent } from '../filters/pack-checklist.component';
import { PackChecklistModel } from '../filters/pack-checklist-model';
import { GameDataService } from '../gear/game-data.service';
import { GearDbService } from '../gear/gear-db.service';
import {
  ALL_WEAPON_TYPES, BODY_ARMOR_TYPES, DOCENT_TYPE, EXOTIC_WEAPON_TYPES, ItemTypeFamily, MELEE_WEAPONS, OFFHAND_FAMILIES,
  RANGED_WEAPONS, WeaponFacet, WeaponGroup
} from '../gear/item-type-groups';
import { RankedArtifact, rankArtifacts } from '../planner/artifact-ranking';
import { EquippedService } from '../planner/equipped.service';
import { FiltersService } from '../planner/filters.service';
import { AuthService } from '../shared/auth.service';
import {
  ATTRIBUTES, BuildRole, LEVELLING_RANGE, NewBuildAnswers, SPELL_SCHOOLS, TACTICS, TranceChoice,
  casts, defaultWeapons, emptyAnswers, fights, fightsInMelee, greenSteelAffix, greenSteelChoices, isTwoHandedOnly, levelRangeOf,
  tranceDeadlyFor, usesTactics, withRoles
} from './new-build-plan';
import { ITEM_BONUS_KINDS, ItemBonusKind } from '../gear/item-bonus';
import { ITEM_BONUS_SYSTEM_NAMES, ItemBonusSettingsService } from '../planner/item-bonus-settings.service';
import { AnalyticsService } from '../shared/analytics.service';
import { characterKey } from '../planner/trove-import.service';
import { TroveLoadComponent } from '../trove-load/trove-load.component';
import { LoadoutTranslation } from '../planner/trove-loadout';
import { BuildingFor, UserGearService } from '../planner/user-gear.service';
import { WornLoadoutService } from '../planner/worn-loadout.service';
import { NEW_BUILD_URL } from '../build/build-route';
import { NewBuildService } from './new-build.service';
import { BUILD_EDIT_KEY, startNewBuild } from './start-new-build';

export type StartStep = 'role' | 'sources' | 'weapons' | 'armor' | 'stats' | 'trance' | 'extras' | 'artifact' | 'summary';

const STEP_LABELS: Record<StartStep, string> = {
  role: 'Role',
  sources: 'Gear sources',
  weapons: 'Weapons',
  armor: 'Armor',
  stats: 'Stats',
  trance: 'Trance',
  extras: 'Extras',
  artifact: 'Artifact',
  summary: 'Summary'
};

const ALL_STEPS = Object.keys(STEP_LABELS) as StartStep[];
const ROLE_NAMES: Record<BuildRole, string> = { melee: 'Melee', ranged: 'Ranged', caster: 'Caster', healer: 'Healer', tank: 'Tank' };
const RECENT_BUILDS = 5;
const ARTIFACTS_SHOWN = 5;

interface ArtifactRow {
  ranked: RankedArtifact;
  filigree: number;
  /** GearDescriptionComponent's inputs: editable, so its crafting can change before it's chosen. */
  inputs: { item: RankedArtifact['item']; readonly: false; equipOnChange: false };
}

/**
 * The start page's body: the landing (sign in, your builds, start one) at
 * /start, and the guided setup's steps at /start#role, #weapons and so on.
 * Every step can be skipped, and "Finish now" is always there; see
 * NewBuildService for how the answers reach the planner.
 */
/** The Starting gear list's value for the build being edited's own gear: no characterKey looks like it. */
const OWN_GEAR_KEY = '__build';

@Component({
  selector: 'app-start-flow',
  templateUrl: './start-flow.component.html',
  styleUrls: ['./start-flow.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [NgComponentOutlet, NgTemplateOutlet, PackChecklistComponent, TroveLoadComponent]
})
export class StartFlowComponent implements OnInit, OnDestroy {
  readonly labels = STEP_LABELS;
  readonly bonusSystems = ITEM_BONUS_KINDS.map(kind => ({ kind, name: ITEM_BONUS_SYSTEM_NAMES[kind] }));
  private readonly itemBonusSettings = inject(ItemBonusSettingsService);
  private readonly analytics = inject(AnalyticsService);
  private readonly wornLoadouts = inject(WornLoadoutService);
  private readonly userGear = inject(UserGearService);
  readonly characterKey = characterKey;
  readonly attributes = ATTRIBUTES;
  readonly schools = SPELL_SCHOOLS;
  readonly tactics = TACTICS;
  readonly damageBoosts = DAMAGE_BOOSTS;
  readonly roleCards: ReadonlyArray<{ role: BuildRole; name: string; icon: string; description: string }> = [
    { role: 'melee', name: 'Melee', icon: 'fa-khanda', description: 'Fights up close' },
    { role: 'ranged', name: 'Ranged', icon: 'fa-bullseye', description: 'Bows, crossbows, thrown' },
    { role: 'tank', name: 'Tank', icon: 'fa-shield-halved', description: 'Holds aggro: threat, Intimidate, AC' },
    { role: 'caster', name: 'Caster', icon: 'fa-fire', description: 'Damage and crowd control' },
    { role: 'healer', name: 'Healer', icon: 'fa-heart-pulse', description: 'Healing spell power' }
  ];
  /**
   * How the suggestion drawer shows an item. Declared in the eager AppModule, so it's
   * rendered with ngComponentOutlet rather than imported here.
   */
  readonly gearDescription = GearDescriptionComponent;
  readonly offhandFamilies = OFFHAND_FAMILIES;
  readonly bodyArmorTypes = BODY_ARMOR_TYPES;
  readonly docentType = DOCENT_TYPE;
  readonly spellpowers: string[];
  readonly maxLevel: number;

  /** null on the landing; a step while setting up. */
  step: StartStep | null = null;
  /** Whether the first screen shown has been counted: it may be the landing, which `step` starts as. */
  private landingTracked = false;
  answers: NewBuildAnswers = emptyAnswers();

  authReady = false;
  signedIn = false;
  builds: BuildSummary[] | null = null;
  buildsFailed = false;
  showAllBuilds = false;

  /** "Only packs I own" is chosen: the checklist shows, though every pack may be ticked. */
  ownsPacks = false;
  /** The packs came from this browser's last setup. */
  packsRemembered = false;

  artifacts: ArtifactRow[] | null = null;
  showAllArtifacts = false;

  /** The characters the last Trove folder import saw wearing something, to start a build from. */
  gearCharacters: BuildingFor[] = [];
  /** The chosen one's characterKey. */
  gearCharacterKey = '';
  troveError: string | null = null;
  /** What the starting gear made of the build, and what didn't come across; null without any. */
  startingGear: { character: string; translation: LoadoutTranslation } | null = null;
  /** The Starting gear list's value for the edited build's own gear. */
  readonly ownGearKey = OWN_GEAR_KEY;
  /** Editing a build that had gear on: the Starting gear list offers it back. */
  editHasGear = false;
  /** A Starting gear choice that would take the edited build's own gear off, awaiting Replace or Keep. */
  pendingGearKey: string | null = null;

  private setupStarted = false;
  /** Changing an existing build (from the goals bar's Change setup) rather than starting one. */
  editing = false;
  private levellingRange: [number, number] = LEVELLING_RANGE;
  private packModel?: PackChecklistModel;
  private rankingRun = 0;
  private readonly subscriptions = new Subscription();

  constructor(
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly cdr: ChangeDetectorRef,
    private readonly auth: AuthService,
    private readonly buildsService: BuildsService,
    private readonly newBuild: NewBuildService,
    private readonly queryParams: QueryParamsService,
    private readonly equipped: EquippedService,
    private readonly gearDB: GearDbService,
    private readonly gameData: GameDataService,
    private readonly affixDescriptions: AffixDescriptionService,
    filters: FiltersService,
    affixPackages: AffixPackagesService
  ) {
    this.spellpowers = affixPackages.spellpowerPackageKeys;
    this.maxLevel = filters.getMaxLevel();
  }

  ngOnInit(): void {
    // The planner reads the Trove import from storage as it opens; a first page load here comes first.
    this.userGear.loadFromStorage();
    this.refreshGearCharacters();
    this.subscriptions.add(this.route.fragment.subscribe(fragment => this.show(fragment)));
    // The Green Steel effects say what they do.
    void this.affixDescriptions.load().then(() => this.cdr.markForCheck());
    this.subscriptions.add(combineLatest([this.auth.isLoading$, this.auth.isAuthenticated$]).subscribe(([loading, signedIn]) => {
      this.authReady = !loading;
      this.signedIn = signedIn;
      if (!loading && signedIn && this.builds === null && !this.buildsFailed) {
        this.loadBuilds();
      }
      this.cdr.markForCheck();
    }));
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    this.rankingRun++;
  }

  // The landing

  get shownBuilds(): BuildSummary[] {
    const builds = this.builds ?? [];
    return this.showAllBuilds ? builds : builds.slice(0, RECENT_BUILDS);
  }

  get hiddenBuildCount(): number {
    return Math.max(0, (this.builds?.length ?? 0) - this.shownBuilds.length);
  }

  buildLabel(build: BuildSummary): string {
    return gearSummaryLabel(build.summary);
  }

  buildLink(build: BuildSummary): string {
    return buildPath(build.shortId, build.name);
  }

  loadBuilds(): void {
    this.buildsFailed = false;
    this.buildsService.listMine().subscribe({
      next: builds => {
        this.builds = [...builds].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
        this.cdr.markForCheck();
      },
      error: () => {
        this.buildsFailed = true;
        this.cdr.markForCheck();
      }
    });
  }

  openBuild(build: BuildSummary, event: Event): void {
    event.preventDefault();
    void this.router.navigateByUrl(this.buildLink(build));
  }

  signIn(): void {
    this.auth.signIn();
  }

  /** A new build, from scratch: the setup starts over even if this page set one up before. */
  startGuided(): void {
    this.setupStarted = false;
    void startNewBuild(this.router);
  }

  /**
   * The landing's Start from their gear: a new setup, starting from what the chosen character is
   * wearing. (In a setup, Gear sources' Starting gear list chooses instead.)
   */
  startFromCharacter(): void {
    const character = this.gearCharacters.find(c => characterKey(c) === this.gearCharacterKey);
    if (!character) {
      return;
    }
    this.setupStarted = false;
    try {
      sessionStorage.removeItem(BUILD_EDIT_KEY);
    } catch {
      // Nothing kept, so nothing to forget.
    }
    this.newBuild.saveAnswers({ ...this.freshAnswers(), startingGear: character });
    void this.router.navigateByUrl(NEW_BUILD_URL);
  }

  onGearCharacterChanged(key: string): void {
    this.gearCharacterKey = key;
  }

  /** Trove's folder loaded (afresh): the characters, and what they're wearing now. */
  onTroveLoaded(): void {
    this.refreshGearCharacters();
    this.troveError = this.gearCharacters.length ? null
      : 'That Trove data doesn\'t say what anyone is wearing. Choose your server\'s folder, not a CSV export.';
    this.cdr.markForCheck();
  }

  /** Trove's data cleared from its dialog: no characters to start from. */
  onTroveCleared(): void {
    this.refreshGearCharacters();
    this.troveError = null;
    this.cdr.markForCheck();
  }

  private refreshGearCharacters(): void {
    this.gearCharacters = this.wornLoadouts.getCharacters();
    const keys = this.gearCharacters.map(characterKey);
    if (!keys.includes(this.gearCharacterKey)) {
      const buildingFor = this.userGear.getBuildingFor();
      const preferred = buildingFor ? characterKey(buildingFor) : '';
      this.gearCharacterKey = keys.includes(preferred) ? preferred : keys[0] ?? '';
    }
  }

  openBlankBuild(): void {
    this.newBuild.clearAnswers();
    void this.router.navigateByUrl('/');
  }

  // Moving between steps

  get steps(): StartStep[] {
    return ALL_STEPS.filter(step => {
      if (step === 'trance') {
        return this.isMartial;
      }
      if (step === 'artifact') {
        // Gear a character is wearing has its artifact already.
        return this.levelRange[1] >= FILIGREE_TRACKING_MIN_LEVEL && !this.answers.startingGear;
      }
      return true;
    });
  }

  stepLabel(step: StartStep): string {
    return step === 'weapons' && !this.isMartial ? 'Offhand' : this.labels[step];
  }

  get stepIndex(): number {
    return this.step ? this.steps.indexOf(this.step) : -1;
  }

  goTo(step: StartStep | null): void {
    void this.router.navigate([], { relativeTo: this.route, fragment: step ?? undefined });
  }

  next(): void {
    const steps = this.steps;
    this.goTo(steps[Math.min(steps.length - 1, this.stepIndex + 1)]);
  }

  back(): void {
    if (this.editing && this.stepIndex <= 0) {
      this.cancelEdit();
      return;
    }
    this.goTo(this.stepIndex > 0 ? this.steps[this.stepIndex - 1] : null);
  }

  /** Editing a build: leave it as it was. */
  cancelEdit(): void {
    this.rankingRun++;
    void this.newBuild.cancelEdit();
  }

  startPlanning(): void {
    this.rankingRun++;
    this.newBuild.apply(this.answers);
    void this.newBuild.handOff();
  }

  private show(fragment: string | null): void {
    const step = ALL_STEPS.includes(fragment as StartStep) ? fragment as StartStep : null;
    if (this.setupStarted && this.editing !== this.newBuild.isEditing()) {
      // A new build started, or an edit, while this page was open: start over on it.
      this.setupStarted = false;
    }
    if (step && !this.setupStarted) {
      this.setupStarted = true;
      this.editing = this.newBuild.isEditing();
      this.answers = this.newBuild.loadAnswers() ?? this.freshAnswers();
      this.ownsPacks = this.answers.hiddenPacks.length > 0;
      if (this.editing) {
        // The build being edited keeps its gear, unless Starting gear changed it: the answers are applied to it.
        this.newBuild.resumeEdit();
        this.editHasGear = this.newBuild.editStartedWithGear();
        if (this.answers.startingGear) {
          this.loadStartingGear();
        } else if (this.answers.emptyGear) {
          this.newBuild.replaceGear(null);
        }
        this.newBuild.apply(this.answers);
      } else {
        this.newBuild.startFresh();
        this.loadStartingGear();
        this.newBuild.apply(this.answers);
        this.restoreArtifact();
      }
    } else if (step) {
      this.newBuild.apply(this.answers);
    }
    const previousStep = this.step;
    this.step = step && this.steps.includes(step) ? step : step ? 'summary' : null;
    if (this.step !== previousStep) {
      // A Starting gear change left unconfirmed wasn't made: coming back, the list shows what is.
      this.pendingGearKey = null;
    }
    if (this.step !== previousStep || !this.landingTracked) {
      // One event per screen shown, so a GA funnel can say where setup is left.
      this.landingTracked = true;
      this.analytics.track('start_flow_step', { step: this.step ?? 'landing', editing: this.editing });
    }
    if (this.step && !this.answers.visitedSteps.includes(this.step)) {
      this.update({ visitedSteps: [...this.answers.visitedSteps, this.step] });
    }
    if (this.step === 'artifact') {
      this.rankArtifacts();
    }
    if (this.step === 'sources') {
      this.packs.syncFromHidden(new Set(this.answers.hiddenPacks));
    }
    this.cdr.markForCheck();
  }

  private update(changes: Partial<NewBuildAnswers>): void {
    this.answers = { ...this.answers, ...changes };
    if ('weaponTypes' in changes) {
      this.weaponChipsKeptOn = new Set();
    }
    this.newBuild.saveAnswers(this.answers);
    this.cdr.markForCheck();
  }

  // Role and level

  /** Asked about weapons, a trance and damage boosts: a melee or ranged role ticked, or none. */
  get isMartial(): boolean {
    return fights(this.answers.roles);
  }

  /** Asked about spell power and schools: a caster or healer ticked, or none. */
  get casts(): boolean {
    return casts(this.answers.roles);
  }

  /** Asked about tactics: melee ticked, or none. */
  get usesTactics(): boolean {
    return usesTactics(this.answers.roles);
  }

  hasRole(role: BuildRole): boolean {
    return this.answers.roles.includes(role);
  }

  /** Ticks or unticks a role: a hybrid ticks several. */
  toggleRole(role: BuildRole): void {
    const roles = this.answers.roles;
    this.update(withRoles(this.answers, roles.includes(role) ? roles.filter(r => r !== role) : [...roles, role]));
  }

  setTrapping(trapping: boolean): void {
    this.update({ trapping });
  }

  get levelRange(): [number, number] {
    return levelRangeOf(this.answers, this.maxLevel);
  }

  get endgameLabel(): string {
    const [min, max] = levelRangeOf({ ...this.answers, level: 'endgame' }, this.maxLevel);
    return `${min}-${max}`;
  }

  /** Levelling starts at 1-20, or the range typed before switching to endgame and back. */
  setEndgame(endgame: boolean): void {
    if (endgame === (this.answers.level === 'endgame')) {
      return;
    }
    if (!endgame) {
      this.update({ level: [...this.levellingRange] as [number, number] });
      return;
    }
    if (this.answers.level !== 'endgame') {
      this.levellingRange = this.answers.level;
    }
    this.update({ level: 'endgame' });
  }

  setLevel(which: 0 | 1, value: string): void {
    const parsed = Math.round(Number(value));
    if (!Number.isFinite(parsed) || this.answers.level === 'endgame') {
      return;
    }
    const range = [...this.answers.level] as [number, number];
    range[which] = Math.min(this.maxLevel, Math.max(1, parsed));
    if (range[0] > range[1]) {
      range[which === 0 ? 1 : 0] = range[which];
    }
    this.update({ level: range });
  }

  // Gear sources

  /** The pack checklist's state, made when first needed: it reads every item's packs. */
  get packs(): PackChecklistModel {
    this.packModel ??= new PackChecklistModel(this.gameData);
    return this.packModel;
  }

  setShowRaid(show: boolean): void {
    this.update({ showRaid: show });
  }

  setShowRare(show: boolean): void {
    this.update({ showRare: show });
  }

  // Advanced bonuses: a preference of the player's, not of this build (ItemBonusSettingsService), so
  // switched straight away rather than kept with the answers - and Cancel doesn't switch it back.

  get anyBonusSystemEnabled(): boolean {
    return this.itemBonusSettings.getEnabledKindsSnapshot().size > 0;
  }

  isBonusSystemEnabled(kind: ItemBonusKind): boolean {
    return this.itemBonusSettings.isEnabled(kind);
  }

  setBonusSystemEnabled(kind: ItemBonusKind, enabled: boolean): void {
    this.itemBonusSettings.setEnabled(kind, enabled);
    this.analytics.track('toggle_item_bonus_system', { kind, enabled, from: 'setup' });
  }

  /**
   * "Only packs I own" starts from the packs this browser last chose, else from
   * what everyone has for free (as the filter sheet does). "Every pack" also
   * forgets the remembered packs: this player doesn't want them.
   */
  setOwnsPacks(owns: boolean): void {
    if (owns === this.ownsPacks) {
      return;
    }
    this.ownsPacks = owns;
    if (!owns) {
      this.packsRemembered = false;
      this.newBuild.rememberPacks([]);
      this.update({ hiddenPacks: [] });
      return;
    }
    const remembered = this.newBuild.rememberedPacks();
    if (remembered) {
      this.packs.syncFromHidden(new Set(remembered));
      this.packsRemembered = true;
    } else {
      this.packs.tickFreeStart();
    }
    this.onPacksChanged();
  }

  onPacksChanged(): void {
    const hidden = Array.from(this.packs.hiddenPacks());
    this.newBuild.rememberPacks(hidden);
    this.update({ hiddenPacks: hidden });
  }

  get shownPackCount(): number {
    return this.packs.options.length - this.answers.hiddenPacks.length;
  }

  /** A new setup: every default, with the packs this browser chose last time. */
  private freshAnswers(): NewBuildAnswers {
    const remembered = this.newBuild.rememberedPacks();
    this.packsRemembered = !!remembered;
    return { ...emptyAnswers(), hiddenPacks: remembered ?? [] };
  }

  // Weapons and offhand

  /** Melee, ranged or both, as the roles fight; both when no role is ticked. */
  get weaponGroups(): WeaponGroup[] {
    const melee = fightsInMelee(this.answers.roles);
    const ranged = this.hasRole('ranged');
    return melee && !ranged ? [MELEE_WEAPONS] : ranged && !melee ? [RANGED_WEAPONS] : [MELEE_WEAPONS, RANGED_WEAPONS];
  }

  private get allowedWeapons(): string[] {
    return this.answers.weaponTypes ?? defaultWeapons(this.answers.roles) ?? ALL_WEAPON_TYPES;
  }

  isWeaponAllowed(type: string): boolean {
    return this.allowedWeapons.includes(type);
  }

  isExotic(type: string): boolean {
    return EXOTIC_WEAPON_TYPES.includes(type);
  }

  /** Any exotic allowed: the "Exotic weapons" box is ticked, and the chips add exotics too. */
  get exoticsAllowed(): boolean {
    return this.allowedWeapons.some(type => this.isExotic(type));
  }

  /**
   * Chips left with no weapon by another chip, not by the player: Two-handed, once Bludgeoning goes
   * and only piercing (which has no two-handers) is left. They stay on, so Slashing brings back its
   * two-handers too. Any other change to the weapons forgets them: then a chip with no weapon is off.
   */
  private weaponChipsKeptOn = new Set<string>();

  private chipKey(group: WeaponGroup, facet: WeaponFacet, family: ItemTypeFamily): string {
    return `${group.label}/${facet.label}/${family.label}`;
  }

  private isChipOn(group: WeaponGroup, facet: WeaponFacet, family: ItemTypeFamily): boolean {
    return family.types.some(type => this.isWeaponAllowed(type)) || this.weaponChipsKeptOn.has(this.chipKey(group, facet, family));
  }

  /** Whether `type` is in a family that's on in each of `group`'s facets but `except`. */
  private passesFacets(group: WeaponGroup, type: string, except?: WeaponFacet): boolean {
    return group.facets.every(facet => facet === except || facet.families.some(family =>
      family.types.includes(type) && this.isChipOn(group, facet, family)));
  }

  /**
   * What turning a chip on adds: its types that pass the group's other chips and the exotics box. If
   * that's nothing (Piercing, with only Two-handed on), it adds them all, the other chips aside.
   */
  private chipTypes(group: WeaponGroup, facet: WeaponFacet, family: ItemTypeFamily, fallBack = true): string[] {
    const exotics = this.exoticsAllowed;
    const eligible = family.types.filter(type => exotics || !this.isExotic(type));
    const passing = eligible.filter(type => this.passesFacets(group, type, facet));
    return passing.length || !fallBack ? passing : eligible;
  }

  chipState(group: WeaponGroup, facet: WeaponFacet, family: ItemTypeFamily): 'all' | 'some' | 'none' {
    if (!family.types.some(type => this.isWeaponAllowed(type))) {
      return this.weaponChipsKeptOn.has(this.chipKey(group, facet, family)) ? 'all' : 'none';
    }
    return this.chipTypes(group, facet, family, false).every(type => this.isWeaponAllowed(type)) ? 'all' : 'some';
  }

  /** On, a chip adds its weapons that fit the other chips; off, it takes away every weapon of its kind. */
  toggleChip(group: WeaponGroup, facet: WeaponFacet, family: ItemTypeFamily): void {
    const allowed = this.allowedWeapons;
    if (this.chipState(group, facet, family) !== 'all') {
      const kept = this.weaponChipsKeptOn;
      this.update({ weaponTypes: [...allowed, ...this.chipTypes(group, facet, family).filter(type => !allowed.includes(type))] });
      this.weaponChipsKeptOn = kept;
      return;
    }
    const kept = new Set(this.weaponChipsKeptOn);
    kept.delete(this.chipKey(group, facet, family));
    const remaining = allowed.filter(type => !family.types.includes(type));
    for (const other of group.facets.filter(candidate => candidate !== facet)) {
      for (const otherFamily of other.families) {
        const had = otherFamily.types.some(type => allowed.includes(type));
        if (had && !otherFamily.types.some(type => remaining.includes(type))) {
          kept.add(this.chipKey(group, other, otherFamily));
        }
      }
    }
    this.update({ weaponTypes: remaining });
    this.weaponChipsKeptOn = kept;
  }

  /** Ticked, adds the exotics that fit the chips, in the groups that have any weapon on (all of them, if none has). */
  toggleExotics(): void {
    const allowed = this.allowedWeapons;
    if (this.exoticsAllowed) {
      this.update({ weaponTypes: allowed.filter(type => !this.isExotic(type)) });
    } else {
      const groups = this.weaponGroups;
      const inUse = groups.filter(group => group.types.some(type => allowed.includes(type)));
      const added = (inUse.length ? inUse : groups).flatMap(group => group.types.filter(type =>
        this.isExotic(type) && (!inUse.length || this.passesFacets(group, type))));
      this.update({ weaponTypes: [...allowed, ...added.filter(type => !allowed.includes(type))] });
    }
  }

  toggleWeapon(type: string): void {
    const allowed = this.allowedWeapons;
    this.update({ weaponTypes: allowed.includes(type) ? allowed.filter(t => t !== type) : [...allowed, type] });
  }

  /** The weapon types offered, and how many of them are allowed, for the fold's "7 of 32". */
  get weaponCounts(): { allowed: number; offered: number } {
    const offered = this.weaponGroups.flatMap(group => group.types);
    return { allowed: offered.filter(type => this.isWeaponAllowed(type)).length, offered: offered.length };
  }

  /** The allowed weapons in a line, so the chips' effect shows without opening the fold. */
  get weaponSummary(): string {
    const offered = this.weaponGroups.flatMap(group => group.types);
    const allowed = offered.filter(type => this.isWeaponAllowed(type));
    if (!allowed.length) {
      return 'No weapons';
    }
    if (allowed.length === offered.length) {
      return 'Every weapon';
    }
    const shown = 6;
    return allowed.length <= shown + 1 ? allowed.join(', ')
      : `${allowed.slice(0, shown).join(', ')} and ${allowed.length - shown} more`;
  }

  /** Only two-handed weapons allowed: the off hand stays empty, so there's nothing to ask. */
  get twoHandedOnly(): boolean {
    return isTwoHandedOnly(this.answers);
  }

  /** "Second weapon": no shields, orbs or rune arms, so the offhand lists the weapons chosen above. */
  get secondWeapon(): boolean {
    return this.answers.offhandTypes?.length === 0;
  }

  isOffhandFamilyAllowed(family: ItemTypeFamily): boolean {
    return this.answers.offhandTypes !== null && family.types.every(type => this.answers.offhandTypes!.includes(type));
  }

  toggleOffhandFamily(family: ItemTypeFamily): void {
    const current = this.answers.offhandTypes ?? [];
    this.update({
      offhandTypes: this.isOffhandFamilyAllowed(family)
        ? current.filter(type => !family.types.includes(type))
        : [...current, ...family.types.filter(type => !current.includes(type))]
    });
  }

  setOffhandAny(): void {
    this.update({ offhandTypes: null });
  }

  setSecondWeapon(): void {
    this.update({ offhandTypes: [] });
  }

  // Armor

  get armorKind(): 'any' | 'docent' | 'armor' {
    const types = this.answers.armorTypes;
    return types === null ? 'any' : types.length === 1 && types[0] === DOCENT_TYPE ? 'docent' : 'armor';
  }

  setArmorKind(kind: 'any' | 'docent' | 'armor'): void {
    this.update({ armorTypes: kind === 'any' ? null : kind === 'docent' ? [DOCENT_TYPE] : [...BODY_ARMOR_TYPES] });
  }

  isArmorAllowed(type: string): boolean {
    return this.answers.armorTypes?.includes(type) ?? true;
  }

  toggleArmor(type: string): void {
    const current = this.answers.armorTypes ?? [...BODY_ARMOR_TYPES];
    this.update({ armorTypes: current.includes(type) ? current.filter(t => t !== type) : [...current, type] });
  }

  // Stats

  toggleIn(key: 'abilities' | 'spellpowers' | 'schools' | 'tactics' | 'damageBoosts', value: string): void {
    const list = this.answers[key];
    this.update({ [key]: list.includes(value) ? list.filter(v => v !== value) : [...list, value] });
  }

  // Trance

  setTrance(trance: TranceChoice): void {
    this.update({ trance });
  }

  /** The Insight Deadly counted for a trance: an estimate from the gear at these levels. */
  get tranceDeadly(): number {
    return tranceDeadlyFor(this.newBuild.bestCompetenceDeadly());
  }

  /** A step the player has been to, other than the one showing: the dots mark it. */
  isVisited(step: StartStep): boolean {
    return step !== this.step && this.answers.visitedSteps.includes(step);
  }

  // Extras

  get greenSteelChoices(): string[] {
    return greenSteelChoices(this.answers.roles);
  }

  setGreenSteel(element: string | null): void {
    this.update({ greenSteel: element });
  }

  /** What the effect does, in the wiki's first sentence: '' until the descriptions load. */
  greenSteelDescription(element: string): string {
    return firstSentence(this.affixDescriptions.describe({ name: greenSteelAffix(element) }));
  }

  // Minor artifact

  get shownArtifacts(): ArtifactRow[] {
    const rows = this.artifacts ?? [];
    return this.showAllArtifacts ? rows : rows.slice(0, ARTIFACTS_SHOWN);
  }

  isChosenArtifact(row: ArtifactRow): boolean {
    return this.answers.artifact?.name === row.ranked.item.name;
  }

  chooseArtifact(row: ArtifactRow | null): void {
    this.queryParams.holdingUrl(() => {
      const previous = this.answers.artifact;
      if (previous) {
        this.equipped.clearSlot(previous.slot);
      }
      if (row) {
        this.equipped.set(row.ranked.item);
      }
    });
    this.update({ artifact: row ? { name: row.ranked.item.name, slot: row.ranked.item.slot } : null });
  }

  /** The Starting gear list's value: '' for empty, ownGearKey for the edited build's own gear, or a characterKey. */
  get startingGearKey(): string {
    if (this.answers.startingGear) {
      return characterKey(this.answers.startingGear);
    }
    return this.editing && this.editHasGear && !this.answers.emptyGear ? OWN_GEAR_KEY : '';
  }

  /** Whether the Starting gear list shows: there are characters to choose, or an edited build's gear to keep. */
  get offersStartingGear(): boolean {
    return this.gearCharacters.length > 0 || (this.editing && this.editHasGear);
  }

  /** A Starting gear choice. Taking an edited build's own gear off asks first. */
  onStartingGearChosen(key: string): void {
    if (this.startingGearKey === OWN_GEAR_KEY && key !== OWN_GEAR_KEY) {
      this.pendingGearKey = key;
      return;
    }
    this.chooseStartingGear(key);
  }

  confirmGearChange(): void {
    const key = this.pendingGearKey;
    this.pendingGearKey = null;
    if (key !== null) {
      this.chooseStartingGear(key);
    }
  }

  /** Keep: the list goes back to the build's own gear. */
  cancelGearChange(select: HTMLSelectElement): void {
    this.pendingGearKey = null;
    select.value = this.startingGearKey;
  }

  private chooseStartingGear(key: string): void {
    const character = this.gearCharacters.find(c => characterKey(c) === key) ?? null;
    if (!this.editing) {
      this.useStartingGear(character);
      return;
    }
    this.update({ startingGear: character, emptyGear: key === '' });
    if (key === OWN_GEAR_KEY) {
      this.startingGear = null;
      this.newBuild.replaceGear('edit');
    } else if (character) {
      this.loadStartingGear();
    } else {
      this.startingGear = null;
      this.newBuild.replaceGear(null);
    }
    this.newBuild.apply(this.answers);
  }

  /** A new build's gear, in the setup: what the character is wearing, or none. */
  useStartingGear(character: BuildingFor | null): void {
    this.update({ startingGear: character, artifact: null });
    this.newBuild.startFresh();
    this.loadStartingGear();
    this.newBuild.apply(this.answers);
  }

  /** Puts on what the answers' character is wearing, as the last Trove import saw it. */
  private loadStartingGear(): void {
    this.startingGear = null;
    const character = this.answers.startingGear;
    if (!character) {
      return;
    }
    const translation = this.wornLoadouts.translate(character);
    if (!translation) {
      // The import that knew their gear is gone: the setup goes on without it.
      this.update({ startingGear: null });
      return;
    }
    if (this.editing) {
      // Only the gear changes: the build keeps its goals, bonuses and saved identity.
      this.newBuild.replaceGear(translation.params);
    } else {
      this.queryParams.holdingUrl(() => this.queryParams.applyDecodedBuildParams(translation.params));
    }
    this.userGear.setBuildingFor(character);
    this.startingGear = { character: character.name, translation };
    this.analytics.track('start_from_character_gear', {
      items: translation.items, pieces: translation.pieces, missed: translation.missed.length
    });
  }

  private restoreArtifact(): void {
    const chosen = this.answers.artifact;
    const item = chosen ? this.gearDB.findGearBySlot(chosen.slot, chosen.name) : undefined;
    if (item) {
      this.queryParams.holdingUrl(() => this.equipped.set(item));
    }
  }

  private async rankArtifacts(): Promise<void> {
    const run = ++this.rankingRun;
    this.artifacts = null;
    this.showAllArtifacts = false;
    // Ranked against the build without the chosen artifact, which every candidate would replace.
    // The very item goes back afterwards, crafting and all.
    const chosen = this.answers.artifact;
    const worn = chosen ? this.equipped.getSlotsSnapshot().get(chosen.slot) ?? null : null;
    if (chosen) {
      this.queryParams.holdingUrl(() => this.equipped.clearSlot(chosen.slot));
    }
    const ranked = await rankArtifacts(this.equipped, this.gearDB, () => run !== this.rankingRun);
    if (worn && run === this.rankingRun) {
      this.queryParams.holdingUrl(() => this.equipped.set(worn));
    }
    if (run !== this.rankingRun) {
      return;
    }
    this.artifacts = ranked.map(entry => ({
      ranked: entry,
      filigree: getMaxFiligreeSlots(entry.item),
      inputs: { item: entry.item, readonly: false, equipOnChange: false }
    }));
    this.cdr.markForCheck();
  }

  // Summary

  get summaryRows(): Array<{ step: StartStep; label: string; value: string }> {
    const a = this.answers;
    const rows: Array<{ step: StartStep; label: string; value: string }> = [];
    const role = a.roles.length ? a.roles.map(r => ROLE_NAMES[r]).join(' + ') : 'Your own mix';
    rows.push({ step: 'role', label: 'Role', value: a.trapping ? (a.roles.length ? `${role} + Trapping` : 'Trapping') : role });
    rows.push({ step: 'role', label: 'Levels', value: `${this.levelRange[0]}-${this.levelRange[1]}` });
    rows.push({ step: 'sources', label: 'Raid items', value: a.showRaid ? 'Shown' : 'Hidden' });
    rows.push({ step: 'sources', label: 'Rare items', value: a.showRare ? 'Shown' : 'Hidden' });
    rows.push({
      step: 'sources', label: 'Packs',
      value: a.hiddenPacks.length ? `${this.shownPackCount} of ${this.packs.options.length} packs` : 'Every pack'
    });
    const bonuses = this.bonusSystems.filter(system => this.isBonusSystemEnabled(system.kind)).map(system => system.name);
    rows.push({ step: 'sources', label: 'Advanced bonuses', value: bonuses.length ? bonuses.join(', ') : 'Off' });
    if (this.isMartial) {
      rows.push({ step: 'weapons', label: 'Weapons', value: a.weaponTypes === null ? 'Any' : listOrNone(a.weaponTypes) });
    }
    const offhand = this.twoHandedOnly ? 'None (two-handed)'
      : a.offhandTypes === null ? 'Any' : a.offhandTypes.length ? a.offhandTypes.join(', ') : 'Second weapon';
    rows.push({ step: 'weapons', label: 'Offhand', value: offhand });
    const armor = a.armorTypes === null ? 'Any'
      : BODY_ARMOR_TYPES.every(type => a.armorTypes!.includes(type)) && !a.armorTypes.includes(DOCENT_TYPE) ? 'Any but Docents'
        : listOrNone([DOCENT_TYPE, ...BODY_ARMOR_TYPES].filter(type => a.armorTypes!.includes(type)));
    rows.push({ step: 'armor', label: 'Armor', value: armor });
    rows.push({ step: 'stats', label: 'Main abilities', value: listOrNone(a.abilities) });
    if (this.casts) {
      rows.push({ step: 'stats', label: 'Spell power', value: listOrNone(a.spellpowers) });
    }
    if (this.isMartial) {
      const trance = a.trance === 'none' ? 'None'
        : `${a.trance === 'class' ? 'Class' : 'Universal'} trance, about Insight Deadly +${this.tranceDeadly}`;
      rows.push({ step: 'trance', label: 'Trance', value: trance });
    }
    rows.push({ step: 'extras', label: 'Green Steel', value: a.greenSteel ? `Legendary ${a.greenSteel}` : 'None' });
    if (this.steps.includes('artifact')) {
      rows.push({ step: 'artifact', label: 'Minor artifact', value: a.artifact?.name ?? 'Decide in the planner' });
    }
    return rows;
  }
}

function listOrNone(values: ReadonlyArray<string>): string {
  return values.length ? values.join(', ') : 'None';
}

/** A description's first sentence, without a trailing "(Note: ...)". */
function firstSentence(text: string): string {
  const withoutNote = text.replace(/\s*\(.*$/s, '').trim();
  const end = withoutNote.indexOf('. ');
  return end < 0 ? withoutNote : withoutNote.slice(0, end + 1);
}
