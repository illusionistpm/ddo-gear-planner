/**
 * Would "suggest swaps that make nothing worse" find anything in saved builds? Not a test. Skipped unless
 * UPGRADE_EVAL_BUILDS names an export from tools/build-stats/export-builds.mjs:
 *
 *   UPGRADE_EVAL_BUILDS=$PWD/../tools/build-stats/builds.local.json \
 *   UPGRADE_EVAL_REPORT=$PWD/../tools/build-stats/upgrades.local.json \
 *     npx ng test --watch=false --include src/app/suggestion-eval/upgrade-swaps.spec.ts
 *
 * For each finished endgame build (9+ slots, median item level 28+), loaded as its link would load it,
 * it looks for changes that leave no tracked bonus type lower and raise at least one, values capped at
 * the bonus type's best (more than the best isn't better). No affix weights are involved. Moves tried:
 *  - one item swap: a filled slot gets another item, whose empty crafting slots are filled first to put
 *    back whatever the swap lost and then to add the most; the build's other items keep their crafting
 *    exactly as saved;
 *  - two item swaps, the second making up what the first lost;
 *  - one item swap plus changing one augment the player already chose on another item;
 *  - changing one chosen augment alone (to separate "your augments could be better" from swaps).
 * Weapons and offhands are swapped only for items of the same type. The Minor Artifact limit holds.
 * Empty slots aren't filled: that's what the suggestion drawer is for.
 *
 * UPGRADE_EVAL_SHARD=k/n runs every nth build from the kth; merge with merge-upgrades.py.
 * The report is aggregate, apart from a few examples naming items (game data) and a pseudonymous owner.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { TestBed } from '@angular/core/testing';

import { AffixService } from '../affixes/affix.service';
import { isSummedBonusType } from '../affixes/summed-bonus-types';
import { moderateValueThreshold } from '../affixes/tracked-affix-derivation';
import { BuildUrlCodecService } from '../build/build-url-codec.service';
import type { ParamsAdapter } from '../build/query-params.service';
import { Craftable } from '../gear/craftable';
import { CraftableOption } from '../gear/craftable-option';
import { GearDbService } from '../gear/gear-db.service';
import { Item } from '../gear/item';
import { EquippedService } from '../planner/equipped.service';
import { FiltersService } from '../planner/filters.service';
import { CraftingRules } from '../planner/suggestion-scorer';
import { NeedIndex, optionChoices } from './build-model';

const BUILDS_FILE = process.env['UPGRADE_EVAL_BUILDS'];
const REPORT_FILE = process.env['UPGRADE_EVAL_REPORT'];
const LOG = process.env['UPGRADE_EVAL_LOG'];
const SAMPLE = Number(process.env['UPGRADE_EVAL_SAMPLE'] || 0);
/** UPGRADE_EVAL_SKIP_SLOTS=Weapon|Offhand leaves those slots as they are. */
const SKIP_SLOTS = new Set(process.env['UPGRADE_EVAL_SKIP_SLOTS']?.split('|') ?? []);
const [SHARD, SHARD_COUNT] = (process.env['UPGRADE_EVAL_SHARD'] ?? '0/1').split('/').map(Number);
const MIN_FILLED = 9;
const MIN_ML = 28;
/** How many of a build's best one-swap trades (something better, something worse) to try to repair. */
const TRADES_TO_REPAIR = 25;
/** A gain counts as "meaningful" if some bonus type rises by this share of its best, or crosses 3/4 of best. */
const MEANINGFUL_SHARE = 0.1;
/** Restoring a lost value outranks any gain when filling a swapped-in item's crafting. */
const RESTORE_WEIGHT = 100;

interface ExportedBuild { source: 'saved' | 'share'; owner: string | null; blob: string }

function adapterFor(record: Record<string, string | string[]>): ParamsAdapter {
  return {
    keys: Object.keys(record),
    get: key => {
      const value = record[key];
      return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
    },
    getAll: key => {
      const value = record[key];
      return Array.isArray(value) ? value : (value === undefined ? [] : [value]);
    },
  };
}

class Counter<K> {
  readonly counts = new Map<K, number>();
  add(key: K, by = 1) {
    this.counts.set(key, (this.counts.get(key) ?? 0) + by);
  }
  top(n: number): Array<[K, number]> {
    return Array.from(this.counts).sort((a, b) => b[1] - a[1]).slice(0, n);
  }
}

