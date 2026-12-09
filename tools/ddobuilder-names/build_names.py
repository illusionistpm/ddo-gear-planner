"""Maps the planner's crafting options and filigrees to DDOBuilder's own names.

DDOBuilder V2's Import from clipboard places an augment by its exact name, with
"(ML n)" choosing the level of an augment chosen by level, and a filigree only by
its exact name. Its names often differ from the planner's: the planner puts the
value in the name ("Sapphire of Dodge +12" where DDOBuilder has one "Sapphire of
Dodge" chosen by level), some are worded differently ("Topaz of Feather Falling"
/ "Topaz of Feather Fall"), and filigrees carry their value ("Angelic Wings:
Charisma" / "Angelic Wings: +1 Charisma").

Reads a DDOBuilder checkout's data files and the planner's data/, and writes
site/src/app/build/ddobuilder/ddobuilder-names.json:

  {"augments": {system: {option key: name | [name, ml]}},  (the coloured systems share "coloured")
   "filigrees": {planner name: DDOBuilder name}}

An option key is CraftableOption.getParamDescription(). An ml is given only
where DDOBuilder's level for the option's value differs from the option's ML.
Options it can't place are left out, and the site writes those as before.

    python tools/ddobuilder-names/build_names.py ../DDOBuilderV2/Output/DataFiles

Prints what it couldn't map; aliases.json (next to this script) covers the
names no rule finds.
"""
import argparse
import glob
import json
import os
import re
import sys
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'site', 'src', 'app', 'build', 'ddobuilder', 'ddobuilder-names.json')
ALIASES = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'aliases.json')

# The table all the coloured systems ("Blue Augment Slot", ...) share
COLOURED = 'coloured'

COLOURS = ('Red', 'Blue', 'Green', 'Yellow', 'Orange', 'Purple', 'Colorless', 'Moon', 'Sun')


def norm(name):
    """Case, punctuation and spacing don't distinguish names ("Devils'" / "Devil's")."""
    return re.sub(r'[^a-z0-9+%]+', ' ', name.lower().replace("'", '')).strip()


# Words the two sides spell differently, to one spelling (applied to normalised text)
SYNONYMS = [
    (r'\bmagical resistance rating\b', 'mrr'),
    (r'\bphysical resistance rating\b', 'prr'),
    (r'\b(reflex|fortitude|will) sav(es|ing throws)\b', r'\1'),
    (r'\bheal(ing)? amp(lification)?\b', 'healing amplification'),
    (r'\bcrit\b', 'critical'),
    (r'\bcritical confirmation\b', 'critical attack'),
    (r'\bdcs?\b', ''),
    (r'\buses\b', ''),
]


def loose(name):
    """norm(), with SYNONYMS applied and values dropped: for names worded differently."""
    text = re.sub(r'[+-]?\d+(?:\.\d+)?%?', ' ', norm(name))
    for pattern, replacement in SYNONYMS:
        text = re.sub(pattern, replacement, text)
    return ' '.join(text.split())


def number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def load_augments(data_dir):
    augments = []
    # DDOBuilder reads *.augments.xml in directory order and keeps each file's order
    for path in sorted(glob.glob(os.path.join(data_dir, 'Augments', '*.xml')), key=lambda p: os.path.basename(p).lower()):
        for el in ET.parse(path).getroot().iter('Augment'):
            name = el.findtext('Name') or ''
            if not name.strip():
                continue
            nums = lambda tag: [float(x) for x in el.findtext(tag).split()] if el.find(tag) is not None and el.findtext(tag) else None
            min_level = el.findtext('MinLevel')
            augments.append({
                'name': name,
                'desc': el.findtext('Description') or '',
                'types': [(t.text or '').strip() for t in el.findall('Type')],
                'min_level': int(min_level) if min_level else None,
                'choose': el.find('ChooseLevel') is not None,
                'levels': nums('Levels'),
                'values': nums('LevelValue'),
                # a second value per level ("DualValues"): Topaz of Swiftness's attack speed
                'values2': nums('LevelValue2'),
            })
    return augments


