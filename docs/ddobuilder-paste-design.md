# Character totals from DDOBuilder: design

Status: design, revised after the owner's review (Dec 19). Nothing built yet.
Written against master at 39437c9, and against DDOBuilder V2 as it is in the
owner's fork (illusionistpm/DDOBuilderV2 at f550f29), including its data files.

## The idea

The player pastes DDOBuilder's **Forum Export** into the planner. The planner
reads the character's stat totals from it, takes away what DDOBuilder's equipped
gear gave, and keeps the rest as the character's **non-gear baseline**. From
then on it shows the player's totals with whatever gear the planner has
equipped: baseline plus the planner's own gear totals, worked out again after
every change. The baseline is saved with the build.

The owner's goals were "helpful for people to know what their totals will be
after gear, and perhaps for better weights in the suggestion model". The
sensitivity harness (`site/src/app/suggestion-eval/total-sensitivity.spec.ts`,
branch `claude/quirky-goldberg-hqx9eg`) found that totals move suggestions very
little: about 1 in 6 first picks, at most ~1.6% of build value. **The totals the
player sees are the product.** The suggestion weights are a possible follow-up
(§8).

## Decisions so far

- **Forum Export only, for now.** Build it, try it out, and see whether players
  use it. A structured export from DDOBuilder (§9) waits until then.
- **The import lives on the Non-gear card. It clears every Non-gear entry first**,
  then writes the baseline and the entries it found (§4). A re-import does the
  same, so the card always starts from what DDOBuilder says.
- **The totals show in the Non-gear card** (§1, "Totals view", has the trade-offs).
- **The setup wizard offers the import.**
- **Gear import is in the first cut.** The import equips DDOBuilder's gear, so
  there's a build to show totals for (§4a).
- **Buffs and features that compete with gear become Non-gear entries**, such as
  Titan's Blood's Legendary HP%. They're found through a table generated from
  DDOBuilder's data (§4).
- **The baseline is saved with the build**, as a build param.
- **An import sets the level range**: its top becomes the character's level (§6).
- **Unrecognized item names** go into the import's analytics event. Nothing else is
  built around them for now.

---

## 1. User flow and UI

### Non-gear card

The card's header gets a second button beside `+`: a paste icon titled
"Import from DDOBuilder". It opens the import dialog.

Once a build has a baseline, the card shows it as **one row** above the manual
entries. It doesn't show one row per stat, because the card's rows mean "a bonus
gear competes with", and a baseline isn't that (§1, "Why the baseline isn't Non-gear entries").

```
┌ ✦ Non-gear  👁                                   [📋] [+] ┐
│ ✕ DDOBuilder character · Level 34 · Dec 19   [Totals ▸]   │
│ ✕ Competence Deadly (Trance)                    +10       │
│ ✕ Greater Heroism                              Ignored    │
└───────────────────────────────────────────────────────────┘
```

- **✕** removes the baseline. It leaves the entries, which may have been edited
  since.
- **Totals ▸** opens the totals view (§1, "Totals view").
- **Importing again replaces the baseline whole.** Values aren't merged, so a stat
  that the new paste lacks disappears.
