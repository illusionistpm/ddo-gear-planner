import { Component, OnDestroy, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, inject } from '@angular/core';
import { Subscription } from 'rxjs';

import { AffixService } from '../affixes/affix.service';
import { AffixDetails, AffixUiService } from '../affixes/affix-ui.service';
import { buildAffixTypeaheadEntries } from '../affixes/affix-typeahead';
import { isCountAffix } from '../affixes/count-affix';
import { preserveScrollOnMouseDown } from '../shared/preserve-scroll-position';
import { GearDbService } from '../gear/gear-db.service';
import { EquippedService } from '../planner/equipped.service';
import { externalAffixAsAffix, ExternalAffixEntry, NON_GEAR_DESCRIPTION, NON_GEAR_SLOT } from '../affixes/external-affix';
import { TypeaheadEntry, TypeaheadResult } from '../typeahead/typeahead.component';
import { DdoBuilderImportDialogService } from '../build/ddobuilder/ddobuilder-import-dialog.service';
import { CharacterBaseline } from '../planner/character-totals';
import { CharacterTotalsService } from '../planner/character-totals.service';

/** Ignored bonus types sink to the bottom; within each group, by affix name and then bonus type. */
function compareForDisplay(a: ExternalAffixEntry, b: ExternalAffixEntry): number {
  return Number(a.kind === 'ignored') - Number(b.kind === 'ignored')
    || a.affixName.localeCompare(b.affixName)
    || a.bonusType.localeCompare(b.bonusType);
}

@Component({
  selector: 'app-external-affix-slot-card',
  templateUrl: './external-affix-slot-card.component.html',
  styleUrls: ['./external-affix-slot-card.component.css'],
  host: {
    class: 'card'
  },
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class ExternalAffixSlotCardComponent implements OnInit, OnDestroy {
  readonly description = NON_GEAR_DESCRIPTION;
  entries: ExternalAffixEntry[] = [];

  adding = false;
  selectedAffix = '';
  selectedBonusType = '';
  bonusTypes: string[] = [];
  /** Every affix that can take a non-gear source - the same ones the suggestion drawer offers the panel for. */
  readonly affixSource: TypeaheadEntry[];

  /** The character a DDOBuilder import left in the build; null without one. */
  baseline: CharacterBaseline | null = null;

  private readonly characterTotals = inject(CharacterTotalsService);
  private readonly ddobImport = inject(DdoBuilderImportDialogService);
  private subscription?: Subscription;

  constructor(
    public equipped: EquippedService,
    private affixUi: AffixUiService,
    private gearDB: GearDbService,
    affixSvc: AffixService,
    private changeDetector: ChangeDetectorRef
  ) {
    this.affixSource = buildAffixTypeaheadEntries(gearDB.getAllAffixes().filter(name => !isCountAffix(name)), affixSvc);
  }

  ngOnInit() {
    this.subscription = this.equipped.getExternalAffixesObservable().subscribe(entries => {
      // Display only - the stored order (and so the build URL) is untouched.
      this.entries = [...entries].sort(compareForDisplay);
      this.changeDetector.markForCheck();
    });
    this.baseline = this.characterTotals.getBaseline();
    this.subscription.add(this.characterTotals.getChanges().subscribe(() => {
      this.baseline = this.characterTotals.getBaseline();
      this.changeDetector.markForCheck();
    }));
  }

  /** Inside the header, whose own click opens the add panel: this one opens the import instead. */
  openImport(event: Event) {
    event.stopPropagation();
    void this.ddobImport.open('non_gear_card');
  }

  showTotals() {
    this.equipped.setActiveMainTab('affixes');
  }

  removeBaseline() {
    this.characterTotals.setBaseline(null);
  }

  ngOnDestroy() {
    this.subscription?.unsubscribe();
  }

  getRowClass(entry: ExternalAffixEntry): string {
    if (entry.kind === 'ignored') {
      return '';
    }
    return this.affixUi.getClassForAffix(externalAffixAsAffix(entry));
  }

  /** The rank tooltip gear affixes get, naming whatever ties with or outranks this entry. */
  getRowTooltip(entry: ExternalAffixEntry): string {
    if (entry.kind === 'ignored') {
      return '';
    }
    return this.affixUi.getAffixTooltip(externalAffixAsAffix(entry), undefined, NON_GEAR_SLOT);
  }

  /** What the entry's affix does and, for a compound, what it counts toward; null leaves the name plain. */
  getDetails(entry: ExternalAffixEntry): AffixDetails | null {
    // Read on every check, so the cached details: the names gain them when the text arrives.
    return this.affixUi.detailsFor(entry.affixName, entry.bonusType, entry.value);
  }

  remove(id: string) {
    this.equipped.removeExternalAffix(id);
  }

  readonly preserveScrollOnMouseDown = preserveScrollOnMouseDown;

  toggleAdd() {
    if (this.adding) {
      this.closeAdd();
    } else {
      this.adding = true;
    }
  }

  closeAdd() {
    this.adding = false;
    this.selectedAffix = '';
    this.selectedBonusType = '';
    this.bonusTypes = [];
  }

  /** The typeahead calls this unbound, hence the arrow function. */
  onAffixSelected = (result: TypeaheadResult) => {
    this.selectedAffix = 'original' in result ? result.original : result.name;
    this.bonusTypes = this.gearDB.getTypesForAffix(this.selectedAffix);
    this.selectedBonusType = this.bonusTypes.length === 1 ? this.bonusTypes[0] : '';
    this.changeDetector.markForCheck();
  };
}