def load_filigrees(data_dir):
    names = []
    for path in glob.glob(os.path.join(data_dir, 'FiligreeSets', '*.xml')):
        for el in ET.parse(path).getroot().iter('Filigree'):
            name = el.findtext('Name')
            if name:
                names.append(name)
    return names


def option_key(option):
    """CraftableOption.getParamDescription()."""
    if option.get('name'):
        return option['name']
    if option.get('set'):
        return option['set']
    return '|'.join(f"{a['name']}{a['value']}" for a in option.get('affixes', []))


def option_value(option):
    """The option's value: its first typed affix's, else the number its name ends with ("Ruby of Acid (4d6)")."""
    for affix in option.get('affixes', []):
        if affix.get('type') != 'Bool':
            return number(affix.get('value'))
    match = re.search(r'(?:\((\d+)d\d+\)|([+-]?\d+(?:\.\d+)?)%?)$', (option.get('name') or '').strip())
    return number(match.group(1) or match.group(2)) if match else None


def alias(name, aliases):
    """aliases.json's name for it: an exact entry, or the first pattern ("^...$") that matches."""
    if name in aliases:
        return aliases[name]
    for pattern, replacement in aliases.items():
        if pattern.startswith('^') and re.match(pattern, name):
            return re.sub(pattern, replacement, name)
    return None


def candidate_names(option, aliases):
    """Names DDOBuilder might give the option, best first."""
    name = option.get('name') or ''
    names = [name, strip_value(name)] if name else []
    if not name:
        if option.get('set'):
            names.append(option['set'])
        typed = option.get('affixes', [])
        if len(typed) == 1:
            # "+6 Charisma" (Nearly Complete); "Legendary Dust" (Sealed in Fire)
            affix = typed[0]
            value = number(affix.get('value'))
            if value is not None:
                names.append(f"+{value:g} {affix['name']}")
            names.append(affix['name'])
    value = option_value(option)
    if name and value is not None and not re.search(r'\d', name):
        names.append(f'{name} +{value:g}')  # "Fang: Accuracy +21"
    names += [a for a in (alias(n, aliases) for n in list(names)) if a]
    return [n for n in names if n]


def strip_value(name):
    """"Sapphire of Dodge +12%" -> "Sapphire of Dodge"; "Ruby of Shock (4d6)" -> "Ruby of Shock"."""
    return re.sub(r'\s*(?:[+-]?\d+(?:\.\d+)?%?|\(\d+d\d+\))$', '', name.strip())


class AugmentIndex:
    def __init__(self, augments):
        self.augments = augments
        self.by_name = defaultdict(list)
        self.by_norm = defaultdict(list)
        self.by_loose = defaultdict(list)
        for augment in augments:
            self.by_name[augment['name'].strip().lower()].append(augment)
            self.by_norm[norm(augment['name'])].append(augment)
            self.by_loose[loose(augment['name'])].append(augment)

    def named(self, name, fits, value=None):
        """The augment called name; or, worded differently, the one called that whose name has value in it."""
        for table, key in ((self.by_name, name.strip().lower()), (self.by_norm, norm(name))):
            found = [a for a in table.get(key, []) if fits(a)]
            if found:
                return found[0]
        found = [a for a in self.by_loose.get(loose(name), []) if fits(a)]
        if value is not None:
            # a name with a number in it has to have this value: "Charisma +15" isn't a +3
            found = [a for a in found if not numbers_in(a['name']) or value in numbers_in(a['name'])]
        return found[0] if len(found) == 1 else None


def numbers_in(name):
    return [float(n) for n in re.findall(r'\d+(?:\.\d+)?', name)]


NO_LEVEL = object()


