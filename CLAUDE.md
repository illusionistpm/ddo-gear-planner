# Working in this repo

Notes for anyone (human or agent) changing this codebase. Only things that are
non-obvious or have caused real bugs - the rest is discoverable from the code.

## Layout

- `site/` — the Angular 22 planner app (projects `site` and `admin`).
- `site/netlify/edge-functions/` — the link-preview Edge Function, run by Netlify on Deno. Netlify deploys every top-level file there as a function, so its tests live in `site/netlify/tests/` (`npm run test:edge`).
- `worker/` — Cloudflare Worker API: saved builds, short links, auth, friends' live shopping lists (a Durable Object per build, `worker/src/live.ts`), and shopping lists of several builds (the site's `/list/:shortId`, called groups in the code and API: a Durable Object per group; `routes/groups.ts`).
- `data-builder/` — Python scrapers that regenerate `data/*.json`.
- `data/` — the generated game-data JSON. Build-time input only: the site imports it via the `@data/*` alias (`site/tsconfig.json`) and it is bundled into JS chunks, never served as raw files.
- `wiki-snapshot/` — the ddowiki pages `data/` is built from, committed. See "Game data" below.
- `shared/constants.json` — values both the site and worker must agree on
  (blob size limits, per-user build caps). Change them **here**, not in either
  copy; see `shared/README.md`.
- `tools/visual-diff/` — before/after screenshot harness for changes that
  should look identical. See its README.
- `tools/ddobuilder-names/` — generates the map Copy for DDOBuilder writes
  DDOBuilder's augment and filigree names from, out of a DDOBuilder checkout.
  See its README.

Inside `site/src/app/`, non-component files are grouped by area:

| Folder | Holds |
|---|---|
| `gear/` | the static game model: game data, items, crafting, augment slots, quests |
| `affixes/` | affixes, affix UI, availability, tracked-affix derivation |
| `planner/` | the user's in-progress plan: equipped gear, filters, owned gear, view state |
| `build/` | saved builds, build URLs and slugs, the URL codec, query params, guards |
| `shared/` | auth, analytics, theme, clipboard, perf tracing, a directive and a pipe |

Components keep their own folders. `app.module.ts`, routing, the root component
and `admin-link.component.ts` (named by path in `angular.json`) stay in `app/`.

## Verifying a change

From `site/`, all four:

```sh
npx ng test --watch=false   # Vitest under jsdom, a few minutes
npm run lint                # ESLint over both projects, plus the CSS-colour check
npm run build               # the site project
npm run admin:build         # the admin project - a separate build, easy to forget
```

What "green" means:

- **Zero failures**, and **zero `ERROR` lines in the test log.** The log is
  deliberately clean: a stray `ERROR` means a real problem (usually an async
  callback outliving its TestBed). Don't let that signal rot.
- **No worker crashes.** A `JavaScript heap out of memory` / `Worker forks emitted
  error` line means a file's later specs silently never ran - the pass count
  drops rather than anything failing. Compare the total against master's run.

