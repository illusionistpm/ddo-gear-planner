import { Injectable } from '@angular/core';

import { Craftable } from '../../gear/craftable';
import { CraftableOption } from '../../gear/craftable-option';
import { FiligreeChoice } from '../../gear/filigree';
import { FiligreeDbService } from '../../gear/filigree-db.service';
import { GearDbService } from '../../gear/gear-db.service';
import { Item } from '../../gear/item';
import { ItemBonusKind } from '../../gear/item-bonus';
import { ItemBonusService } from '../../gear/item-bonus.service';
import { EquippedService } from '../../planner/equipped.service';
import { FiligreeLoadoutService } from '../../planner/filigree-loadout.service';
import { NewBuildService } from '../../start/new-build.service';
import { QueryParamsService } from '../query-params.service';
import AUGMENT_LEVELS from './ddobuilder-augment-levels.json';
import { DdoBuilderAugment, DdoBuilderFiligree, DdoBuilderGearSet } from './ddobuilder-file';
import { MatchCandidate, bestMatch, matchWords } from './ddobuilder-match';

interface AugmentLadder {
  levels: number[];
  values: number[];
}

const LADDERS: Readonly<Record<string, AugmentLadder>> = AUGMENT_LEVELS;

/** DDOBuilder's augment colours, which the planner names "<Colour> Augment Slot". */
const COLOURS: ReadonlySet<string> = new Set(['Red', 'Blue', 'Yellow', 'Green', 'Purple', 'Orange', 'Colorless', 'Sun', 'Moon']);

/** Words a DDOBuilder name may carry that the planner's counterpart can leave out. */
const ALWAYS_ALLOWED_MISSING: ReadonlyArray<string> = ['legendary', 'heroic', 'iod'];

/** The planner's generic Reaper enchantments, by DDOBuilder's name for them. */
const GENERIC_REAPER: Readonly<Record<string, string>> = {
  '+3 Melee/Ranged and Spell Power': 'Reaper Enchantment: Power',
  '+3 PRR': 'Reaper Enchantment: PRR',
  '+3 MRR': 'Reaper Enchantment: MRR',
};

export interface ImportedSlot {
  slot: string;
  item: Item;
  /** DDOBuilder's augments the planner found a place for, as the planner names them. */
  augments: string[];
  /** DDOBuilder's augments it didn't, as DDOBuilder names them. */
  missingAugments: string[];
}

export interface DdoBuilderImportPlan {
  setLabel: string;
  slots: ImportedSlot[];
  /** Items the planner doesn't have (Cannith crafted, and anything newer than its data). */
  missingItems: Array<{ slot: string; name: string }>;
  filigrees: { weapon: FiligreeChoice[]; artifact: FiligreeChoice[] };
  missingFiligrees: string[];
}

interface CraftingChoice {
  craftable: Craftable;
  system: string | null;
  option: CraftableOption;
}

/**
 * Turns a DDOBuilder gear set (parseDdoBuilderFile) into the planner's items:
 * each item by its name, each augment matched into one of that item's crafting
 * slots or its Mythic/Reaper/Curse bonuses, and the filigrees by name. What
 * finds no counterpart is listed, not guessed at. Then opens it as a new build.
 */
@Injectable({
  providedIn: 'root'
})
export class DdoBuilderImportService {
  constructor(
    private readonly gearDb: GearDbService,
    private readonly itemBonuses: ItemBonusService,
    private readonly filigreeDb: FiligreeDbService,
    private readonly equipped: EquippedService,
    private readonly filigreeLoadout: FiligreeLoadoutService,
    private readonly queryParams: QueryParamsService,
    private readonly newBuild: NewBuildService
  ) { }

