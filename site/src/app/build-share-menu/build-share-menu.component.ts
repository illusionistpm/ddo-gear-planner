import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Input, OnDestroy, OnInit, Output
} from '@angular/core';
import { Subscription } from 'rxjs';

import { AffixPackagesService } from '../affixes/affix-packages.service';
import { AnalyticsService } from '../shared/analytics.service';
import { AuthService } from '../shared/auth.service';
import { Clipboard } from '../shared/clipboard';
import { CurrentBuildState } from '../build/current-build.service';
import { ddoBuilderGearText } from '../build/ddobuilder/ddobuilder-export';
import { DdoBuilderNamesService } from '../build/ddobuilder/ddobuilder-names.service';
import { EquippedService } from '../planner/equipped.service';
import { FiligreeLoadoutService } from '../planner/filigree-loadout.service';
import { forumBuildText } from '../build/forum-export';
import { ShareLinkResolverService, ShareLinkState } from '../build/share-link-resolver.service';

export type ShareCopyKind = 'link' | 'text-link' | 'text' | 'ddobuilder' | 'forum';

const COPIED_CONFIRMATION_MS = 1500;
// Long enough to read where to paste it.
const DDOBUILDER_CONFIRMATION_MS = 6000;

/**
 * The open Share menu. It exists only while open, and resolves its link the
 * moment it opens (ngOnInit) rather than on the copy click - see
 * ShareLinkResolverService for why.
 */
@Component({
  selector: 'app-build-share-menu',
  templateUrl: './build-share-menu.component.html',
  styleUrls: ['../shared/share-menu.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class BuildShareMenuComponent implements OnInit, OnDestroy {
  @Input({ required: true }) buildState!: CurrentBuildState;
  @Input() isAuthenticated = false;
  @Output() closed = new EventEmitter<void>();

  shareLink: ShareLinkState = { status: 'pending' };
  // A copy that failed for a reason OTHER than the link not being ready yet
  // (shareLink.status === 'error' covers that one) - specifically,
  // Clipboard.copy() itself returning false.
  shareCopyError: string | null = null;
  // Transient "Copied!" confirmation - which action last copied something.
  justCopied: ShareCopyKind | null = null;
  /** Copy for DDOBuilder was tried on a build with nothing DDOBuilder can import. */
  ddoBuilderNothingToCopy = false;

  private shareLinkSub?: Subscription;
  private copiedTimeout?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly shareLinks: ShareLinkResolverService,
    private readonly equipped: EquippedService,
    private readonly analytics: AnalyticsService,
    private readonly auth: AuthService,
    private readonly cdr: ChangeDetectorRef,
    private readonly affixPackages: AffixPackagesService,
    private readonly filigree: FiligreeLoadoutService,
    private readonly ddoBuilderNames: DdoBuilderNamesService
  ) { }

  ngOnInit(): void {
    this.resolveShareLink();
    // Copy for DDOBuilder has to copy synchronously, so its names load now, not on the click.
    void this.ddoBuilderNames.load();
  }

  ngOnDestroy(): void {
    this.shareLinkSub?.unsubscribe();
    clearTimeout(this.copiedTimeout);
  }

  signIn(): void {
    this.auth.signIn();
  }

  private resolveShareLink(): void {
    this.shareLinkSub = this.shareLinks.resolve(this.buildState, this.isAuthenticated).subscribe(shareLink => {
      this.shareLink = shareLink;
      this.cdr.markForCheck();
    });
  }

  // Only 'short' (a freshly minted snapshot) gets its own label - 'canonical'
  // and 'long' are both still "the link to this build".
  get shareLinkLabel(): string {
    if (this.shareLink.status === 'pending') {
      return 'Preparing link…';
    }
    return this.shareLink.status === 'ready' && this.shareLink.kind === 'short' ? 'Copy short link' : 'Copy link';
  }

  get shareTextAndLinkLabel(): string {
    return this.shareLink.status === 'pending' ? 'Preparing link…' : 'Copy text + link';
  }

  copyLink(): void {
    this.performShareCopy('link', url => url);
  }

  copyTextAndLink(): void {
    this.performShareCopy('text-link', url => `${this.equipped.getGearDescription()}\n${url}`);
  }

  copyTextOnly(): void {
    // No link involved - always available, whatever shareLink's state.
    this.finishShareCopy('text', Clipboard.copy(this.equipped.getGearDescription()));
  }

  /** The gear as DDOBuilder V2's Import from clipboard reads it (ddoBuilderGearText). */
  copyForDdoBuilder(): void {
    const text = ddoBuilderGearText(this.equipped.getSlotsSnapshot(),
      { weapon: this.filigree.getShown('weapon'), artifact: this.filigree.getShown('artifact') },
      this.ddoBuilderNames.get());
    if (!text) {
      // Nothing it can import: copying '' would empty the clipboard and still say "Copied!".
      this.ddoBuilderNothingToCopy = true;
      this.cdr.markForCheck();
      return;
    }
    this.ddoBuilderNothingToCopy = false;
    this.finishShareCopy('ddobuilder', Clipboard.copy(text));
  }

  /** The build as BBCode for a post on the DDO forums (forumBuildText), with its share link. */
  copyForForums(): void {
    this.performShareCopy('forum', url => {
      const { packages, others } = this.affixPackages.describeGoalsForSharing(this.equipped.getImportantAffixes());
      return forumBuildText({
        name: this.buildState.name,
        goalPackages: packages,
        otherGoals: others,
        slots: this.equipped.getSlotsSnapshot(),
        filigree: { weapon: this.filigree.getShown('weapon'), artifact: this.filigree.getShown('artifact') },
        url
      });
    });
  }

  private performShareCopy(kind: ShareCopyKind, buildClipboardText: (url: string) => string): void {
    if (this.shareLink.status !== 'ready') {
      // Still minting, or failed - the menu already shows that. Once it
      // resolves, a fresh click is the retry.
      return;
    }
    this.finishShareCopy(kind, Clipboard.copy(buildClipboardText(this.shareLink.url)));
  }

  private finishShareCopy(kind: ShareCopyKind, succeeded: boolean): void {
    if (!succeeded) {
      // Don't show "Copied!" or track a copy that didn't happen.
      this.shareCopyError = 'Could not copy to the clipboard. Please try again.';
      this.cdr.markForCheck();
      return;
    }
    this.shareCopyError = null;
    this.trackShareCopy(kind);
    this.justCopied = kind;
    this.cdr.markForCheck();
    clearTimeout(this.copiedTimeout);
    this.copiedTimeout = setTimeout(() => {
      this.justCopied = null;
      this.cdr.markForCheck();
    }, kind === 'ddobuilder' ? DDOBUILDER_CONFIRMATION_MS : COPIED_CONFIRMATION_MS);
  }

  private trackShareCopy(kind: ShareCopyKind): void {
    const linkKind = kind === 'text' || kind === 'ddobuilder' ? 'none' : (this.shareLink.status === 'ready' ? this.shareLink.kind : 'none');
    this.analytics.track('copy_build', {
      copy_kind: kind,
      link_kind: linkKind,
      equipped_slot_count: this.equipped.getEquippedItemCount()
    });
  }
}
