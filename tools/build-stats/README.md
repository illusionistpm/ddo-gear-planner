# Build stats

What people actually do with the planner, from the saved builds and share
links in D1, and how well the slot suggestions predict it. Two steps:
export (needs Cloudflare access), then analyse (runs locally, offline).

## 1. Export

From the repository root, once `npx wrangler login` has been done in `worker/`:

```sh
node tools/build-stats/export-builds.mjs            # or --no-names to drop build names
```

That writes `tools/build-stats/builds.local.json` (gitignored): each saved
build's blob, name and timestamps, plus share links whose gear no saved build
has. Owners become `u1`, `u2`, ...; emails, display names and user ids are
never read. Build names are kept by default because they often say the class
(useful for grouping later); pass `--no-names` if you'd rather not.

## 2. Analyse

From `site/`:

```sh
SUGGESTION_EVAL_BUILDS=$PWD/../tools/build-stats/builds.local.json \
SUGGESTION_EVAL_REPORT=$PWD/../tools/build-stats/report.local.json \
  npx ng test --watch=false --include src/app/suggestion-eval/real-builds.spec.ts
```

This loads each build into the planner the way its link would
(`src/app/suggestion-eval/real-builds.spec.ts`) and writes an aggregate
report - no names or blobs, so it's safe to share:

- **corpus**: builds decoded, owners, how many are "finished" (9+ slots filled),
  level ranges, how many affixes people track;
- **trackedAffixes / bundles**: what people track;
- **sourcesByAffix / sourceTotals**: for every tracked bonus type a finished
  build covers (3/4 of best or more), where the value comes from - the item's
  own affix, an augment by gem colour, a Sun or Moon gem, another crafting
  system, a set bonus, or non-gear;
- **needCoverage**: per tracked bonus type, how often finished builds cover it -
  low numbers are the needs people want and can't fit;
- **artifactProfaneStrategies / sunMoonSlots**: whether builds take Artifact and
  Profane bonuses from Sun/Moon gems, a set, both or neither;
- **topItemsBySlot / topSets**;
- **leaveOneOut**: for each filled slot of a finished build, empty that slot and
  rank its candidates by each scorer; record where the item the player chose
  lands (mean rank, MRR, hit@1/5/20), overall and per slot.

Leave-one-out is the slow part (every candidate of every slot of every build,
for each scorer). Options, all environment variables:

- `SUGGESTION_EVAL_MIN_ML=28` keeps only builds whose equipped items have a
  median level of 28 or more (the endgame); `SUGGESTION_EVAL_MAX_ML` caps it.
- `SUGGESTION_EVAL_KEEP=3` ranks each slot with only 3 of the build's other
  items equipped (the same pick every run) and the rest empty: a build in
  progress, where leave-one-out is one item from done. A run's heap grows
  faster this way; use 8 shards, 4 at a time, under the 2 GB cap.
- `SUGGESTION_EVAL_SAMPLE=100` limits leave-one-out to the first 100 finished
  builds. The other statistics still use every build.
- `SUGGESTION_EVAL_POLICIES="live getScore|planned artifact"` limits the
  scorers, by name substring, several separated by `|`; `=app v2` matches
  that name exactly.
- `SUGGESTION_EVAL_LOG=<file>` appends a line per leave-one-out build, to
  follow a long run.
- `SUGGESTION_EVAL_SLOTS=Helm|Cloak` ranks only those slots, and
  `SUGGESTION_EVAL_DETAIL=1` (with a log) logs where each player's item
  ranked and each scorer's top 3. `SUGGESTION_EVAL_SPLIT=1` adds the app
  scorer's top 25, each with its score without crafting slots.
- `SUGGESTION_EVAL_SHARD=k/n` ranks only every nth build from the kth, so n
  processes can split the work (the machine needs a core each). Merge their
  reports with `python3 tools/build-stats/merge-loo.py shard-0.json shard-1.json ...`.
  100 endgame builds and three scorers took about 25 minutes over 3 shards.
  Cap each shard's heap when running several:
  `NODE_OPTIONS=--max-old-space-size=2048`. Uncapped, V8 lets each one grow
  toward its ~4 GB default before collecting, and four shards on a 16 GB
  machine got one killed ("Worker exited unexpectedly", with no
  out-of-memory message). Capped, four shards peaked at 7 GB together. The
  progress log (`SUGGESTION_EVAL_LOG`) records the heap per build.

Caveat for leave-one-out: players who followed the suggestions will have
picked what the live scorer ranked well, which flatters it. Compare scorers
per slot, and weigh builds whose tracked list and gear disagree with the
suggestions (the hand-picked ones) as the more telling.