  plan(set: DdoBuilderGearSet): DdoBuilderImportPlan {
    const plan: DdoBuilderImportPlan = {
      setLabel: set.label,
      slots: [],
      missingItems: [],
      filigrees: { weapon: [], artifact: [] },
      missingFiligrees: [],
    };
    for (const entry of set.items) {
      const item = this.findItem(entry.slot, entry.name);
      if (!item) {
        plan.missingItems.push({ slot: entry.slot, name: entry.name });
        continue;
      }
      const imported: ImportedSlot = { slot: entry.slot, item, augments: [], missingAugments: [] };
      const filled = new Set<Craftable>();
      for (const augment of entry.augments) {
        const placed = this.placeAugment(item, entry.slot, augment, filled);
        if (placed) {
          imported.augments.push(placed);
        } else {
          imported.missingAugments.push(augment.name);
        }
      }
      plan.slots.push(imported);
    }
    this.planFiligrees(set.weaponFiligrees, plan.filigrees.weapon, plan.missingFiligrees);
    this.planFiligrees(set.artifactFiligrees, plan.filigrees.artifact, plan.missingFiligrees);
    return plan;
  }

  /**
   * Opens the plan as a new build in the planner: the planner emptied as for any new
   * build, the items equipped and the filigrees slotted with the URL held, then handed
   * over as the guided setup hands over its build.
   */
  open(plan: DdoBuilderImportPlan): Promise<boolean> {
    this.newBuild.clearAnswers();
    this.newBuild.startFresh();
    this.queryParams.holdingUrl(() => {
      for (const { item } of plan.slots) {
        this.equipped.set(item);
      }
      for (const host of ['weapon', 'artifact'] as const) {
        plan.filigrees[host].forEach((choice, index) => this.filigreeLoadout.set(host, index, choice));
      }
    });
    return this.newBuild.handOff();
  }

  private findItem(slot: string, name: string): Item | null {
    const found = this.gearDb.findGearBySlot(slot, name);
    if (found) {
      return found;
    }
    const lower = name.toLowerCase();
    const loose = this.gearDb.getGearBySlot(slot).find(item => item.name.toLowerCase() === lower);
    return loose ? new Item(loose) : null;
  }

  /** Puts the augment on the item if the planner has a place for it; what it became there, or null. */
  private placeAugment(item: Item, slot: string, augment: DdoBuilderAugment, filled: Set<Craftable>): string | null {
    const bonus = this.findBonus(slot, augment);
    if (bonus) {
      if (item.bonuses[bonus.kind]) {
        return null;
      }
      item.bonuses[bonus.kind] = bonus.option;
      return bonus.option.name;
    }
    if (isBonusSlotType(augment.slotType)) {
      return null;
    }
    const choice = this.findCraftingChoice(item, augment, filled);
    if (!choice) {
      return null;
    }
    if (choice.system) {
      choice.craftable.selectCraftingSystem(choice.system);
    }
    choice.craftable.selected = choice.option;
    filled.add(choice.craftable);
    return choice.option.describe();
  }

  private findBonus(slot: string, augment: DdoBuilderAugment): { kind: ItemBonusKind; option: CraftableOption } | null {
    const named = (kind: ItemBonusKind, name: string | null) => {
      const option = name ? this.itemBonuses.find(kind, slot, name) : undefined;
      return option ? { kind, option } : null;
    };
    if (augment.slotType === 'Deck Curse') {
      return named('curse', augment.name);
    }
    if (augment.slotType === 'Mythic') {
      const kind = augment.name === 'Mythic Power Boost' ? 'Power' : augment.name === 'Mythic Shield Boost' ? 'PRR/MRR' : null;
      return kind && augment.value ? named('mythic', `Mythic +${augment.value}: ${kind}`) : null;
    }
    if (augment.slotType.startsWith('Reaper')) {
      const generic = GENERIC_REAPER[augment.name];
      if (generic) {
        return named('reaper', generic);
      }
      // A ring's boosts drop DDOBuilder's "Reaper Bonus to"; any other slot has one enchantment of its own.
      const ringBoost = named('reaper', `Reaper Ring Boost: ${augment.name.replace(/\s*Reaper Bonus to\s*/i, ' ').replace(/\s+/g, ' ').trim()}`);
      if (ringBoost) {
        return ringBoost;
      }
      const own = this.itemBonuses.getOptions('reaper', slot)
        .filter(option => !option.name.startsWith('Reaper Enchantment:') && !option.name.startsWith('Reaper Ring Boost'));
      return own.length === 1 ? { kind: 'reaper', option: own[0] } : null;
    }
    return null;
  }