- **The import clears the card first**, manual entries included, then writes the
  entries it found, labeled with their source ("Titan's Blood"). This is one edit,
  so Undo brings the old entries back. Clearing removes three kinds of entry:
  - **Trance entries.** The setup wizard writes them, so in the wizard the import
    runs *before* the wizard's answers apply. The trance then lands on top, as
    `NewBuildService.apply` already replaces `TRANCE_LABEL` entries.
  - **Ignored entries.** These are the player's "don't suggest this bonus type"
    choices. The dialog says it will clear them and how many there are ("Clears 3
    Non-gear entries"), so it isn't silent.
  - **Hand-added buffs.** If DDOBuilder had the buff enabled, it comes back as an
    imported entry. If not, the player adds it again, and the totals then count it
    (§4).

### Setup wizard (`/start`)

The wizard gets a step, or a link on its first screen: "Have a DDOBuilder build?
Paste its Forum Export". Pasting there fills in answers the wizard can take from
the paste:

- **Levels**: Endgame for level 30 and up, otherwise Leveling, with the range
  from §6.
- **Goals**: optional, possibly later. The class line and the spell power table
  hint at a package: a caster with high Fire spell power suggests Caster plus Fire.
  For now the wizard shows its usual goal questions, pre-selected where the hint
  is clear.

The baseline is written in the planner's services under the wizard's existing
`holdingUrl()`, and reaches the URL with the rest of the build through
`navigateToBuild()` (CLAUDE.md, "A fresh build's URL is held until the player
edits"). "Change setup" (`NewBuildService.editBuild`) shows the same step.
Cancel already restores the build from a blob taken at the start, and the baseline
is a build param, so it comes back with everything else at no extra cost.

### Import dialog

The dialog is lazy-loaded (a standalone component, opened with `import()` and
`ngComponentOutlet`, as `ShoppingListComponent.startArranging` is), so the
parser stays out of the initial bundle (CLAUDE.md: `AppModule` is eager).

```
┌ Import from DDOBuilder ─────────────────────────────────────────────┐
│ In DDOBuilder: File ▸ Forum Export. Tick Weapon Damage, Spell       │
│ Powers and Gear, then Copy. Paste it here.                          │
│ ┌──────────────────────────────────────────────────────────────────┐│
│ │ [font=courier]                                                   ││
│ │ Character name: …                                                ││
│ └──────────────────────────────────────────────────────────────────┘│
│ Your paste stays in this browser. Only the numbers are saved with   │
│ the build; the character name isn't.                                │
│                                                                     │
│ Found: Level 34 · stats · saves · spell powers · gear (12 of 13     │
│        items recognized)                                            │
│ Missing: Weapon Damage (tick it to see melee power)                 │
│ ⚠ Not recognized: Legendary Vorpal Thing (Trinket). Totals its      │
│   bonuses touch may read high.                                      │
│ Sets the highest item level to 34 (your character's level).        │
│                                     [Cancel] [Import / Replace]     │
└─────────────────────────────────────────────────────────────────────┘
```

The paste is parsed live as the player types, with a debounce. **Import** writes the
baseline and the level range in one edit, so one undo step reverses both. It
then closes the dialog and opens the totals view.

### Totals view

**In the Non-gear card.** The baseline row expands in place (**Totals ▸**
becomes **Totals ▾**) into the table below.

**The trade-offs of living in the card:**

- **Width.** The card is one cell of the equipment grid: at least `--gear-card-min`
  (20.5rem, about 330px), often not much more. Three number columns don't fit, so
  the card shows "with this gear" and "change", and DDOBuilder's own number moves
  behind a **vs DDOBuilder** toggle.
- **Position.** The card comes after all 13 slot cards. On a phone it's at the
  bottom of a long scroll, so changing a slot and watching its total move means
  scrolling between them. Two things help: the slot-jump bar's Non-gear target,
  and a short toast after a gear change ("PRR 131 (+4)") while the totals are
  expanded.
- **Height.** Grid cells take their own height (`align-items: start`), so a tall
  card doesn't stretch its row-mates. It does leave a gap beside it. Collapsed by
  default, it shows a few headline rows: the build's tracked stats first.
- **One tab only.** The card is on the Equipment tab. The Build Goals tab, where
  the per-bonus-type totals live, won't show character totals. That's the main
  thing given up. The dual-pane layout on wide screens shows both side by side.
- **In return**, everything about the character outside gear stays in one place:
  the import, the competing buffs it found, and the totals. No new panel either.

At card width:

```
┌ ✦ Non-gear  👁                           [📋] [+] ┐
│ ✕ DDOBuilder character · Lvl 34      [Totals ▾]   │
│   Fire Spell Power            1,214   +66         │
│   Fire Crit Chance              44%    +3         │
│   PRR                           131   +19         │
│   MRR                       100/100    +6 capped  │
│   Dodge                     19%/25%    +2         │
│   Hit Points                ~1,955   ~+49  ⓘ      │
│                         [Show all] [vs DDOBuilder]│
│ ✕ Competence Deadly (Trance)              +10     │
└───────────────────────────────────────────────────┘
```

With room for all columns (a wide card, or the fallback strip):

```
┌ Character totals · Level 34 · from DDOBuilder, Dec 19 ─────────────────┐
│                      DDOBuilder   with this gear   change               │
│ Fire Spell Power          1,148            1,214     +66                │
│ Fire Crit Chance            41%              44%      +3                │
│ PRR                         112              131     +19                │
│ MRR                      94/100           100/100     +6 (capped)       │
│ Dodge                    17%/25%          19%/25%     +2                │
│ Fortitude save               61               63      +2                │
│ Hit Points                 1,906           ~1,955    ~+49   ⓘ           │
│ Armor Class                  212             ~221    ~+9    ⓘ           │
│ Charisma                      78               80      +2               │
│                                                         [Show all]      │
└──────────────────────────────────────────────────────────────────────────┘
```

- **Default rows**: the stats the build tracks as goals, plus HP, PRR, MRR, Dodge
  and Fortification. **Show all** adds everything parsed. A caster sees only the
  elements it tracks.
- **"DDOBuilder"** is the total as pasted, so the player can check it was read
  correctly. **"with this gear"** is the baseline plus the planner's gear.
- **`~` and `ⓘ`** mark approximate rows (§5), with the reason on hover or tap.

### Why the baseline isn't Non-gear entries

A Non-gear entry is one affix and one bonus type that the player gets outside
gear ("Greater Heroism", Competence), and it competes with gear in the stacking
rules. The suggestion scorer counts it as a covered need. A baseline, such as
"300 Melee Power from enhancements", stacks with everything and gear can't
replace it. Stored as entries, it would make the scorer treat Melee Power as
covered. So the baseline is a separate thing that the card *shows*.

---

## 2. Stats and how they map to planner affixes

`affixTotal(view, affixSvc, rules, name)` in `affixes/build-totals.ts` adds up an
affix over any `BuildView`. A static table in the importer maps each
DDOBuilder label to the affixes whose gear totals make up its gear part. A spec
fails if any of those names isn't one `AffixService` knows.

### Universal is its own stacking channel

CLAUDE.md covers this. DDOBuilder's per-element spell power already includes
universal spell power. The planner keeps `Fire Spell Power` and
`Universal Spell Power` as separate affixes that stack. So the gear part of an
element's row is `Fire Spell Power` + `Universal Spell Power`. The same holds for
lore (+ `Universal Spell Lore`) and crit damage (+ `Universal Spell Critical Damage`).

A DDOBuilder number is never mapped onto a `Universal …` affix or onto `Potency`.
`Potency` is the group that gives each element its bonus, and `resolvesToAffix`
already counts it.

| DDOBuilder (section) | Gear part from | Status |
|---|---|---|
| `Str`…`Cha` Final (header) | `Strength` … `Charisma` | exact |
| `PRR:` | `Physical Sheltering` (`Sheltering` resolves in) | exact* |
| `MRR:` `n` / `n/cap` | `Magical Sheltering` | exact; shows the cap as printed |
| `Dodge: n/cap` | `Dodge` | exact; cap as printed |
| `Fort:` | `Fortification` | exact |
| `SR:` | `Spell Resistance` | exact |
| `+Healing Amp:` / `-Healing Amp:` / `Repair Amp:` | `Healing` / `Negative` / `Repair Amplification` | exact |
| Saves table: Fortitude / Will / Reflex | `<Save> Save` (`All Saves` resolves in) + `Resistance`, + ability modifier change | exact, unless the build swaps a save's ability (§5) |
| `HP:` | `False Life` + Con modifier change × level | approximate (§5) |
| `AC:` | `Armor Class` (all its bonus types, armor and shield base included) | approximate (§5) |
| Weapon Damage: `Melee Power:`, `Ranged Power:`, `Doublestrike:`, `Doubleshot Chance:` | same names | exact |
| Weapon Damage: `Fortification Bypass:` | `Armor-Piercing` | exact (check the name on samples) |
| Spell Powers: "Base" per element | `<Element> Spell Power` + `Universal Spell Power` | exact |
| Spell Powers: "Critical Chance" | `<Element> Lore` + `Universal Spell Lore` | exact |
| Spell Powers: "Critical Multiplier" | `<Element> Intensity` + `Universal Spell Critical Damage` | exact; check what the column means first |

\* Armor type also gives PRR, scaled by BAB. If the player changes the planner's
armor to a different weight class than DDOBuilder had, the row gets a ⓘ.

### Element names

The planner and DDOBuilder name some elements differently:

- Electric is `Lightning`.
- Cold is `Ice Intensity`.
- Positive is `Healing`.
- Negative is `Void Intensity`.
- Force/Untyped is `Kinetic`.
- DDOBuilder's merged "Light/Alignment" row maps to the planner's `Radiance` compounds.

Chaos has no planner affix, so its row shows DDOBuilder's number only.

### Read but not shown

The parser also reads Strikethrough, off-hand chance, sneak attack, energy
resistances, tactical DCs and skills. None of them is shown yet, but they're in
the parser's output, so a later row only needs adding to the table.

### Two columns to check against real exports

- **"Base" is the full spell power.** The exporter writes `pBPower->Total()` under
  the "Base" heading.
- **"Critical Multiplier"** comes from DDOBuilder's Spell Critical Damage
  breakdown, cast to an integer. Before mapping it onto `Intensity`, check on
  samples whether it's the bonus percentage alone.

---

## 3. The parser

The parser is a pure function, `parseDdoBuilderExport(text): DdoBuilderImport`,
in `site/src/app/build/ddobuilder/`. It has no Angular and no game data: it
returns labels and numbers, and the mapping to affixes happens a layer up. That
keeps it testable with plain specs.

### Normalizing the paste

A Forum Export is BBCode (format 0) or DDOBuilder's own plain text (format 1,
`ConvertToPlainText`). Players then pass it through the forum, an editor, or a
copy from the rendered page. Before reading sections, the parser normalizes it:

1. **Strip wrappers.** Remove DDOBuilder's tags (`[font=courier]`, `[code]`,
   `[SIZE]`, `[COLOR=…]`, `[HR]`, `[S]`) and the forum's own (`[SPOILER=…]`,
   `[QUOTE]`, `[INDENT]`, `[B]`/`[I]`/`[U]`). Match without regard to case, with any
   attributes.
