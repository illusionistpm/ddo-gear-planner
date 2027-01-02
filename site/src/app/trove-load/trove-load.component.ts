import {
  ApplicationRef, ChangeDetectionStrategy, ChangeDetectorRef, Component, ComponentRef, ElementRef, EnvironmentInjector,
  EventEmitter, Injector, OnDestroy, Output, ViewChild, createComponent, inject
} from '@angular/core';

import { TROVE_FOLDER_PATH, TroveImportError, TroveImportService } from '../planner/trove-import.service';
import { TroveImportCounts, TroveImportInfo, UserGearService } from '../planner/user-gear.service';
import { Clipboard } from '../shared/clipboard';
import { ListDialogComponent } from '../shopping-list/list-dialog.component';

/**
 * Where Trove's folder is, to copy: Windows' file dialogs accept the path pasted. One sentence,
 * the same everywhere a Trove folder is asked for, in the order the player does it.
 */
@Component({
  selector: 'app-trove-folder-path',
  template: `Paste <code class="trove-folder-path">{{folderPath}}</code>
    <button type="button" class="trove-folder-copy" [title]="copied ? 'Copied' : 'Copy the path'" (click)="copy()">
      <i class="fas" [class.fa-copy]="!copied" [class.fa-check]="copied" aria-hidden="true"></i>
      <span class="visually-hidden">{{copied ? 'Copied' : 'Copy the path'}}</span>
    </button>
    into the folder picker, then choose your server's folder.`,
  styleUrls: ['./trove-load.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true
})
export class TroveFolderPathComponent {
  readonly folderPath = TROVE_FOLDER_PATH;
  copied = false;

  copy(): void {
    this.copied = Clipboard.copy(this.folderPath);
  }
}

/** "today", "yesterday", "3 days ago", or the date. */
export function loadedAgo(iso: string, now = new Date()): string {
  const loaded = new Date(iso);
  if (isNaN(loaded.getTime())) {
    return 'earlier';
  }
  const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(loaded)) / 86_400_000);
  if (days <= 0) {
    return 'today';
  }
  if (days === 1) {
    return 'yesterday';
  }
  if (days < 30) {
    return `${days} days ago`;
  }
  return loaded.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/**
 * The Trove data dialog: what's loaded, where the folder is, the folder picker, how to get it all,
 * and Clear. TroveLoadComponent opens it in <body>, so it outlives the button that opened it: a
 * host that swaps its button out once gear is loaded (Owned Gear, the wrap-up) doesn't take the
 * dialog with it while it says what loaded.
 */
@Component({
  selector: 'app-trove-data-dialog',
  templateUrl: './trove-load.component.html',
  styleUrls: ['./trove-load.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [ListDialogComponent, TroveFolderPathComponent]
})
export class TroveDataDialogComponent implements OnDestroy {
  /** How long what loaded shows before the dialog closes itself. */
  static successMs = 1500;

  /** Something loaded, with how much: said at once, while the dialog shows it. */
  @Output() readonly loaded = new EventEmitter<TroveImportCounts>();
  @Output() readonly cleared = new EventEmitter<void>();
  @Output() readonly closed = new EventEmitter<void>();

  @ViewChild('folderInput') private folderInput?: ElementRef<HTMLInputElement>;
  @ViewChild('csvInput') private csvInput?: ElementRef<HTMLInputElement>;

  loading = false;
  error = '';
  /** What the last load brought in, shown until the dialog closes. */
  succeeded: TroveImportCounts | null = null;
  readonly loadedAgo = loadedAgo;

  private closeTimer?: ReturnType<typeof setTimeout>;
  // Fetched only to load: the import service builds the gear database, which opening needn't.
  private readonly injector = inject(Injector);
  private readonly userGear = inject(UserGearService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  get itemCount(): number {
    return this.userGear.size;
  }

  get importInfo(): TroveImportInfo | null {
    return this.userGear.getImportInfo();
  }

  ngOnDestroy(): void {
    clearTimeout(this.closeTimer);
    // It was put in <body> by hand, so it takes itself out, however it's destroyed (TestBed's teardown too).
    this.host.nativeElement.remove();
  }

  /** Opens the folder picker. */
  choose(): void {
    this.folderInput?.nativeElement.click();
  }

  /** Opens the file picker, for a CSV export. */
  chooseCsv(): void {
    this.csvInput?.nativeElement.click();
  }

  async onSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    // The same choice again should load again, so the input forgets it.
    input.value = '';
    await this.load(files);
  }

  /** Reads the files (a folder, or a CSV export), or says why nothing was loaded. */
  async load(files: File[]): Promise<void> {
    if (!files.length) {
      return;
    }
    this.error = '';
    this.loading = true;
    this.cdr.markForCheck();
    try {
      const counts = await this.injector.get(TroveImportService).importFiles(files);
      this.succeeded = counts;
      this.loaded.emit(counts);
      this.closeTimer = setTimeout(() => this.closed.emit(), TroveDataDialogComponent.successMs);
    } catch (error) {
      if (!(error instanceof TroveImportError)) {
        throw error;
      }
      this.error = error.message;
    } finally {
      this.loading = false;
      this.cdr.markForCheck();
    }
  }

  clear(): void {
    this.userGear.clear();
    this.error = '';
    this.cleared.emit();
    this.cdr.markForCheck();
  }
}

/**
 * Trove data, wherever the planner offers it (Owned Gear, the planner's wrap-up, the shopping
 * list, the start page). The host puts its own button inside, styled as its other buttons are,
 * which calls open() for the Trove data dialog:
 *
 *   <app-trove-load #trove (loaded)="...">
 *     <button type="button" class="..." (click)="trove.open()">Load Trove folder…</button>
 *   </app-trove-load>
 *
 * A load that works says how much in the dialog, which closes itself a moment later; one that
 * doesn't says why. A dismissed file picker leaves it open.
 */
@Component({
  selector: 'app-trove-load',
  template: '<ng-content></ng-content>',
  styles: [':host { display: block; }'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true
})
export class TroveLoadComponent implements OnDestroy {
  /** Something loaded, with how much. */
  @Output() readonly loaded = new EventEmitter<TroveImportCounts>();
  /** The Trove data was cleared. */
  @Output() readonly cleared = new EventEmitter<void>();

  private dialog: ComponentRef<TroveDataDialogComponent> | null = null;
  private readonly appRef = inject(ApplicationRef);
  private readonly environmentInjector = inject(EnvironmentInjector);
  private readonly injector = inject(Injector);

  open(): void {
    if (this.dialog) {
      return;
    }
    const dialog = createComponent(TroveDataDialogComponent, {
      environmentInjector: this.environmentInjector, elementInjector: this.injector
    });
    dialog.instance.loaded.subscribe(counts => this.loaded.emit(counts));
    dialog.instance.cleared.subscribe(() => this.cleared.emit());
    dialog.instance.closed.subscribe(() => this.close());
    this.appRef.attachView(dialog.hostView);
    document.body.appendChild(dialog.location.nativeElement);
    this.dialog = dialog;
  }

  close(): void {
    const dialog = this.dialog;
    this.dialog = null;
    dialog?.destroy();
  }

  ngOnDestroy(): void {
    // Saying what loaded, it stays to finish (the host went because gear arrived); otherwise it goes with its button.
    if (this.dialog && !this.dialog.instance.succeeded) {
      this.close();
    }
  }
}