def level_for(augment, value, ml):
    """The ML to write for an augment chosen by level, or NO_LEVEL when the option's value isn't one of its levels'."""
    if not augment['choose'] or not augment['levels'] or not augment['values'] or value is None:
        return ml
    # either value list; a reduction DDOBuilder stores as negative (Spell Agility's -5) is the planner's +5
    value_lists = [augment['values'], augment.get('values2') or []]
    matches = sorted({i for values in value_lists for i, v in enumerate(values)
                      if (v == value or v == -value) and i < len(augment['levels'])})
    if not matches:
        return NO_LEVEL
    at_or_below = [i for i in matches if ml and augment['levels'][i] <= ml]
    return augment['levels'][(at_or_below or matches)[-1]]


def describe_match(index, text, fits):
    """The importer's fallback: every word of the line in the augment's name and description."""
    words = [w.lower() for w in text.split(' ') if w]
    if words and words[-1] == 'enhancement':
        words.pop()
    if not words:
        return None
    for augment in index.augments:
        if not fits(augment):
            continue
        haystack = (augment['name'] + ' ' + augment['desc']).lower()
        ok = True
        for word in words:
            value = re.match(r'[+-]?\d+', word)
            if augment['choose'] and value and int(value.group()) != 0:
                ok = augment['values'] is not None and int(value.group()) in augment['values']
            else:
                ok = word in haystack
            if not ok:
                break
        if ok:
            return augment
    return None


# Words that name no particular kind of slot
GENERIC_SLOT_WORDS = {'slot', 'bonus', 'set', 'prefix', 'suffix', 'extra', 'tier', 'accessory', 'weapon', 'armor',
                      'equipment', 'artifact', 'quarterstaff', 'the', 'of', 'in', 'one', 'following', 'empty',
                      'heroic', 'epic', 'legendary', 'item', 'upgrade', 'upgradeable'}


def slot_words(name):
    name = name.lower().replace("'s", '').replace('isle of dread', 'iod')
    return {w for w in re.findall(r'[a-z0-9]+', name) if w not in GENERIC_SLOT_WORDS}


def fits_system(system):
    """Which augments an option of the planner system can be: for a coloured slot, those of its colour; else
    those with a slot type holding all its distinctive words ("Dolorous (Accessory)" / "Dolorous Slot
    (Accessory)"; not "Nearly Finished" / "Nearly Complete: Ability Score"), never
    Cannith crafting's augments that merely share a name ("Charisma")."""
    types = slot_types(system)
    if types:
        return lambda a: bool(types & set(a['types']))
    words = slot_words(system)
    return lambda a: bool(words) and any(words <= slot_words(t) for t in a['types'])


def slot_types(system):
    """The DDOBuilder slot types an option of this planner system can go in, or None for any."""
    match = re.match(r'(\w+) Augment Slot$', system)
    if match and match.group(1) in COLOURS:
        return {match.group(1)}
    return None


def map_augments(crafting, index, aliases, report):
    out = {}
    for system, lists in sorted(crafting.items()):
        types = slot_types(system)
        fits = fits_system(system)
        for options in lists.values():
            for option in options:
                key = option_key(option)
                if not key:
                    continue
                value, ml = option_value(option), option.get('ml') or None
                augment, how = None, None
                for candidate in candidate_names(option, aliases):
                    augment = index.named(candidate, fits, value)
                    if augment:
                        how = 'name'
                        break
                if not augment and types:
                    affix = next((a for a in option.get('affixes', []) if a.get('type') != 'Bool'), None)
                    if affix:
                        text = f"+{affix['value']} {affix['type']} {affix['name']}"
                        augment, how = describe_match(index, text, fits), 'description'
                if not augment:
                    report['unmapped'][system].append(key)
                    continue
                level = level_for(augment, value, ml)
                if level is NO_LEVEL:
                    report['value'].append(f"{system}: {key} -> {augment['name'].strip()} has no level worth {value:g}")
                    continue
                entry = augment['name'].strip()
                entry = [entry, level] if level != ml else entry
                # a coloured slot takes other colours' augments, so they share one table
                bucket = out.setdefault(COLOURED if types else system, {})
                if key in bucket and bucket[key] != entry:
                    report['conflicts'].append(f'{system}: {key} -> {entry} and {bucket[key]}')
                    continue
                if key not in bucket:
                    report['how'][how] += 1
                bucket[key] = entry
    return out


