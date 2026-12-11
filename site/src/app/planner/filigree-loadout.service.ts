import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, Subject } from 'rxjs';

import { AffixService } from '../affixes/affix.service';
import { FiligreeDbService } from '../gear/filigree-db.service';
import {
  CountedFiligree, emptyFiligreeLoadout, FILIGREE_HOST_TEXT, FiligreeChoice, FiligreeHost,
  FiligreeLoadout
} from '../gear/filigree';
import type { Item } from '../gear/item';
import {
  countLoadoutFiligree, filigreeCapacity, FiligreeContribution, filigreeContributionsFor, filigreeContributionsOf, filigreeItemCapacity,
  FiligreeHosts, filigreeSetPiecesOf, findFiligreeHosts
} from './filigree-loadout';
import { parseFiligreeLoadout, serializeFiligreeLoadout } from './filigree-params';

/**
 * The filigrees slotted in the sentient weapon and the minor artifact: what the player has chosen,
 * what the equipped items hold of it, and what that gives the build.
 *
 * The loadout is kept apart from which items are equipped, so EquippedService hands over its slots
 * (connectSlots) and reads the contributions back. It also listens to edits() to recompute what it
 * derives and to save the loadout into the build URL.
 */
@Injectable({
  providedIn: 'root'
})
export class FiligreeLoadoutService {
  private loadout: FiligreeLoadout = emptyFiligreeLoadout();
  private readonly loadoutSubject = new BehaviorSubject<FiligreeLoadout>(this.loadout);
  private readonly editsSubject = new Subject<void>();
  private slots: () => ReadonlyMap<string, Item | null> = () => new Map();
  // What the counted filigrees and their sets give, groups flattened; rebuilt by refreshContributions.
  private contributions: FiligreeContribution[] = [];

  constructor(
    private filigreeDb: FiligreeDbService,
    private affixSvc: AffixService
  ) { }

  /** Where to find the equipped items, which decide what holds filigree. EquippedService connects its own. */
  connectSlots(slots: () => ReadonlyMap<string, Item | null>) {
    this.slots = slots;
  }

  getLoadout(): FiligreeLoadout {
    return this.loadout;
  }

  getLoadoutObservable(): Observable<FiligreeLoadout> {
    return this.loadoutSubject.asObservable();
  }

  /** Emits after each change the player makes (not after restore()), once getLoadoutObservable has. */
  edits(): Observable<void> {
    return this.editsSubject.asObservable();
  }

  /** Replaces the loadout with what a `filigree` param describes, dropping filigrees the data doesn't know. */
  restore(raw: string | null | undefined) {
    this.loadout = parseFiligreeLoadout(raw, name => !!this.filigreeDb.get(name));
    this.loadoutSubject.next(this.loadout);
  }

  /** The `filigree` param for the loadout, or null when it's empty. */
  serialize(): string | null {
    return serializeFiligreeLoadout(this.loadout);
  }

  private getHosts(): FiligreeHosts {
    return findFiligreeHosts(this.slots());
  }

  /** The item that holds a host's filigrees, and its slot: the main-hand weapon, or whichever minor artifact is equipped. */
  getHost(host: FiligreeHost): { slot: string; item: Item } | null {
    return this.getHosts()[host];
  }

  /** How many filigrees the host holds: 10 for any main-hand weapon, the artifact's Max Filigree Slots, 0 with none equipped. */
  getCapacity(host: FiligreeHost): number {
    return filigreeCapacity(host, this.getHosts(), this.loadout);
  }

  /** How many slots the item holds once fully upgraded, whatever the player has unlocked. */
  getItemCapacity(host: FiligreeHost): number {
    return filigreeItemCapacity(host, this.getHosts());
  }

  /** The slots the player has said are unlocked in the host, or null for all the item holds. */
  getUnlocked(host: FiligreeHost): number | null {
    return this.loadout.unlocked?.[host] ?? null;
  }

  /**
   * Says how many of the host's slots are unlocked, for an item not fully upgraded yet; null opens
   * every slot the item holds again. Filigrees past the limit are kept, unshown, as for a smaller artifact.
   */
  setUnlocked(host: FiligreeHost, unlocked: number | null) {
    const limits = { ...this.loadout.unlocked };
    if (unlocked === null) {
      delete limits[host];
    } else {
      limits[host] = Math.max(0, Math.floor(unlocked));
    }
    const loadout: FiligreeLoadout = { weapon: this.loadout.weapon, artifact: this.loadout.artifact };
    if (Object.keys(limits).length) {
      loadout.unlocked = limits;
    }
    this.loadout = loadout;
    this.loadoutSubject.next(this.loadout);
    this.editsSubject.next();
  }

  /**
   * The host's filigrees that show and count: as many as it holds. Any past that are kept for a
   * host that holds more.
   */
  getShown(host: FiligreeHost): FiligreeChoice[] {
    return this.loadout[host].slice(0, this.getCapacity(host));
  }

