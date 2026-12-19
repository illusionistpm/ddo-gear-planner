import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Injectable, Input, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { NgbDropdown } from '@ng-bootstrap/ng-bootstrap';
import { Subscription } from 'rxjs';

import { Affix } from '../affixes/affix';
import { AffixService } from '../affixes/affix.service';
import { FILIGREE_HOSTS, FiligreeChoice, FiligreeHost, FiligreeLoadout } from '../gear/filigree';
import { FiligreeDbService } from '../gear/filigree-db.service';
import { describeFiligreeAffixes } from '../gear/filigree-text';
import { GearDbService } from '../gear/gear-db.service';
import { EquippedService } from '../planner/equipped.service';
import { describeFiligreeFill, FiligreeFillChange, planFiligreeFill } from '../planner/filigree-auto-fill';
import { FiligreeLoadoutService } from '../planner/filigree-loadout.service';
import { filigreeWorth, makeFiligreeSetNeedLookup } from '../planner/filigree-set-ranking';
import { AnalyticsService } from '../shared/analytics.service';
import { TapShieldRelease, TapShieldService } from '../shared/tap-shield.service';
import { UndoService } from '../undo/undo.service';

/** One row of the menu: a tier, and what reaching it takes. */
export interface FiligreeFillOption {
  threshold: number;
  /** What the tier adds, in short. */
  bonus: string;
  reached: boolean;
  /** The slots it changes; null when there is nothing to do or it can't be done. */
  plan: FiligreeFillChange[] | null;
  cost: string;
}

/** Whether Auto fill slots rare copies: one choice for every set's menu, for the session. */
@Injectable({ providedIn: 'root' })
export class FiligreeFillPreferences {
  rare = false;
}

/**
 * A filigree set's Auto fill menu, on its card in the set list and on its own page: its tiers, each
 * with what reaching it would change; picking one slots the set's best pieces for the build goals
 * (planFiligreeFill) as one edit, with an Undo. A switch slots rare copies instead, whose extra
 * bonuses can change which pieces are best. Hidden while neither host holds filigree.
 *
 * A piece with a banned affix (in the copy being slotted) is never picked, as the set ranking doesn't
 * count it: the fill takes the set's other pieces, or a second copy of one.
 *
 * The rows are worked out as the menu opens, and again when the switch flips: a plan per tier is
 * too much to keep for every card.
 */
