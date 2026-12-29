# DDOBuilder names

Generates `site/src/app/build/ddobuilder/ddobuilder-names.json`, which the
Share menu's **Copy for DDOBuilder** uses to write each augment and filigree by
DDOBuilder V2's own name. DDOBuilder's Import from clipboard finds them only by
that name (see `ddobuilder-export.ts`). Import from DDOBuilder reads it the other
way round, to match the augments and filigrees in a pasted Forum Export to the
planner's (`ddobuilder-gear-match.ts`), so regenerating it helps both.

The two sides' names differ:

- The planner has one option per value ("Sapphire of Dodge +12"); DDOBuilder
  has one augment chosen by level ("Sapphire of Dodge"), so the export writes
  the ML and the generator checks that DDOBuilder's value at that level is the
  option's.
- Wording: "Ruby of Combustion 38" / "Ruby of Combustion Spell Power",
  "Crit" / "Critical", "Physical Resistance Rating" / "PRR".
- Filigrees carry their value in DDOBuilder: "Angelic Wings: +1 Charisma".

## Regenerating

Needs a DDOBuilder V2 checkout (github.com/Maetrim/DDOBuilderV2), whose data
files are the source. From the repository root:

```sh
python tools/ddobuilder-names/build_names.py ../DDOBuilderV2/Output/DataFiles
```

Rerun it when DDOBuilder's data or the planner's `data/` gains augments or
filigrees; until then, new ones go out in the word form (augments) or are left
out (filigrees). It prints what it couldn't map. Names no rule finds go in
`aliases.json`: an exact planner name, or a `^...$` pattern over the planner's
name with its value stripped.

What it never maps, by design:

- Options outside the coloured slots whose DDOBuilder augments live in its item
  files ("Nearly Finished", "One of the following", upgrade tiers): those go
  out in the word form, which DDOBuilder matches against the item's own
  augments.
- An augment DDOBuilder has under the same name but at no level worth the
  option's value; the generator reports these.