2. **Turn tables into tab-separated rows.** Handle three shapes:
   - BBCode: `[TR]` becomes a newline and `[TD]` a tab.
   - Plain text: DDOBuilder's `|cell|` rows between `+---+` rules.
   - Rendered page: a copy from it is already tab-separated.
3. **Fix whitespace.** `FormatExportData` turns every other space of a run into
   U+00A0, so map NBSP to a space and squeeze runs of spaces. Older exports used
   `" ."` padding, so allow dots between a label and its number.
4. **Drop HTML.** Read the text/plain clipboard flavor. If tags remain, keep only
   `textContent`.

The parser must not mistake the planner's own Forum Export (`build/forum-export.ts`)
for DDOBuilder's. Detection keys off DDOBuilder's header labels, not off BBCode.

### Sections

Every section except the header is optional, and the player can reorder them
(`m_SectionOrder`). So the parser **finds anchors, it doesn't walk positions**.

| Section | Anchor | Reads |
|---|---|---|
| Header (always) | `Classes:` + `Start Tome Final` | level (sum of class levels), ability rows, HP, PRR, MRR, AC, Dodge, Fort, SR, BAB, healing/repair amp |
| Saves | `Saves:` | Fortitude / Will / Reflex, and their `vs …` rows |
| Weapon Damage | `Melee Power:` | the offense lines |
| Spell Powers | a row of `Spell Power`, `Base`, `Critical Chance`, `Critical Multiplier` | per element |
| Feats (any of the feat sections) | `Class and Feat Selection`, `Granted Feats`, … | feat names, for save-ability swaps (§5) |
| Enhancements / Destinies | the tree tables | names, for HP% and AC% (§5, v2) |
| Gear | `Equipped Gear Set:` | slot, item, augments, filigree (§4) |