@Component({
  selector: 'app-filigree-fill-menu',
  templateUrl: './filigree-fill-menu.component.html',
  styleUrls: ['./filigree-fill-menu.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class FiligreeFillMenuComponent implements OnInit, OnDestroy {
  @Input({ required: true }) set!: string;

  canFill = false;
  open = false;
  options: FiligreeFillOption[] = [];
  private withdrawUndo?: () => void;
  private subscription?: Subscription;
  @ViewChild('dropdown') private dropdown?: NgbDropdown;
  private readonly tapShield = inject(TapShieldService);
  /** While open, a tap outside closes the menu without reaching the set drawer under it. */
  private releaseShield?: TapShieldRelease;

  constructor(
    public preferences: FiligreeFillPreferences,
    private filigreeDb: FiligreeDbService,
    private filigree: FiligreeLoadoutService,
    private equipped: EquippedService,
    private gearDb: GearDbService,
    private affixSvc: AffixService,
    private analytics: AnalyticsService,
    private undo: UndoService,
    private changeDetector: ChangeDetectorRef
  ) { }

  ngOnInit() {
    this.subscription = this.filigree.getLoadoutObservable().subscribe(() => {
      this.canFill = FILIGREE_HOSTS.some(host => this.filigree.getCapacity(host) > 0);
      if (this.open) {
        this.plan();
      }
      this.changeDetector.markForCheck();
    });
  }

  ngOnDestroy() {
    this.subscription?.unsubscribe();
    this.releaseShield?.();
  }

  onOpenChange(open: boolean) {
    this.open = open;
    this.releaseShield?.();
    this.releaseShield = open ? this.tapShield.raise(() => this.dropdown?.close()) : undefined;
    if (open) {
      this.plan();
    }
    this.changeDetector.markForCheck();
  }

  setRare(rare: boolean) {
    this.preferences.rare = rare;
    this.analytics.track('auto_fill_filigree_rare', { rare });
    this.plan();
  }

  /** Slots what the tier takes, as one edit, and offers to put the filigree back as it was. */
  fill(option: FiligreeFillOption) {
    if (!option.plan) {
      return;
    }
    const before: FiligreeLoadout = this.filigree.getLoadout();
    this.filigree.setMany(option.plan);
    const after = this.filigree.getLoadout();
    const added = option.plan.length;
    const rare = this.preferences.rare;
    this.analytics.track('auto_fill_filigree_set', { pieces: option.threshold, slots: added, rare,
      replaced: option.plan.filter(change => change.from).length,
      ranked: this.equipped.getImportantAffixes().size > 0 });
    this.withdrawUndo?.();
    this.withdrawUndo = this.undo.offer({
      message: `Slotted ${added} ${rare ? 'rare ' : ''}${this.set} filigree${added === 1 ? '' : 's'} for ${option.threshold} pieces.`,
      // Only while nothing else has changed the filigree since.
      undo: () => {
        if (this.filigree.getLoadout() === after) {
          this.filigree.replace(before);
        }
      },
    });
  }

  private plan() {
    const set = this.set;
    const flatten = (affixes: Parameters<AffixService['flattenAffixGroups']>[0]) =>
      this.affixSvc.flattenAffixGroups(affixes, true);
    const needFor = makeFiligreeSetNeedLookup(this.gearDb, name => this.equipped.isImportantAffix(name),
      (name, type) => this.equipped.isAffixTypeIgnored(name, type),
      (name, type) => this.equipped.getCurrentValueForAffixType(name, type));
    const loadout = this.filigree.getLoadout();
    const setPieces = this.filigree.getSetPieces();
    const hostOf = (host: FiligreeHost) => ({ choices: loadout[host], capacity: this.filigree.getCapacity(host) });
    const hosts = { weapon: hostOf('weapon'), artifact: hostOf('artifact') };
    const worthCache = new Map<string, number>();
    const worth = (choice: FiligreeChoice) => {
      const key = `${choice.name}|${choice.rare}`;
      if (!worthCache.has(key)) {
        worthCache.set(key, filigreeWorth(choice, this.filigreeDb, flatten, needFor));
      }
      return worthCache.get(key)!;
    };
    const rare = this.preferences.rare;
    const pieces = this.filigreeDb.getFiligreesInSet(set)
      .filter(name => !this.equipped.bannedAffixesIn(this.filigreeDb.getAffixes({ name, rare })).length);
    this.options = this.filigreeDb.getAllSetTiers(set).map(tier => {
      const bonus = describeFiligreeAffixes(tier.affixes.filter(affix => Affix.isRealType(affix.type)));
      const reached = (setPieces.get(set) ?? 0) >= tier.threshold;
      if (!pieces.length) {
        return { threshold: tier.threshold, bonus, reached, plan: null, cost: 'Every piece has an affix you banned' };
      }
      const plan = planFiligreeFill({
        set, threshold: tier.threshold, hosts, pieces, worth,
        rare,
        setsOf: name => this.filigreeDb.getSets(name), setPieces,
        thresholdsOf: other => this.filigreeDb.getAllSetTiers(other).map(each => each.threshold),
      });
      return {
        threshold: tier.threshold,
        bonus,
        reached: plan.kind === 'reached',
        plan: plan.kind === 'fill' ? plan.changes : null,
        cost: describeFiligreeFill(plan),
      };
    });
    this.changeDetector.markForCheck();
  }
}
