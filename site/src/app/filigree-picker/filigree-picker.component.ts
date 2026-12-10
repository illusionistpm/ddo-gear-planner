import {
  afterNextRender, ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Injector, Input, OnChanges,
  SimpleChanges, ViewChild
} from '@angular/core';
import { NgClass, NgTemplateOutlet } from '@angular/common';

import { Affix } from '../affixes/affix';
import { AffixService } from '../affixes/affix.service';
import { FiligreeDbService } from '../gear/filigree-db.service';
import { FILIGREE_HOST_TEXT, FiligreeChoice, FiligreeHost, filigreeAffixes, filigreeRareAffixes } from '../gear/filigree';
import { EquippedService } from '../planner/equipped.service';
import { FiligreeLoadoutService } from '../planner/filigree-loadout.service';
import {
  FiligreeGroupMode, getStoredFiligreeGroupMode, getStoredHideIrrelevantFiligree, storeFiligreeGroupMode,
  storeHideIrrelevantFiligree
} from '../planner/planner-view-state-storage';
import { buildFiligreeGroups, FiligreeEntry, FiligreeFacts, FiligreeGroup } from './filigree-picker-rows';
import { hasFinePointer } from '../shared/fine-pointer';

/**
 * Picks the filigree for one slot of the weapon or artifact. Standalone and loaded on first use
 * (see FiligreeSlotsComponent), so its list and logic stay out of the initial bundle.
 *
 * Inputs only, no outputs: ngComponentOutlet can't bind outputs, so the host passes a callback.
 * The host's popup closes it, on a click outside or Escape.
 */
@Component({
  selector: 'app-filigree-picker',
  templateUrl: './filigree-picker.component.html',
  styleUrls: ['./filigree-picker.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgClass, NgTemplateOutlet]
})
export class FiligreePickerComponent implements OnChanges {
  @Input() host: FiligreeHost = 'weapon';
  @Input() index = 0;
  @Input() current: FiligreeChoice | null = null;
  @Input() pick: (choice: FiligreeChoice | null) => void = () => {};
  /**
   * For the empty slot after the last filigree: says the item has no more slots unlocked, so the
   * slots from this one on stay closed. Null where that doesn't apply.
   */
  @Input() lockRest: (() => void) | null = null;

  @ViewChild('searchBox') searchBox?: ElementRef<HTMLInputElement>;

  search = '';
  rare = false;
  hideIrrelevant = getStoredHideIrrelevantFiligree();
  mode: FiligreeGroupMode = getStoredFiligreeGroupMode();
  groups: FiligreeGroup[] = [];
  hiddenCount = 0;
  /** Filigrees held back by the bans, listed after the rest once asked for. */
  banned: FiligreeEntry[] = [];
  showBanned = false;

  private facts: FiligreeFacts[] | null = null;
  /** Each set's banned bonuses, worked out with the facts: the bans can't change while the picker is open. */
  private bannedSetBonuses: Map<string, string[]> | null = null;

  constructor(
    private filigreeDb: FiligreeDbService,
    private equipped: EquippedService,
    private filigree: FiligreeLoadoutService,
    private affixSvc: AffixService,
    private changeDetector: ChangeDetectorRef,
    injector: Injector
  ) {
    // On touch screens the keyboard would cover the list, so the search box waits to be tapped.
    // Focused once rendered: the popup is moved into <body> on opening, which blurs anything focused before.
    if (hasFinePointer()) {
      afterNextRender({ write: () => this.searchBox?.nativeElement.focus() }, { injector });
    }
  }

  ngOnChanges(changes: SimpleChanges) {
    // Start from the slot's copy only when the slot or its filigree changes, not on every input set.
    if (changes['current'] || changes['index'] || changes['host']) {
      this.rare = !!this.current?.rare;
    }
    this.refresh();
  }

  onSearch(value: string) {
    this.search = value;
    this.refresh();
  }

  onRare(rare: boolean) {
    this.rare = rare;
    this.refresh();
  }

  onHideIrrelevant(hide: boolean) {
    this.hideIrrelevant = hide;
    storeHideIrrelevantFiligree(hide);
    this.refresh();
  }

  setMode(mode: FiligreeGroupMode) {
    this.mode = mode;
    storeFiligreeGroupMode(mode);
    this.refresh();
  }

  choose(entry: FiligreeEntry) {
    this.pick({ name: entry.name, rare: this.rare });
  }

  remove() {
    this.pick(null);
  }

  /** "This weapon has no slots unlocked yet", "...has only 4 slots unlocked". */
  get lockRestNote(): string {
    const noun = FILIGREE_HOST_TEXT[this.host].noun;
    if (this.index === 0) {
      return `This ${noun} has no filigree slots unlocked yet`;
    }
    return `This ${noun} has only ${this.index} ${this.index === 1 ? 'slot' : 'slots'} unlocked so far`;
  }

  private refresh() {
    this.facts ??= this.buildFacts();
    // The slot being changed doesn't count against itself.
    const inHost = new Set(this.filigree.getLoadout()[this.host]
      .filter((_, slot) => slot !== this.index)
      .map(choice => choice.name));
    const banned = this.equipped.getBannedAffixes();
    this.bannedSetBonuses ??= new Map(this.filigreeDb.getSetNames()
      .map(set => [set, this.equipped.bannedAffixesIn(this.filigreeDb.getFullSetBonus(set))] as const)
      .filter(([, names]) => names.length));
    const { groups, hiddenCount, banned: heldBack } = buildFiligreeGroups(this.facts, {
      mode: this.mode,
      isTracked: name => this.equipped.isImportantAffix(name),
      inHost,
      search: this.search,
      hideIrrelevant: this.hideIrrelevant,
      rare: this.rare,
      current: this.current?.name,
      banned,
      bannedSetBonuses: this.bannedSetBonuses,
    });
    this.groups = groups;
    this.hiddenCount = hiddenCount;
    this.banned = heldBack;
    this.changeDetector.markForCheck();
  }

  private buildFacts(): FiligreeFacts[] {
    const names = (affixes: Affix[]) =>
      [...new Set(this.affixSvc.flattenAffixGroups(affixes, true).map(affix => affix.name))];
    return this.filigreeDb.getNames().map(name => {
      const raw = this.filigreeDb.get(name)!;
      const affixes = filigreeAffixes(raw, false);
      const rareAffixes = filigreeRareAffixes(raw);
      return {
        name,
        sets: raw.sets,
        affixes,
        rareAffixes,
        ownBonusNames: names(affixes),
        rareBonusNames: names(rareAffixes),
        setBonusNames: names(raw.sets.flatMap(set => this.filigreeDb.getFullSetBonus(set))),
      };
    });
  }
}