type Choice = { system: string; option: CraftableOption };

/** A piece of gear in a slot, with what it gives each need. */
interface Piece { slot: string; item: Item; vec: Float64Array; sets: string[]; artifact: boolean }

/** A move and how it compares with the build as saved. */
interface Outcome { better: number[]; worse: number[]; gain: number; meaningful: boolean }

const choicesByKey = new Map<string, Choice[]>();
function choicesFor(craftable: Craftable, maxLevel: number): Choice[] {
  const key = `${craftable.name}|${craftable.craftingSystemOptions?.join(',') ?? ''}|${maxLevel}`;
  let choices = choicesByKey.get(key);
  if (!choices) {
    choices = optionChoices(craftable, maxLevel).filter(choice => !choice.option.set);
    choicesByKey.set(key, choices);
  }
  return choices;
}

function select(craftable: Craftable, choice: Choice) {
  if (choice.system) {
    craftable.selectCraftingSystem(choice.system);
  }
  const description = choice.option.getParamDescription();
  craftable.selected = craftable.options.find(option => option === choice.option)
    ?? craftable.options.find(option => option.getParamDescription() === description)
    ?? craftable.selected;
}

function unselect(craftable: Craftable) {
  if (craftable.hasCraftingSystemOptions()) {
    craftable.selectCraftingSystem('');
  } else {
    craftable.selected = craftable.options[0];
  }
}

const isChosen = (craftable: Craftable) => !!(craftable.selected?.affixes.length || craftable.selected?.set);

