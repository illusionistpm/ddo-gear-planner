# Character totals from DDOBuilder: design

Status: design only, nothing built. Written against master at 39437c9 and
DDOBuilder V2 as in the owner's fork (illusionistpm/DDOBuilderV2 at f550f29).

## The idea in one paragraph

The player pastes DDOBuilder's output into the planner. The planner reads the
character's stat totals out of it (melee power, spell power, PRR, ...), takes
away what DDOBuilder's equipped gear gave, and keeps the rest as the
character's **non-gear baseline**. From then on it shows "your totals with this
gear" for whatever the planner has equipped: baseline plus the planner's own gear
totals, re-added up after every change. The baseline is saved with the build. Later,
the suggestion scorer can read it to weight stats whose worth per point depends on
the total (`best/(100+T)`).

The owner's goals: "helpful for people to know what their totals will be after
gear, and perhaps for better weights in the suggestion model". The sensitivity
harness (`site/src/app/suggestion-eval/total-sensitivity.spec.ts`, branch
`claude/quirky-goldberg-hqx9eg`) puts the second goal in proportion. Guessing
totals low vs high changes about 1 in 6 first picks, and costs at most about 1.6%
of build value. **The player-facing totals are the product. The weights are a
small bonus**, so this design doesn't shape anything around the scorer.

## Recommendation

1. **Build the forum-text path first.** It reads the Forum Export that every
   DDOBuilder version already makes, and the ~430 exports already posted on the
   forums. Separating gear from it is good for the stats gear adds to directly, and
   only approximate otherwise. The doc says which stats fall where and how the UI
   flags them.
2. **Then add a structured "Copy for planner" export to the fork, and offer it
   upstream.** It is JSON with gear and, for each breakdown, its non-item and item
   parts. DDOBuilder already keeps those parts apart (`BreakdownItem::m_itemEffects`
   vs `m_effects`/`m_otherEffects`), so the separation becomes exact, and item-stacking
   buffs can come across as Non-gear entries. Same paste box: the parser sniffs
   which format it was given.
3. **Store the baseline as a new build param** (`chartotals`), owned by
   `build-param-keys.ts`, with an explicit codec case. It holds derived numbers only,
   never the pasted text or the character name. It isn't stored as Non-gear entries:
   those compete with gear for bonus types, and a baseline doesn't.
4. **Show totals on the Build Goals tab**, not on the Non-gear card. The card's job
   is "bonuses gear competes with", and a stat sheet there would blur it. The card
   gets the import entry point. The totals strip and a "with character" figure go on
   the Build Goals panel.

---

## 1. User flow and UI

### Entry points

- **Non-gear card**: a second action in its header, "Import from DDOBuilder"
  (an icon button beside the existing `+`, with that label as its title). This is
  where a player already thinks about "what my character gets outside gear".
- **Build Goals tab**: when the build has no baseline, a single line at the top of the panel,
  "See your character's totals with this gear: paste from DDOBuilder". The line can be
  dismissed. Dismissal is per-viewer UI state, so it goes in localStorage like the
  other hints.
- **Start page (later, optional)**: "Starting from a DDOBuilder build?" A pasted
  export with a gear list could seed the gear as well as the baseline. That's the
  gear-import piece below. It's useful on its own, but this design doesn't depend on it.

### The import dialog

It's a lazy-loaded standalone component (`import()` + `ngComponentOutlet`, as
`ShoppingListComponent.startArranging` does), so the parser and mapping tables
stay out of the initial bundle (CLAUDE.md: `AppModule` is eager).

```
┌ Import from DDOBuilder ─────────────────────────────────────────────┐
│ In DDOBuilder: File ▸ Forum Export, tick "Weapon Damage", "Spell     │
│ Powers" and "Gear", then Copy. Paste it here.                        │
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │ [font=courier]                                                   │ │
│ │ Character name: …                                                │ │
│ │ Classes: 20 Sorcerer, 10 Epic, 4 Legendary                       │ │
│ └──────────────────────────────────────────────────────────────────┘ │
│ Your paste stays in this browser. Only the numbers below are saved   │
│ with the build. The character name isn't.                            │
│                                                                      │
│ Found: Level 34 · Sorcerer · stats · spell powers · gear (13 items)  │
│ Not found: weapon damage (tick it in DDOBuilder to see melee power)  │
│                                                                      │
│ Gear DDOBuilder had equipped        matched as                       │
│  Helm     Mask of Fire              ✓ Mask of Fire                   │
│  Trinket  Legendary Vorpal …        ⚠ not found  [pick an item ▾]    │
│           Blue Augment: Sapphire of… ✓ Sapphire of Spell Power +…    │
│                                                                      │
│ ☐ Also equip this gear in the planner (replaces your current gear)   │
│                                                [Cancel] [Import]     │
└──────────────────────────────────────────────────────────────────────┘
```

