import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

import { Affix } from '../affixes/affix';
import { AffixUiService, DISABLED_SET_BONUS_CLASS } from '../affixes/affix-ui.service';
import { SetBonusThreshold } from '../gear/gear-db.service';
import { EquippedService } from '../planner/equipped.service';

/**
 * A set's bonuses, tier by tier, each affix with a heart to track it and its value ranked against
 * the build. Two signals, one for each question: the value's color says whether the build wants
 * the bonus, in reached and unreached tiers alike (getClassForSetAffix), and a rule under the last
 * reached tier says how far the build has got. A bonus giving a banned affix says so. Used for gear
 * sets (items-in-set) and filigree sets.
 */
@Component({
  selector: 'app-set-bonus-summary',
  templateUrl: './set-bonus-summary.component.html',
  styleUrls: ['./set-bonus-summary.component.css'],
  // Ranks follow the tracked affixes and the equipped build, which no input reflects.
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class SetBonusSummaryComponent {
  @Input({ required: true }) tiers!: ReadonlyArray<SetBonusThreshold>;
  @Input({ required: true }) setName!: string;
  /** Pieces of the set the build has now. */
  @Input({ required: true }) pieces!: number;
  /** How a piece counts toward it: "equipped" for gear, "slotted" for filigree. */
  @Input() pieceVerb = 'equipped';

  readonly disabledClass = DISABLED_SET_BONUS_CLASS;

  constructor(public equipped: EquippedService, public affixUi: AffixUiService) { }

  /** The banned affixes a bonus gives, by name: a group's members count (Occultation gives Diversion). */
  bannedIn(affix: Affix): string[] {
    return this.equipped.bannedAffixesIn([affix]);
  }

  /** Whether the tier at `index` is the first not reached after one that is: where the rule goes. */
  startsInactive(index: number): boolean {
    return index > 0 && !this.tiers[index].eligible && this.tiers[index - 1].eligible;
  }

  tierTooltip(tier: SetBonusThreshold): string {
    return tier.eligible
      ? `Active — ${tier.threshold} of ${this.setName} ${this.pieceVerb}`
      : this.affixUi.getSetBonusLockedTooltip(tier.threshold, this.pieces);
  }
}
