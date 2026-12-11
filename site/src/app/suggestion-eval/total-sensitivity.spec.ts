/**
 * Totals sensitivity - not a test. Skipped unless SUGGESTION_EVAL_TOTALS is set:
 *
 *   SUGGESTION_EVAL_TOTALS=1 SUGGESTION_EVAL_LOG=/tmp/totals.log \
 *     npx ng test --watch=false --include src/app/suggestion-eval/total-sensitivity.spec.ts
 *
 * Asks whether the suggestions need to know a build's stat totals. Some stats are worth less per point
 * the more of them a build already has: +1 Melee Power is +1/(100+T) of damage at a total of T, and
 * likewise spell power, doublestrike, doubleshot, healing amplification, PRR and MRR (effective HP),
 * and spell crit chance (an effective total of 100/(multiplier-1) plus the chance). Weighting each such
 * affix by best/(100+T) - its value at its best, in relative output - makes its weight depend on T.
 *
 * For each profile it fills a build greedily with the app scorer under assumed totals (low, mid, high:
 * deliberately wide guesses, not measurements), then reports:
 *  - regret: each build judged under every other assumption's weights - how much is lost by assuming
 *    the wrong totals, which is what knowing them would buy;
 *  - agreement: from states along the mid build's path, how often low and high totals rank the same
 *    item first in a slot, and how much their top 5s overlap.
 * "abs" keeps one scale for the family (anchored at mid), so low totals also raise the family against
 * every other affix - the question "is 1 Melee Power worth more if builds have 100 or 500?". "rel"
 * renormalises each assumption so only the ratios inside the family move.
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { TestBed } from '@angular/core/testing';

import { AffixAvailabilityService } from '../affixes/affix-availability.service';
import { AffixPackagesService } from '../affixes/affix-packages.service';
import { AffixService } from '../affixes/affix.service';
import { GearDbService } from '../gear/gear-db.service';
import { EquippedService } from '../planner/equipped.service';
import { FiltersService } from '../planner/filters.service';
import { utilityWeightFactor } from '../planner/suggestion-scorer';
import { BuildState, evaluate, fillCrafting, NeedIndex, Objective } from './build-model';
import { appScorer, appScorerWith, argmax, candidates, Ctx, Scorer } from './policies';

const ENABLED = !!process.env['SUGGESTION_EVAL_TOTALS'];
const LOG = process.env['SUGGESTION_EVAL_LOG'];
const OUT = process.env['SUGGESTION_EVAL_OUT'];
const LEVEL_RANGE: [number, number] = [28, 34];
const SLOTS = ['Armor', 'Belt', 'Boots', 'Bracers', 'Cloak', 'Gloves', 'Goggles', 'Helm', 'Necklace', 'Ring1', 'Ring2', 'Trinket'];

function log(line: string) {
  console.log(line);
  if (LOG) {
    appendFileSync(LOG, line + '\n');
  }
}

type Level = 'low' | 'mid' | 'high';
const LEVELS: Level[] = ['low', 'mid', 'high'];
/** Assumed endgame totals, [low, mid, high]: a wide bracket around what builds plausibly reach. */
const TOTALS: Array<{ test: (affix: string) => boolean; label: string; t: [number, number, number] }> = [
  { label: 'Melee/Ranged Power', test: a => a === 'Melee Power' || a === 'Ranged Power', t: [80, 180, 350] },
  { label: 'Spell Power', test: a => /Spell Power$/.test(a) || a === 'Potency', t: [600, 1000, 1600] },
  { label: 'Doublestrike/shot', test: a => a === 'Doublestrike' || a === 'Doubleshot', t: [30, 70, 130] },
  { label: 'Healing Amp', test: a => a === 'Healing Amplification', t: [100, 180, 300] },
  { label: 'Lore (effective)', test: a => / Lore$/.test(a), t: [80, 100, 130] },
  { label: 'PRR', test: a => a === 'Physical Sheltering', t: [80, 180, 350] },
  { label: 'MRR', test: a => a === 'Magical Sheltering', t: [60, 130, 220] },
  { label: 'PRR+MRR', test: a => a === 'Sheltering', t: [70, 155, 285] },
];

function totalFor(affix: string, level: Level): number | null {
  const entry = TOTALS.find(e => e.test(affix));
  return entry ? entry.t[LEVELS.indexOf(level)] : null;
}

