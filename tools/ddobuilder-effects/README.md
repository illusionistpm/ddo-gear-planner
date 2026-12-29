# DDOBuilder effects

Generates `site/src/app/build/ddobuilder/ddobuilder-effects.json`: the feats,
spells, buffs, enhancements and destinies in DDOBuilder V2 whose bonuses compete
with gear. An enhancement's values are by rank, and its name is the one the
Forum Export prints under its tree (after the first colon). The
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
- Effects behind a requirement other than a stance (a weapon type, say). Effects
  that need a stance are kept, as trances are kept on; a trance worth half an
  ability's modifier (Divine Might) carries the ability, and the import values it
  from the character's score. Other amounts that depend on a level or ability
  are left out.
- An enhancement effect whose stacks count something other than its ranks (a
  set's pieces), or that starts at a rank the enhancement doesn't have:
  DDOBuilder never counts that one either.