def split_filigree(name):
    """Set and stat: "Celerity: +1 Dexterity", or for two sets' filigree "Celerity/Vigilance +2 Wisdom"."""
    set_name, colon, stat = name.partition(': ')
    if not colon:
        match = re.match(r'^(.*?/.*?) ([+-]?\d.*)$', name)
        if match:
            set_name, stat = match.groups()
    return norm(set_name), stat


def map_filigrees(planner, ddob_names, aliases, report):
    by_norm = {norm(n): n for n in ddob_names}
    by_set = defaultdict(list)
    for name in ddob_names:
        set_name, stat = split_filigree(name)
        by_set[set_name].append((name, loose(stat)))
    out = {}
    for name, filigree in sorted(planner.items()):
        value = next((number(a.get('value')) for a in filigree.get('affixes', [])), None)
        found = alias(name, aliases) or by_norm.get(norm(name))
        if not found:
            set_name, stat = split_filigree(name)
            words = set(loose(stat).split())
            members = by_set.get(set_name, [])
            # the same stat, else the only one of the set's naming all its words ("Spell Power" / "Universal Spell Power")
            for candidates in ([n for n, s in members if s == loose(stat)],
                               [n for n, s in members if words and words <= set(s.split())]):
                if len(candidates) > 1 and value is not None:
                    candidates = [c for c in candidates if value in numbers_in(c)] or candidates
                if len(candidates) == 1:
                    found = candidates[0]
                    break
        if found:
            out[name] = found
        else:
            report['filigrees'].append(name)
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('data_files', help="a DDOBuilder checkout's Output/DataFiles")
    parser.add_argument('--verbose', action='store_true', help='list every unmapped option')
    args = parser.parse_args()

    crafting = json.load(open(os.path.join(ROOT, 'data', 'crafting.json'), encoding='utf-8'))
    filigree = json.load(open(os.path.join(ROOT, 'data', 'filigree.json'), encoding='utf-8'))['filigrees']
    aliases = json.load(open(ALIASES, encoding='utf-8'))
    report = {'unmapped': defaultdict(list), 'value': [], 'filigrees': [], 'conflicts': [], 'how': Counter()}

    index = AugmentIndex(load_augments(args.data_files))
    result = {
        'augments': map_augments(crafting, index, aliases['augments'], report),
        'filigrees': map_filigrees(filigree, load_filigrees(args.data_files), aliases['filigrees'], report),
    }
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(result, f, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
        f.write('\n')

    mapped = sum(len(v) for v in result['augments'].values())
    print(f"augments: {mapped} mapped {dict(report['how'])}, "
          f"{sum(len(v) for v in report['unmapped'].values())} unmapped, {len(report['value'])} with no level for their value")
    for system, keys in sorted(report['unmapped'].items(), key=lambda kv: -len(kv[1])):
        print(f'  {len(keys):4}  {system}' + (': ' + '; '.join(keys) if args.verbose else ''))
    for line in report['value']:
        print('  value: ' + line)
    for line in report['conflicts']:
        print('  conflict: ' + line)
    print(f"filigrees: {len(result['filigrees'])} of {len(filigree)} mapped")
    for name in report['filigrees']:
        print('  unmapped filigree: ' + name)
    print(f'wrote {os.path.relpath(OUT, ROOT)} ({os.path.getsize(OUT)} bytes)')


if __name__ == '__main__':
    sys.exit(main())