Header lines carry two or three stats each (`Str: 18 2 52 HP: 1906
Displacement: 0%`). Match label tokens anywhere on a line, each followed by its
number.

### Versions and failure

The export has no version marker, so the contract is to read what it recognizes
and report the rest. The parser returns:

- the sections it found,
- warnings, such as a header stat that's missing,
- what it didn't recognize.

**Minimum to import**: `Classes:` and at least three ability rows. With less than
that, the dialog says "This doesn't look like a DDOBuilder Forum Export" and
repeats the instructions.

### Fixtures

The fixtures are synthesized, never forum posts (CLAUDE.md). A small generator
formats made-up numbers the way `ForumExportDlg.cpp` does. It covers:

- both formats,
- sections reordered,
- each wrapper,
- NBSP padding and dot padding.

For coverage, run the parser locally over the ~430 crawled exports. Report the
counts (headers read, spell power tables read, top warnings) in the PR. Don't
commit the exports.

---

## 4. Taking the gear out

### The arithmetic

DDOBuilder adds up a breakdown (`BreakdownItem::Total`) in two parts:

- **Item effects** (`m_itemEffects`), where only the best of each bonus type
  counts. Besides gear, this list holds every effect flagged
  `ApplyAsItemEffect`: feats, enhancements, class features, spells and buffs that
  compete with gear. Titan's Blood (the Epic class's Legendary +10% HP) is one.
- **Everything else, simply added**: base, most feats and enhancements, destinies,
  past lives, most buffs.