`.github/workflows/pr-checks.yml` runs this gate (and the worker's and
data-builder's tests) on every PR and push to master, and fails on those log
lines as well as on the exit code. The Data Auto Updater runs the site build
and tests before it commits new data. Neither replaces running the gate
locally - a red check is just the backstop.

## Demo links in PRs

Netlify builds a deploy preview of every PR at
`https://deploy-preview-<PR number>--ddo-gear-planner.netlify.app` (the
`netlify/ddo-gear-planner/deploy-preview` status on the head commit says when
it's up; `netlify.toml`'s `ignore` skips it when nothing under `site/`, `data/`
or `shared/` changed). A PR that changes what the app does gets a **Try it**
section of links into that preview, each opening the state a change is about,
with the click to make named in the link text. The number exists only once the
PR does: open it, then add the links by editing its body.

- **A link can set only the URL**: a build, as the readable legacy query params
  (`?Helm=<item>&Ring1=<item>&tracked=<affix>&craft_0_slot=...`, as
  `tools/visual-diff/capture.py`'s `RICH_BUILD`/`SHOPPING_BUILD`), which load
  and are rewritten to `?b=`; and a view fragment, `#shopping-list` or
  `#crafting`. A build link skips the start page and the intro.
- **Not localStorage**, which the reviewer arrives without: a Trove import,
  ticks, dismissed hints. Say the step instead ("Load any TroveExport.csv").
- **Hints that need the player's own edit can't be linked into directly.** Link
  one step before - a build with every slot but one, say - and name the edit.
- **Check every link before posting**: `tools/demo-links/check.js` opens each
  in a fresh browser - against the preview itself (`--base`) once it's up and
  the session's network allows its host, else a local build of the same commit
  (`--serve`). An item or affix name that doesn't match `data/` exactly is
  dropped from the build without a word.

## Game data

`data/` is exactly what the parsers build from the committed `wiki-snapshot/`,
and PR Checks fails when it isn't. So:

- **A parser change ships with the `data/` it produces, in the same commit.**
  Run `python data-builder/build.py --offline`. It needs no network and doesn't
  touch `build-info.json`, so an unchanged parser reproduces `data/` byte for byte.
- **Resolve a conflict in `data/*.json` by rebuilding** on the merged tree, not
  by hand-merging.
- **A change to an affix's most common type needs two offline builds.** Essence
  Crafting takes its bonus types from the `data/items.json` already on disk,
  before the build rewrites it, so the first build leaves `essence-crafting.json`
  one step behind and PR Checks fails on the diff. Build until `data/` stops changing.
- **Only the nightly Data Auto Updater refreshes the snapshot** (`--clear-snapshot`),
  committing it together with the data built from it. It commits only when
  `data/` changes, so the snapshot can lag the wiki on content no parser reads
  yet. A parser that needs content already on a downloaded page waits for a run
  that commits. A parser for a page the snapshot doesn't download yet can't
  wait: the nightly never commits a page nothing reads. Add the download, run
  the Data Auto Updater with `workflow_dispatch` on your branch (off master it
  never commits), and take the page from the run's `data-preview` artifact,
  which carries snapshot pages the committed snapshot lacks or has an older
  copy of. Commit it unchanged, with the parser and its `data/`. A wiki edit
  that makes a parser raise can't be committed by the nightly either; the
  failed nightly uploads its `data-preview` (master uploads one only on
  failure), and its `fix-with-claude` job opens a fix PR from it, when the
  repo has a Claude secret. New data that builds but fails PR Checks' data
  checks is committed anyway, and gets a fix PR the same way: until that
  merges, every PR's `data-builder` check is red through no fault of its own.
- **Items and augments are read by two different parsers**, so a rule about what an
  effect is worth goes in `finalize_affix` (`parse_affixes_from_cell.py`), which both
  end in. In one parser alone it silently misses the other: "Riposte +6" gave +3 from
  an augment. `test_parser_checks.py` compares the two, and compounds with their tooltips.
- **"Universal" is its own stacking channel; an unqualified bonus isn't.**
  `Universal Spell Power` / `Lore` / `Critical Damage` are companions that stack
  with each element's bonus. A bare "+N Spell Power" (or "Spell Critical Damage")
  is a bonus to *each* element, which the data calls `Potency` (and `Spell
  Critical Damage`) - never map it to Universal. Likewise flat spell points
  (`Wizardry`, filigree's "Maximum Spellpoints") add, while "+N% Maximum Spell
  Points" is the multiplicative `Maximum Spell Points (%)`.
- **Never hand-edit `wiki-snapshot/`.** Pages are normalized on download
  (`normalize_wiki_html.py`) to the heading, `#mw-content-text` and `#catlinks`,
  which strips the per-request noise; a parser that reads anything else
  on the page finds it gone.

## Invariants worth knowing before you refactor

**Build URLs are a compatibility contract.** A `?b=...` payload is stored in D1
for every saved build and lives in every shared link. Changing what
`BuildUrlCodecService.encode` emits breaks links that already exist.
`build-url-codec.property.spec.ts` round-trips a few hundred generated param
records to catch that; treat a failure there as "you changed the wire format".
Game data is part of it too: a crafting option with no `name` travels as its
affixes' names and values (`CraftableOption.getParamDescription`), so a parser
fix that renames or revalues one orphans the builds that chose it unless it adds
a `LEGACY_PARAM_DESCRIPTIONS` entry - or, when the old value depends on the ML
(an Essence Crafting progression), per-option legacy descriptions, as
`EssenceCraftingService` does for elemental resistance. No spec catches that;
diff the unnamed options' descriptions before and after.

**Query-param keys belong to `build/build-param-keys.ts`.** It owns the fixed
key names, the `ml_<slot>` / `craft_<n>_<field>` builders and parsers, and the
list that decides whether a URL key is build data at all. A new param that
skips it will be dropped by the codec or leak into view state.

**View state rides in the URL fragment, never in query keys.** The shopping
list's `#shopping-list` (`build/shopping-list-link.ts`) lives there because the
codec never sees a fragment, so build URLs stay as they were.
The app's own URL writes keep it (`preserveFragment`, `urlFragmentOf`); a new
one must too. And never read the route path with `router.url.split('?')` - a
fragment with no query string lands in the last segment. Use `routePathOf` /
`routeSegmentsOf` (`build/build-route.ts`).

**Undo and redo are steps through browser history.** Every edit pushes an
entry, stamped by `EditHistoryService` with its place in a run of edits; a
change the app makes *on arriving* at a URL (the Basic package a bare `/`
starts with) must go through `QueryParamsService.replacingUrl`, or Back and
undo land on the bare URL, which re-applies the change and pushes again -
a Back trap that also wipes out redo. A `replaceUrl` navigation made outside
`QueryParamsService` drops the stamp, which only switches undo off there.

**A fresh build's URL is held until the player edits.** On a bare `/`,
`QueryParamsService.holdUntilFirstEdit()` keeps the Basic package (and any
other write inside `replacingUrl`) out of the address bar; the first write
outside it pushes the whole build. The start page (`/start`, `start/`) sets a
build up in the planner's services under `holdingUrl()` and reaches the URL
only through `navigateToBuild()`. `startRedirectGuard` sends only the page
*load* of a bare `/` to `/start`; the app's own navigations to `/` mean the
planner, so "start a new build" must go through `startNewBuild`, which also
forgets the last setup's answers. The goals bar's Change setup opens the same setup on the
current build (`NewBuildService.editBuild`): it keeps the gear and the goals the
answers can't express, and Cancel restores the build from a blob taken at the
start.

**`Craftable`'s selection strings travel in those URLs**: `"System: Option"`, or
`"System (empty)"` for a system chosen with nothing in it yet. `craftable.spec.ts`
pins every shape. Item copies use `Craftable.clone()` - don't route copies back
through the string form.

**The suggestion scorer fills crafting slots itself**, outside `Item`, so
a rule `Item` applies only in the UI (`isCraftingSlotOpen`, `isOptionAllowed`)
doesn't reach it. That put every Legendary Alchemical weapon at the top of
endgame suggestions: three augment slots counted where one opens. Such rules
live in `CraftingRules` (`planner/suggestion-scorer.ts`), which the harness's
`fillCrafting` shares; a new one goes there too.

**An empty equipment slot is `null`.** It used to be a truthy `Item` with no
name, distinguished by `isValid()`, which caused four separate bugs. The
placeholder and `isValid()` are gone; `EquippedService` stores `Item | null` and
the compiler enforces the check. Don't reintroduce a sentinel object.

**Bootstrap is loaded globally**, from `angular.json`'s styles array, and its
reboot carries `[hidden] { display: none !important }`. Nothing short of
`!important` overrides it, so any rule that reveals a `[hidden]` element needs
its own - which is why `.planner-tab-panel`'s ultrawide rule has always had one.
A rule without it fails silently: the selector matches, the media query matches,
and the element stays hidden. The `col-*` grid classes are Bootstrap's too, and
they are media-queried on the **viewport**, which is wrong for anything sitting
in a narrower column - that was the equipment grid's "cards get tiny before a
column drops" bug. The grid is intrinsic now (`--gear-card-min`); don't
reintroduce `col-sm-*`/`col-md-*`/`col-lg-*` for layout.

**Popups in `<body>`** - the crafting and filigree pickers, a filigree set's
Auto fill menu, the colors key, the gear's sets menu (their ngbDropdown
`dropdownClass` wrappers) and an affix's details popover
(`.affix-details-popover`) - sit at `z-index: 1300`: above the suggestion drawer
(1210), the item preview (1220), the undo strip (1250) and the dialogs (1290).
Lower, they open behind the drawer and look like nothing happened; the details
popover shipped at 1200 and did.

**A tap outside a popup closes it and goes no further.** ngbDropdown's
`autoClose="outside"` lets that tap through to whatever is underneath (another
picker, a drawer's chip), so every popup also puts a layer under itself that
takes it. A popup in `<body>` raises `TapShieldService` (1299, just under the
popups) from its `openChange`; a popup inside the page renders
`<app-menu-backdrop>` in its `@if`, above which it needs its own z-index. A
backdrop inside the page sits in its ancestors' stacking context, so a popup
whose ancestors are below the top bar (1100) belongs in `<body>` - the sets menu
was in the sticky jump bar and let clicks on the top bar through. Both register
with `CloseRequestService`: that's what closes the popup, rather than a drawer
under it, on the back gesture, keeps page shortcuts out of its way, and holds
back the What's new card. A new popup without either breaks all three.

**Colours live in `site/src/styles.css` as tokens**, defined per theme. Never put
a colour literal in component CSS: a hardcoded value is a light-mode colour that
silently leaks into dark mode, which is exactly the bug the token sweep removed
from ~97 places. When you need a colour:

1. Look for an existing token — there are ~160, most of them semantic
   (`--danger-color`, `--surface-elevated-color`, `--selected-row-bg`).
2. If none fits, add one to **both** `:root` and `:root.dark-theme`, named for
   what it means rather than what it looks like (`--chip-eliminated-bg`, not
   `--grey-400`). For a translucent tint of an existing colour, use the
   `rgba(var(--primary-color-rgb), 0.1)` pattern.
3. Don't add a `:host-context(.dark-theme)` block to a component; put a
   `:root.dark-theme ...` rule in `styles.css` instead, as the shared slot-header
   button rules do.
4. Verify with `tools/visual-diff` if the change is meant to look identical.

`npm run lint` enforces this: `site/tools/check-css-colors.js` fails on a hex,
`rgb()`, `hsl()` or named (`red`) literal in component CSS. It allows `var(--token)`,
`rgba(var(--token-rgb), a)`, and the deliberate `rgba(255,255,255,...)` overlays
on filled buttons - the only literals left in the tree.

## Angular specifics that have bitten us

- **`trackBy` functions run unbound** - a `this.` reference inside one throws at
  render time. One such change broke 16 specs in a single commit.
- **No `@HostListener('document:...')` on a component that repeats.** Under
  zone.js each document listener is its own change detection pass, so one per
  affix name made a tap in the filigree set list check the whole page 258 times
  (seconds on a phone). Listen only while open, from one place, as
  `TapTooltipPanelComponent` does for outside clicks.
- **`OnPush` components** here mutate state from async callbacks, so they call
  `cdr.markForCheck()` explicitly. Keep that up in new async paths.
  Except in a `ResizeObserver` callback: zone.js doesn't patch it, so
  `markForCheck()` there schedules no render and the change waits for the next
  click or hover. Call `detectChanges()`. The stats charts overflowed their
  cards at a fallback width until hovered because of this.
- **`AppModule` is eager**: everything it declares or imports lands in the
  initial bundle, so a dependency one feature needs (drag-drop, for the
  shopping list's Arrange mode) would cost every page load. Put it in a
  standalone component loaded with `import()` and `ngComponentOutlet`, as
  `ShoppingListComponent.startArranging` does - and check the production
  build's initial total before and after.
- **An on-demand `import()` goes through `AppUpdateService.loadOnDemand`.**
  Players keep a tab open for days across deploys, and Netlify answers a
  deleted chunk with `index.html`, so a bare `import()` of a lazy component
  fails in that tab and the click silently does nothing. The wrapper returns
  null (back out), and offers a reload when a newer deploy is live.
- **GA page views are the app's own** (`PageViewTracker`, one per route path;
  `send_page_view: false` in `index.html`, and enhanced measurement's history
  page views off in GA). Every edit is a history entry, so GA's own counted
  each one as a page view.
- Specs that drive a component **through its rendered DOM** survive refactors of
  the component's internals; specs that call its methods do not. Prefer the
  former when the point is to pin behaviour before changing structure.

## Specs run under Vitest + jsdom

Tests are `@angular/build:unit-test` with the Vitest runner, not a browser.
Things that behave differently from the Jasmine/Chrome days, and cost real time:

- **`fakeAsync` and `waitForAsync` don't work** - zone.js only wires up its
  ProxyZone for Jasmine/Jest/Mocha, so they throw "Expected to be running in
  'ProxyZone'". Use `async` specs; wait on router work with
  `TestBed.inject(ApplicationRef).whenStable()`.
- **`src/test-setup.ts` is load-bearing**, not boilerplate. It stubs game data,
  the layout APIs jsdom lacks (`ResizeObserver`, `Range` rects), and has a
  `beforeEach` that yields to the event loop. Vitest runs synchronous specs
  back to back without one, so a timer a spec's services leave behind pins
  that spec's service graph until the file ends. Vitest 5 still does this:
  removing the yield took effects-table's worker from ~1.4GB to ~2.5GB and
  got workers OOM-killed (`SIGKILL`, `Worker forks emitted error`) in the
  full run. Keep it.
- **A timer chain that reschedules itself outlives that one yield** and pins its
  spec's whole service graph (~40MB with game data; ~550MB before crafting
  options were shared) until it finishes. A
  root service that starts one must cancel it in `ngOnDestroy`, which TestBed
  teardown calls, as `EquippedService`'s availability warmup does. Symptom: a
  spec file dies of heap exhaustion only once it has enough specs.
- **A focused run (`ng test --include <spec>`) of a component spec fails to
  compile** with "is not a known element" / "No pipe found" unless the run
  also includes a spec that imports `AppModule` (`goals-label.component.spec.ts`
  is a cheap one): the NgModule otherwise isn't in the program, and the
  build type-checks every NgModule component against nothing. Pure specs
  don't need it.
- **Set the level range only after `GearDbService` exists.** Constructing it
  sets the filters' max level, which resets the range to 1-36, so a
  `filters.setLevelRange(...)` made before the first `inject(GearDbService)`
  silently doesn't apply. That put a whole run of the suggestion harness
  (`src/app/suggestion-eval/`) at the wrong levels.
- `vi.spyOn` calls through by default, where Jasmine's `spyOn` stubbed
  (returned `undefined`). A spy that must not run the real method needs
  `.mockReturnValue(...)`.
- `toContain` is `===`; use `toContainEqual` for objects. `vi.fn()` mocks of a
  class need a cast (`as unknown as MockedObject<T>`).
- The unit-test builder takes its polyfills from the `build` target and only
  loads `zone.js/testing` if `"zone.js"` is listed there literally. It is, so
  don't move it behind a polyfills file again.

## Conventions

- Commit messages: say plainly when a commit changes behaviour, and why.
- **What's new (`site/src/whats-new.html`) is for new features and fixes for
  serious issues**, which add an entry in the same PR: at the very top, with a
  `data-date` and a bold title. The planner's "New since your last visit" card
  shows each player the entries above the newest one they were shown, so one
  added lower down is never seen. UI tweaks and ordinary bug fixes get no entry
  by default; when it's unclear which a change is, ask before adding one.
  A new, renamed or removed capability also updates `site/src/about.html`, the
  plain-HTML page crawlers and research tools read to learn what the planner
  does; a stale claim there is how they got it wrong.
- **Player-facing copy is American English** - color, gray, leveling, labeled,
  canceled, -ize. The code's comments and identifiers are largely British, so
  copy written next to them drifts British; don't take them as the model, and
  don't rename them for it. `npm run lint` (`site/tools/check-static-pages.js`)
  checks the static pages and templates against a list of British spellings.
- No attribution trailers in commits.
- Tests that pin current behaviour ("characterization tests") are committed
  **before** the refactor they guard, so a revert keeps them.

## Keeping this file current

Add to it when you solve something that cost you real time, in the same commit
as the fix. The bar, because every line here is loaded into context at the start
of every session:

- it cost time twice, or caused a defect, **and**
- it is not discoverable by reading the code or running the gate.

"Angular works like X" doesn't qualify; "this repo's `trackBy` change broke 16
specs because those functions run unbound" does. **Delete entries that go
stale** — guidance that is no longer true is worse than none. This file was written after
a large cleanup branch; if something here contradicts the code, the code wins,
and the entry should be fixed or removed.