describe.skipIf(!BUILDS_FILE)('upgrade swaps', () => {
  it('looks for swaps that make no tracked bonus type worse', () => {
    const exported: { builds: ExportedBuild[] } = JSON.parse(readFileSync(BUILDS_FILE!, 'utf8'));
    TestBed.configureTestingModule({});
    const codec = TestBed.inject(BuildUrlCodecService);
    const filters = TestBed.inject(FiltersService);
    const gearDB = TestBed.inject(GearDbService);
    const equipped = TestBed.inject(EquippedService);
    const affixSvc = TestBed.inject(AffixService);
    const slotNames = equipped.getSlotNames();

    const corpus = { total: exported.builds.length, decoded: 0, finished: 0, analysed: 0, noNeeds: 0, owners: new Set<string>(),
      needs: 0, needsMatchingPlanner: 0, needsAtBest: 0, chosenAugments: 0, chosenAugmentsFeedingNothingTracked: 0,
      buildsWithEmptyCraftingSlots: 0 };
    const tally = {
      freeSingle: 0, freeSingleMeaningful: 0,
      freePairOnly: 0, freePairOnlyMeaningful: 0,
      freeSwapAugmentOnly: 0, freeSwapAugmentOnlyMeaningful: 0,
      anyFreeSwap: 0, anyFreeSwapMeaningful: 0,
      freeAugmentChange: 0, freeAugmentChangeMeaningful: 0,
      tradeOnly: 0, tradeOneLoss: 0, nothing: 0,
      fillingEmptyCraftingHelps: 0, fillingEmptyCraftingHelpsMeaningful: 0,
    };
    /** By how many bonus types a build tracks: builds, with any free swap, with a meaningful one. */
    const byTracked = new Map<string, { builds: number; anyFree: number; meaningful: number }>();
    const owners = { any: new Set<string>(), meaningful: new Set<string>() };
    const freeSinglesPerBuild = new Counter<number>();
    const freeSingleSlots = new Counter<string>();
    const freeSingleSlotBuilds = new Counter<string>();
    const improvedNeeds = new Counter<string>();
    /** Untracked affixes the saved item had that a free swap's item lacks. */
    const untrackedLostByBest = new Counter<number>();
    const untrackedLostNames = new Counter<string>();
    let buildsWithCleanFreeSingle = 0;
    let buildsWithCleanMeaningfulFreeSingle = 0;
    const lostInTrades = new Counter<string>();
    const bestGains: number[] = [];
    const neededHistogram = new Counter<number>();
    const examples: Array<Record<string, unknown>> = [];
    let finishedIndex = -1;

    for (const build of exported.builds) {
      const params = codec.decode(build.blob);
      if (!params) {
        continue;
      }
      corpus.decoded++;
      const adapter = adapterFor(params);
      filters.updateFromParams(adapter);
      equipped.updateFromParams(adapter);
      const slots = equipped.getSlotsSnapshot();
      const filled = slotNames.filter(slot => slots.get(slot));
      const levels = filled.map(slot => slots.get(slot)!.ml).sort((a, b) => a - b);
      const medianMl = levels.length ? levels[Math.floor(levels.length / 2)] : 0;
      if (filled.length < MIN_FILLED || medianMl < MIN_ML) {
        continue;
      }
      corpus.finished++;
      finishedIndex++;
      if ((SAMPLE && finishedIndex >= SAMPLE) || finishedIndex % SHARD_COUNT !== SHARD) {
        continue;
      }
      let levelRange: [number, number] = [1, filters.getMaxLevel()];
      filters.getItemFilters().subscribe(f => levelRange = f.levelRange as [number, number]).unsubscribe();
      const maxLevel = levelRange[1];

      let covered = new Map<string, Array<{ bonusType: string; value: number }>>();
      equipped.getCoveredAffixes().subscribe(map => covered = map).unsubscribe();
      const index = new NeedIndex(affixSvc, gearDB, covered, new Set(equipped.getImportantAffixes()));
      const needs = index.needs;
      const N = needs.length;
      const active = needs.map(need => !equipped.isAffixTypeIgnored(need.affix, need.type));
      if (!active.some(Boolean)) {
        corpus.noNeeds++;
        continue;
      }
      corpus.analysed++;
      if (build.owner) {
        corpus.owners.add(build.owner);
      }
      const summed = needs.map(need => isSummedBonusType(need.type));
      const best = needs.map(need => need.best);
      const baseline = Float64Array.from(needs.map(need => {
        const externals = equipped.getExternalAffixesForType(need.affix, need.type);
        return Math.max(0, ...externals.filter(e => e.kind !== 'ignored').map(e => e.value));
      }));

      const contributionCache = new Map<CraftableOption, Map<number, number>>();
      const contribution = (option: CraftableOption) => {
        let found = contributionCache.get(option);
        if (!found) {
          found = index.contributionOf(option.affixes);
          contributionCache.set(option, found);
        }
        return found;
      };
      const vecOf = (item: Item) => {
        const vec = new Float64Array(N);
        for (const [i, value] of index.contributionOf(item.getActiveAffixes())) {
          vec[i] = value;
        }
        return vec;
      };
      const setCache = new Map<string, Float64Array>();
      const setVec = (set: string, pieces: number) => {
        const key = `${set}|${pieces}`;
        let vec = setCache.get(key);
        if (!vec) {
          vec = new Float64Array(N);
          for (const [i, value] of index.contributionOf(gearDB.getSetBonus(set, pieces))) {
            vec[i] = value;
          }
          setCache.set(key, vec);
        }
        return vec;
      };
      const pieceOf = (slot: string, item: Item): Piece =>
        ({ slot, item, vec: vecOf(item), sets: item.getSets() ?? [], artifact: !!item.artifact });
      const combine = (pieces: Piece[]) => {
        const out = Float64Array.from(baseline);
        const counts = new Map<string, number>();
        for (const piece of pieces) {
          const vec = piece.vec;
          for (let i = 0; i < N; i++) {
            out[i] = summed[i] ? out[i] + vec[i] : Math.max(out[i], vec[i]);
          }
          for (const set of piece.sets) {
            counts.set(set, (counts.get(set) ?? 0) + 1);
          }
        }
        for (const [set, count] of counts) {
          const vec = setVec(set, count);
          for (let i = 0; i < N; i++) {
            out[i] = Math.max(out[i], vec[i]);
          }
        }
        return out;
      };

      const original = new Map(filled.map(slot => [slot, pieceOf(slot, slots.get(slot)!)]));
      const asSaved = combine([...original.values()]);
      let before = asSaved;
      const capped = (values: Float64Array, i: number) => Math.min(values[i], best[i]);
      const artifactsIn = (pieces: Piece[]) => pieces.filter(p => p.artifact).length;
      const without = (...out: string[]) => [...original.values()].filter(p => !out.includes(p.slot));
      for (let i = 0; i < N; i++) {
        if (!active[i]) {
          continue;
        }
        corpus.needs++;
        const planner = equipped.getCurrentValueForAffixType(needs[i].affix, needs[i].type);
        if (Math.abs(planner - asSaved[i]) < 1e-6) {
          corpus.needsMatchingPlanner++;
        }
        if (asSaved[i] >= best[i] - 1e-9) {
          corpus.needsAtBest++;
        }
      }
      const compareWith = (from: Float64Array, after: Float64Array): Outcome => {
        const better: number[] = [];
        const worse: number[] = [];
        let gain = 0;
        let meaningful = false;
        for (let i = 0; i < N; i++) {
          if (!active[i]) {
            continue;
          }
          const delta = capped(after, i) - capped(from, i);
          if (delta < -1e-6) {
            worse.push(i);
          } else if (delta > 1e-6) {
            better.push(i);
            gain += delta / best[i];
            const threshold = moderateValueThreshold(best[i]);
            if (delta >= MEANINGFUL_SHARE * best[i] || (from[i] < threshold && after[i] >= threshold)) {
              meaningful = true;
            }
          }
        }
        return { better, worse, gain, meaningful };
      };
      const compare = (after: Float64Array) => compareWith(before, after);
      const isFree = (o: Outcome) => !o.worse.length && o.better.length > 0;

      for (const piece of original.values()) {
        for (const craftable of piece.item.crafting ?? []) {
          const rules = new CraftingRules(piece.item.crafting ?? []);
          if (!rules.isOpen(craftable)) {
            continue;
          }
          if (isChosen(craftable)) {
            corpus.chosenAugments++;
            if (!contribution(craftable.selected).size) {
              corpus.chosenAugmentsFeedingNothingTracked++;
            }
          }
        }
      }
      if ([...original.values()].some(p => (p.item.crafting ?? []).some(c => !isChosen(c) && new CraftingRules(p.item.crafting ?? []).isOpen(c)
        && choicesFor(c, maxLevel).length))) {
        corpus.buildsWithEmptyCraftingSlots++;
      }

      /** Fills an item's empty crafting slots against `context` (the rest of the build): restore first, then add. */
      const fillFor = (slot: string, candidate: Item, context: Float64Array): Piece => {
        const copy = new Item(candidate);
        const replaced = original.get(slot)?.item;
        if (replaced) {
          copy.bonuses = { ...replaced.bonuses, ...copy.bonuses };
        }
        const crafting = copy.crafting ?? [];
        const rules = new CraftingRules(crafting);
        const pending = crafting.filter(c => !isChosen(c));
        const values = Float64Array.from(context);
        const own = vecOf(copy);
        for (let i = 0; i < N; i++) {
          values[i] = summed[i] ? values[i] + own[i] : Math.max(values[i], own[i]);
        }
        const worth = (i: number, v: number) => active[i]
          ? RESTORE_WEIGHT * Math.min(v, before[i]) / best[i] + Math.min(v, best[i]) / best[i] : 0;
        while (pending.length) {
          let pick: { p: number; choice: Choice; gain: number } | null = null;
          for (let p = 0; p < pending.length; p++) {
            const craftable = pending[p];
            if (!rules.isOpen(craftable)) {
              continue;
            }
            for (const choice of choicesFor(craftable, maxLevel)) {
              if (!rules.allows(craftable, choice.option)) {
                continue;
              }
              let gain = 0;
              for (const [i, value] of contribution(choice.option)) {
                const next = summed[i] ? values[i] + value : Math.max(values[i], value);
                gain += worth(i, next) - worth(i, values[i]);
              }
              if (choice.option.addsCrafting.length) {
                gain += 1e-3; // opens a slot: worth a little in itself
              }
              if (gain > 1e-9 && (!pick || gain > pick.gain)) {
                pick = { p, choice, gain };
              }
            }
          }
          if (!pick) {
            break;
          }
          const craftable = pending[pick.p];
          select(craftable, pick.choice);
          rules.choose(craftable, craftable.selected);
          pending.splice(pick.p, 1);
          for (const [i, value] of contribution(pick.choice.option)) {
            values[i] = summed[i] ? values[i] + value : Math.max(values[i], value);
          }
        }
        return pieceOf(slot, copy);
      };

      // Compare with the build as it would be with its own empty crafting slots filled, so a swap isn't
      // credited for augments the player simply hasn't chosen yet ("Fill my augments" is its own feature).
      for (const slot of filled) {
        const piece = original.get(slot)!;
        if ((piece.item.crafting ?? []).some(c => !isChosen(c))) {
          original.set(slot, fillFor(slot, piece.item, combine(without(slot))));
        }
      }
      before = combine([...original.values()]);
      const fillOutcome = compareWith(asSaved, before);
      if (fillOutcome.better.length) {
        tally.fillingEmptyCraftingHelps++;
        if (fillOutcome.meaningful) {
          tally.fillingEmptyCraftingHelpsMeaningful++;
        }
      }

      const swappable = filled.filter(slot => !SKIP_SLOTS.has(slot))
        .filter(slot => slot !== 'Weapon' && slot !== 'Offhand' || !!original.get(slot)!.item.type);
      const pools = new Map<string, Item[]>();
      for (const slot of swappable) {
        const current = original.get(slot)!.item;
        pools.set(slot, equipped.getCompatibleGearForSlot(slot, gearDB.getFilteredGearBySlot(slot) ?? [])
          .filter(item => !item.isGeneratedEssenceCraftingBlank() && item.name !== current.name)
          .filter(item => slot !== 'Weapon' && slot !== 'Offhand' || item.type === current.type));
      }

      // One swap.
      type Single = { piece: Piece; outcome: Outcome };
      const singles: Single[] = [];
      for (const slot of swappable) {
        const rest = without(slot);
        const context = combine(rest);
        for (const candidate of pools.get(slot)!) {
          if (candidate.artifact && artifactsIn(rest)) {
            continue;
          }
          const piece = fillFor(slot, candidate, context);
          singles.push({ piece, outcome: compare(combine([...rest, piece])) });
        }
      }
      const freeSingles = singles.filter(s => isFree(s.outcome));
      const trades = singles.filter(s => s.outcome.worse.length && s.outcome.better.length)
        .sort((a, b) => b.outcome.gain - a.outcome.gain);

      // Two swaps: a trade, then a second swap that makes up its losses.
      type Pair = { a: Piece; b: Piece; outcome: Outcome };
      let bestPair: Pair | null = null;
      for (const trade of trades.slice(0, TRADES_TO_REPAIR)) {
        const a = trade.piece;
        for (const slot of swappable) {
          if (slot === a.slot) {
            continue;
          }
          const rest = [...without(a.slot, slot), a];
          const context = combine(rest);
          for (const candidate of pools.get(slot)!) {
            if (candidate.artifact && artifactsIn(rest)) {
              continue;
            }
            const piece = fillFor(slot, candidate, context);
            const outcome = compare(combine([...rest, piece]));
            if (isFree(outcome) && (!bestPair || outcome.gain > bestPair.outcome.gain)) {
              bestPair = { a, b: piece, outcome };
            }
          }
        }
      }

      // Changing one augment the player chose, on its own or after a trade.
      const augmentChanges = (base: Piece[], exclude: string | null) => {
        let found: { slot: string; craftable: string; option: string; outcome: Outcome } | null = null;
        for (const piece of base) {
          if (piece.slot === exclude || !original.has(piece.slot) || original.get(piece.slot) !== piece) {
            continue;
          }
          const crafting = piece.item.crafting ?? [];
          for (let k = 0; k < crafting.length; k++) {
            if (!isChosen(crafting[k]) || crafting[k].selected.set) {
              continue;
            }
            const copy = new Item(piece.item);
            const craftable = copy.crafting![k];
            unselect(craftable);
            const rules = new CraftingRules(copy.crafting!);
            if (!rules.isOpen(craftable)) {
              continue;
            }
            const bare = vecOf(copy);
            const rest = base.filter(p => p !== piece);
            for (const choice of choicesFor(craftable, maxLevel)) {
              const add = contribution(choice.option);
              if (!add.size || !rules.allows(craftable, choice.option)) {
                continue;
              }
              const vec = Float64Array.from(bare);
              for (const [i, value] of add) {
                vec[i] = summed[i] ? vec[i] + value : Math.max(vec[i], value);
              }
              const outcome = compare(combine([...rest, { ...piece, vec }]));
              if (isFree(outcome) && (!found || outcome.gain > found.outcome.gain)) {
                found = { slot: piece.slot, craftable: craftable.name, option: choice.option.getParamDescription(), outcome };
              }
            }
          }
        }
        return found;
      };
      const augmentAlone = augmentChanges([...original.values()], null);
      let bestSwapAugment: { trade: Piece; change: NonNullable<ReturnType<typeof augmentChanges>> } | null = null;
      for (const trade of trades.slice(0, TRADES_TO_REPAIR)) {
        const change = augmentChanges([...without(trade.piece.slot), trade.piece], trade.piece.slot);
        if (change && (!bestSwapAugment || change.outcome.gain > bestSwapAugment.change.outcome.gain)) {
          bestSwapAugment = { trade: trade.piece, change };
        }
      }

      // Tally.
      const freeSingleMeaningful = freeSingles.some(s => s.outcome.meaningful);
      freeSinglesPerBuild.add(Math.min(freeSingles.length, 50));
      const slotsWithFree = new Set(freeSingles.map(s => s.piece.slot));
      slotsWithFree.forEach(slot => freeSingleSlotBuilds.add(slot));
      freeSingles.forEach(s => freeSingleSlots.add(s.piece.slot));
      const bestSingle = freeSingles.sort((a, b) => b.outcome.gain - a.outcome.gain)[0];
      const untrackedLost = (single: Single) => {
        const saved = slots.get(single.piece.slot)!;
        const next = affixSvc.flattenAffixGroups(single.piece.item.getActiveAffixes(), true);
        return affixSvc.flattenAffixGroups(saved.getActiveAffixes(), true)
          .filter(affix => Number(affix.value) > 0 && !index.contributionOf([affix]).size)
          .filter(affix => !next.some(other => other.name === affix.name && other.type === affix.type
            && Number(other.value) >= Number(affix.value)))
          .map(affix => affix.name);
      };
      if (bestSingle) {
        const lost = untrackedLost(bestSingle);
        untrackedLostByBest.add(Math.min(lost.length, 10));
        new Set(lost).forEach(name => untrackedLostNames.add(name));
      }
      const clean = freeSingles.filter(single => !untrackedLost(single).length);
      if (clean.length) {
        buildsWithCleanFreeSingle++;
      }
      if (clean.some(single => single.outcome.meaningful && single.outcome.gain >= 1)) {
        buildsWithCleanMeaningfulFreeSingle++;
      }
      if (freeSingles.length) {
        tally.freeSingle++;
        bestSingle.outcome.better.forEach(i => improvedNeeds.add(`${needs[i].affix} (${needs[i].type})`));
      }
      if (freeSingleMeaningful) {
        tally.freeSingleMeaningful++;
      }
      if (!freeSingles.length && bestPair) {
        tally.freePairOnly++;
        if (bestPair.outcome.meaningful) {
          tally.freePairOnlyMeaningful++;
        }
      }
      if (!freeSingles.length && !bestPair && bestSwapAugment) {
        tally.freeSwapAugmentOnly++;
        if (bestSwapAugment.change.outcome.meaningful) {
          tally.freeSwapAugmentOnlyMeaningful++;
        }
      }
      const anyFree = freeSingles.length || bestPair || bestSwapAugment;
      if (anyFree) {
        tally.anyFreeSwap++;
        bestGains.push(Math.max(bestSingle?.outcome.gain ?? 0, bestPair?.outcome.gain ?? 0, bestSwapAugment?.change.outcome.gain ?? 0));
      }
      if (freeSingleMeaningful || bestPair?.outcome.meaningful || bestSwapAugment?.change.outcome.meaningful) {
        tally.anyFreeSwapMeaningful++;
      }
      if (augmentAlone) {
        tally.freeAugmentChange++;
        if (augmentAlone.outcome.meaningful) {
          tally.freeAugmentChangeMeaningful++;
        }
      }
      if (!anyFree && trades.length) {
        tally.tradeOnly++;
        if (trades.some(t => t.outcome.worse.length === 1)) {
          tally.tradeOneLoss++;
        }
        trades[0].outcome.worse.forEach(i => lostInTrades.add(`${needs[i].affix} (${needs[i].type})`));
      }
      if (!anyFree && !trades.length) {
        tally.nothing++;
      }
      const trackedCount = active.filter(Boolean).length;
      const bucket = trackedCount < 30 ? 'under 30' : trackedCount < 60 ? '30-59' : trackedCount < 100 ? '60-99' : '100+';
      const row = byTracked.get(bucket) ?? { builds: 0, anyFree: 0, meaningful: 0 };
      byTracked.set(bucket, row);
      row.builds++;
      const meaningfulSwap = !!(freeSingleMeaningful || bestPair?.outcome.meaningful || bestSwapAugment?.change.outcome.meaningful);
      if (anyFree) {
        row.anyFree++;
        if (build.owner) {
          owners.any.add(build.owner);
        }
      }
      if (meaningfulSwap) {
        row.meaningful++;
        if (build.owner) {
          owners.meaningful.add(build.owner);
        }
      }
      neededHistogram.add(Math.round(active.filter(Boolean).length / 10) * 10);

      const describeNeeds = (list: number[], after: (i: number) => number) =>
        list.map(i => `${needs[i].affix} ${needs[i].type} ${+before[i].toFixed(1)}→${+after(i).toFixed(1)} (best ${best[i]})`);
      if (examples.length < 12 && (bestPair || bestSingle)) {
        const finalValues = bestSingle
          ? combine([...without(bestSingle.piece.slot), bestSingle.piece])
          : combine([...without(bestPair!.a.slot, bestPair!.b.slot), bestPair!.a, bestPair!.b]);
        const outcome = bestSingle ? bestSingle.outcome : bestPair!.outcome;
        const swaps = (bestSingle ? [bestSingle.piece] : [bestPair!.a, bestPair!.b]).map(p => ({
          slot: p.slot, from: original.get(p.slot)!.item.name, to: p.item.name,
          crafting: (p.item.crafting ?? []).filter(isChosen).map(c => `${c.name}: ${c.selected.getParamDescription()}`),
        }));
        examples.push({ owner: build.owner, trackedNeeds: active.filter(Boolean).length, swaps,
          better: describeNeeds(outcome.better, i => finalValues[i]) });
      }
      if (LOG) {
        appendFileSync(LOG, `build ${finishedIndex}: ${singles.length} singles, ${freeSingles.length} free, pair ${!!bestPair}, `
          + `swap+augment ${!!bestSwapAugment}, augment ${!!augmentAlone}, heap ${Math.round(process.memoryUsage().heapUsed / 1048576)} MB, `
          + `${new Date().toISOString()}\n`);
      }
    }

    const quantile = (list: number[], q: number) => {
      const sorted = list.slice().sort((a, b) => a - b);
      return sorted.length ? +sorted[Math.floor(q * (sorted.length - 1))].toFixed(2) : null;
    };
    const report = {
      corpus: { ...corpus, owners: corpus.owners.size },
      tally,
      byTrackedCount: Object.fromEntries(byTracked),
      owners: { withAnyFreeSwap: owners.any.size, withMeaningfulFreeSwap: owners.meaningful.size },
      bestFreeGain: { note: 'sum over needs of the rise as a share of best', p25: quantile(bestGains, 0.25),
        median: quantile(bestGains, 0.5), p75: quantile(bestGains, 0.75), values: bestGains.map(g => +g.toFixed(3)) },
      freeSinglesPerBuild: Object.fromEntries(Array.from(freeSinglesPerBuild.counts).sort((a, b) => a[0] - b[0])),
      buildsWithAFreeSwapInSlot: freeSingleSlotBuilds.top(20),
      freeSinglesBySlot: freeSingleSlots.top(20),
      improvedByBestFreeSingle: improvedNeeds.top(40),
      untracked: { buildsWithCleanFreeSingle, buildsWithCleanFreeSingleGainingAtLeastOne: buildsWithCleanMeaningfulFreeSingle,
        lostByBestFreeSingle: Object.fromEntries(Array.from(untrackedLostByBest.counts).sort((a, b) => a[0] - b[0])),
        namesLost: untrackedLostNames.top(30) },
      lostByBestTradeWhereNothingIsFree: lostInTrades.top(30),
      trackedNeedsPerBuild: Object.fromEntries(Array.from(neededHistogram.counts).sort((a, b) => a[0] - b[0])),
      examples,
    };
    if (REPORT_FILE) {
      writeFileSync(REPORT_FILE, JSON.stringify(report, null, 1));
    }
    console.log(JSON.stringify({ corpus: report.corpus, tally }, null, 1));
    expect(corpus.decoded).toBeGreaterThan(0);
  }, 8 * 3_600_000);
});
