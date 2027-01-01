import { Injectable } from '@angular/core';
import { Observable, distinctUntilChanged, map } from 'rxjs';

import { AffixService } from './affix.service';
import { EquippedService } from '../planner/equipped.service';
import { isGoalCovered, isPackageTracked } from './opposite-goals';
import { percentBaseOf } from './tracked-affix-family';

/** The build goals in brief, for the collapsed goals bar. */
export interface BuildGoalsSummary {
  /** Selected packages, then selected spell powers, in the order they're defined. */
  packages: string[];
  /** Tracked goals no selected package or spell power accounts for. */
  otherCount: number;
}

/** A package as a shared build names it: whole, or with the few goals taken out of it. */
export interface SharedGoalPackage {
  name: string;
  without: string[];
}

/** The most goals a package can be missing and still be named, with them, in a shared build (describeGoalsForSharing). */
const SHARED_PACKAGE_MAX_MISSING = 3;

/** What a fresh build starts out tracking: survival and utility most builds want. */
export const DEFAULT_PACKAGE = 'Basic';

/**
 * Damage procs only some builds use, offered one by one alongside Melee and Ranged: a quarter to a
 * third of the players who got them with those packages removed them (docs/suggestions-analysis.md).
 * Not the weaker 'Blood Rage', which is a different effect.
 */
export const DAMAGE_BOOSTS = ['Alchemical Air Attunement', 'Alchemical Earth Attunement', 'Alchemical Fire Attunement',
  'Alchemical Water Attunement', 'Dripping with Magma', 'Enhanced Bloodrage', 'Relentless Fury'];

/**
 * The affix bundles behind the guided setup's roles (Melee, Ranged, Caster, plus Basic and
 * Trapping) and its spell powers, and the goals bar's summary of them. A bundle isn't stored
 * anywhere - it counts as selected for as long as the tracked affixes contain everything it lists.
 */
@Injectable({
  providedIn: 'root'
})
export class AffixPackagesService {
  packages = new Map<string, Array<string>>();
  spellpowerPackages = new Map<string, Array<string>>();
  spellpowerPackageKeys: string[] = [];

  constructor(
    private affixSvc: AffixService,
    private equipped: EquippedService
  ) {
    this.packages.set('Basic', ['Healing Amplification', 'Physical Sheltering',
      'Magical Sheltering', 'Constitution', 'Dodge', 'Fortitude Save', 'Reflex Save', 'Will Save', 'Concealment', 'Incorporeality',
      'Fortification', 'False Life', 'Speed', 'Freedom of Movement', 'Feather Falling',
      'Immunity to Fear', 'Deathblock', 'Heroic Inspiration', 'Undying', 'Acid Absorption', 'Cold Absorption', 'Fire Absorption',
      'Electric Absorption']);
    this.packages.set('Melee', ['Melee Alacrity', 'Melee Power', 'Doublestrike', 'Deadly', 'Seeker', 'Accuracy', 'Armor-Piercing',
      'Incorporeal Bypass', 'Armor Class', 'Deception', 'Improved Deception', 'Action Boost Charges', 'Diversion']);
    this.packages.set('Ranged', ['Ranged Alacrity', 'Ranged Power', 'Doubleshot', 'Deadly', 'Seeker', 'Accuracy', 'Armor-Piercing',
      'Incorporeal Bypass', 'Deception', 'Improved Deception', 'Action Boost Charges', 'Sneak Attack Dice', 'Greater Marksmanship']);
    this.packages.set('Tank', ['Incite', 'Intimidate', 'Armor Class']);

    this.packages.set('Caster', ['Spellcraft', 'Wizardry', 'Spell Penetration', 'Concentration', 'Magical Efficiency']);
    this.packages.set('Trapping', ['Open Lock', 'Disable Device', 'Spot', 'Search']);

    this.spellpowerPackages.set('Healing', ['Devotion', 'Healing Lore', 'Heal', 'Healing Intensity']);
    this.spellpowerPackages.set('Kinetic', ['Impulse', 'Kinetic Lore', 'Kinetic Intensity']);
    this.spellpowerPackages.set('Fire', ['Combustion', 'Fire Lore', 'Fire Intensity']);
    this.spellpowerPackages.set('Cold', ['Glaciation', 'Ice Lore', 'Ice Intensity']);
    this.spellpowerPackages.set('Electric', ['Magnetism', 'Lightning Lore', 'Lightning Intensity']);
    this.spellpowerPackages.set('Acid', ['Corrosion', 'Acid Lore', 'Acid Intensity']);
    this.spellpowerPackages.set('Poison', ['Poison Spell Power', 'Poison Lore', 'Poison Intensity']);
    this.spellpowerPackages.set('Negative', ['Nullification', 'Void Lore', 'Void Intensity']);
    this.spellpowerPackages.set('Light & Alignment', ['Radiance', 'Radiance Lore', 'Radiance Intensity']);
    this.spellpowerPackages.set('Repair', ['Repair Spell Power', 'Rust Spell Power', 'Repair Lore', 'Repair Intensity', 'Repair']);
    this.spellpowerPackages.set('Sonic', ['Resonance', 'Sonic Lore', 'Perform', 'Sonic Intensity']);
    this.spellpowerPackageKeys = Array.from(this.spellpowerPackages.keys());

    this.packages = this.canonicalizePackageMap(this.packages);
    this.spellpowerPackages = this.canonicalizePackageMap(this.spellpowerPackages);
  }

  /**
   * Whether a package is tracked: each of its goals, the goal it yields to (Melee's Diversion to
   * Tank's Incite), or banned. Bans default to the build's own.
   */
  isSelected(affixes: string[] | undefined, tracked: ReadonlySet<string>,
    banned: ReadonlySet<string> = this.equipped.getBannedAffixes()): boolean {
    return isPackageTracked(affixes, tracked, banned);
  }

