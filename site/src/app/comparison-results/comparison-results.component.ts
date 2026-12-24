import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';

import { AffixSource, AffixTypeTotal } from '../affixes/build-totals';
import { sortBonusTypes } from '../affixes/tracked-affix-derivation';
import { AffixDiffGroup, AffixDiffRow, BuildComparison, GearSide, SetChange } from '../compare/build-comparison';
import { FILIGREE_HOST_TEXT } from '../gear/filigree';
import { slotLabel } from '../gear/slot-display';
import { SlotIconComponent } from '../slot-icon/slot-icon.component';
import { TapTooltipComponent } from '../tap-tooltip/tap-tooltip.component';

/** Something giving a bonus type its value, shown with its slot's icon (or a set's, non-gear's or filigree's). */
export interface BreakdownSource {
  key: string;
  name: string;
  /** Where it is: "Ring 1", "Set bonus", ... */
  title: string;
  slot?: string;
  icon?: string;
  /** For an augment, the gear it's slotted in: "In Legendary Cranium Sphere (Necklace)". */
  inGear?: string;
}

/** A bonus type's row in an affix's breakdown, both sides. */
export interface BreakdownRow {
  /** "Enhancement", "Universal Implement", or "Checklist" for an on/off affix. */
  label: string;
  bonusType: string;
  sourceAffixName: string;
  /** An on/off affix: values are 1 or 0, shown as checkboxes. */
  checklist: boolean;
  a: number | null;
  b: number | null;
  /** b minus a. */
  delta: number;
  aFrom: BreakdownSource[];
  bFrom: BreakdownSource[];
  /** After gets this bonus type from exactly what Before does, so its sources needn't be repeated. */
  sameSources: boolean;
  ignored: boolean;
}

/**
 * What a comparison of two builds found (compareBuilds), as the compare page shows it: higher, lower
 * and unchanged counts, each tracked affix before and after with its bonus types, then the gear and
 * set bonuses that changed and the untracked affixes that moved. "Before" is the build compared
 * against, so a change reads After minus Before. The Upgrades view shows a swap's details with it too.
 */
@Component({
  selector: 'app-comparison-results',
  templateUrl: './comparison-results.component.html',
  styleUrls: ['./comparison-results.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, SlotIconComponent, TapTooltipComponent],
})
export class ComparisonResultsComponent implements OnChanges {
  @Input({ required: true }) comparison!: BuildComparison;

  /** Rows with no change are hidden; on by default once anything changed, until the player chooses. */
  changesOnly = true;
  /** The tracked affixes Changes only leaves, by group; groups it empties are left out. */
  visibleTracked: AffixDiffGroup[] = [];
  private changesOnlyChosen = false;
  private readonly breakdowns = new WeakMap<AffixDiffRow, BreakdownRow[]>();

  ngOnChanges(): void {
    if (!this.changesOnlyChosen) {
      this.changesOnly = this.comparison.summary.higher + this.comparison.summary.lower > 0;
    }
    this.refreshView();
  }

  setChangesOnly(on: boolean): void {
    this.changesOnly = on;
    this.changesOnlyChosen = true;
    this.refreshView();
  }

  private refreshView(): void {
    this.visibleTracked = this.comparison.tracked
      .map(group => this.changesOnly ? { ...group, rows: group.rows.filter(row => row.delta !== 0) } : group)
      .filter(group => group.rows.length);
  }

  deltaText(delta: number, checklist: boolean): string {
    if (checklist) {
      return delta > 0 ? 'Gained' : delta < 0 ? 'Lost' : '—';
    }
    return delta > 0 ? `+${delta}` : delta < 0 ? `−${-delta}` : '—';
  }

  deltaClass(delta: number): string {
    return delta > 0 ? 'up' : delta < 0 ? 'down' : 'same';
  }

  trackedNote(row: AffixDiffRow): string | null {
    return row.trackedIn === 'a' ? 'tracked in Before' : row.trackedIn === 'b' ? 'tracked in After' : null;
  }

  /** The row's bonus types, both sides lined up and in the planner's order, for its expanded breakdown. */
  breakdown(row: AffixDiffRow): BreakdownRow[] {
    let rows = this.breakdowns.get(row);
    if (!rows) {
      const byKey = new Map<string, { a?: AffixTypeTotal; b?: AffixTypeTotal }>();
      const add = (type: AffixTypeTotal, side: 'a' | 'b') => {
        const key = `${type.sourceAffixName}|${type.bonusType}`;
        byKey.set(key, { ...byKey.get(key), [side]: type });
      };
      row.a.types.forEach(type => add(type, 'a'));
      row.b.types.forEach(type => add(type, 'b'));
      rows = sortBonusTypes([...byKey.values()].map(({ a, b }) => breakdownRowOf(a, b, row.checklist)));
      this.breakdowns.set(row, rows);
    }
    return rows;
  }

  /** "Ring 1" for Ring1, as the planner names slots. */
  slotName(slot: string): string {
    return slotLabel(slot);
  }

  tierText(set: SetChange): string | null {
    const change = set.bTiers - set.aTiers;
    if (!change) {
      return null;
    }
    const count = Math.abs(change);
    return `${change > 0 ? 'Gains' : 'Loses'} ${count} bonus tier${count === 1 ? '' : 's'}`;
  }

  gearText(side: GearSide | null): string {
    return side ? side.name : 'Empty';
  }

  hostLabel(host: 'weapon' | 'artifact'): string {
    return FILIGREE_HOST_TEXT[host].label;
  }
}

function breakdownRowOf(a: AffixTypeTotal | undefined, b: AffixTypeTotal | undefined, checklist: boolean): BreakdownRow {
  const type = (a ?? b)!;
  const keysA = new Set((a?.sources ?? []).map(sourceKey));
  const keysB = new Set((b?.sources ?? []).map(sourceKey));
  const sameSources = keysA.size > 0 && keysA.size === keysB.size && [...keysA].every(key => keysB.has(key));
  const valueA = a?.value ?? null;
  const valueB = b?.value ?? null;
  return {
    label: checklist ? 'Checklist' : type.label,
    bonusType: type.bonusType,
    sourceAffixName: type.sourceAffixName,
    checklist,
    a: valueA,
    b: valueB,
    delta: (valueB ?? 0) - (valueA ?? 0),
    aFrom: (a?.sources ?? []).map(breakdownSourceOf),
    bFrom: (b?.sources ?? []).map(breakdownSourceOf),
    sameSources,
    ignored: !!a?.ignored || !!b?.ignored,
  };
}

/** The same item, augment, set or entry on both sides is the same source, whatever it moved into. */
function sourceKey(source: AffixSource): string {
  return `${source.kind}|${source.augmentName ?? source.itemName}`;
}

function breakdownSourceOf(source: AffixSource): BreakdownSource {
  const base = { key: `${source.kind}|${source.slot}|${source.itemName}`, name: source.itemName };
  switch (source.kind) {
    case 'item': return source.augmentName
      ? {
        ...base, key: `${base.key}|${source.augmentName}`, name: source.augmentName, slot: source.slot,
        title: slotLabel(source.slot), inGear: `In ${source.itemName} (${slotLabel(source.slot)})`,
      }
      : { ...base, slot: source.slot, title: slotLabel(source.slot) };
    case 'set': return { ...base, icon: 'linked-rings', title: 'Set bonus' };
    case 'external': return { ...base, icon: 'aura', title: 'Non-gear' };
    default: return { ...base, icon: 'cut-diamond', title: source.slot };
  }
}
