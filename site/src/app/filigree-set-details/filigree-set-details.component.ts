import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, OnDestroy, OnInit } from '@angular/core';
import { merge, Subscription } from 'rxjs';

import { AffixService } from '../affixes/affix.service';
import { EquippedService } from '../planner/equipped.service';

import { FiligreeLoadoutService } from '../planner/filigree-loadout.service';
import { FiligreeDbService } from '../gear/filigree-db.service';
import { SetBonusThreshold } from '../gear/gear-db.service';
import { FILIGREE_HOST_TEXT, FILIGREE_HOSTS, FiligreeHost } from '../gear/filigree';
import { AnalyticsService } from '../shared/analytics.service';
import { describeFiligreeAffixes, filigreeShortName } from '../gear/filigree-text';

export interface FiligreeSetPiece {
  name: string;
  /** The short name, or the full one for a raid filigree that is in another set too. */
  label: string;
  affixText: string;
  /** What a rare copy adds; '' when nothing. */
  rareText: string;
  /** Copies slotted now, weapon and artifact together. */
  slotted: number;
  /** A normal copy's own bonuses give a tracked affix. */
  tracked: boolean;
  /** The banned affixes a normal copy's own bonuses give, by name; [] for none. */
  banned: string[];
}

/** One set's bonuses, as shown: a raid filigree's panel has one for each of its two sets. */
export interface FiligreeSetSection {
  name: string;
  /** Pieces of it slotted now. */
  slotted: number;
  tiers: SetBonusThreshold[];
}

/** Pieces under one heading: in a panel of two sets, those in both, then each set's own. */
export interface FiligreeSetPieceGroup {
  /** null in a panel of one set, which needs no heading. */
  title: string | null;
  pieces: FiligreeSetPiece[];
}

/**
 * A filigree set's bonuses and pieces, each piece with buttons that add it to the weapon or the
 * artifact. Shown in the drawer (from the gear list's set card) and beside the bonus-type drawer.
 * Given a raid filigree's two sets, it shows both: each set's bonuses under its name, then the
 * pieces in both sets, then each set's own.
 */
@Component({
  selector: 'app-filigree-set-details',
  templateUrl: './filigree-set-details.component.html',
  styleUrls: ['./filigree-set-details.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class FiligreeSetDetailsComponent implements OnInit, OnChanges, OnDestroy {
  @Input({ required: true }) setNames!: ReadonlyArray<string>;
  /** A piece to mark, as the one the player came from. */
  @Input() highlightFiligree: string | null = null;
  /** Only the pieces, with no bonuses or headings: the set list shows the bonuses itself. */
  @Input() piecesOnly = false;
  /** Pieces whose own bonuses give a tracked affix first, and those with a banned one last, rather than in the wiki's order. */
  @Input() trackedFirst = false;

  readonly hosts = FILIGREE_HOSTS;
  readonly hostText = FILIGREE_HOST_TEXT;
  sections: FiligreeSetSection[] = [];
  pieceGroups: FiligreeSetPieceGroup[] = [];

  private subscription?: Subscription;

  constructor(
    public filigree: FiligreeLoadoutService,
    private filigreeDb: FiligreeDbService,
    private equipped: EquippedService,
    private affixSvc: AffixService,
    private analytics: AnalyticsService,
    private changeDetector: ChangeDetectorRef
  ) { }

  ngOnInit() {
    this.subscription = merge(
      this.filigree.getLoadoutObservable(),
      this.equipped.getImportantAffixesObservable(),
      this.equipped.getBannedAffixesObservable()
    ).subscribe(() => this.refresh());
  }

  ngOnChanges() {
    this.refresh();
  }

  ngOnDestroy() {
    this.subscription?.unsubscribe();
  }

  /** Slots the piece in the host, or takes it out if the host has it: a change of mind is one click. */
  toggle(host: FiligreeHost, name: string) {
    if (this.filigree.holds(host, name)) {
      this.filigree.removeFrom(host, name);
      this.analytics.track('unslot_filigree_from_set', { host });
      return;
    }
    // As in the bonus-type drawer, not twice into one host.
    if (this.filigree.getAppendBlocker(host, name) || !this.filigree.append(host, { name, rare: false })) {
      return;
    }
    this.analytics.track('slot_filigree_from_set', { host });
  }

  private refresh() {
    if (!this.setNames?.length) {
      return;
    }
    const setPieces = this.filigree.getSetPieces();
    this.sections = this.setNames.map(name => {
      const slotted = setPieces.get(name) ?? 0;
      return { name, slotted, tiers: this.filigreeDb.getSetTiers(name, slotted) };
    });

    const slotted = new Map<string, number>();
    for (const entry of this.filigree.getCounted()) {
      slotted.set(entry.choice.name, (slotted.get(entry.choice.name) ?? 0) + 1);
    }
    const piece = (name: string, label: string): FiligreeSetPiece => {
      const affixes = this.filigreeDb.getAffixes({ name, rare: false });
      return {
        name,
        label,
        affixText: describeFiligreeAffixes(affixes),
        rareText: describeFiligreeAffixes(this.filigreeDb.getRareAffixes(name)),
        slotted: slotted.get(name) ?? 0,
        tracked: this.affixSvc.flattenAffixGroups(affixes, true).some(affix => this.equipped.isImportantAffix(affix.name)),
        banned: this.equipped.bannedAffixesIn(affixes),
      };
    };
    // A stable sort, so the wiki's order holds within each part. A banned piece helping a tracked
    // affix still goes last: the set's worth doesn't count it.
    const order = (piece: FiligreeSetPiece) => piece.banned.length ? 2 : piece.tracked ? 0 : 1;
    const ordered = (pieces: FiligreeSetPiece[]) =>
      this.trackedFirst ? pieces.sort((a, b) => order(a) - order(b)) : pieces;
    // A raid filigree is named for its two sets, so it keeps its full name except under a heading
    // that already says both.
    const ownLabel = (name: string) => this.filigreeDb.getSets(name).length > 1 ? name : filigreeShortName(name);

    if (this.setNames.length === 1) {
      const names = this.filigreeDb.getFiligreesInSet(this.setNames[0]);
      this.pieceGroups = [{ title: null, pieces: ordered(names.map(name => piece(name, ownLabel(name)))) }];
    } else {
      const inAll = (name: string) => this.setNames.every(set => this.filigreeDb.getSets(name).includes(set));
      const shared = this.filigreeDb.getFiligreesInSet(this.setNames[0]).filter(inAll);
      this.pieceGroups = [
        { title: 'Both sets', pieces: ordered(shared.map(name => piece(name, filigreeShortName(name)))) },
        ...this.setNames.map(set => ({
          title: set,
          pieces: ordered(this.filigreeDb.getFiligreesInSet(set).filter(name => !inAll(name)).map(name => piece(name, ownLabel(name)))),
        })),
      ].filter(group => group.pieces.length);
    }
    this.changeDetector.markForCheck();
  }
}
