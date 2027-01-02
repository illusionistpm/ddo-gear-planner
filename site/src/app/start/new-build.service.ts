import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { take } from 'rxjs';

import { AffixPackagesService } from '../affixes/affix-packages.service';
import { OPPOSITE_GOALS } from '../affixes/opposite-goals';
import { CurrentBuildService } from '../build/current-build.service';
import { NEW_BUILD_URL } from '../build/build-route';
import { QueryParamsService } from '../build/query-params.service';
import { BuildUrlCodecService } from '../build/build-url-codec.service';
import { CHARACTER_KEY, FILIGREE_KEY, isCraftKey, isItemBonusKey, isMlKey, SERVER_KEY } from '../build/build-param-keys';
import { ItemFilters } from '../gear/item-filters';
import { GearDbService } from '../gear/gear-db.service';
import { EquippedService } from '../planner/equipped.service';
import { FiltersService } from '../planner/filters.service';
import { PlannerOnboardingService } from '../planner/planner-onboarding.service';
import { BuildState, answersFromBuild } from './answers-from-build';
import { BUILD_EDIT_KEY, NEW_BUILD_ANSWERS_KEY } from './start-new-build';
import { NewBuildAnswers, PlanContext, TRANCE_LABEL, emptyAnswers, levelRangeOf, planFromAnswers } from './new-build-plan';

const ANSWERS_KEY = NEW_BUILD_ANSWERS_KEY;
const PREFERS_PLANNER_KEY = 'ddo-gear-planner-open-planner-directly';
const PACKS_KEY = 'ddo-gear-planner-new-build-packs';

/** What editing an existing build keeps beside the answers (see editBuild). */
interface BuildEdit {
  /** Goals the answers don't account for - added by hand, or a package only partly tracked - kept as they are. */
  extraGoals: string[];
  /**
   * Bans the answers don't account for, kept as they are; and the answers' own bans the player
   * had lifted, which stay lifted. Absent from an edit begun before bans.
   */
  extraBans?: string[];
  liftedBans?: string[];
  /** The planner URL the edit started from, and the build then (as a saved build's blob), for Cancel. */
  returnUrl: string;
  blob: string;
}

/**
 * The start page's link to the planner: it sets a new build up from the
 * guided setup's answers, in the planner's own services but with the URL
 * held at /start (QueryParamsService.holdingUrl), then hands it over.
 * The answers live in sessionStorage, so a reload or Back from the planner
 * brings the setup back as it was.
 *
 * It also edits an existing build (editBuild, from the goals bar's Change setup): the
 * setup starts from what the build says and changes it in place - its gear,
 * its saved identity and the goals the answers can't express stay.
 */
@Injectable({
  providedIn: 'root'
})
export class NewBuildService {
  private handedOff = false;

  constructor(
    private readonly queryParams: QueryParamsService,
    private readonly equipped: EquippedService,
    private readonly filters: FiltersService,
    private readonly gearDB: GearDbService,
    private readonly affixPackages: AffixPackagesService,
    private readonly currentBuild: CurrentBuildService,
    private readonly onboarding: PlannerOnboardingService,
    private readonly router: Router,
    private readonly codec: BuildUrlCodecService
  ) { }

  /**
   * Opens the setup on the build in the planner, answered as that build stands
   * (answersFromBuild). Finishing updates the build; Cancel puts it back.
   */
  editBuild(): Promise<boolean> {
    const context = this.planContext();
    const answers = answersFromBuild(this.buildState(), context);
    const plan = planFromAnswers(answers, context);
    const owned = this.equipped.expandTrackedAffixes(plan.tracked);
    const banned = this.equipped.getBannedAffixes();
    const edit: BuildEdit = {
      extraGoals: Array.from(this.equipped.getImportantAffixes()).filter(affix => !owned.has(affix)),
      extraBans: Array.from(banned).filter(affix => !plan.banned.includes(affix)),
      liftedBans: plan.banned.filter(affix => !banned.has(affix)),
      returnUrl: this.router.url,
      blob: this.queryParams.encodeCurrentBuild()
    };
    try {
      sessionStorage.setItem(BUILD_EDIT_KEY, JSON.stringify(edit));
    } catch {
      // Without storage the setup can't tell an edit from a new build; a new one is the safe reading.
    }
    this.saveAnswers(answers);
    return this.router.navigateByUrl(NEW_BUILD_URL);
  }

  /** Whether the setup is editing an existing build rather than starting one. */
  isEditing(): boolean {
    return this.buildEdit() !== null;
  }

  /**
   * The build an edit started from, put back in the planner's services: the setup then applies
   * its answers to it. A no-op on arriving from the planner; after a reload of the setup, whose
   * URL holds no build, it brings the gear back.
   */
  resumeEdit(): void {
    const edit = this.buildEdit();
    if (edit) {
      this.queryParams.holdingUrl(() => this.queryParams.applyDecodedBuildParams(this.codec.decode(edit.blob) ?? {}));
    }
  }