## Gear lists

Builds posted as text (forum guides) can be ranked the same way:
`src/app/suggestion-eval/gear-lists.spec.ts` reads lists of `{ name, items:
{ slot: item name }, packages, spellpower, extra }`, equips each at level
28-34 with those bundles tracked, and writes them in the export format above.

```sh
SUGGESTION_EVAL_GEAR_LISTS=lists.json SUGGESTION_EVAL_GEAR_LISTS_OUT=builds.json \
  npx ng test --watch=false --include src/app/suggestion-eval/gear-lists.spec.ts
```

## Stat totals

Some stats are worth less per point the more a build already has: +1 Melee
Power is +1/(100+T) of damage at a total of T. `src/app/suggestion-eval/totals-model.ts`
weights those stats by best/(100+T), with T the measured p10/p50/p90 endgame
total for the build's role. The totals come from DDOBuilder forum exports of
level 30+ characters with gear on, from forums.ddo.com's build subforums
(2026-12: 66 with a full gear list, 131 with 2000+ HP; ranged power and
doubleshot rest on 6 builds).

`src/app/suggestion-eval/total-sensitivity.spec.ts` (`SUGGESTION_EVAL_TOTALS=1`)
fills a build at each level and judges each under the others' weights; the
`app v2, totals pNN` scorers run in leave-one-out like any other
(`SUGGESTION_EVAL_POLICIES='=app v2|totals'`).

What it found, 2026-12, so that nobody re-runs it expecting more:

- **Synthetic**: assuming p10 instead of p90 totals changes the first pick in
  8-17% of slots, but costs at most 2% of build value - the size of the greedy
  fill's own noise.
- **Leave-one-out on 126 hand-picked builds** (forum export and DDO BuildHub gear
  lists, encoded with `gear-lists.spec.ts` at levels 28-36): MRR 0.15 for today's
  weights and for every totals level; hit@20 44% today, 42-43% with totals.
- **Leave-one-out on 680 endgame saved builds** from D1 (8,863 slot rankings):
  MRR 0.34 today, 0.33-0.34 with totals; hit@20 74% today, 73% with totals.
- So a player's own totals would make the planner's displayed totals right, but
  wouldn't measurably improve suggestions. The bigger lever is the exchange rate
  between stat categories (damage % against Strength against PRR), which totals
  don't give.

## The synthetic harness

`src/app/suggestion-eval/suggestion-eval.spec.ts` needs no export. It
simulates a player filling an empty level 28-34 build from the suggestions,
for four tracked-affix profiles. Each build takes exactly one minor artifact,
chosen as its own decision. The harness fills every crafting slot greedily and
reports total value (each affix's values summed over its bonus types, as a
share of its best, times its weight - the live scorer's own objective). It
also reports which affixes are over-represented in each slot's top 20
suggestions, artifacts left out.

```sh
SUGGESTION_EVAL=1 SUGGESTION_EVAL_LOG=/tmp/eval.log \
  npx ng test --watch=false --include src/app/suggestion-eval/suggestion-eval.spec.ts
```

Both specs are skipped in the normal test run unless their variable is set.

## Game-data scripts

These two read `data/*.json` only, with no export needed:

- `affix-sources.py data rows.json`: for each bonus type of the affixes in
  the common bundles, at level 28-34, which item slots carry it near its best
  value, which augment colours do (and in how many slots), and which sets.
  Each row is classed floating / Sun-Moon / slot-bound / limited / set-only.
- `artifact-profane-strategies.py data`: for four tracked profiles, how many
  tracked Artifact and Profane needs Sun/Moon gems alone cover, against each
  set plus gems in the gem slots it leaves free.
- `expert-check.py data`: compares an expert's priorities
  (`lominal-priorities.json`, transcribed from Lominal's "Gearing at cap"
  tables) with the data. For each effect he lists, it checks whether it's
  augmentable and how hard it is to find (by slots, as the planner does today,
  and by items), and where the data agrees with his colour code. The
  suggestion harness reads the same JSON to score builds by his tiers
  (critical 3, strong 2, filler 1) and to build profiles from his lists.
- `bundle-usage.py builds.local.json [--coverage report.json]`: how saved
  builds use the affix bundles. It compares each build with the bundles as
  they were when it was created (from git history; needs a full clone, not a
  shallow one). It reports, per bundle, what adopters drop, what they added by
  hand before the bundle had it, and what they add that no bundle has. With a
  real-builds report it also lists how often tracked affixes are actually
  covered.
