import { Component, Input, ViewChild, ElementRef, ChangeDetectionStrategy, ChangeDetectorRef, OnDestroy } from '@angular/core';
import { NgbHighlight, NgbTypeahead, NgbTypeaheadSelectItemEvent } from '@ng-bootstrap/ng-bootstrap';
import { Observable, debounceTime, distinctUntilChanged, map } from 'rxjs';
import { AnalyticsService } from '../shared/analytics.service';
import { AutofocusDirective } from '../shared/autofocus.directive';
import { hasFinePointer } from '../shared/fine-pointer';

/** Room kept under the results, above the keyboard. */
const FIT_MARGIN_PX = 8;
/** The results list never shrinks below this, however little room the keyboard leaves. */
const MIN_ROOM_PX = 120;
/** Where the touch-screen results list reads its height cap from (styles.css, .typeahead-popup-fit). */
const ROOM_PROPERTY = '--typeahead-room';

export interface TypeaheadEntry {
  name: string;
  synonyms?: string[];
}

/**
 * A search hit: the matching entry itself, or - when the term matched one of
 * its synonyms - a "Canonical Name (Synonym)" label with the canonical name
 * in `original`.
 */
export type TypeaheadResult = TypeaheadEntry | { name: string; original: string };

@Component({
    selector: 'app-typeahead',
    templateUrl: './typeahead.component.html',
    styleUrls: ['./typeahead.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    // Standalone so the lazily loaded data report dialog can use it too.
    imports: [NgbTypeahead, NgbHighlight, AutofocusDirective]
})
export class TypeaheadComponent implements OnDestroy {
  @Input() source: TypeaheadEntry[] = [];
  @Input() onChange!: (result: TypeaheadResult) => void;
  @Input() placeholder!: string;
  /** The input's accessible name, where no visible label names it (a placeholder doesn't count). */
  @Input() ariaLabel?: string;
  @Input() resultFormatter!: (result: TypeaheadResult) => string;
  /** A second, muted line under a result; '' for none. */
  @Input() resultDetail?: (result: TypeaheadResult) => string;
  @Input() inputClass!: string;
  @Input() searchType!: string;
  /** Set to 'body' when an ancestor clips overflow, so the results popup isn't cut off. */
  @Input() container?: string;
  /** Focus the input when the typeahead appears. For ones that open on demand; not for always-visible search boxes. */
  @Input() autofocus = false;

  @ViewChild('inputElement', { static: true }) inputElement!: ElementRef;

  itemName!: string;
  /** The term typed matches nothing: said under the box, where the results would have been. */
  noMatches = false;

  formatter = (x: { name: string }) => x.name;

  /**
   * On a touch screen the results always open under the field, fitted above
   * the on-screen keyboard (see `fitAboveKeyboard`). Left to 'auto', they
   * opened under it behind the keyboard (iOS, whose layout viewport ignores
   * the keyboard) or flipped above it under the page's header (Android): the
   * search looked dead until the keyboard was closed.
   */
  readonly touch = !hasFinePointer();
  readonly placement = this.touch ? 'bottom-start' : 'auto';
  readonly popupClass = this.touch ? 'typeahead-popup-fit' : '';

  private stopFitting: (() => void) | null = null;

  formatResult(result: TypeaheadResult): string {
    return (this.resultFormatter || this.formatter)(result);
  }

  search = (text$: Observable<string>) =>
    text$.pipe(
      debounceTime(200),
      distinctUntilChanged(),
      map((term): TypeaheadResult[] => {
        const matches = (value: string) => value.toLowerCase().indexOf(term.toLowerCase()) > -1;
        const results = this.source.filter(v => matches(v.name) || (v.synonyms && v.synonyms.some(matches)))
        // If the entry has any synonyms, search on them as well. If they match, we want to show an entry like "Canonical Text (Synonym)".
        // If we matched on a synonym, we also add another field to the response, 'original', which is the canonical name.
        .map((v): TypeaheadResult => matches(v.name) ? v : { name: `${v.name} (${v.synonyms!.find(matches)})`, original: v.name })
        .sort(this._sortResults(term)).slice(0, 6);
        this.noMatches = !!term.trim() && !results.length;
        this.changeDetector.markForCheck();
        return results;
      })
      );

  constructor(private analytics: AnalyticsService, private changeDetector: ChangeDetectorRef) { }

  onFocus() {
    if (this.touch) {
      this.fitAboveKeyboard();
    }
  }

  onBlur() {
    this.noMatches = false;
    this.stopFitting?.();
  }

  ngOnDestroy() {
    this.stopFitting?.();
  }

  /**
   * While the field has focus: scroll it to the top of what the keyboard
   * leaves visible, and cap the results list (via ROOM_PROPERTY) to the room
   * between it and the keyboard, so every result can be reached by scrolling
   * the list. Re-done as the keyboard opens and closes (a visual viewport
   * resize); a scroll only re-measures, so it never fights the player's own.
   */
  private fitAboveKeyboard() {
    const viewport = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!viewport || this.stopFitting) {
      return;
    }
    const input = this.inputElement.nativeElement as HTMLElement;
    const root = document.documentElement;
    const measure = () => {
      const room = viewport.offsetTop + viewport.height - input.getBoundingClientRect().bottom - FIT_MARGIN_PX;
      root.style.setProperty(ROOM_PROPERTY, `${Math.max(MIN_ROOM_PX, Math.floor(room))}px`);
    };
    const align = () => {
      // Whatever scrolls it: on a phone that's the planner's tab panel, not the window.
      input.scrollIntoView?.({ block: 'start', behavior: 'instant' });
      measure();
    };
    viewport.addEventListener('resize', align);
    viewport.addEventListener('scroll', measure);
    // Capturing, to hear the panel's scrolls as well as the window's.
    document.addEventListener('scroll', measure, { capture: true, passive: true });
    this.stopFitting = () => {
      viewport.removeEventListener('resize', align);
      viewport.removeEventListener('scroll', measure);
      document.removeEventListener('scroll', measure, { capture: true });
      root.style.removeProperty(ROOM_PROPERTY);
      this.stopFitting = null;
    };
    align();
  }

  onSelectItemMine(e: NgbTypeaheadSelectItemEvent<TypeaheadResult>) {
    if (this.searchType) {
      this.analytics.track('search', {
        search_type: this.searchType,
        result_selected: true
      });
    }
    this.noMatches = false;
    this.onChange(e.item);
    setTimeout(() => {
      this.itemName = '';
      if (this.inputElement) {
        this.inputElement.nativeElement.value = '';
      }
    }, 0);
  }

  _getSortIndex(term: string, result: TypeaheadResult) {
    const split = result.name.split(' ');

    const matches = split.filter(v => v.toLowerCase().startsWith(term.toLowerCase()));
    let index = split.indexOf(matches[0]);
    if (index < 0) {
      index = 999;
    }
    return index;
  }

  _sortResults(term: string) {
    return (a: TypeaheadResult, b: TypeaheadResult) => {
      const aIndex = this._getSortIndex(term, a);
      const bIndex = this._getSortIndex(term, b);

      if (aIndex !== bIndex) {
        return aIndex - bIndex;
      }
      const aName = a.name.toLowerCase();
      const bName = b.name.toLowerCase();
      return aName < bName ? -1 : aName > bName ? 1 : 0;
    };
  }

}