  /** Cancel an edit: the build as it was, back where it was opened from. */
  cancelEdit(): Promise<boolean> {
    const edit = this.buildEdit();
    this.endEdit();
    if (!edit) {
      return this.router.navigateByUrl('/');
    }
    this.queryParams.applyDecodedBuildParams(this.codec.decode(edit.blob) ?? {});
    return this.router.navigateByUrl(edit.returnUrl);
  }

  /**
   * Editing a build: whether it had any gear on when the edit began, which the setup's Starting
   * gear list offers back as "This build's gear".
   */
  editStartedWithGear(): boolean {
    const edit = this.buildEdit();
    const params = edit ? this.codec.decode(edit.blob) ?? {} : {};
    return Object.keys(params).some(key => this.isGearKey(key));
  }

  /**
   * Swaps the planner's gear - items, their levels, crafting, item bonuses and filigrees - for the
   * given params' (or none, or with 'edit', the gear the edited build began with), keeping the
   * rest of the build: its goals, bans, non-gear bonuses, filters and saved identity. A character's
   * gear makes the build theirs; otherwise it's for whoever it was for when the edit began.
   */
  replaceGear(gear: Record<string, string | Array<string>> | null | 'edit'): void {
    const edit = this.buildEdit();
    const before = edit ? this.codec.decode(edit.blob) ?? {} : {};
    const params = gear === 'edit' ? before : gear ?? {};
    const owner = params[CHARACTER_KEY] ? params : before;
    const record: Record<string, string | Array<string>> = {};
    for (const [key, value] of Object.entries(this.queryParams.getCombinedParams())) {
      if (!this.isGearKey(key) && key !== CHARACTER_KEY && key !== SERVER_KEY && value !== undefined && value !== null) {
        record[key] = value as string | Array<string>;
      }
    }
    for (const [key, value] of Object.entries(params)) {
      if (this.isGearKey(key)) {
        record[key] = value;
      }
    }
    for (const key of [CHARACTER_KEY, SERVER_KEY]) {
      if (owner[key]) {
        record[key] = owner[key];
      }
    }
    this.queryParams.holdingUrl(() => this.queryParams.applyDecodedBuildParams(record));
  }

  private isGearKey(key: string): boolean {
    return key === FILIGREE_KEY || isMlKey(key) || isCraftKey(key) || isItemBonusKey(key) || this.gearDB.getSlots().includes(key);
  }