- It parses as the player types (debounced), so "Found / Not found" is live.
- **No gear list?** The import still works. Every total is "as DDOBuilder showed
  it, with its gear", and the UI says so (see §6, "When it can't be separated").
- The **"Also equip"** box is off by default. It's the gear-list import (§5) used
  as a build loader. With it on, the import is one edit, one undo step.
- On Import, the dialog writes the baseline (one history entry, so Undo removes
  it), closes, and switches to the Build Goals tab with the strip open.

### What is shown: the Build Goals tab

A **Character totals** strip sits at the top of `#affixesPanel`, above
`app-effects-table`. It's collapsible, and the collapsed state is localStorage view
state.

```
┌ Character totals · Level 34 Sorcerer · from DDOBuilder, Dec 12 ────────┐
│                      DDOBuilder   with this gear   change              │
│ Fire Spell Power          1,148            1,214     +66               │
│ Fire Crit Chance            41%              44%      +3               │
│ Fire Crit Damage           +95%             +95%       –               │
│ PRR                         112              131     +19               │
│ MRR                      94/100           100/100     +6 (capped)      │
│ Dodge                    17%/25%          19%/25%     +2               │
│ Fortification              154%             154%       –               │
│ Hit Points                 1,906           ~1,950    ~+44   ⓘ approx.  │
│ Charisma                     78               80      +2               │
│ ⚠ 1 item DDOBuilder had equipped wasn't recognized: totals its         │
│   bonuses touch may read high. [Fix]                                   │
│                                            [Update from DDOBuilder] [×] │
└─────────────────────────────────────────────────────────────────────────┘
```

- **Which rows show by default**: the stats the build tracks (its goals), plus
  the defensive header stats (HP, PRR, MRR, Dodge, Fort), which every build cares
  about. "Show all" expands to everything parsed. A caster's strip shows the
  elements it tracks spell power for, not all 16.
- **"DDOBuilder"** is the total as pasted, kept for reference so the player can see
  the import was read right. **"with this gear"** is baseline + the planner's gear.
  **"change"** is the difference.
- **Approximate rows** (§6) get an `ⓘ` with the reason, such as "Constitution changes
  HP, and the planner doesn't model how much". Rows that can't be separated at all
  (no gear list) show the DDOBuilder number only, with "with this gear" as `–`.
- **Effects table**: each tracked affix row whose affix has a baseline gets a small
  "with character: 1,214" under its gear total. This is the same number as the
  strip, shown where the player is already looking at that affix's bonus types. It's
  the cheapest place to see it without opening the strip.
- **Compare page**: later, a "with character" line when both builds carry a
  baseline. It's out of scope for the first cut.

### Why not the Non-gear card

The Non-gear card holds `ExternalAffixEntry` values: one affix, one bonus type,
something gear *could* provide but the player gets elsewhere ("Greater Heroism",
Competence). Those enter the stacking rules (`valuesForAffixType`) and count as
covered needs in the suggestion scorer. A baseline is the opposite kind of thing.
"300 Melee Power from enhancements and destinies" stacks with everything, and
gear can't replace it. Writing it into the card would make the scorer treat Melee
Power as covered, and bury the card's real entries under a stat sheet. So the card
only gets the entry point. The fork path (§3) does fill the card with the real
item-stacking buffs it finds, which is exactly what the card is for.

---

## 2. Which stats, mapped to the planner's affixes

The paste is keyed by DDOBuilder's labels. The planner's totals are keyed by affix
name (`affixTotal(view, affixSvc, rules, name)` in `affixes/build-totals.ts`, which
works over any `BuildView`). The mapping is a static table in the importer. A spec
checks that every planner name in it is a name `AffixService` knows, as with the
DDOBuilder names check.

**"Universal" is its own stacking channel** (CLAUDE.md). DDOBuilder's per-element
spell power total already includes universal spell power. The planner keeps
`Fire Spell Power` and `Universal Spell Power` as separate affixes that stack.
So a row's gear part is the **sum of the element's channel and the universal
channel**: `affixTotal('Fire Spell Power') + affixTotal('Universal Spell Power')`.
The same goes for lore (`Fire Lore` + `Universal Spell Lore`) and crit damage
(`Fire Intensity` + `Universal Spell Critical Damage`). The baseline is stored per
element as one number. It doesn't need splitting by channel, because only the
gear side is re-added up. Never map a DDOBuilder per-element number onto `Universal …`,
and never map one onto `Potency`. `Potency` is the group that gives *each* element
a bonus, and its members carry it already through `resolvesToAffix`.