  /**
   * The goals as the setup's roles and spell powers describe them: which
   * packages and spell powers are on, and how many goals were added beyond
   * those (an attribute, a tactic, a searched affix).
   */
  summarize(tracked: ReadonlySet<string>, banned: ReadonlySet<string> = this.equipped.getBannedAffixes()): BuildGoalsSummary {
    const { packages, others } = this.describeGoals(tracked, banned);
    // A percentage companion is part of its affix's goal, not another one.
    return { packages, otherCount: others.filter(affix => !tracked.has(percentBaseOf(affix) ?? '')).length };
  }

  /** The selected packages, as summarize() lists them, and by name the tracked goals none of them accounts for. */
  describeGoals(tracked: ReadonlySet<string>,
    banned: ReadonlySet<string> = this.equipped.getBannedAffixes()): { packages: string[]; others: string[] } {
    const covered: string[] = [];
    const packages: string[] = [];
    for (const source of [this.packages, this.spellpowerPackages]) {
      for (const [key, affixes] of source) {
        if (this.isSelected(affixes, tracked, banned)) {
          packages.push(key);
          covered.push(...affixes);
        }
      }
    }
    const coveredSet = this.equipped.expandTrackedAffixes(covered);
    return { packages, others: [...tracked].filter(affix => !coveredSet.has(affix)) };
  }

  /**
   * The goals as a shared build states them, shorter than describeGoals but still true: a
   * package with a few goals taken out is named with what's missing ("Basic without Deathblock")
   * rather than broken up into the rest of its goals, and a goal tracked only as another's
   * companion (False Life (%) along with False Life) isn't listed apart from it.
   *
   * A package counts that way when at most SHARED_PACKAGE_MAX_MISSING of its goals are missing,
   * and naming it plus the missing ones takes fewer entries than listing the goals it still has
   * that no other package covers. So a three-goal package one short is listed as its two goals.
   */
  describeGoalsForSharing(tracked: ReadonlySet<string>): { packages: SharedGoalPackage[]; others: string[] } {
    // Exact about what's tracked: a banned goal is named as missing ("Basic without Deathblock").
    const exact = this.describeGoals(tracked, new Set());
    const coveredNames = new Set<string>();
    for (const source of [this.packages, this.spellpowerPackages]) {
      for (const [key, affixes] of source) {
        if (exact.packages.includes(key)) {
          affixes.forEach(affix => coveredNames.add(affix));
        }
      }
    }

    const packages: SharedGoalPackage[] = [];
    for (const source of [this.packages, this.spellpowerPackages]) {
      for (const [key, affixes] of source) {
        if (exact.packages.includes(key)) {
          packages.push({ name: key, without: [] });
          continue;
        }
        const missing = affixes.filter(affix => !isGoalCovered(affix, tracked));
        const stillListed = affixes.filter(affix => tracked.has(affix) && !coveredNames.has(affix));
        if (missing.length <= SHARED_PACKAGE_MAX_MISSING && 1 + missing.length < stillListed.length) {
          packages.push({ name: key, without: missing });
          affixes.forEach(affix => coveredNames.add(affix));
        }
      }
    }

    const covered = this.equipped.expandTrackedAffixes(coveredNames);
    const isCompanion = (affix: string) =>
      [...tracked].some(other => other !== affix && this.equipped.expandTrackedAffixes([other]).has(affix));
    return { packages, others: [...tracked].filter(affix => !covered.has(affix) && !isCompanion(affix)) };
  }

  /** Tracks everything a package lists. */
  addPackage(pkg: string) {
    this.equipped.addImportantAffixes(this.packages.get(pkg) ?? []);
  }

  /** A fresh build's starting point - only when nothing is tracked yet. */
  addDefaultPackage() {
    if (!this.equipped.getImportantAffixes().size) {
      this.addPackage(DEFAULT_PACKAGE);
    }
  }

  /**
   * True until the user has chosen something beyond the default: nothing is
   * tracked, or only Basic (all or part of it). While it holds, the planner
   * points them at a build focus and the affix builder. Read from the tracked
   * set itself, so a reload or a followed link works it out again rather than
   * trusting a flag. The derived Max Filigree Slots is never in that set.
   */
  needsStart(tracked: ReadonlySet<string> = this.equipped.getImportantAffixes()): boolean {
    const defaults = this.getDefaultTrackedAffixes();
    for (const affix of tracked) {
      if (!defaults.has(affix)) {
        return false;
      }
    }
    return true;
  }

  needsStart$(): Observable<boolean> {
    return this.equipped.getImportantAffixesObservable().pipe(
      map(tracked => this.needsStart(tracked)),
      distinctUntilChanged()
    );
  }

  private defaultTrackedAffixes?: Set<string>;

  private getDefaultTrackedAffixes() {
    this.defaultTrackedAffixes ??= this.equipped.expandTrackedAffixes(this.packages.get(DEFAULT_PACKAGE) ?? []);
    return this.defaultTrackedAffixes;
  }

  private canonicalizePackageMap(source: Map<string, Array<string>>) {
    const canonicalized = new Map<string, Array<string>>();
    for (const [key, affixes] of source.entries()) {
      const canonicalAffixes: string[] = [];
      for (const affix of affixes) {
        const canonicalName = this.affixSvc.getCanonicalName(affix);
        if (!canonicalAffixes.includes(canonicalName)) {
          canonicalAffixes.push(canonicalName);
        }
      }
      canonicalized.set(key, canonicalAffixes);
    }
    return canonicalized;
  }
}