  private buildEdit(): BuildEdit | null {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(BUILD_EDIT_KEY) ?? 'null');
      return parsed && Array.isArray(parsed.extraGoals) && typeof parsed.returnUrl === 'string' && typeof parsed.blob === 'string' ? parsed : null;
    } catch {
      return null;
    }
  }

  private endEdit(): void {
    try {
      sessionStorage.removeItem(BUILD_EDIT_KEY);
      sessionStorage.removeItem(ANSWERS_KEY);
    } catch {
      // Nothing to forget.
    }
  }

  private buildState(): BuildState {
    let filters!: ItemFilters;
    this.filters.getItemFilters().pipe(take(1)).subscribe(value => filters = value);
    const artifact = Array.from(this.equipped.getSlotsSnapshot().values()).find(item => item?.artifact) ?? null;
    return {
      tracked: this.equipped.getImportantAffixes(),
      banned: this.equipped.getBannedAffixes(),
      levelRange: [...filters.levelRange] as [number, number],
      showRaid: filters.showRaidItems,
      showRare: filters.showRareItems,
      hiddenPacks: filters.hiddenPacks,
      hiddenTypes: filters.hiddenItemTypes,
      externals: this.equipped.getExternalAffixesSnapshot(),
      artifact: artifact ? { name: artifact.name, slot: artifact.slot } : null
    };
  }

  private planContext(): PlanContext {
    return {
      packages: this.affixPackages.packages,
      spellpowerPackages: this.affixPackages.spellpowerPackages,
      maxLevel: this.filters.getMaxLevel(),
      bestCompetenceDeadly: this.bestCompetenceDeadly()
    };
  }

  /**
   * Whether a bare "/" should open the planner rather than the start page. The app offers
   * no setting for it: it's for tools/visual-diff/capture.py, whose empty-build scenes are
   * the planner's.
   */
  prefersPlanner(): boolean {
    try {
      return localStorage.getItem(PREFERS_PLANNER_KEY) === '1';
    } catch {
      return false;
    }
  }

  /**
   * The packs this browser's last setup hid, for the next one to start from:
   * players own the same packs whatever they build. Null when it showed every pack.
   */
  rememberedPacks(): string[] | null {
    try {
      const parsed = JSON.parse(localStorage.getItem(PACKS_KEY) ?? 'null');
      return Array.isArray(parsed) && parsed.length && parsed.every(pack => typeof pack === 'string') ? parsed : null;
    } catch {
      return null;
    }
  }

  rememberPacks(hidden: ReadonlyArray<string>): void {
    try {
      if (hidden.length) {
        localStorage.setItem(PACKS_KEY, JSON.stringify(hidden));
      } else {
        localStorage.removeItem(PACKS_KEY);
      }
    } catch {
      // The next setup starts on every pack.
    }
  }

  loadAnswers(): NewBuildAnswers | null {
    try {
      const raw = sessionStorage.getItem(ANSWERS_KEY);
      if (!raw) {
        return null;
      }
      const stored = JSON.parse(raw);
      // A tab that set up a build before roles could be combined kept one role.
      if (!Array.isArray(stored.roles)) {
        const role = stored.role;
        const healer = role === 'caster' && Array.isArray(stored.spellpowers) && stored.spellpowers.includes('Healing');
        stored.roles = healer ? ['healer'] : ['melee', 'ranged', 'caster'].includes(role) ? [role] : [];
      }
      return { ...emptyAnswers(), ...stored };
    } catch {
      return null;
    }
  }

  saveAnswers(answers: NewBuildAnswers): void {
    try {
      sessionStorage.setItem(ANSWERS_KEY, JSON.stringify(answers));
    } catch {
      // Only a reload's memory of the form is lost.
    }
  }

  clearAnswers(): void {
    try {
      sessionStorage.removeItem(ANSWERS_KEY);
    } catch {
      // Nothing to clear.
    }
  }

  /** Empties the planner for a new build, as a bare "/" would, keeping the URL where it is. */
  startFresh(): void {
    this.currentBuild.reset();
    this.queryParams.applyDecodedBuildParams({});
    this.currentBuild.acceptCurrentAsBaseline();
  }

  /** Makes the planner's build what the answers say: goals, levels, item types and trance. */
  apply(answers: NewBuildAnswers): void {
    this.queryParams.holdingUrl(() => {
      const maxLevel = this.filters.getMaxLevel();
      const [min, max] = levelRangeOf(answers, maxLevel);
      this.filters.setLevelRange(min, max);
      this.filters.setShowRaidItems(answers.showRaid);
      this.filters.setShowRareItems(answers.showRare);
      this.filters.setHiddenPacks(new Set(answers.hiddenPacks));
      const plan = planFromAnswers(answers, this.planContext());
      this.filters.setHiddenTypes(plan.hiddenTypes);
      // Editing a build, the goals the answers don't cover stay - unless the answers now track their opposite -
      // and so do the bans they don't cover; bans lifted stay lifted.
      const edit = this.buildEdit();
      const extraGoals = (edit?.extraGoals ?? []).filter(goal => !plan.tracked.includes(OPPOSITE_GOALS.get(goal) ?? ''));
      this.equipped.setImportantAffixes([...plan.tracked, ...extraGoals]);
      const lifted = edit?.liftedBans ?? [];
      this.equipped.setBannedAffixes([...plan.banned.filter(affix => !lifted.includes(affix)), ...(edit?.extraBans ?? [])]);
      for (const entry of this.equipped.getExternalAffixesSnapshot()) {
        if (entry.label === TRANCE_LABEL) {
          this.equipped.removeExternalAffix(entry.id);
        }
      }
      for (const external of plan.externals) {
        if (external.value === null) {
          this.equipped.addExternalAffixIgnored(external.affixName, external.bonusType, TRANCE_LABEL);
        } else {
          this.equipped.addExternalAffixValue(external.affixName, external.bonusType, external.value, TRANCE_LABEL);
        }
      }
    });
  }

  /** The best Competence Deadly on gear at the filters' levels, which a trance's estimate starts from. */
  bestCompetenceDeadly(): number {
    return this.gearDB.getBestValueForAffixType('Deadly', 'Competence');
  }

  /**
   * Opens the build in the planner, on the gear, with the intro's wrap-up to
   * follow. Its first URL: one pushed entry, so Back returns to the setup.
   */
  handOff(): Promise<boolean> {
    if (this.isEditing()) {
      // An edit of a build is an edit like any other: unsaved until saved. The edit stays
      // open, so Back from the planner finds it rather than a new build.
      this.handedOff = true;
      return this.queryParams.navigateToBuild();
    }
    // What the setup made is the build's starting point, as Basic is for a
    // blank one: Back to the setup straight away loses nothing, so nothing asks.
    this.currentBuild.acceptCurrentAsBaseline();
    this.onboarding.completeIntro();
    this.handedOff = true;
    return this.queryParams.navigateToBuild();
  }

  /** True once, for the planner arriving from handOff: it opens on the gear, not the goals intro. */
  consumeHandOff(): boolean {
    const handedOff = this.handedOff;
    this.handedOff = false;
    return handedOff;
  }
}
