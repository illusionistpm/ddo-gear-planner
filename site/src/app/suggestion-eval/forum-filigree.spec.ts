/**
 * How the filigree set ranking (planner/filigree-set-ranking.ts) orders the sets that real builds
 * run: tools/build-stats/forum-filigree-builds.json, transcribed from forum build posts. Skipped
 * unless FILIGREE_EVAL_REPORT names a file to write the report to. From site/:
 *
 *   FILIGREE_EVAL_REPORT=$PWD/../tools/build-stats/filigree-report.local.json \
 *     npx ng test --watch=false --include src/app/suggestion-eval/forum-filigree.spec.ts
 *
 * Each build tracks its role's affixes, its main stat, its elements' spell power and any goals of
 * its own, with no gear equipped. A set counts as chosen when the build slots enough of it to reach
 * its first bonus. Many builds reach a 2-piece bonus only through a pair of raid filigrees taken
 * for their +2 to a stat, so the report also scores the sets of 3 or more pieces alone: the sets
 * a build commits to.
 */
import { TestBed } from '@angular/core/testing';
import { readFileSync, writeFileSync } from 'node:fs';

import { Affix } from '../affixes/affix';
import { AffixService } from '../affixes/affix.service';
import { expandTrackedAffixNames } from '../affixes/tracked-affix-family';
import { FiligreeDbService } from '../gear/filigree-db.service';
import { GearDbService } from '../gear/gear-db.service';
import { makeFiligreeSetNeedLookup, rankFiligreeSets } from '../planner/filigree-set-ranking';

const REPORT_FILE = process.env['FILIGREE_EVAL_REPORT'];

interface ForumBuild {
  source: string;
  title: string;
  kind: 'loadout' | 'recommendation';
  role: string;
  mainStat: string | null;
  elements?: string[];
  extraGoals?: string[];
  sets: Record<string, number>;
}

interface Corpus {
  roles: Record<string, string[]>;
  builds: ForumBuild[];
}

interface Totals { builds: number; chosen: number; rankSum: number; inTopK: number; reciprocalSum: number }

const emptyTotals = (): Totals => ({ builds: 0, chosen: 0, rankSum: 0, inTopK: 0, reciprocalSum: 0 });

/** Adds a build whose chosen sets rank `ranks`. */
function count(totals: Totals, ranks: number[]) {
  totals.builds++;
  totals.chosen += ranks.length;
  totals.rankSum += ranks.reduce((sum, rank) => sum + rank, 0);
  totals.inTopK += ranks.filter(rank => rank <= ranks.length).length;
  totals.reciprocalSum += ranks.reduce((sum, rank) => sum + 1 / rank, 0);
}

function summary(totals: Totals) {
  return {
    builds: totals.builds,
    chosenSets: totals.chosen,
    meanRank: totals.rankSum / totals.chosen,
    /** Of a build's K chosen sets, the share in the ranking's top K. */
    topKShare: totals.inTopK / totals.chosen,
    meanReciprocalRank: totals.reciprocalSum / totals.chosen,
  };
}

describe.skipIf(!REPORT_FILE)('filigree set ranking against forum builds', () => {
  it('reports where each build\'s chosen sets rank', () => {
    const corpus = JSON.parse(readFileSync('../tools/build-stats/forum-filigree-builds.json', 'utf8')) as Corpus;
    TestBed.configureTestingModule({});
    const gearDb = TestBed.inject(GearDbService);
    const filigreeDb = TestBed.inject(FiligreeDbService);
    const affixSvc = TestBed.inject(AffixService);
    const flatten = (affixes: Affix[]) => affixSvc.flattenAffixGroups(affixes, true);
    const setCount = filigreeDb.getSetNames().length;

    const overall = emptyTotals();
    const committed = emptyTotals();
    const byRole = new Map<string, Totals>();
    const rows = [];
    const unknownGoals = new Set<string>();
    for (const build of corpus.builds) {
      const goals = new Set([
        ...corpus.roles[build.role],
        ...(build.mainStat ? [build.mainStat] : []),
        ...(build.elements ?? []).map(element => `${element} Spell Power`),
        ...(build.extraGoals ?? []),
      ]);
      for (const goal of goals) {
        if (gearDb.getBestValueForAffix(goal) <= 0) {
          unknownGoals.add(goal);
        }
      }
      const tracked = expandTrackedAffixNames(goals, affixSvc);
      const needFor = makeFiligreeSetNeedLookup(gearDb, name => tracked.has(name), () => false, () => 0);
      const order = rankFiligreeSets(filigreeDb, flatten, needFor);
      const chosen = Object.entries(build.sets)
        .filter(([set, pieces]) => pieces >= Math.min(...filigreeDb.getAllSetTiers(set).map(tier => tier.threshold)))
        .map(([set]) => set);
      const ranks = chosen.map(set => order.indexOf(set) + 1);

      const role = byRole.get(build.role) ?? emptyTotals();
      byRole.set(build.role, role);
      count(overall, ranks);
      count(role, ranks);
      count(committed, chosen.filter(set => build.sets[set] >= 3).map(set => order.indexOf(set) + 1));
      rows.push({
        title: build.title,
        role: build.role,
        chosen: Object.fromEntries(chosen.map((set, i) => [set, ranks[i]])),
        top: order.slice(0, Math.max(5, chosen.length)),
      });
    }

    writeFileSync(REPORT_FILE!, JSON.stringify({
      sets: setCount,
      overall: summary(overall),
      committed: summary(committed),
      byRole: Object.fromEntries([...byRole].map(([role, totals]) => [role, summary(totals)])),
      unknownGoals: [...unknownGoals],
      builds: rows,
    }, null, 1));
    expect(overall.builds).toBe(corpus.builds.length);
  });
});