interface Profile { name: string; packages: string[]; spellpower?: string[]; extra?: string[] }
const PROFILES: Profile[] = [
  { name: 'Melee', packages: ['Basic', 'Melee'], extra: ['Strength'] },
  { name: 'Ranged', packages: ['Basic', 'Ranged'], extra: ['Dexterity'] },
  { name: 'Fire caster', packages: ['Basic', 'Caster'], spellpower: ['Fire'], extra: ['Intelligence', 'Evocation Focus'] },
  { name: 'Healer', packages: ['Basic', 'Caster'], spellpower: ['Healing'], extra: ['Wisdom'] },
].filter(p => !process.env['SUGGESTION_EVAL_PROFILES'] || process.env['SUGGESTION_EVAL_PROFILES'].split('|').some(n => p.name.includes(n)));

/** A weighting: a factor per affix name (1 outside the family), times the planner's utility weight. */
interface Weighting { name: string; factor: (affix: string) => number }

function weightings(gearDB: GearDbService, tracked: string[]): Weighting[] {
  const family = tracked.filter(affix => totalFor(affix, 'mid') !== null && gearDB.getBestValueForAffix(affix) > 1);
  const raw = (affix: string, level: Level) => gearDB.getBestValueForAffix(affix) / (100 + totalFor(affix, level)!);
  const mean = (level: Level) => family.reduce((sum, affix) => sum + raw(affix, level), 0) / Math.max(1, family.length);
  const make = (name: string, level: Level, scale: number): Weighting => ({
    name,
    factor: affix => utilityWeightFactor(affix) * (family.includes(affix) ? raw(affix, level) / scale : 1),
  });
  const anchor = mean('mid');
  return [
    { name: 'today (no totals)', factor: utilityWeightFactor },
    ...LEVELS.map(level => make(`abs ${level}`, level, anchor)),
    ...(['low', 'high'] as Level[]).map(level => make(`rel ${level}`, level, mean(level))),
  ];
}

function objectiveFor(w: Weighting): Objective {
  return { perNeed: (need, value) => Math.min(value, need.best) / need.affixBest * need.affixWeight * w.factor(need.affix) };
}

function greedy(ctx: Ctx, scorer: Scorer): { state: BuildState; path: BuildState[] } {
  let state = new BuildState(ctx.index, ctx.gearDB);
  const path = [state];
  const open = SLOTS.slice();
  while (open.length) {
    const pick = argmax(ctx, state, open, scorer(ctx, state, open), 'none');
    if (!pick) {
      break;
    }
    state = state.clone();
    state.setItem(pick.slot, pick.item);
    open.splice(open.indexOf(pick.slot), 1);
    path.push(state);
  }
  return { state, path };
}

