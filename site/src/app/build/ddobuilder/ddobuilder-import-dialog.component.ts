import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { EquippedService } from '../../planner/equipped.service';
import { AnalyticsService } from '../../shared/analytics.service';
import { ListDialogComponent } from '../../shopping-list/list-dialog.component';
import { DdoBuilderSection } from './ddobuilder-forum-parse';
import { DdoBuilderImportPlan } from './ddobuilder-import';
import { DdoBuilderImportDialogService, DdoBuilderImportSource } from './ddobuilder-import-dialog.service';
import { DdoBuilderImportService } from './ddobuilder-import.service';

const SECTION_NAMES: Readonly<Record<DdoBuilderSection, string>> = {
  header: 'stats',
  saves: 'saves',
  weaponDamage: 'weapon damage',
  spellPowers: 'spell powers',
  gear: 'gear',
  feats: 'feats',
  buffs: 'buffs',
  stances: 'stances',
  enhancements: 'enhancements',
  destinies: 'destinies',
};

/** Sections whose absence the dialog points out, with what each would have added. */
const WORTH_TICKING: ReadonlyArray<[DdoBuilderSection, string, string]> = [
  ['gear', 'Gear', 'to equip your gear and see totals with the planner\'s'],
  ['weaponDamage', 'Weapon Damage', 'for melee and ranged power and doublestrike'],
  ['spellPowers', 'Spell Powers', 'for spell power and crits'],
  ['saves', 'Saves', 'for saving throws'],
];

/**
 * "Import from DDOBuilder": paste DDOBuilder's Forum Export, see what it found, and import the
 * character - its gear, the bonuses it has that compete with gear, its stat baseline and its
 * level range - as one edit.
 */
@Component({
  selector: 'app-ddobuilder-import-dialog',
  templateUrl: './ddobuilder-import-dialog.component.html',
  styleUrls: ['../../shared/list-dialog-parts.css', '../../shared/pill-button.css', './ddobuilder-import-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ListDialogComponent],
})
export class DdoBuilderImportDialogComponent implements OnInit {
  @Input() source: DdoBuilderImportSource = 'non_gear_card';

  private readonly importer = inject(DdoBuilderImportService);
  private readonly dialog = inject(DdoBuilderImportDialogService);
  private readonly equipped = inject(EquippedService);
  private readonly analytics = inject(AnalyticsService);
  private readonly cdr = inject(ChangeDetectorRef);

  loading = true;
  text = '';
  plan: DdoBuilderImportPlan | null = null;
  equipGear = false;

  /** The Non-gear entries the import will clear. */
  readonly currentEntries = this.equipped.getExternalAffixesSnapshot().length;

  async ngOnInit(): Promise<void> {
    this.equipGear = this.source === 'start' || this.equipped.isBuildEmpty();
    if (!await this.importer.load()) {
      // Without them every augment and buff would look unmatched. A newer deploy, if that's why, has offered its reload.
      this.dialog.close();
      return;
    }
    this.loading = false;
    this.update();
    this.cdr.markForCheck();
  }

  setText(text: string): void {
    this.text = text;
    this.update();
  }

  private update(): void {
    this.plan = this.loading || !this.text.trim() ? null : this.importer.plan(this.text);
  }

  get notAnExport(): boolean {
    return !this.loading && !!this.text.trim() && !this.plan;
  }

  get foundText(): string {
    const plan = this.plan!;
    const parts = [
      ...(plan.parsed.level !== null ? [`Level ${plan.parsed.level}`] : []),
      ...plan.parsed.sections.filter(section => section !== 'gear' && section !== 'stances').map(section => SECTION_NAMES[section]),
    ];
    if (plan.gear) {
      const found = plan.gear.results.filter(result => result.status !== 'notFound').length;
      parts.push(`gear (${found} of ${plan.gear.results.length} items recognized)`);
    }
    return parts.join(' · ');
  }

  get missing(): Array<{ name: string; why: string }> {
    const sections = this.plan?.parsed.sections ?? [];
    return WORTH_TICKING.filter(([section]) => !sections.includes(section)).map(([, name, why]) => ({ name, why }));
  }

  get entryNames(): string {
    return [...new Set(this.plan!.entries.map(entry => entry.label))].join(', ');
  }

  get gearSetNote(): string | null {
    const plan = this.plan;
    return plan?.gear && plan.parsed.gearSetCount > 1
      ? `Your export has ${plan.parsed.gearSetCount} gear sets; this uses the first, "${plan.parsed.gear!.setName}".`
      : null;
  }

  statusLabel(status: string): string {
    return status === 'matched' ? 'Found' : status === 'partial' ? 'Found, some augments missing' : 'Not found';
  }

  import(): void {
    const plan = this.plan;
    if (!plan) {
      return;
    }
    const equipGear = this.equipGear && !!plan.gear;
    // From the start page too, this runs in the planner: the start page opens a blank build and the dialog over it.
    this.importer.apply(plan, { equipGear });
    this.equipped.setActiveMainTab('affixes');
    this.track(plan, equipGear);
    this.dialog.close();
  }

  close(): void {
    this.dialog.close();
  }

  /** What was found and what didn't match - item names are game data; no stats, no free text. */
  private track(plan: DdoBuilderImportPlan, equipGear: boolean): void {
    const results = plan.gear?.results ?? [];
    this.analytics.track('ddobuilder_import', {
      source: this.source,
      sections: plan.parsed.sections.join(','),
      level: plan.parsed.level ?? undefined,
      equip_gear: equipGear,
      gear_found: results.filter(result => result.status !== 'notFound').length,
      gear_not_found: results.filter(result => result.status === 'notFound').length,
      unmatched_items: results.filter(result => result.status === 'notFound').map(result => result.ddoItem).join('|').slice(0, 100),
      unmatched_augments: results.reduce((sum, result) => sum + result.unmatched.length, 0),
      entries: plan.entries.length,
    });
  }
}
