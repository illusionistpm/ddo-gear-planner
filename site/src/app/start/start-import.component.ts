import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnInit } from '@angular/core';

import { DdoBuilderFile, DdoBuilderFileError, parseDdoBuilderFile } from '../build/ddobuilder/ddobuilder-file';
import { DdoBuilderImportPlan, DdoBuilderImportService } from '../build/ddobuilder/ddobuilder-import.service';
import { loadedAgo } from '../filters/filters.component';
import { TroveImportService, countBucket, readFileText } from '../planner/trove-import.service';
import { TroveImportInfo, UserGearService } from '../planner/user-gear.service';
import { AnalyticsService } from '../shared/analytics.service';

/** Far bigger than any build: a 35-level plan with all its gear sets is a few MB. */
const MAX_DDOBUILDER_FILE_BYTES = 50 * 1024 * 1024;

/**
 * The start page's Import card: a build from DDOBuilder (Maetrim's desktop
 * builder, its .DDOBuild files), and the gear a player owns from Dungeon
 * Helper's Trove plugin (TroveExport.csv), which the planner's Owned Gear
 * panel also loads. Either file goes in by its button or dropped on the card.
 */
@Component({
  selector: 'app-start-import',
  templateUrl: './start-import.component.html',
  styleUrls: ['./start-import.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true
})
export class StartImportComponent implements OnInit {
  readonly loadedAgo = loadedAgo;
  dragging = false;
  /** Why the last file couldn't be read, or '' when it could. */
  fileError = '';

  ddoFileName = '';
  ddoFile: DdoBuilderFile | null = null;
  selectedSet = 0;
  plan: DdoBuilderImportPlan | null = null;
  opening = false;

  troveInfo: TroveImportInfo | null = null;
  troveJustLoaded = false;

  constructor(
    private readonly cdr: ChangeDetectorRef,
    private readonly ddoImport: DdoBuilderImportService,
    private readonly troveImport: TroveImportService,
    private readonly userGear: UserGearService,
    private readonly analytics: AnalyticsService
  ) { }

  ngOnInit(): void {
    this.userGear.loadFromStorage();
    this.troveInfo = this.userGear.getImportInfo();
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragging = true;
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging = false;
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      void this.loadFile(file);
    }
  }

  onFileChosen(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // Cleared, so choosing the same file again (after fixing it) still loads it.
    input.value = '';
    if (file) {
      void this.loadFile(file);
    }
  }

  async loadFile(file: File): Promise<void> {
    this.fileError = '';
    const name = file.name.toLowerCase();
    if (name.endsWith('.ddobuild')) {
      await this.loadDdoBuilderFile(file);
    } else if (this.troveImport.isTroveFileName(name)) {
      await this.loadTroveFile(file);
    } else if (name.endsWith('.gearset') || name.endsWith('.ddocp')) {
      this.fileError = `${file.name} isn't a DDOBuilder V2 build: open the build in DDOBuilder V2 and load the .DDOBuild file it saves.`;
    } else {
      this.fileError = `${file.name} isn't a file the planner reads: load a DDOBuilder .DDOBuild file or a TroveExport.csv.`;
    }
    this.cdr.markForCheck();
  }

  private async loadDdoBuilderFile(file: File): Promise<void> {
    this.ddoFile = null;
    this.plan = null;
    if (file.size > MAX_DDOBUILDER_FILE_BYTES) {
      this.fileError = `${file.name} is too big to be a DDOBuilder build.`;
      return;
    }
    try {
      this.ddoFile = parseDdoBuilderFile(await readFileText(file));
      this.ddoFileName = file.name;
      this.selectSet(this.ddoFile.activeIndex);
    } catch (error) {
      this.fileError = error instanceof DdoBuilderFileError ? `${file.name}: ${error.message}` : `Couldn't read ${file.name}.`;
    }
  }

  private async loadTroveFile(file: File): Promise<void> {
    try {
      await this.troveImport.importFile(file);
      this.troveInfo = this.userGear.getImportInfo();
      this.troveJustLoaded = true;
    } catch {
      this.fileError = `Couldn't read ${file.name}.`;
    }
  }

  selectSet(index: number): void {
    if (!this.ddoFile) {
      return;
    }
    this.selectedSet = Math.min(Math.max(0, index), this.ddoFile.gearSets.length - 1);
    this.plan = this.ddoImport.plan(this.ddoFile.gearSets[this.selectedSet]);
    this.cdr.markForCheck();
  }

  cancelImport(): void {
    this.ddoFile = null;
    this.plan = null;
    this.cdr.markForCheck();
  }

  get augmentCount(): number {
    return this.plan?.slots.reduce((sum, slot) => sum + slot.augments.length, 0) ?? 0;
  }

  get filigreeCount(): number {
    return this.plan ? this.plan.filigrees.weapon.length + this.plan.filigrees.artifact.length : 0;
  }

  /** What didn't come across, one line each: "Goggles: Cannith Crafted Goggles (not in the planner)". */
  get leftBehind(): string[] {
    if (!this.plan) {
      return [];
    }
    return [
      ...this.plan.missingItems.map(missing => `${missing.slot}: ${missing.name}`),
      ...this.plan.slots.flatMap(slot => slot.missingAugments.map(augment => `${slot.item.name}: ${augment}`)),
      ...this.plan.missingFiligrees.map(filigree => `Filigree: ${filigree}`),
    ];
  }

  openPlan(): void {
    if (!this.plan || this.opening) {
      return;
    }
    this.opening = true;
    const plan = this.plan;
    this.analytics.track('import_ddobuilder', {
      item_count_bucket: countBucket(plan.slots.length),
      augment_count_bucket: countBucket(this.augmentCount),
      filigree_count_bucket: countBucket(this.filigreeCount),
      left_behind_count_bucket: countBucket(this.leftBehind.length),
      gear_set_count_bucket: countBucket(this.ddoFile?.gearSets.length ?? 0)
    });
    void this.ddoImport.open(plan).finally(() => {
      this.opening = false;
      this.cdr.markForCheck();
    });
  }
}