function ranking(ctx: Ctx, scorer: Scorer, state: BuildState, slot: string, open: string[]): string[] {
  const score = scorer(ctx, state, open);
  return candidates(ctx, state, slot, 'none')
    .map(item => ({ name: item.name, s: score(item, slot) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, 5)
    .map(r => r.name);
}

describe.skipIf(!ENABLED)('totals sensitivity', () => {
  it('measures how much assumed stat totals move the suggestions', () => {
    TestBed.configureTestingModule({});
    const filters = TestBed.inject(FiltersService);
    const gearDB = TestBed.inject(GearDbService);
    filters.setLevelRange(...LEVEL_RANGE);
    const equipped = TestBed.inject(EquippedService);
    const availability = TestBed.inject(AffixAvailabilityService);
    const packages = TestBed.inject(AffixPackagesService);
    const report: unknown[] = [];

    for (const profile of PROFILES) {
      const tracked = new Set<string>(profile.extra ?? []);
      profile.packages.forEach(name => packages.packages.get(name)?.forEach(a => tracked.add(a)));
      (profile.spellpower ?? []).forEach(name => packages.spellpowerPackages.get(name)?.forEach(a => tracked.add(a)));
      SLOTS.forEach(slot => equipped.clearSlot(slot));
      equipped.setImportantAffixes(Array.from(tracked));
      let covered = new Map<string, Array<{ bonusType: string; value: number }>>();
      equipped.getCoveredAffixes().subscribe(map => covered = map).unsubscribe();
      const index = new NeedIndex(TestBed.inject(AffixService), gearDB, covered, new Set(equipped.getImportantAffixes()));
      const ctx: Ctx = { equipped, gearDB, availability, index, maxLevel: LEVEL_RANGE[1] };

      const trackedNow = Array.from(equipped.getImportantAffixes());
      const ws = weightings(gearDB, trackedNow);
      const family = trackedNow.filter(a => totalFor(a, 'mid') !== null);
      log(`== ${profile.name}: ${index.needs.length} needs; family: ${family.map(a =>
        `${a} (best ${gearDB.getBestValueForAffix(a)}; x${ws.slice(1, 4).map(w => w.factor(a).toFixed(2)).join('/')})`).join(', ')}`);

      // Fill a build under each weighting, then judge every build under every weighting.
      const builds = new Map<string, { state: BuildState; path: BuildState[] }>();
      for (const w of ws) {
        const started = Date.now();
        const scorer = w.name.startsWith('today') ? appScorer : appScorerWith({ weightFactor: w.factor });
        builds.set(w.name, greedy(ctx, scorer));
        log(`  filled under ${w.name} (${((Date.now() - started) / 1000).toFixed(0)}s)`);
      }
      const judged: Record<string, Record<string, number>> = {};
      for (const judge of ws) {
        const objective = objectiveFor(judge);
        const scores = new Map<string, number>();
        for (const [name, { state }] of builds) {
          scores.set(name, evaluate(objective, index.needs, fillCrafting(state, index, objective, ctx.maxLevel).values));
        }
        const best = Math.max(...scores.values());
        judged[judge.name] = Object.fromEntries([...scores].map(([name, s]) => [name, +(100 * (1 - s / best)).toFixed(2)]));
      }
      log(`  regret % (row: judged under; column: filled under)`);
      log(`    ${''.padEnd(18)}${ws.map(w => w.name.padStart(18)).join('')}`);
      for (const judge of ws) {
        log(`    ${judge.name.padEnd(18)}${ws.map(w => judged[judge.name][w.name].toFixed(2).padStart(18)).join('')}`);
      }
      const differing = (a: string, b: string) => SLOTS.filter(slot =>
        builds.get(a)!.state.items.get(slot)?.name !== builds.get(b)!.state.items.get(slot)?.name).length;
      const itemDiffs = {
        'abs low vs abs high': differing('abs low', 'abs high'),
        'rel low vs rel high': differing('rel low', 'rel high'),
        'today vs abs mid': differing('today (no totals)', 'abs mid'),
      };
      log(`  slots with a different item: ${Object.entries(itemDiffs).map(([k, v]) => `${k} ${v}/12`).join('; ')}`);

      // Ranking agreement along the mid build's path, at 0, 4 and 8 items in.
      const scorerOf = (name: string) => {
        const w = ws.find(x => x.name === name)!;
        return w.name.startsWith('today') ? appScorer : appScorerWith({ weightFactor: w.factor });
      };
      const pairs: Array<[string, string]> = [['abs low', 'abs high'], ['rel low', 'rel high'], ['abs mid', 'abs low'],
        ['abs mid', 'abs high'], ['today (no totals)', 'abs mid']];
      const agreement: Record<string, { top1: number; top5: number; n: number }> = {};
      const midPath = builds.get('abs mid')!.path;
      for (const depth of [0, 4, 8]) {
        const state = midPath[depth];
        if (!state) {
          continue;
        }
        const open = SLOTS.filter(slot => !state.items.has(slot));
        const ranked = new Map<string, Map<string, string[]>>();
        for (const name of new Set(pairs.flat())) {
          const perSlot = new Map<string, string[]>();
          for (const slot of open) {
            perSlot.set(slot, ranking(ctx, scorerOf(name), state, slot, open));
          }
          ranked.set(name, perSlot);
        }
        for (const [a, b] of pairs) {
          const key = `${a} vs ${b}`;
          const acc = agreement[key] ??= { top1: 0, top5: 0, n: 0 };
          for (const slot of open) {
            const ra = ranked.get(a)!.get(slot)!;
            const rb = ranked.get(b)!.get(slot)!;
            acc.top1 += ra[0] === rb[0] ? 1 : 0;
            acc.top5 += ra.filter(x => rb.includes(x)).length / Math.max(1, Math.min(5, ra.length));
            acc.n++;
          }
        }
      }
      for (const [key, acc] of Object.entries(agreement)) {
        log(`  ${key}: same first pick ${(100 * acc.top1 / acc.n).toFixed(0)}%, top-5 overlap ${(100 * acc.top5 / acc.n).toFixed(0)}% (${acc.n} slot rankings)`);
      }
      report.push({ profile: profile.name, family, regret: judged, itemDiffs, agreement,
        builds: Object.fromEntries([...builds].map(([name, { state }]) =>
          [name, Object.fromEntries([...state.items].map(([slot, item]) => [slot, item.name]))])) });
    }
    if (OUT) {
      writeFileSync(OUT, JSON.stringify(report, null, 1));
    }
    expect(report.length).toBeGreaterThan(0);
  }, 3_600_000);
});
