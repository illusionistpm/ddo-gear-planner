# DDOBuilder effects

Generates `site/src/app/build/ddobuilder/ddobuilder-effects.json`: the feats,
spells and buffs in DDOBuilder V2 whose bonuses compete with gear. The
DDOBuilder import (Import from DDOBuilder on the Non-gear card) finds the ones a
character has in its Forum Export and records them as Non-gear entries, so that
taking DDOBuilder's gear out of a pasted total counts each bonus type once.

Why it exists: DDOBuilder adds most non-gear bonuses straight onto a total, but an
effect flagged `<ApplyAsItemEffect/>` stacks like gear - only the best of each
bonus type counts. Titan's Blood (Legendary +10% hit points) is one. See
`docs/ddobuilder-paste-design.md`, section 4.

## Regenerating

Needs a DDOBuilder V2 checkout (github.com/Maetrim/DDOBuilderV2). From the
repository root:

```sh
python tools/ddobuilder-effects/build_effects.py ../DDOBuilderV2/Output/DataFiles
```

Rerun it when DDOBuilder's data changes, or when the planner's `data/` gains a
bonus type on gear that a DDOBuilder effect also has.

What it leaves out, by design:

- Effects in DDOBuilder's gear files (augments, set bonuses, filigree, item
  clickies): the planner has those as gear.
- Effects behind a requirement (a stance, a weapon type) and effects whose amount
  depends on a level or ability.
- Enhancements and destinies, until the import reads that section of the export.