  /** Where the next filigree goes in the host, or null when it's full or not equipped. */
  getNextSlot(host: FiligreeHost): number | null {
    const count = this.loadout[host].length;
    return count < this.getCapacity(host) ? count : null;
  }

  /**
   * Puts a filigree in a slot, or with null takes it out, the ones after it sliding up. A slot just
   * past the last filigree adds one there, if the host has room.
   */
  set(host: FiligreeHost, index: number, choice: FiligreeChoice | null) {
    const slots = [...this.loadout[host]];
    if (index >= 0 && index < slots.length) {
      if (choice) {
        slots[index] = { ...choice };
      } else {
        slots.splice(index, 1);
      }
    } else if (choice && index === slots.length && index < this.getCapacity(host)) {
      slots.push({ ...choice });
    }
    this.loadout = { ...this.loadout, [host]: slots };
    this.loadoutSubject.next(this.loadout);
    this.editsSubject.next();
  }

  /**
   * Makes several slot changes as one edit: each `index` inside the host's filigrees replaces
   * the one there, and one just past them appends (in order, so a run of them appends a run).
   */
  setMany(changes: ReadonlyArray<{ host: FiligreeHost; index: number; to: FiligreeChoice }>) {
    const next = { ...this.loadout, weapon: [...this.loadout.weapon], artifact: [...this.loadout.artifact] };
    for (const change of [...changes].sort((a, b) => a.index - b.index)) {
      const slots = next[change.host];
      if (change.index < slots.length) {
        slots[change.index] = { ...change.to };
      } else if (change.index === slots.length && change.index < this.getCapacity(change.host)) {
        slots.push({ ...change.to });
      }
    }
    this.replace(next);
  }

  /** Puts a whole loadout back, as one edit: an undo's. */
  replace(loadout: FiligreeLoadout) {
    this.loadout = loadout;
    this.loadoutSubject.next(this.loadout);
    this.editsSubject.next();
  }

  /**
   * Why a filigree can't be added after the host's last one now, or '' when it can. A second copy
   * in one host can still go in from the gear card, as a set piece; adding one elsewhere is blocked.
   */
  getAppendBlocker(host: FiligreeHost, name: string): string {
    const text = FILIGREE_HOST_TEXT[host];
    if (!this.getCapacity(host)) {
      return text.missing;
    }
    if (this.getShown(host).some(choice => choice.name === name)) {
      return `Already in the ${text.noun}`;
    }
    if (this.getNextSlot(host) === null) {
      // Full of what the player has unlocked, not of what the item holds.
      return this.getCapacity(host) < this.getItemCapacity(host) ? 'No more slots unlocked' : 'No room left';
    }
    return '';
  }

  /** The tooltip for a button that adds the filigree to the host: why it can't, or what it does. */
  getAppendTitle(host: FiligreeHost, name: string): string {
    return this.getAppendBlocker(host, name) || `Add it after the filigrees already in the ${FILIGREE_HOST_TEXT[host].noun}`;
  }

  /** Whether the host holds the filigree now, among its open slots. */
  holds(host: FiligreeHost, name: string): boolean {
    return this.getShown(host).some(choice => choice.name === name);
  }

  /**
   * The tooltip for a host's button on a filigree that toggles it: takes it out when the host has
   * it, else adds it (or says why it can't).
   */
  getToggleTitle(host: FiligreeHost, name: string): string {
    return this.holds(host, name) ? `Take it out of the ${FILIGREE_HOST_TEXT[host].noun}` : this.getAppendTitle(host, name);
  }

  /** Takes the filigree out of the host (its last copy there, if it has two), the ones after it sliding up. */
  removeFrom(host: FiligreeHost, name: string): boolean {
    const index = this.getShown(host).map(choice => choice.name).lastIndexOf(name);
    if (index < 0) {
      return false;
    }
    this.set(host, index, null);
    return true;
  }

  /** Adds a filigree after the host's last one; false when the host is full or missing. */
  append(host: FiligreeHost, choice: FiligreeChoice): boolean {
    const index = this.getNextSlot(host);
    if (index === null) {
      return false;
    }
    this.set(host, index, choice);
    return true;
  }

  /** Every filigree that counts, both hosts. */
  getCounted(): CountedFiligree[] {
    return countLoadoutFiligree(this.loadout, this.getHosts());
  }

  /** Filigree set -> pieces, over both hosts' counted filigrees. */
  getSetPieces(): Map<string, number> {
    return filigreeSetPiecesOf(this.getCounted(), this.filigreeDb);
  }

  /** Recomputes what the filigrees give, after the loadout or the equipped items change. */
  refreshContributions() {
    this.contributions = filigreeContributionsOf(this.getCounted(), this.filigreeDb, this.affixSvc);
  }

  /** What the counted filigrees and active filigree sets give `affixName` of `bonusType` (any type when omitted). */
  getContributionsFor(affixName: string, bonusType?: string): FiligreeContribution[] {
    return filigreeContributionsFor(this.contributions, affixName, bonusType);
  }
}