  private findCraftingChoice(item: Item, augment: DdoBuilderAugment, filled: ReadonlySet<Craftable>): CraftingChoice | null {
    const ladder = LADDERS[augment.name];
    const tier = ladder && augment.levelIndex !== null && augment.levelIndex < ladder.levels.length ? augment.levelIndex : null;
    const level = tier !== null ? ladder.levels[tier] : null;
    const query = tier !== null && ladder.values[tier] !== undefined ? `${augment.name} ${ladder.values[tier]}` : augment.name;
    const colour = COLOURS.has(augment.slotType) ? augment.slotType : null;

    const candidates: Array<MatchCandidate<CraftingChoice>> = [];
    for (const craftable of item.crafting ?? []) {
      if (filled.has(craftable) || !item.isCraftingSlotOpen(craftable)) {
        continue;
      }
      const offered: Array<[string | null, CraftableOption[]]> = craftable.hasCraftingSystemOptions()
        ? [...craftable.getOptionsByCraftingSystem()].filter(([system]) => craftable.craftingSystemOptions.includes(system))
        : [[null, craftable.options]];
      for (const [system, options] of offered) {
        const slotName = system ?? craftable.name;
        const bias = colour && slotName.startsWith(`${colour} `) ? 0.01 : 0;
        for (const option of options) {
          if (!option.getParamDescription() || (level !== null && option.ml && option.ml !== level)) {
            continue;
          }
          candidates.push({ value: { craftable, system, option }, ...optionWords(option), bias });
        }
      }
    }
    const allowed = new Set([...ALWAYS_ALLOWED_MISSING, ...matchWords(augment.slotType)]);
    for (const candidate of candidates) {
      matchWords(candidate.value.system ?? candidate.value.craftable.name).forEach(word => allowed.add(word));
    }
    return bestMatch(query, candidates, allowed)?.value ?? null;
  }

  private planFiligrees(from: DdoBuilderFiligree[], into: FiligreeChoice[], missing: string[]): void {
    const candidates = this.filigreeDb.getNames().map(name => {
      const nameWords = matchWords(name);
      const allWords = new Set(nameWords);
      for (const affix of this.filigreeDb.get(name)?.affixes ?? []) {
        matchWords(affix.name).forEach(word => allWords.add(word));
      }
      return { value: name, nameWords, allWords };
    });
    for (const filigree of from) {
      const exact = this.filigreeDb.get(filigree.name) ? filigree.name : null;
      const name = exact ?? bestMatch(filigree.name, candidates)?.value ?? null;
      if (name) {
        into.push({ name, rare: filigree.rare });
      } else {
        missing.push(filigree.name);
      }
    }
  }
}

function isBonusSlotType(slotType: string): boolean {
  return slotType === 'Mythic' || slotType === 'Deck Curse' || slotType.startsWith('Reaper');
}

/** A crafting option's words: its name (or, unnamed, its affixes) to score against, and everything it's known by. */
function optionWords(option: CraftableOption): { nameWords: Set<string>; allWords: Set<string> } {
  const allWords = matchWords(`${option.name ?? ''} ${option.set ?? ''}`);
  const affixWords = new Set<string>();
  for (const affix of option.affixes) {
    const text = `${affix.name} ${affix.value} ${affix.type === 'Bool' ? '' : affix.type}`;
    matchWords(text).forEach(word => {
      affixWords.add(word);
      allWords.add(word);
    });
  }
  const nameWords = option.name ? matchWords(option.name) : option.set ? matchWords(option.set) : affixWords;
  return { nameWords, allWords };
}