In DDOBuilder's data, **534 effects** carry that flag. (An earlier draft counted
5, because its search missed `<ApplyAsItemEffect />` written with a space.) Many
of them live in gear files (augments, set bonuses, filigree), and those are gear
to the planner too. The Globe of True Imperial Blood, for example, is an augment.
The generator skips those files.

Of the rest, only effects whose affix and bonus type the planner's gear also
carries can change a total. That's roughly **30 sources**:

- **Ability spells**: Bull's Strength, Cat's Grace, Bear's Endurance, Fox's Cunning,
  Owl's Wisdom, Eagle's Splendor and their Mass forms (Enhancement abilities).
- **Buffs**: Nightshield (Resistance), Shield (Shield AC).
- **Enhancements and destinies**: Divine Might and Divine Will (Insight Accuracy
  and Deadly), Shadowdancer's Cover of Darkness, Henshin Focus (Exceptional
  Universal Spell Power), the Insight Deadly stances (Clear Your Mind, No Missed
  Step, Know the Angles, Deadly Instinct), Draconic Conviction, Might in Order,
  Renegade Mastermaker's Kinetic Charge.
- **Class features**: Titan's Blood (Legendary False Life %).

The count comes from a rough type mapping (saves were mapped to `Resistance` only),
so the generator's real list will differ a little, with luck bonuses to saves such
as Shiradi's for example.

These are the bonuses the Non-gear card exists for. So the import turns the
ones the character has into **Non-gear entries**, and the arithmetic counts them
on both sides:

```
baseline       N = T − P(DDOBuilder's gear, the imported entries)
with this gear   = N + P(planner's gear,    the card's current entries)
```

Here `P` is `affixTotal` over a `BuildView`, so within a bonus type the best of
gear and entry counts, as in the game and in DDOBuilder. For example, Titan's
Blood's +10% subtracts nothing from a character whose DDOBuilder gear gave
Legendary +10% HP. On the planner side, a +10% Legendary item then adds nothing
either.

- **Both `P` terms run the same code.** The first runs over a `BuildView` of
  DDOBuilder's gear, built the way `planner/build-snapshot.ts` builds one for the
  compare page. The second runs over the planner's live gear.
- **The import clears the card first, so at import time the card holds exactly
  DDOBuilder's competing bonuses.** No manual entry can be counted twice, and
  there's no imported-vs-manual distinction to keep.
- **Later edits to the card count naturally.** The second line uses the card as it
  is now. Adding Greater Heroism after the import raises the totals by whatever it
  adds beyond the gear. Removing Titan's Blood lowers them. The subtraction stays
  frozen at import time, because `N` is stored.
- **The imported entries also improve the suggestions.** With Titan's Blood
  recorded, the scorer stops chasing Legendary HP% at +10 or below.
- **The baseline is stored, not worked out again.** It describes the character,
  so later game-data changes to DDOBuilder's items don't move it.

### The competing-effects table

The table is generated, like `ddobuilder-names.json`. A new
`tools/ddobuilder-effects/` reads a DDOBuilder checkout's `Output/DataFiles`, keeps
the flagged effects that hit a planner affix and bonus type (checked against
`data/`), and writes, per source:

- its kind: feat, enhancement (tree and name), class feature (class and level),
  spell or buff;
- per rank, the planner affix, bonus type and value;
- any stance requirement.

It maps DDOBuilder's effect types and bonus names onto the planner's
(`HitpointsPercent` → `False Life (%)`, `MeleePower` → `Melee Power`,
`Insightful` → `Insight`, …). A spec checks every affix and bonus type against
`data/`. Rerun it when either side's data changes.

The same generator produces the **HP% and AC% tables** (§5), since it walks the
same files. That turns those v2 items into a few extra lines.

### Which sources a character has