| DDOBuilder label (section) | Planner affix(es) summed for the gear part | Separation |
|---|---|---|
| `Str:`…`Cha:` Final (header) | `Strength` … `Charisma` | exact |
| `PRR:` (header) | `Physical Sheltering` (+ the `Sheltering` group resolves in) | exact for gear bonuses; armor-type PRR is approx. (§6) |
| `MRR:` `n` or `n/cap` (header) | `Magical Sheltering` | exact; show the cap DDOBuilder printed |
| `Dodge: n/cap` (header) | `Dodge` | exact; cap from DDOBuilder (gear can't raise it in the planner's data) |
| `Fort:` (header) | `Fortification` | exact |
| `SR:` (header) | `Spell Resistance` | exact |
| `+Healing Amp:` (header) | `Healing Amplification` | exact |
| `-Healing Amp:` (header) | `Negative Amplification` | exact |
| `Repair Amp:` (header) | `Repair Amplification` | exact |
| `HP:` (header) | `False Life` + Con × level | approx. (% multipliers) |
| `AC:` (header) | `Armor Class` | approx. (armor/shield base and Dex cap aren't affixes) |
| `Fortitude`/`Will`/`Reflex` (Saves table) | `Fortitude Save` etc. (`All Saves` resolves in) + `Resistance` | approx. when an ability changes |
| `Melee Power:` (Weapon Damage) | `Melee Power` | exact |
| `Ranged Power:` | `Ranged Power` | exact |
| `Doublestrike:` | `Doublestrike` | exact |
| `Doubleshot Chance:` | `Doubleshot` | exact |
| `Fortification Bypass:` | `Armor-Piercing` | exact (verify the name match on samples) |
| Spell Power table, "Base" column, per element | `<Element> Spell Power` + `Universal Spell Power` | exact |
| Spell Power table, "Critical Chance" | `<Element> Lore` + `Universal Spell Lore` | exact |
| Spell Power table, "Critical Multiplier" | `<Element> Intensity` + `Universal Spell Critical Damage` | exact; column semantics to verify (below) |

The element names need a table of their own, because DDOBuilder and the planner
name some elements differently:

- Electric is `Lightning Lore` / `Lightning Intensity`.
- Cold is `Ice Intensity`.
- Positive is `Healing Lore` / `Healing Intensity`.
- Negative is `Void Intensity`.
- Force/Untyped is `Kinetic …`.
- DDOBuilder prints "Light/Alignment" and "Force/Untyped" as single rows. Light/Alignment
  maps to the `Radiance …` compounds. The planner's compound handling gives the
  lowest of the parts, which is correct for a row DDOBuilder already merged.

Chaos has no planner affix, so its row shows DDOBuilder's number only. Build the
table from data, and let the spec fail on any name that `data/` stops having.

Parsed but not shown in v1: Strikethrough, off-hand chance, sneak attack,
helpless damage, energy resistances/absorption, tactical DCs, skills. The planner
has no gear affixes for some of these (Strikethrough, sneak attack dice), and
others need modelling the planner doesn't do. The parser should still read them
into its output, so a later version only has to add rows.

Two things to check against real samples before relying on them:

- **"Base" in the spell power table is the total.** The exporter writes
  `pBPower->Total()` under the heading "Base", so it's the full spell power, not a
  base value before bonuses.
- **"Critical Multiplier" is DDOBuilder's Spell Critical Damage breakdown**
  (`BreakdownItemSpellPower` over `Effect_SpellCriticalDamage`), printed as `(int)`.
  Confirm on samples whether it's the bonus percentage (+95) or includes the
  base, before mapping it onto `Intensity`.

---

## 3. The two input paths

| | Forum Export (text) | "Copy for planner" (fork, JSON) |
|---|---|---|
| Who can use it | everyone, any DDOBuilder V2, plus old forum posts | fork users, or everyone once upstreamed |
| Header stats | always present | always |
| Melee/spell power | only if the player ticked those sections | always |
| Gear list | only if ticked ("Gear" or "Simple Gear") | always, with slots, augments, filigree |
| Gear vs non-gear | the planner works it out (§6) | DDOBuilder says: per breakdown, non-item part and item effects by bonus type |
| Item-stacking buffs | invisible (they're inside the totals) | listed, so they can become Non-gear entries |
| Character level | from "Classes:" (sum of class levels) | explicit |
| Robustness | heuristic text parsing | versioned schema |
| Work | planner only | C++ in DDOBuilder + small planner side |

They coexist. One paste box, and the parser checks for `{"format":"ddobuilder-planner"` first.

### The fork's export (sketch)

It's a new menu command beside Forum Export ("Copy for DDO Gear Planner") that puts JSON on
the clipboard:

```json
{
  "format": "ddobuilder-planner",
  "version": 1,
  "builder": "2.0.0.95",
  "level": 34,
  "classes": [["Sorcerer", 20], ["Epic", 10], ["Legendary", 4]],
  "gear": [
    { "slot": "Helmet", "item": "Mask of Fire",
      "augments": [{ "slot": "Blue Augment Slot", "name": "Sapphire of Spell Power", "value": 60 }],
      "filigree": [] }
  ],
  "breakdowns": {
    "Fire Spell Power": {
      "total": 1148,
      "nonItem": 902,
      "itemEffects": [
        { "bonus": "Equipment", "value": 162, "source": "gear", "from": "Mask of Fire" },
        { "bonus": "Competence", "value": 30, "source": "buff", "from": "Greater Heroism" }
      ]
    }
  }
}
```

DDOBuilder already has what this needs:

- `Total()` is `SumItems(m_otherEffects) + SumItems(m_effects)` + the item effects
  after `RemoveNonStacking`, + percentages.
- `m_itemEffects` holds equipment effects *and* effects flagged `ApplyAsItemEffect`
  (buffs that stack like gear).
- `GetEffectValue(bonus, true)` already sums one bonus type over the stacking item effects.

So `nonItem` is the first two sums. `itemEffects` lists the surviving item effects,
each tagged with where it came from: `AddItemEffect` from equipped gear vs a
flagged feat, enhancement or buff. The tag is the one new piece of bookkeeping the
fork needs.

On the planner side:

- `nonItem` is the baseline.
- `source: "buff"` effects become **Non-gear entries** (affix, bonus type, value,
  label = `from`). The planner's own stacking then puts them against gear, as the
  card was built to.
- `source: "gear"` effects are thrown away. The planner re-adds up gear from its own
  equipped items.

Breakdown names map to affixes with the same table as §2. Percentage effects
(HP) stay approximate on this path too, unless the export also reports the
percentage separately. It can, as `percent` per breakdown, which is cheap to add.

Upstreaming matters. The planner's "Copy for DDOBuilder" already relies on
upstream PR 535 (augment lookup by name, DDOBuilder 2.0.0.88+), so there's a
precedent. Until it lands upstream, the fork path reaches few players. That's why
it's step 2, not step 1.

---

## 4. The forum-text parser

It's a pure function, `parseDdoBuilderExport(text): DdoBuilderImport`, in
`site/src/app/build/ddobuilder/`. It has no Angular and no game data: it returns
labels and numbers, and the mapping to affixes happens a layer up. That keeps it
testable with plain specs and free of TestBed.

### Normalization: what a paste can look like

DDOBuilder writes BBCode (format 0) or its own plain text (format 1,
`ConvertToPlainText`). Players then pass it through a forum, an editor, or a copy
from the rendered page. So before any section parsing:

1. **Unwrap.** Strip `[font=courier]`, `[code]`, `[SIZE=n]`, `[COLOR=…]`, `[HR]`,
   `[S]`, and the forum's own wrappers that posters add: `[SPOILER=…]`, `[QUOTE]`,
   `[INDENT]`, `[B]`/`[I]`/`[U]`. Case-insensitive, any attributes.
2. **Tables to rows.** Turn `[TR]` into a new line and `[TD]` into a tab. Also turn
   DDOBuilder's plain-text tables (`|cell|cell|` rows between `+---+` rules) into
   tab-separated rows. A copy from the rendered forum page arrives tab-separated
   already.
3. **Whitespace.** `FormatExportData` replaces every other space of a double space
   with U+00A0 to survive the forum. Map NBSP to a space, CRLF to LF, and squeeze runs
   of spaces. Older exports used `" ."` padding instead. Tolerate `label: . . 123`
   by allowing dots between label and number.
4. **HTML.** A paste from some browsers or editors comes as HTML. Read the text/plain
   clipboard flavor only, and if it still holds tags, strip them with
   `DOMParser`→`textContent`.

The parser **must not mistake the planner's own Forum Export** (`build/forum-export.ts`,
which also writes BBCode for the same forum) for DDOBuilder's. Detection keys off
DDOBuilder's fixed header labels, not off BBCode.

### Sections and anchors

Every section is optional and can be in any order: the exporter lets the player
reorder them (`m_SectionOrder`). So the parser **finds anchors, it doesn't walk
positions**:

| Section | Anchor | Reads |
|---|---|---|
| Header | `Classes:` and `Start Tome Final` | classes/level, race, 6 ability rows (base/tome/final), HP, PRR, MRR(`n/cap`), AC, Dodge(`n/cap`), Fort, SR, BAB, ±Healing Amp, Repair Amp, Unc Rng, Incorp, Displacement |
| Saves | `Saves:` | Fortitude/Will/Reflex (+ `vs …` sub-rows, `*` = no fail on 1) |
| Weapon Damage | `Weapon Damage` / `Melee Power:` | Melee Power, Doublestrike, Strikethrough, Fortification Bypass, Ranged Power, Doubleshot Chance, Sneak Attack |
| Spell Powers | a row of `Spell Power`, `Base`, `Critical Chance`, `Critical Multiplier` | per element: power, crit %, crit multiplier |
| Self and Party Buffs | `Self and Party Buffs` | buff names (used only to warn, §6) |
| Gear | `Equipped Gear Set:` | slot → item, augment lines, filigree lines, set lines (ignored) |

Header lines put two or three stats on one line (`Str: 18 2 52 HP: 1906
Displacement: 0%`), so match **label tokens anywhere on a line**, each followed by a
number. Don't split into columns. Labels are matched as whole tokens. `Fort:` (header)
and `Fortitude` (saves) are different, and `Incorp:` appears twice in the
template comment but once in output.

Character level is the sum of the numbers in `Classes:`
(`ComplexUIDescription`, "20 Sorcerer, 10 Epic, 4 Legendary"). Store it, because
HP per Con point needs it. If the line doesn't parse, ask for the level in the dialog.

### Versions and failure

- The format has no version marker. The parser's contract is "**read what you
  recognize, report what you didn't**". The result has `found: Section[]`,
  `warnings: string[]` (a header line with a missing stat, an unknown spell power
  element), and a `confidence` per section.
- **Minimum to import**: the header block, meaning at least `Classes:` and three of the
  ability rows. Anything less shows an error ("This doesn't look like a DDOBuilder
  Forum Export") with the instructions.
- **Fixtures**: synthesized, never forum posts (CLAUDE.md: don't commit forum
  posts). Write them by running the exporter's own logic: a small script that
  formats made-up numbers the way `ForumExportDlg.cpp` does, for format 0 and format 1,
  with sections reordered, with each wrapper, and with NBSP and dot padding. For
  coverage, run the parser over the ~430 crawled exports *locally* (not
  committed) and record counts: how many parse a header, how many have spell
  power, and which warnings come up most often. That number goes in the PR, not the repo.

---

## 5. Gear-list import (reverse name mapping)

The gear section gives, per slot:

```
Helmet        Mask of Fire                       Drops in: …
              <effect descriptions, up to ':'>   (full "Gear" only)
              Blue Augment Slot: Sapphire of Spell Power +60
              Colorless Augment Slot: +5 Diamond of Constitution   (configurable: value first)
              <set bonus name>                   (ignored: the planner recomputes sets)
              Filigree 3: Electrocution: Electric Spell Power(Rare)
              Sentient Weapon Personality: …
```

The pieces map like this:

- **Slots**: a fixed table. DDOBuilder's `InventorySlotTypeMap` names
  (`Helmet`, `Necklace`, `Ring1`, `Weapon1`, `Arrows`, …) map to the planner's
  slot keys. Slots the planner lacks (Arrows) are skipped without a warning.
- **Items** by exact name. "Copy for DDOBuilder" depends on items sharing names
  both ways, so the reverse holds as well. Before failing, also try with the "(Level N)" /
  "Legendary"/"Mythic" variant spellings normalized, and the planner's affix-synonyms
  style aliases. Where two planner items share a name (different MLs), pick by
  the build's level range.
- **Augments and filigree**: invert `ddobuilder-names.json`. That file maps the
  planner's option names to DDOBuilder's per crafting system. Inverting it gives
  DDOBuilder name → planner options, which is many-to-one for leveled augments
  (DDOBuilder has one "Sapphire of Dodge", the planner one per value). The printed
  `+value` or leading `+N` then picks the planner option with that value. If the
  value doesn't match, take the nearest lower value and warn. `tools/ddobuilder-names`
  can emit the inverse at the same time, or the client can invert at load. The file
  is already lazy-loaded by `DdoBuilderNamesService`, so inverting at load costs no
  new asset.
- **Mythic/Reaper slots** that DDOBuilder printed as "Empty augment slot" are
  ignored.

**Unmatched items:**

- **In the dialog**, each one gets a typeahead (the planner's item search,
  pre-filled with the closest names by edit distance on the slot's items), plus
  "it gives nothing I track". The choice is used for this import only.
  - With "Also equip" on, unmatched slots are left empty and listed afterwards in
    the undo strip text.
  - For the baseline, an item the player didn't resolve is treated as giving
    nothing. Its bonuses stay inside the baseline and are counted again if the
    planner equips something that gives the same. The strip carries a standing
    warning for this ("1 item wasn't recognized: totals its bonuses touch may read
    high. [Fix]"). Fix reopens the dialog from the stored list of unmatched names
    (§7), not from the paste, which isn't kept.
- **With the full "Gear" export**, an unmatched item's effect descriptions (up to the
  first `:`, e.g. "Fire Spell Power +162") could be read as affixes. That's a
  possible v2: the descriptions are truncated and their wording varies.
- **Unmatched augments or filigree** get the same treatment, one level down.
- **Analytics**: count unmatched names (the names only, which are game data, not
  player data) so the mapping can be fixed where it fails most. See §8.

---

## 6. Deriving the non-gear baseline

### The arithmetic

For each mapped stat, DDOBuilder's total is

```
T_ddob = N + Σ_bonusType max(gear_t, buff_t)  [+ percentage effects]
```

Here `N` is everything that always stacks (base, feats, enhancements, destinies, past
lives), and `buff_t` is the item-stacking buffs (Greater Heroism and similar) that compete with gear
inside a bonus type. In the planner, the Non-gear card's `value` entries are
exactly those `buff_t`, and `affixTotal` over a `BuildView` already adds up
`Σ_t max(gear_t, nongear_t)` the same way.

So, with `P(gear, nongear)` = the planner's own total for the mapped affixes
(summing channels as in §2):

```
baseline  N = T_ddob − P(DDOBuilder's gear, the build's Non-gear entries)
with gear   = N + P(the planner's gear, the build's Non-gear entries)
```

The two `P` terms are worked out by the same code. The first runs over a `BuildView`
made from the imported gear, as `planner/build-snapshot.ts` builds one for the
compare page. The second is the planner's live view. Using the same Non-gear entries
on both sides is what makes buffs cancel out correctly. If the player already
listed Greater Heroism on the card, the baseline doesn't double-count it.

The baseline is stored, not recomputed. Recomputing it would need the
DDOBuilder gear kept, and its `P` changes when game data changes. Store `N`.
If game data later revalues an item DDOBuilder had equipped, `N` stays as it was
when imported. That's right, because it describes the character, not the gear.

**A Non-gear entry changed after import** changes both `P` terms, but `N` is frozen
with the old one. Fix this by storing, with the baseline, the Non-gear
contribution that was subtracted (`P` split into its gear and non-gear parts is
available from `sourcesFor`). Then re-derive `N` when the entries change. Simpler
alternative: when the entries change, mark totals "may be stale, update from
DDOBuilder". Recommend the former, because it's a few lines once `sourcesFor`
is in hand.

### Per-stat separation status

Each stored stat carries one of four statuses:

- **exact**: gear adds to it directly, the formula above holds. This covers ability
  scores, melee/ranged power, doublestrike/shot, spell power, lore, crit damage,
  PRR/MRR bonuses, Dodge, Fort, SR, healing amp.
- **approximate**: gear changes something DDOBuilder derives from. The UI shows `~`
  and `ⓘ`, and the planner applies a first-order correction where it's cheap:
  - **HP**: False Life adds directly. Each Con point is about level/2 HP
    (Con modifier × level). HP percentage bonuses (DDOBuilder's `DoPercentageEffects`)
    then scale it. The ratio `T_ddob / pre-% total` isn't in the forum text, so
    treat the correction as unscaled and say so.
  - **Saves**: the change in the relevant ability modifier.
  - **AC**: Dex modifier under a max-Dex cap the planner doesn't know, plus armor and
    shield base AC that aren't affixes. Show the change in the `Armor Class` affix only,
    labeled "gear bonuses only".
  - **PRR**: armor type gives PRR scaled by BAB. Changing armor class (cloth→heavy)
    moves it in ways the planner can't see, so warn only when the armor slot's type
    changes.
- **unseparated**: the paste had no gear list. Show the DDOBuilder number with a
  `–` for "with this gear" and a single line: "Add DDOBuilder's Gear section to
  the export to see totals with this gear". The fallback "treat the planner's gear as what
  DDOBuilder had" isn't offered. It's wrong in a way that looks right.
- **not modeled**: the stat is parsed but the planner has no affix for it. It shows
  the DDOBuilder number only, under "Show all".

### When the forum path can't separate buffs

Item-stacking buffs in DDOBuilder that the player hasn't put on the Non-gear card make
`N` absorb `max(gear_t, buff_t) − gear_t`. That's zero where gear wins the bonus type
and positive where the buff wins. If the planner's new gear then fills that type,
the total over-counts by the buff's value. The parser can see the "Self and Party
Buffs" section when it's ticked. When it lists buffs, the dialog says: "DDOBuilder
counted 4 buffs. If any of them share a bonus type with gear (Greater Heroism:
Competence), add them to Non-gear first." Mapping known buffs automatically is
the fork path's job.

---

## 7. Storing the baseline

CLAUDE.md's invariants decide most of this:

- **It is build data, so it goes in a query key, through `build/build-param-keys.ts`.**
  Add `CHAR_TOTALS_KEY = 'chartotals'` to `FIXED_BUILD_PARAM_KEYS`. It isn't view
  state: it belongs to the character the build is for, it should travel with a saved
  build and a share link, and it's an edit (Undo removes it). A fragment
  (`#…`) is for view state, and the codec never sees it, so a baseline there
  would be lost from saved builds.
- **The codec is a compatibility contract.** Adding a key is additive: old
  `?b=` payloads have no `ch` and decode exactly as before. The codec today would
  even pass an unknown key through in `x`. But the codec's spec
  asserts every fixed key has an explicit encode/decode case, so give it one: a
  compact positional encoding (below) under a new payload key `ch`. Extend
  `build-url-codec.property.spec.ts`'s generator with random baselines. An older
  client that loads a new payload ignores `ch`, which is the behavior wanted.
- **Size.** `shared/constants.json` caps a saved blob at `maxBlobLength: 4096`,
  shared with gear, crafting, goals and Non-gear entries. Measure a rich build's blob
  today, before building. Encode the baseline as a versioned, delimited list of
  stat-code:value pairs (short stat codes from a fixed table, integers only, only
  stats that were parsed), e.g. `1|L34|S52|D18|…|FSP902|FLO24|…`. That's about 150–300
  characters for a caster with five elements. It must not hold free text: no character
  name, no item names. Unmatched item names (for the "Fix" flow) stay in localStorage
  keyed by build, a per-viewer convenience. Losing them only means Fix asks for a
  fresh paste.
- **What is stored, per stat**: `N` (the baseline), `T_ddob` (for the "DDOBuilder"
  column), its status, the subtracted Non-gear contribution (§6), and once: level,
  import date (day only). Not the paste, not the character name, not race or class
  names (the strip can say "Level 34" without them). Class *levels* could help the
  scorer later. Hold that until it's needed.
- **Arriving at a URL**: nothing is written on arrival. The baseline is only
  written by an import, which is a normal edit (`QueryParamsService` push), so the
  undo/Back invariants hold with no `replacingUrl` work.
- **Builds with different gear sets in DDOBuilder**: one baseline per planner
  build. A player with several DDOBuilder gear sets imports once. The baseline is
  gear-free, so it doesn't matter which set they exported, as long as the gear
  list matched.

---

## 8. Privacy

- **Parsing is entirely in the browser.** The paste is never sent anywhere: not to
  the worker, not to analytics, not in a data report. Say so in the dialog (mockup
  above).
- **What leaves the browser** is only what any build edit already sends: the
  baseline numbers inside the build URL, and in the saved blob (D1) if the player
  saves. Share links carry those numbers. That's the point of the feature, but the
  dialog's copy should say "saved with the build".
- **The character name** is in every export's first line. It is read only to be
  dropped. It isn't shown, stored, or logged. (A future "label the strip with the
  character name" would have to be an opt-in that stays in localStorage.)
- **Analytics**: one event per import attempt, with which sections were found,
  how many gear lines matched or didn't, and the unmatched item, augment and
  filigree *names* (game data). No numbers, no free text. If the owner prefers,
  drop the names and keep counts.
- **The "Report a problem" flow** must not attach the paste automatically. If
  parsing fails, offer "Send this export with a report". It's explicit, it shows
  that the character name is stripped first, and it's bounded by `maxReportBytes`
  (16 KB). Most exports fit, and a big one is truncated with a note.

---

## 9. How the suggestion model could use it later

The harness says this is a small lever. Here's the design for when it's wanted:

- **Where**: the per-affix weight. The sensitivity harness already weights the
  "diminishing" family (melee/ranged power, spell power, doublestrike/shot,
  healing amp, PRR/MRR, lore) by `best/(100+T)`. Read `T` from the baseline + the
  planner's current gear total, instead of a guessed constant, through a small
  `CharacterTotalsService` that `utilityWeightFactor`'s caller can ask. Builds
  without a baseline keep today's weights. No behavior change for them, which also
  makes the PR easy to evaluate.
- **Live T or frozen T?** Use live: as the planner fills slots, T rises and the
  next point is worth less. This is what the harness's greedy fill measures.
- **Evaluate** with the existing harness (`src/app/suggestion-eval/`), using
  baselines for the profiles. It's committed as fixtures (made-up numbers, as with
  the parser), and the regret is reported before vs after. Expect about 1–2%, per the
  harness.
- **The bigger lever is elsewhere**: the exchange rates *between* categories
  (damage % vs Strength vs PRR), which totals alone don't settle. A baseline helps
  there too: a Strength point is worth more to a build whose damage scales with it.
  But that's a separate design.
- **Don't** feed the baseline into "needs covered" (the scorer's coverage of tracked
  affixes): a baseline never makes a gear bonus type redundant. That's the
  Non-gear card's job, which the fork path fills.

---

## 10. Effort (rough, one developer who knows the codebase)

| Piece | Effort | Notes |
|---|---|---|
| Forum-text parser + normalization + fixture generator | 3 days | pure TS, plain specs; plus a local run over the crawled exports |
| Stat→affix mapping table + name-check spec | 1 day | includes the element-name table |
| Baseline arithmetic (`P` over a `BuildView` of imported gear), statuses, HP/saves corrections | 2 days | reuses `affixTotal`, `build-snapshot` |
| Gear-list import: slot table, item match, inverted ddobuilder-names, value picking, unmatched UI | 3 days | "Also equip" adds ½ day |
| Import dialog (lazy standalone) | 2 days | live parse, matching table, privacy copy |
| Character totals strip + effects-table line | 2 days | tokens only for colors (lint) |
| `chartotals` param: keys, codec case, property spec, blob-size check | 1½ days | wire-format change. Review with care |
| What's New + about.html entries, demo links | ½ day | demo links can't carry a paste; link a build with a baseline already in its `?b=` |
| **Forum path total** | **~15 days** | |
| Fork: "Copy for planner" JSON in DDOBuilder (C++, source tagging of item effects) | 3–4 days | + an upstream PR to Maetrim, on their timeline |
| Planner side of JSON: detect, map, buffs → Non-gear entries | 1½ days | |
| Scorer: live-T weights + harness evaluation | 2–3 days | optional; small expected gain |

The minimal first release (parser, header + weapon damage + spell power, gear
list matched by exact names, strip on Build Goals, param) is about 10 days. It
leaves out "Also equip", the effects-table line and the approximate corrections. Those
rows then show the DDOBuilder number with `–`.

---

## 11. Open questions for the owner

1. **Where should totals live?** The recommendation is a strip on Build Goals plus a line in the
   effects table, with the entry point on the Non-gear card. Or do you want them *on* the
   Non-gear card, as you first suggested?
2. **Is the baseline build data or per-viewer?** The recommendation is build data (the URL param, travels
   with saves and shares). The alternative is localStorage only, which needs no codec
   change but is lost on another device or in a shared link.
3. **Fork path: will you upstream it?** If Maetrim is unlikely to take a "Copy for planner"
   command, is a fork-only feature worth 4–5 days?
4. **Should approximate stats (HP, AC, saves) show at all in v1**, or only the exact
   ones, with HP/AC/saves added once modelled?
5. **Should "Also equip this gear" ship in v1?** It turns the feature into a DDOBuilder→planner
   build importer, which may be the more popular half.
6. **Analytics**: OK to log unmatched item and augment *names* (game data) to find
   mapping gaps, or counts only?
7. **Which stats are on the default strip**: tracked goals + defenses, as proposed,
   or a fixed list?
8. **Character level**: the planner has a level *range* filter, not a character
   level. Should an import set the level range from the export's level, or leave it alone?