| Source kind | How the import knows |
|---|---|
| Class features (Titan's Blood) | the Classes line and level: always available |
| Feats | a feat section of the export |
| Enhancements, destinies | the Enhancements / Destinies sections (with ranks) |
| Spells and buffs DDOBuilder applied | the Self and Party Buffs section |
| Stance-gated effects | the Active Stances section |

**When a section is missing**, the dialog names what it couldn't check: "Tick
Enhancements and Self and Party Buffs in the export to find bonuses that compete
with gear." Those sources then count as absent. The cost is that a total can read
high by the overlap, but only where the planner's gear fills the same bonus type.

### Reading DDOBuilder's gear

DDOBuilder's gear is read for the subtraction only; the planner never equips it.

- **Slots** map through a fixed table: DDOBuilder's `InventorySlotTypeMap` names
  to the planner's slot keys. Arrows are skipped.
- **Items** match by exact name. "Copy for DDOBuilder" already relies on the
  planner and DDOBuilder sharing item names. If two planner items share a name,
  the one whose ML is closest to, without exceeding, the character's level wins.
- **Augments and filigree** match through `ddobuilder-names.json`, inverted:
  DDOBuilder name to planner options. The printed `+value` picks the option for
  augments that come in levels. `DdoBuilderNamesService` already lazy-loads the
  file.
- **Set bonuses** aren't read. The planner works them out again from the items.

### Unrecognized items

An unrecognized item counts as giving nothing, so its bonuses stay inside the
baseline. The dialog and the totals view say so, naming the item: "Totals its
bonuses touch may read high." This is deliberately the only fix for now. Remapping
names by hand is a feature to add if unrecognized names turn out to be common.
Analytics will show whether they are (§7).

### No gear section in the paste

The totals view shows DDOBuilder's numbers only, with "–" under "with this gear"
and a note: "Tick Gear in DDOBuilder's Forum Export to see totals with this gear."
It doesn't fall back to assuming the planner's gear is what DDOBuilder had. That
would be wrong in a way that looks right.

---

## 4a. Equipping DDOBuilder's gear

The matching above is needed for the subtraction anyway, so equipping the gear
costs only the writing side. The open question is whether the matches are good
enough to put into someone's build.

### Match rates

These were measured against DDOBuilder's `Output/DataFiles/Items` (8,899 items)
and the planner's `data/items.json` (8,069):

| Planner items | Exact name in DDOBuilder | After ignoring case and punctuation |
|---|---|---|
| ML 28+ (2,655) | 96% | 97% |
| ML 20–27 (1,303) | 75% | 98% |
| All | 89% | 98% |

**Most ML 28+ misses are level variants**, named differently on each side
("Spectral Great Axe (level 36)", "Legendary Duergarcraft Maul", "Robe of Shadow
(level 32)"), and the newest items, which one side doesn't have yet. A small alias
rule for the "(level N)" suffix would recover most of them.

Two more limits:

- **About 42% of crawled exports carry a gear list** (181 of ~430).
- **Random-loot and Cannith-crafted items** have no planner counterpart, so they
  never match.

### Crafting

Gear import depends on matching each crafting slot as well as the item, so the
item match rates above aren't the whole story. By slot type:

- **Coloured augment slots match reliably.** `ddobuilder-names.json` maps them
  and was checked value by value when it was generated. DDOBuilder prints the
  value too ("Sapphire of Dodge +12"), which picks the planner's option.
- **Filigree matches reliably.** It has 445 mapped names, and the export prints the
  Rare flag.
- **Item-specific systems match less reliably**: Slaver's, Alchemical tiers, Lost
  Purpose, "Nearly Complete", set-bonus slots. Copy for DDOBuilder sends these in
  word form, not by name, so the reverse has to match DDOBuilder's printed option
  against the item's own options by words and value. This is where unmatched
  results will concentrate.
- **Not in the export at all**: Mythic and Reaper boosts and curses, unless
  DDOBuilder prints them as augment lines. That needs checking on samples.

### What it would take

The writing side would:

- set the slots through `EquippedService`,
- write crafting as `Craftable` selection strings (`"System: Option"`),
- write filigree through `planner/filigree-params`,
- all as one edit, under `holdingUrl()` in the wizard.

The dialog lists every slot with its result: matched, matched without some
crafting, or not found (the slot is left as it was). That's **about 3 days** on
top of the totals, most of it the item-specific crafting matching and its specs.

**Verdict: reliable for named endgame gear and coloured augments, patchy for
crafted systems.** Showing the per-slot list keeps it from surprising anyone.

### When it equips

- **In the setup wizard**, always. It's a new build.
- **From the Non-gear card**: "Equip DDOBuilder's gear" is on by default when the
  build has no gear, and off when it has some. Replacing someone's build should
  be a choice.
- **With the box off**, the gear list is still read for the subtraction.

---

## 5. Exact and approximate stats

A stat is **exact** when the planner can tell how much gear changes it. Most
stats are like that: gear adds to them directly. Three header stats also depend
on things gear changes indirectly.

### Saves: exact, with one exception

DDOBuilder's save is base save + ability modifier + bonuses. The gear part
covers:

- the save affixes and `Resistance`,
- the change in the governing ability's modifier: Con for Fortitude, Dex for
  Reflex, Wis for Will.

The planner knows both final ability scores (baseline + gear), so the modifier
change is `floor((new−10)/2) − floor((old−10)/2)`. That makes the row exact. The
first draft wrongly called it approximate.

The exception is a build that adds a second ability to a save. DDOBuilder's data
has five such effects (`SaveBonusAbility`):

- **Force of Personality**: Cha to Will.
- **Insightful Reflexes**: Int to Reflex.
- **Improved Domain of Strength** (Cleric): Str to Reflex.
- **Insightful Fortitude** (Alchemist): Int to Fortitude.
- **Insightful Courage** (Alchemist): Int to Will.

If the export's feat section names one of them, the planner adds that ability's
modifier change too. If the build has Cleric or Alchemist levels and no feat
section was exported, the save gets a ⓘ: "Your class may add another ability to
this save." Other save effects that DDOBuilder models some other way, such as a
Paladin's Charisma to saves, need checking against its data before relying on
this list.

### AC: approximate, but much better than the first draft said

The planner does model armor and shield base AC: they're `Armor Class` affixes
with the `Armor` and `Shield` bonus types (905 and 369 items). So gear's direct
AC is exact. What stays approximate:

- **Percentage AC.** DDOBuilder has 50 `ACPercent` effects. They come from Epic
  and Legendary class levels (tied to stances such as Bear or Sacred Defense),
  Monk and Druid levels, defender trees, and filigree and set bonuses. They
  multiply the whole AC, gear included, so a gear change is worth more than its
  face value.
- **Dex cap.** The Dex modifier counts only up to the armor's max-Dex bonus,
  which isn't in the planner's data.
- **Other abilities to AC.** For example, Wisdom for Monks.

V1 shows AC as baseline + the change in gear's `Armor Class` + the Dex modifier
change (uncapped), marked `~`.

The percentage part can be estimated without a list of sources. The export gives
Final Dex, and gear's direct AC is known, so the residual can be treated as a
multiplier. That only works if the percentage is the only unknown, though, and it
usually isn't. So the plan is to leave it approximate and to see whether players care.

### HP: approximate until the percentages are known

HP changes from gear come from:

- `False Life`,
- the Con modifier change × level,
- gear's own percentage bonus, `False Life (%)` (Legendary, on 35 items). It
  competes with Titan's Blood, which the imported entries handle (§4).

All of it is then scaled by the character's other percentage HP bonuses
(`DoPercentageEffects` scales the whole total, gear included). DDOBuilder's data
has 78 `HitpointsPercent` effects in about 45 enhancement trees, plus class
features and some augments. So it isn't a short list, but the
`tools/ddobuilder-effects` generator (§4) walks the same files, and the table
comes at little extra cost.

- **Class-feature percentages** (from the Classes line) always apply.
- **Enhancement and destiny percentages** apply when those sections were exported.
- **Without those sections**, the row shows the unscaled change, marked `~`, with
  "Percentage HP bonuses from enhancements aren't counted. Tick Enhancements in the
  export." A typical 10–25% multiplier on a +40 change is off by 4–10 HP.

---

## 6. Storage and the level range

### Build param

The baseline goes in a new key, `CHAR_TOTALS_KEY = 'chartotals'`, in
`FIXED_BUILD_PARAM_KEYS` (`build/build-param-keys.ts`). It isn't view state: it
belongs to the build, travels with saves and shares, and Undo removes it.

- **Codec.** The codec gets an explicit case, under payload key `ch` (the codec's
  spec requires one per fixed key). Old `?b=` payloads have no `ch` and decode
  as before. An older client ignores it. Extend `build-url-codec.property.spec.ts`'s
  generator with random baselines.
- **Size.** Saved blobs are capped at 4096 characters (`shared/constants.json`),
  shared with gear, crafting, goals and Non-gear entries. So the baseline is a
  versioned, delimited list of short stat codes and integers, about 150–300
  characters for a caster. Measure a rich build's blob before settling the
  encoding.
- **What's stored, per parsed stat**: the baseline, DDOBuilder's total (for the
  "DDOBuilder" column), and its status.
- **What's stored once**: the level and the import date (the day only).
- **Never stored**: the paste, the character name, item names. The names of
  unrecognized items go in localStorage keyed by build, so the totals view can
  name them for this viewer.
- **History.** An import is an ordinary edit pushed through `QueryParamsService`,
  so the Back/undo invariants hold. Nothing is written on arriving at a URL.

### Level range from the character's level

The import sets the planner's item level range in the same edit as the baseline:

- **Top = the character's level.** The data has items up to ML 36 (248 at ML 35,
  45 at ML 36), so a level-34 import hides those. That's intended: the character
  can't wear them yet.
- **Bottom stays where it is**, unless it's above the new top. Then it drops to 1,
  or to `ENDGAME_MIN_LEVEL` (30) when the character is 30 or higher, which matches
  the wizard's Endgame bottom.
- **In the wizard**, the import picks Endgame for level 30 and up, with the top
  narrowed to the character's level, and Leveling below that.
- **Order.** The range is set after `GearDbService` exists (CLAUDE.md: setting it
  earlier silently doesn't apply). The dialog only opens inside the running
  planner or wizard, so this holds, but the spec should pin it.
- **The dialog says what it will do** ("Sets the highest item level to 34"), so the
  change isn't a surprise.

---

## 7. Privacy

- **Parsing happens in the browser.** The paste goes nowhere: not to the worker,
  not to analytics, not into a data report.
- **What leaves the browser** is what any build edit sends: the baseline numbers
  in the URL, and in the saved blob if the player saves. Share links carry them.
  The dialog says "saved with the build".
- **The character name** is read only to be dropped.
- **Analytics** gets one event per import: the sections found, recognized vs
  unrecognized gear counts, and unrecognized item, augment and filigree names
  (game data). No stat numbers, no free text. Nothing else is built around the
  names yet: they're there to read when deciding whether name aliases are worth adding.
- **The "Report a problem" flow** never attaches the paste on its own. When
  parsing fails, the player can choose "Send this export with a report", which
  strips the character name first and is bounded by `maxReportBytes`.

---

## 8. The suggestion model, later

If the totals catch on, the scorer can weight the stats that are worth less per
point as they grow: melee and ranged power, spell power, doublestrike and
doubleshot, healing amp, PRR and MRR, lore. Each is weighted by `best/(100+T)`,
with `T` read live: baseline plus current gear. Builds without a baseline keep
today's weights.

- **Evaluation**: use the existing harness with made-up baselines. Expect 1–2%.
- **Don't** let a baseline count as a covered need. That's the Non-gear entries'
  job.

The bigger lever is the exchange rate between categories, which needs a design of
its own.

---

## 9. Later: structured export from DDOBuilder

If players use the feature, a "Copy for DDO Gear Planner" command in the fork,
offered upstream, would make the subtraction exact.

DDOBuilder already keeps gear apart from everything else. `BreakdownItem` holds
`m_itemEffects` (gear, plus buffs flagged `ApplyAsItemEffect`) separately from
`m_effects` and `m_otherEffects` (always stack). A JSON export of each breakdown's
non-item sum and tagged item effects would give:

- the baseline directly,
- buffs to turn into Non-gear entries automatically,
- percentages,
- the gear list.

It's about 3–4 days of C++, plus about 1½ days in the planner. The paste box
would tell the two formats apart by looking at the first character.

---

## 10. Effort (forum path)

| Piece | Effort |
|---|---|
| Parser, normalization, fixture generator, local run over the crawled exports | 3 days |
| Stat → affix table, element names, name-check spec | 1 day |
| Gear matching: items, coloured augments, filigree, item-specific crafting | 2½ days |
| Equipping the matched gear: slots, crafting strings, filigree, one edit | 1½ days |
| `tools/ddobuilder-effects` generator + spec (competing effects; HP%/AC% too) | 2½ days |
| Detecting sources from the export's sections; writing imported Non-gear entries | 1½ days |
| Subtraction over the two `BuildView`s; statuses; save-ability swaps; AC/HP corrections | 2 days |
| Import dialog (lazy-loaded), with the per-slot list | 2 days |
| Non-gear card row and button; replace semantics | 1 day |
| Setup wizard step, including Change setup | 1½ days |
| Totals view in the Non-gear card (prototype behind a flag; fallback strip) | 2 days |
| `chartotals` param, codec case, property spec, blob-size check; level range | 1½ days |
| What's New and `about.html` entries; demo links | ½ day |
| **Total** | **~22 days** |
| Later: structured export (§9) | 4–5 days |

**A first cut to try out is about 14 days.** It covers the parser, gear matching
and equipping, the effects generator with class features and the Self and Party
Buffs section, the subtraction, the dialog, the Non-gear card with its totals
prototype, and the param. It leaves out the wizard step, enhancement and
destiny detection (whose rank parsing needs real samples), and the save-swap and
AC refinements.

---

## 11. Open questions

None outstanding. The prototype of the totals in the card is the next thing to look at.
