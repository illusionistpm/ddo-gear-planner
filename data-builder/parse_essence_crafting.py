import re

from bs4 import BeautifulSoup
from get_most_common_bonus_type import get_most_common_bonus_type
from write_json import write_json
from parse_affixes_from_cell import (
    BOOL_VARIANT_NAMES,
    SPELL_LORE_CANONICAL_NAMES,
    SPELL_POWER_CANONICAL_NAMES,
    canonicalize_affix_name,
)
from get_snapshot_path import get_snapshot_path
from get_inverted_synonym_map import get_inverted_synonym_map


ESSENCE_CRAFTING_SLOTS_PATH = get_snapshot_path('crafting', 'Essence_Crafting_table_1b.html')
ESSENCE_CRAFTING_TABLE_PATH = get_snapshot_path('crafting', 'Essence_Crafting_table_3b.html')


# Since 6 December 2026 the wiki gives each item type a section with one table,
# and only the section's heading says which type it is (the "Equipment slot"
# line above each table repeats Off Hand for shields, rune arms and orbs).
# One table can serve several types: Weapons is both Melee and Ranged.
ESSENCE_CRAFTING_SECTIONS = {
    'Belts': ['Belt'],
    'Boots': ['Boots'],
    'Bracers': ['Bracers'],
    'Cloaks': ['Cloak'],
    'Gloves': ['Gloves'],
    'Goggles': ['Goggles'],
    'Headgear': ['Helm'],
    'Necklaces': ['Necklace'],
    'Rings': ['Ring'],
    'Trinkets': ['Trinket'],
    'Armors, Clothes, Docents': ['Armor'],
    'Shields': ['Shield'],
    'Weapons': ['Melee', 'Ranged'],
    'Rune Arms': ['Rune Arm'],
    'Orbs': ['Orb'],
}

ESSENCE_CRAFTING_ITEM_TYPES = sorted({item_type for item_types in ESSENCE_CRAFTING_SECTIONS.values() for item_type in item_types})

# A slot table's column headings, by the affix location they list. Prefixes
# come in one column (Rune Arms) or two, dual ones first.
ESSENCE_CRAFTING_COLUMNS = {
    'Prefixes': 'Prefix',
    'Dual Prefixes': 'Prefix',
    'Single Prefixes': 'Prefix',
    'Suffixes': 'Suffix',
    'Extra': 'Extra',
}


def get_section_heading(table) -> str:
    heading = table.find_previous(['h2', 'h3', 'h4'])
    if heading is None:
        return ''
    return re.sub(r'\s*\[\s*edit\s*\]\s*$', '', heading.get_text(' ', strip=True))


SPELL_POWER_AFFIXES = [
    'Fire Spell Power',
    'Acid Spell Power',
    'Positive Spell Power',
    'Cold Spell Power',
    'Force Spell Power',
    'Electric Spell Power',
    'Negative Spell Power',
    'Radiance',
    'Reconstruction',
    'Sonic Spell Power',
]

INSIGHTFUL_SPELL_POWER_AFFIXES = [
    'Insightful Fire Spell Power',
    'Insightful Acid Spell Power',
    'Insightful Positive Spell Power',
    'Insightful Glaciation',
    'Insightful Force Spell Power',
    'Insightful Electric Spell Power',
    'Insightful Negative Spell Power',
    'Insightful Radiance',
    'Insightful Reconstruction',
    'Insightful Sonic Spell Power',
]

SPELL_LORE_AFFIXES = [
    'Acid Lore',
    'Fire Lore',
    'Healing Lore',
    'Cold Lore',
    'Kinetic Lore',
    'Lightning Lore',
    'Radiance Lore',
    'Repair Lore',
    'Sonic Lore',
    'Negative Lore',
]

RESISTANCE_AFFIXES = [
    'Fire Resistance',
    'Cold Resistance',
    'Acid Resistance',
    'Electric Resistance',
    'Sonic Resistance',
    'Light Resistance',
    'Negative Resistance',
    'Poison Resistance',
]

ABSORPTION_AFFIXES = [
    'Acid Absorption',
    'Cold Absorption',
    'Electricity Absorption',
    'Fire Absorption',
    'Sonic Absorption',
]

ABILITY_AFFIXES = ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma']

SKILL_AFFIXES = [
    'Balance',
    'Bluff',
    'Concentration',
    'Diplomacy',
    'Disable Device',
    'Haggle',
    'Heal',
    'Hide',
    'Intimidate',
    'Jump',
    'Listen',
    'Move Silently',
    'Open Lock',
    'Perform',
    'Repair',
    'Search',
    'Spellcraft',
    'Spot',
    'Swim',
    'Tumble',
]

SPELL_FOCUS_AFFIXES = [
    'Abjuration Focus',
    'Conjuration Focus',
    'Enchantment Focus',
    'Evocation Focus',
    'Illusion Focus',
    'Necromancy Focus',
    'Transmutation Focus',
]

EFFICIENT_METAMAGIC_AFFIXES = [
    'Efficient Metamagic - Empower',
    'Efficient Metamagic - Enlarge',
    'Efficient Metamagic - Extend',
    'Efficient Metamagic - Empower Healing',
    'Efficient Metamagic - Maximize',
]

NON_SCALING_AFFIXES = {
    'Immunity to Blindness',
    'Deathblock',
    *EFFICIENT_METAMAGIC_AFFIXES,
    'Eternal Faith',
    'Everbright',
    'Fearsome',
    'Feather Fall',
    'Ghost Touch',
    'Invulnerability',
    'Metalline',
    'Persuasion',
    'Regeneration',
    'Sacred',
    'Silver Flame',
    'Songblade',
    'True Seeing',
    'Unbalancing',
    'Underwater Action',
    'Vampirism',
    'Vengeful',
}

WIKI_ONLY_COMBINED_AFFIX_PREFIXES = (
    'Ability Damaging',
    'Aligned',
    'Alignment damage',
    'Bane',
    'Keen / Impact',
    # Since the wiki merged the Melee and Ranged tables it lists them apart,
    # qualified by weapon type: 'Keen (Piercing and Slashing weapons)'.
    'Keen (',
    'Impact (',
    'Lesser Arcane Spell Dexterity',
    'Damage',
    # The wiki's names for the two 'Damage (...)' entries since 6 December 2026.
    'Typed Damaging Effect',
    'Untyped Damaging Effect',
    # ... and, since 7 December 2026, by what they type: Elemental, Alignment, Physical.
    'Elemental Damaging Effect',
    'Alignment Damaging Effect',
    'Physical Damaging Effect',
    'Twilight',
)

ESSENCE_CRAFTING_LEGACY_COMPATIBILITY_OVERRIDES = {
    ('Armor', 'Suffix'): {
        'add': ['Sonic Spell Power'],
        'remove': ['Sonic Resistance'],
    },
    ('Belt', 'Suffix'): {
        'remove': ['Parrying'],
    },
    ('Bracers', 'Extra'): {
        'add': ['Insightful Perform'],
        'remove': ['Perform'],
    },
    ('Bracers', 'Prefix'): {
        'add': ['Resistance'],
    },
    ('Gloves', 'Suffix'): {
        'add': ['Resistance'],
        'remove': [
            'Insightful Assassinate',
            'Insightful Combat Mastery',
            'Spell Saves',
        ],
    },
    ('Helm', 'Suffix'): {
        'add': ['Spell Focus Mastery', 'Resistance'],
        'remove': ['Spell Saves', *SPELL_FOCUS_AFFIXES],
    },
    ('Necklace', 'Prefix'): {
        'remove': ['Illusion Resistance'],
    },
    ('Orb', 'Extra'): {
        'add': ['Insightful Deadly', 'Insightful Spell Resistance'],
    },
    ('Orb', 'Prefix'): {
        'add': ['Fortitude'],
        'remove': ['Constitution', 'Fortification'],
    },
    ('Orb', 'Suffix'): {
        'remove': ['Insightful Positive Spell Power'],
    },
    ('Ranged', 'Suffix'): {
        'remove': ['Doubleshot'],
    },
    ('Ring', 'Extra'): {
        'remove': INSIGHTFUL_SPELL_POWER_AFFIXES,
    },
    ('Trinket', 'Extra'): {
        'remove': ['Insightful Incite', 'Perform'],
    },
    ('Trinket', 'Prefix'): {
        'remove': ['Silver Flame'],
    },
    ('Trinket', 'Suffix'): {
        'add': ['Spell Focus Mastery', 'Resistance'],
        'remove': ['Spell Saves', 'Open Lock', 'Search', 'Spellcraft', *SPELL_FOCUS_AFFIXES, *SPELL_LORE_AFFIXES],
    },
}


# A dual prefix: one option that grants two effects, written "Watchful
# (Heightened Awareness + Dodge)". It becomes an option keyed in that same
# form, with each effect's name normalized; build_essence_crafting_data gives
# it, in the output's "compounds", its in-game name and each effect's own progression.
DUAL_AFFIX_PATTERN = re.compile(r'^([^()]+?)\s*\(\s*([^()+]+?)\s*\+\s*([^()+]+?)\s*\)$')

# A dual prefix's effects as the wiki names them there -> as everywhere else.
DUAL_AFFIX_COMPONENT_NAMES = {
    'Electric Absorption': 'Electricity Absorption',
    'Protection From Evil': 'Protection from Evil',
    'Reflex Save': 'Reflex',
    'Trap The Soul': 'Trap the Soul',
    'Will Save': 'Will',
}


def parse_dual_affix(affix: str) -> tuple[str, list[str]] | None:
    affix = affix.replace('\xa0', ' ').strip()
    repeated = DUAL_AFFIX_REPEATED_NAME.match(affix)
    if repeated is not None:
        affix = f'{repeated.group("name")} ({affix[repeated.end():]}'
    match = DUAL_AFFIX_PATTERN.match(affix)
    if match is None:
        return None
    return match.group(1), [match.group(2), match.group(3)]


def is_dual_affix(affix: str) -> bool:
    return parse_dual_affix(affix) is not None


def normalize_dual_affix_component(component: str) -> str:
    # Bare "Resistance" is the saving throw bonus; normalize_essence_crafting_wiki_affix
    # would make it Spell Saves, which a dual names separately (Spellwarded).
    if component == 'Resistance':
        return 'Resistance'
    name = normalize_essence_crafting_wiki_affix(component)
    return DUAL_AFFIX_COMPONENT_NAMES.get(name, name)


def get_dual_affix_option(affix: str) -> str:
    parsed = parse_dual_affix(affix)
    assert parsed is not None
    name, components = parsed
    return f'{name} ({" + ".join(normalize_dual_affix_component(c) for c in components)})'


def canonicalize_essence_crafting_affix_name(affix: str) -> str:
    if affix.startswith('Insightful '):
        return 'Insightful ' + canonicalize_essence_crafting_affix_name(affix.removeprefix('Insightful '))
    return standardize_immunity_name(canonicalize_affix_name(affix))


def standardize_immunity_name(affix: str) -> str:
    # Immunities are named "Immunity to X" everywhere (affix_synonyms.json maps
    # the wiki's "X Immunity"). Only those synonyms apply here: the others would
    # rename options whose names saved build URLs carry (Vitality, Striding).
    canonical = get_inverted_synonym_map().get(affix, affix)
    return canonical if canonical.startswith('Immunity to ') else affix


def normalize_wiki_stat_name(stat: str) -> str:
    stat = stat.replace('*', '').replace('Ins.', 'Insightful').strip()
    stat = stat.title()
    # The wiki labels some rows with their damage dice ("Bashing (Xd6)",
    # "Vampirism (Xd2)"); the affix is the name without them.
    stat = re.sub(r'\s*\(Xd\d+\)$', '', stat)
    replacements = {
        # Row labels the wiki has used since it reworded them.
        '(Single School) Resistance': 'Enchantment/Illusion Resistance',
        'Insightful (Single School) Resistance': 'Insightful Enchantment/Illusion Resistance',
        '(Single Energy) Lore': 'Lore',
        'Spell Lore (All Nrg)': 'Spell Lore',
        '(Energy) Resistance': 'Elemental Resistance',
        'Insightful (Energy) Resistance': 'Insightful Elemental Resistance',
        'Resistance(Save)': 'Resistance',
        'Parrying (Ins Saves)': 'Parrying',
        'Skill (Safe Umd)': 'Skill',
        'Insightful Skill (Safe Umd)': 'Insightful Skill',
        'Spell Penetration': 'Penetration',
        'Insightful Spell Penetration': 'Insightful Penetration',
        'Alacrity Ranged/Melee': 'Alacrity',
        'Armor-Piercing': 'Armor-piercing',
        'Insightful Ench/Ill Resistance': 'Insightful Enchantment/Illusion Resistance',
        'Insightful Poi/Dis Ward': 'Insightful Poison/Disease Ward',
        'Insightful Spell Focus (One)': 'Insightful Spell Focus',
        'Insightful Spell Focus Mastery': 'Insightful Spell Focus Mastery',
        'Insightful Spellpower': 'Insightful Spell Power',
        'Insightful Vertigo /Stunning/Shatter': 'Insightful Vertigo/Stunning/Shatter',
        'Lore (All)': 'Spell Lore',
        'Lore (One Type)': 'Lore',
        'Reflex/Fortitude/Will': 'Saves',
        # The wiki's bare "Resistance" rows are elemental resistance; its saves
        # bonus is "Resistance (save)", which is the Resistance option.
        'Resistance': 'Elemental Resistance',
        'Insightful Resistance': 'Insightful Elemental Resistance',
        'Resistance (Save)': 'Resistance',
        'Spell Focus (One Type)': 'Spell Focus',
        'Spell Focus Mastery': 'Spell Focus Mastery',
        'Spellpower': 'Spell Power',
        'Spellcasting Implement': 'Spellcasting Implement',
        'Spell Resistance (Sr)': 'Spell Resistance',
        'Weapon Dice Mult': 'Weapon Dice Multiplier',
    }
    return replacements.get(stat, stat)


def parse_wiki_value(value: str) -> int | float | str | None:
    value = value.strip()
    if value in ['', '-', '??', '?']:
        return None
    # "(2)": the wiki marks a value it hasn't confirmed this way (Good Luck's
    # row). Treat it as unknown rather than guess.
    if re.fullmatch(r'\(\s*\d+(\.\d+)?\s*\)', value):
        return None
    if 'd' in value:
        return value
    number = float(value)
    if number.is_integer():
        return int(number)
    return number


def get_essence_crafting_progression_from_wiki(soup: BeautifulSoup) -> tuple[list[int], dict[str, list[int | float | str | None]]]:
    data_table = None
    for table in soup.find_all('table'):
        first_row = table.find('tr')
        if not first_row:
            continue
        headers = [cell.get_text(' ', strip=True) for cell in first_row.find_all(['th', 'td'])]
        if headers and headers[0] == 'Min Level':
            data_table = table
            break

    if data_table is None:
        raise ValueError('Unable to find Essence Crafting table with Min Level header')

    rows = data_table.find_all('tr')
    level_cells = [cell.get_text(' ', strip=True) for cell in rows[0].find_all(['th', 'td'])][1:]
    levels = [int(level) for level in level_cells]

    progressions = {}
    for row in rows[1:]:
        cells = [cell.get_text(' ', strip=True) for cell in row.find_all(['th', 'td'])]
        if len(cells) != len(levels) + 1:
            continue
        key = normalize_wiki_stat_name(cells[0])
        if key in progressions:
            # Two rows normalizing to one key would silently give one row's
            # options the other's values.
            raise ValueError(f'Essence Crafting table rows collide on {key!r} (row {cells[0]!r})')
        progressions[key] = [parse_wiki_value(value) for value in cells[1:]]

    return levels, progressions


def load_essence_crafting_progression_from_wiki(path: str = ESSENCE_CRAFTING_TABLE_PATH) -> tuple[list[int], dict[str, list[int | float | str | None]]]:
    with open(path, 'r', encoding='utf-8') as fh:
        soup = BeautifulSoup(fh.read(), 'html.parser')
    return get_essence_crafting_progression_from_wiki(soup)


def get_direct_text_without_nested_lists(li) -> str:
    li_copy = BeautifulSoup(str(li), 'html.parser').find('li')
    if li_copy is None:
        return ''
    for nested_list in li_copy.find_all(['ul', 'ol']):
        nested_list.decompose()
    # The wiki now writes "Insightful" as <abbr title="Insightful">Ins</abbr>.
    for abbreviation in li_copy.find_all('abbr', title=True):
        abbreviation.string = abbreviation['title']
    # Since 7 December 2026 the wiki shows a dual prefix's effects in a tooltip
    # ('Watchful<icon>[Heightened Awareness + Dodge]') where it printed them in
    # parentheses. Put the parentheses back; 'One of ...' tooltips have no ' + '.
    for tooltip in li_copy.select('span.has_tooltip > span.tooltip'):
        # Since December 2026 a tooltip repeats the name before its effects
        # ("Assassin's ⇒ Doublestrike + Deception").
        tooltip_text = re.sub(r'^[^⇒]*⇒\s*', '', tooltip.get_text(' ', strip=True))
        if re.fullmatch(r'[^+()]+ \+ [^+()]+', tooltip_text):
            tooltip.string = f'({tooltip_text})'
    # A '*' is the wiki's footnote mark on a choice ('(Alignment) Effect*'), and
    # a stray "''" (unclosed italic markup) sits in some tooltips.
    text = li_copy.get_text(' ', strip=True).replace("''", ' ')
    return re.sub(r'\s+', ' ', re.sub(r'\s*\*', '', text)).strip()


def normalize_essence_crafting_wiki_affix(affix: str) -> str:
    affix = affix.replace('\xa0', ' ').strip()
    affix = affix.replace('Armor Piercing', 'Armor-Piercing')
    affix = affix.replace('Spellsight', 'Spellcraft')
    affix = affix.replace('True Sight', 'True Seeing')
    affix = affix.replace('Glaciation', 'Cold Spell Power')
    affix = affix.replace('Ins.', 'Insightful')
    affix = affix.removesuffix(' (select school)')
    affix = affix.removesuffix(' (one type)')
    affix = affix.removesuffix(' (all)')
    affix = affix.removesuffix(' (saves)')
    affix = affix.split(' (except ')[0]
    affix = affix.split(' on a critical hit')[0]
    affix = affix.strip()
    if affix == 'Resistance':
        return 'Spell Saves'
    if affix == 'Bashing':
        return 'Bashing'
    return canonicalize_essence_crafting_affix_name(affix.title())


def with_insightful_prefix(affixes: list[str]) -> list[str]:
    return [f'Insightful {affix}' for affix in affixes]


def normalize_wiki_parentheses(text: str) -> str:
    """get_text(' ') pads what a link or italic sits in: '( Ability ) :'."""
    return re.sub(r'\s+\)', ')', re.sub(r'\(\s+', '(', text))


# Since 8 December 2026 the wiki writes each choice of enchantment as
#   [Insightful ](Kind) Noun [to ]One of[ only] : a, b, or c
# '(Energy) Resistance One of : Fire , Cold , ...'. Its editors have relabelled
# the kind ('Element' became 'Energy') and respaced it ('( Spell Power )') from
# one night to the next, so the kind is ignored: the options are read as what
# they are, each option with the noun ('Fire' + 'Resistance').
WIKI_ONE_OF = re.compile(
    r'^(?P<insightful>Insightful )?\((?P<kind>[^()]+)\)\s*(?P<noun>.*?)\s*(?:\bto\s+)?\bone of\b(?:\s+only)?\s*:?\s*(?P<options>.*)$',
    re.IGNORECASE)

# Choices by noun the planner doesn't offer: weapons' on-hit damage
# ('(Elemental) Effect', '(Alignment) Effect', '(Creature) Bane', '(Ability) Damaging').
WIKI_ONE_OF_SKIPPED_NOUNS = {'effect', 'bane', 'damaging'}

# An option, or option + noun, as the wiki names it -> as the planner does.
WIKI_ONE_OF_NAMES = {
    **SPELL_POWER_CANONICAL_NAMES,
    **SPELL_LORE_CANONICAL_NAMES,
    'Light Lore': 'Radiance Lore',
    'Positive Amplification': 'Healing Amplification',
}

# Options no item or crafting carries, so the planner has nothing to plan.
WIKI_ONE_OF_NOT_OFFERED = {'Divination Focus', 'Innate Attack Focus', 'Fire Spells Focus'}

# What a choice expands to, when its options all belong to one of these: the
# whole list, in this order, which is the order data/ and build URLs have.
WIKI_ONE_OF_FAMILIES = [
    SPELL_POWER_AFFIXES,
    SPELL_LORE_AFFIXES,
    RESISTANCE_AFFIXES,
    ABSORPTION_AFFIXES,
    SPELL_FOCUS_AFFIXES,
    ['Poison Ward', 'Disease Ward'],
    ['Enchantment Resistance', 'Illusion Resistance'],
    ['Fortitude', 'Reflex', 'Will'],
    ['Healing Amplification', 'Negative Amplification', 'Repair Amplification'],
]


def get_wiki_one_of_options(options: str) -> list[str]:
    options = re.sub(r'\([^()]*\)', ' ', options.replace('|', ' '))
    return [option.strip().title() for option in re.split(r',|•|\bor\b', options, flags=re.IGNORECASE)
            if option.strip()]


def expand_wiki_one_of(affix: str) -> list[str] | None:
    """A '(Kind) Noun One of : ...' choice as the planner's affixes, or None
    for any other entry."""
    match = WIKI_ONE_OF.match(affix)
    if match is None:
        return None
    noun = match.group('noun').strip().title()
    if noun.lower() in WIKI_ONE_OF_SKIPPED_NOUNS:
        return []
    affixes = []
    for option in get_wiki_one_of_options(match.group('options')):
        name = f'{option} {noun}' if noun else option
        name = WIKI_ONE_OF_NAMES.get(name, WIKI_ONE_OF_NAMES.get(option, name))
        if name not in WIKI_ONE_OF_NOT_OFFERED and name not in affixes:
            affixes.append(name)
    family = next((family for family in WIKI_ONE_OF_FAMILIES if affixes and set(affixes) <= set(family)), None)
    if family is not None:
        affixes = list(family)
    # Anything else is a new choice: its names go through as they are, and an
    # unknown one fails the build naming itself, in 'Unable to find progressions'.
    if match.group('insightful'):
        return INSIGHTFUL_SPELL_POWER_AFFIXES if family is SPELL_POWER_AFFIXES else with_insightful_prefix(affixes)
    return affixes


# '(Ability) :' and '(Skill) :' head a nested list of them (the wiki used to
# write 'Abilities:' and 'Skills:'); 'Insightful' in front applies to each.
# Any kind in parentheses will do, for the same reason as WIKI_ONE_OF.
WIKI_GROUP_HEADING = re.compile(r'^(Insightful )?\([^()]+\)\s*:\s*(.*)$')


# Since December 2026 the wiki lists the per-element dual prefixes as one
# entry: "(element) Resistant ⇒ Acid (Earth) (Acid Resistance + Resistance),
# Flame (...), ... or Lightning (...)". Each variant is the option the wiki
# used to list on its own: "Acid Resistant (Acid Resistance + Resistance)".
ELEMENT_DUAL_AFFIX = re.compile(r'^\(elem[^()]*\)\s+(?P<suffix>[^()⇒]+?)\s+\(element\)\s+[^()⇒]+?\s*⇒\s*(?P<variants>.+)$', re.IGNORECASE)
ELEMENT_DUAL_VARIANT = re.compile(r'^(?P<element>[^\s()]+)(?:\s+\([^()+]+\))*\s+\((?P<effects>[^()]+\+[^()]+)\)$')
# The element word the options were already named with, where the wiki's differs.
ELEMENT_DUAL_NAMES = {'Lightning': 'Electric'}
# The options whose names aren't "<element> <suffix>": (suffix, element) -> name.
ELEMENT_DUAL_OPTION_NAMES = {
    ('Warded', 'Earth'): 'Earthwarded',
    ('Warded', 'Fire'): 'Firewarded',
    ('Warded', 'Ice'): 'Icewarded',
    ('Warded', 'Air'): 'Airwarded',
    ('Attuned', 'Windswept'): 'Windswept',
}

# Since December 2026 the wiki repeats a dual prefix's name inside its
# parentheses: "Willful (Willful ⇒ Wisdom + Will Save)".
DUAL_AFFIX_REPEATED_NAME = re.compile(r'^(?P<name>[^()]+?)\s*\(\s*(?P=name)\s*⇒\s*', re.IGNORECASE)


def expand_element_dual_affix(affix: str) -> list[str] | None:
    match = ELEMENT_DUAL_AFFIX.match(affix)
    if match is None:
        return None
    suffix = match.group('suffix').strip().title()
    options = []
    for variant in re.split(r'\s*,\s*(?:or\s+)?', match.group('variants').strip(), flags=re.IGNORECASE):
        parsed = ELEMENT_DUAL_VARIANT.match(variant.strip())
        if parsed is None:
            raise ValueError(f'Unreadable element variant {variant!r} of {affix!r}')
        element = parsed.group('element').title()
        element = ELEMENT_DUAL_NAMES.get(element, element)
        name = ELEMENT_DUAL_OPTION_NAMES.get((suffix, element), f'{element} {suffix}')
        options.append(get_dual_affix_option(f'{name} ({parsed.group("effects")})'))
    return options


# Since December 2026 the wiki lists some options that used to be entries of
# their own as one, with the options in its tooltip: "Double (hit) ⇒
# Doublestrike (Melee only), or Doubleshot (Range or Thrown only)".
WIKI_ALTERNATIVES = re.compile(r'^[^⇒+]+?\s*⇒\s*(?P<options>[^()+⇒]+(?:\s*\([^()+]*\)[^()+⇒]*)*)$')


def expand_wiki_alternatives(affix: str) -> list[str] | None:
    match = WIKI_ALTERNATIVES.match(affix)
    if match is None:
        return None
    options = re.sub(r'\([^()]*\)', ' ', match.group('options'))
    names = [normalize_essence_crafting_wiki_affix(option) for option in re.split(r',|\bor\b', options, flags=re.IGNORECASE)
             if option.strip()]
    return list(dict.fromkeys(names))


def expand_essence_crafting_wiki_affix(affix: str) -> list[str]:
    affix = affix.replace('\xa0', ' ').strip()
    element_options = expand_element_dual_affix(affix)
    if element_options is not None:
        return element_options
    if not affix or affix in ['(none)', 'Abilities:', 'Skills:']:
        return []
    if affix.startswith('Abilities:') or affix.startswith('Abilities :'):
        affix = affix.split(':', 1)[1].strip()
        return [] if affix in ['', '(none)'] else expand_essence_crafting_wiki_affix(affix)
    if affix.startswith('Skills:'):
        affix = affix.removeprefix('Skills:').strip()
        return [] if affix in ['', '(none)'] else expand_essence_crafting_wiki_affix(affix)
    affix = normalize_wiki_parentheses(affix)
    if any(affix.startswith(prefix) for prefix in WIKI_ONLY_COMBINED_AFFIX_PREFIXES):
        return []
    one_of = expand_wiki_one_of(affix)
    if one_of is not None:
        return one_of
    alternatives = expand_wiki_alternatives(affix)
    if alternatives is not None:
        return alternatives
    # Since 6 December 2026 the wiki says 'Elemental Resistance' and
    # 'Elemental Absorption' for what it called 'Resistance' and 'Absorption',
    # and names some entries' bonus type: 'Healing Amplification (competence bonus)'.
    affix = re.sub(r'^(Insightful )?Elemental (Resistance|Absorption)\b', r'\1\2', affix)
    # ('(competence)' without the word 'bonus' since 7 December 2026).
    affix = re.sub(r'\s*\((Competence|Profane|Enhancement|Insight|Quality|Exceptional|Equipment|Sacred|Luck|Artifact)( bonus)?\)$',
                   '', affix, flags=re.IGNORECASE)
    affix = re.sub(r'\s*\(\w+ bonus\)$', '', affix, flags=re.IGNORECASE)
    # What the wiki listed as one 'Ability Damaging (...) on a critical hit'
    # until December 2026, one ability at a time (with its 'Dexteriry' typo).
    if re.fullmatch(r'Critical (Str|Dex|Con|Int|Wis|Cha)\w* Damage', affix, re.IGNORECASE):
        return []
    if is_dual_affix(affix):
        return [get_dual_affix_option(affix)]
    if affix.startswith('Efficient Metamagic'):
        return EFFICIENT_METAMAGIC_AFFIXES
    if affix.startswith('Insightful Spell Power'):
        return INSIGHTFUL_SPELL_POWER_AFFIXES
    if affix.startswith('Spell Power'):
        return SPELL_POWER_AFFIXES
    if affix.startswith('Spell Lore') and any(all_types in affix.lower() for all_types in ('(universal)', '(all types)', '(all nrg)')):
        return ['Spell Lore']
    if affix.startswith('Insightful Spell Lore') or affix.startswith('Spell Lore'):
        return SPELL_LORE_AFFIXES
    if affix.startswith('Insightful Resistance'):
        return with_insightful_prefix(RESISTANCE_AFFIXES)
    if affix.startswith(('Resistance (Fire', 'Resistance (Acid', 'Resistance Fire', 'Resistance Acid', 'Resistance One of')):
        return RESISTANCE_AFFIXES
    if affix.startswith('Absorption'):
        return ABSORPTION_AFFIXES
    if affix.startswith('Insightful Spell Focus'):
        return with_insightful_prefix(SPELL_FOCUS_AFFIXES)
    if affix.startswith('Spell Focus'):
        return SPELL_FOCUS_AFFIXES
    return [normalize_essence_crafting_wiki_affix(affix)]


def get_list_items(list_element) -> list:
    """A list's own items. Since 9 December 2026 an unclosed italic in the
    wiki's markup ('(all NRG)') wraps the items after it in <i> elements,
    which are not direct children of the list but still belong to it."""
    return [li for li in list_element.find_all('li') if li.find_parent(['ul', 'ol']) is list_element]


def get_essence_crafting_affixes_from_list_item(li) -> list[str]:
    text = get_direct_text_without_nested_lists(li)
    nested_affixes: list[str] = []
    for nested_list in li.find_all(['ul', 'ol'], recursive=False):
        for nested_li in get_list_items(nested_list):
            nested_affixes.extend(get_essence_crafting_affixes_from_list_item(nested_li))
    if text in ['Abilities:', 'Skills:']:
        return nested_affixes
    heading = WIKI_GROUP_HEADING.match(normalize_wiki_parentheses(text))
    if heading:
        affixes = expand_essence_crafting_wiki_affix(heading.group(2)) + nested_affixes
        return with_insightful_prefix(affixes) if heading.group(1) else affixes
    affixes = expand_essence_crafting_wiki_affix(text)
    if nested_affixes and text.startswith('Insightful ') and text.removeprefix('Insightful ') not in ('Abilities', 'Skills'):
        # An item with a list under it that isn't a heading: the wiki lost the
        # "Ins (Skill) :" line above the skills of Bracers' "Ins Fortification",
        # which leaves them nested under it. They were Insightful before.
        nested_affixes = [affix if affix.startswith('Insightful ') else f'Insightful {affix}' for affix in nested_affixes]
    return affixes + nested_affixes


def get_essence_crafting_affixes_from_cell(cell) -> list[str]:
    affixes: list[str] = []
    for affix_list in cell.find_all(['ul', 'ol']):
        if affix_list.find_parent('li') is not None:
            continue
        for li in get_list_items(affix_list):
            affixes.extend(get_essence_crafting_affixes_from_list_item(li))

    unique_affixes = []
    for affix in affixes:
        if affix not in unique_affixes:
            unique_affixes.append(affix)
    return unique_affixes


def get_table_cells_by_column(table) -> list[tuple[object, list[int]]]:
    """Each data cell of a table below its heading row, with the columns it
    covers, row and column spans resolved. Heading cells inside the body (the
    Trinkets table's "Shared Enchantments") take their place but are left out."""
    cells = []
    occupied: set[tuple[int, int]] = set()
    for row_index, row in enumerate(table.find_all('tr')[1:]):
        column = 0
        for cell in row.find_all(['th', 'td'], recursive=False):
            while (row_index, column) in occupied:
                column += 1
            colspan = int(cell.get('colspan', 1))
            rowspan = int(cell.get('rowspan', 1))
            columns = list(range(column, column + colspan))
            for spanned_row in range(row_index, row_index + rowspan):
                occupied.update((spanned_row, spanned_column) for spanned_column in columns)
            if cell.name == 'td':
                cells.append((cell, columns))
            column += colspan
    return cells


def get_essence_crafting_header_locations(headers: list[str]) -> tuple[list[str], set[int]] | None:
    """The location (Prefix, Suffix, Extra) of each column, with the columns
    that are only the later part of a split heading, or None when these
    aren't the headers of an item type table. The wiki split "Suffixes" over two
    heading cells ("Suff" and "ixes", for a styled divider between them), so a
    run of cells that together spell a known heading is one heading that covers
    all of them."""
    locations: list[str] = []
    tails: set[int] = set()
    index = 0
    while index < len(headers):
        for end in range(index + 1, len(headers) + 1):
            name = ''.join(headers[index:end])
            if name in ESSENCE_CRAFTING_COLUMNS:
                locations.extend([ESSENCE_CRAFTING_COLUMNS[name]] * (end - index))
                tails.update(range(index + 1, end))
                index = end
                break
        else:
            return None
    return (locations, tails) if locations else None


def get_essence_crafting_item_types_from_wiki(soup: BeautifulSoup) -> dict[str, dict[str, list[str]]]:
    item_types: dict[str, dict[str, list[str]]] = {}
    unknown_sections: list[str] = []
    for table in soup.find_all('table'):
        rows = table.find_all('tr')
        if not rows:
            continue
        headers = [cell.get_text(' ', strip=True) for cell in rows[0].find_all(['th', 'td'], recursive=False)]
        header_locations = get_essence_crafting_header_locations(headers)
        if header_locations is None:
            continue
        locations, split_tails = header_locations

        affixes: dict[str, list[str]] = {'Prefix': [], 'Suffix': [], 'Extra': []}
        # A cell spanning several columns (shared enchantments, which go in a
        # single prefix or a suffix) lists its affixes under each.
        for cell, columns in get_table_cells_by_column(table):
            cell_affixes = get_essence_crafting_affixes_from_cell(cell)
            if all(column in split_tails for column in columns) and columns[-1] + 1 < len(locations):
                # Lying in only the later part of a split heading, it is the
                # left half of what follows: the Trinkets table's Extra
                # enchantments carry on there, under the shared ones' row.
                columns = [columns[-1] + 1]
            for location in dict.fromkeys(locations[column] for column in columns if column < len(locations)):
                affixes[location].extend(affix for affix in cell_affixes if affix not in affixes[location])

        heading = get_section_heading(table)
        if heading not in ESSENCE_CRAFTING_SECTIONS:
            unknown_sections.append(heading)
            continue
        for item_type in ESSENCE_CRAFTING_SECTIONS[heading]:
            if item_type in item_types:
                raise ValueError(f'Two Essence Crafting tables for {item_type}: the second is under {heading!r}')
            item_types[item_type] = {location: list(values) for location, values in affixes.items()}

    if unknown_sections:
        # All of them at once: a wiki relabelling touches every section, and
        # each round trip to see the next one is a full Data Auto Updater run.
        raise ValueError(f'Essence Crafting tables under unknown headings: {unknown_sections}')
    missing = sorted(set(ESSENCE_CRAFTING_ITEM_TYPES) - set(item_types.keys()))
    if missing:
        headings = [re.sub(r'\s*\[\s*edit\s*\]\s*$', '', heading.get_text(' ', strip=True))
                    for heading in soup.find_all(['h2', 'h3', 'h4'])]
        raise ValueError(f'Missing Essence Crafting item type tables: {missing}; the page\'s headings are {headings}')
    apply_essence_crafting_legacy_compatibility_overrides(item_types)
    return item_types


def apply_essence_crafting_legacy_compatibility_overrides(item_types: dict[str, dict[str, list[str]]]) -> None:
    for (item_type, affix_loc), override in ESSENCE_CRAFTING_LEGACY_COMPATIBILITY_OVERRIDES.items():
        affixes = item_types[item_type][affix_loc]
        for affix in override.get('remove', []):
            while affix in affixes:
                affixes.remove(affix)
        for affix in override.get('add', []):
            if affix not in affixes:
                affixes.append(affix)


def load_essence_crafting_item_types_from_wiki(path: str = ESSENCE_CRAFTING_SLOTS_PATH) -> dict[str, dict[str, list[str]]]:
    with open(path, 'r', encoding='utf-8') as fh:
        soup = BeautifulSoup(fh.read(), 'html.parser')
    return get_essence_crafting_item_types_from_wiki(soup)


def get_wiki_progression_key(affix: str) -> str | None:
    base_affix = affix.removeprefix('Insightful ')
    prefix = 'Insightful ' if affix.startswith('Insightful ') else ''

    if base_affix in ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma']:
        return f'{prefix}Ability'
    if base_affix in ['Enchantment Resistance', 'Illusion Resistance']:
        return f'{prefix}Enchantment/Illusion Resistance'
    if base_affix in ['Poison Ward', 'Disease Ward']:
        return f'{prefix}Poison/Disease Ward'
    if base_affix in ['Fortitude', 'Reflex', 'Will']:
        return 'Saves'
    if base_affix in ['Shatter', 'Stunning', 'Vertigo']:
        return f'{prefix}Vertigo/Stunning/Shatter'
    if base_affix in ['Acid Resistance', 'Cold Resistance', 'Electric Resistance', 'Fire Resistance',
                      'Light Resistance', 'Negative Resistance', 'Poison Resistance', 'Sonic Resistance']:
        return f'{prefix}Elemental Resistance'
    if base_affix in ['Healing Amplification', 'Negative Amplification', 'Repair Amplification']:
        return 'Amplification'
    if base_affix in ['Acid Lore', 'Cold Lore', 'Fire Lore', 'Healing Lore', 'Ice Lore', 'Kinetic Lore',
                      'Lightning Lore', 'Negative Lore', 'Radiance Lore', 'Repair Lore', 'Sonic Lore', 'Void Lore']:
        return 'Lore'
    if affix == 'Spell Lore':
        return 'Spell Lore'
    if base_affix in ['Acid Absorption', 'Cold Absorption', 'Electricity Absorption', 'Fire Absorption', 'Sonic Absorption',
                      'Force Absorption', 'Light Absorption', 'Negative Absorption', 'Poison Absorption']:
        return 'Absorption'
    if base_affix in ['Acid Spell Power', 'Fire Spell Power', 'Positive Spell Power', 'Repair Spell Power',
                      'Cold Spell Power', 'Kinetic Spell Power', 'Lightning Spell Power', 'Electric Spell Power',
                      'Negative Spell Power', 'Light Spell Power', 'Sonic Spell Power', 'Force Spell Power',
                      'Radiance', 'Reconstruction']:
        return f'{prefix}Spell Power'
    if base_affix in ['Abjuration Focus', 'Conjuration Focus', 'Enchantment Focus', 'Evocation Focus',
                      'Illusion Focus', 'Necromancy Focus', 'Transmutation Focus']:
        return f'{prefix}Spell Focus'
    if base_affix in ['Balance', 'Bluff', 'Concentration', 'Diplomacy', 'Disable Device', 'Haggle',
                      'Heal', 'Hide', 'Intimidate', 'Jump', 'Listen', 'Move Silently', 'Open Lock',
                      'Perform', 'Repair', 'Search', 'Spellcraft', 'Spot', 'Swim', 'Tumble']:
        return f'{prefix}Skill'
    if affix in ['Melee Alacrity', 'Ranged Alacrity']:
        return 'Alacrity'
    if affix == 'Armor-Piercing':
        return 'Armor-piercing'
    if affix in ['Insightful Glaciation', 'Insightful Cold Spell Power']:
        return 'Insightful Spell Power'
    if affix in ['Glaciation', 'Cold Spell Power']:
        return 'Spell Power'
    if affix == 'Magical Sheltering' or affix == 'Physical Sheltering':
        return 'Sheltering'
    if affix == 'Insightful Magical Sheltering' or affix == 'Insightful Physical Sheltering':
        return 'Insightful Sheltering'
    if affix == 'Spell Penetration':
        return 'Penetration'
    if affix == 'Insightful Spell Penetration':
        return 'Insightful Penetration'
    return affix


def get_max_known_level(
    levels: list[int],
    wiki_keys_used: set[str],
    wiki_progression: dict[str, list[int | float | str | None]],
    minimum_known_level: int,
) -> int:
    max_known_level = minimum_known_level
    for index, level in enumerate(levels):
        if level <= minimum_known_level:
            continue
        if all(wiki_progression[key][index] is not None for key in wiki_keys_used):
            max_known_level = level
        else:
            break
    return max_known_level


def get_essence_crafting_affix_order(item_types: dict[str, dict[str, list[str]]]) -> list[str]:
    affix_order: list[str] = []
    for item_type_slots in item_types.values():
        for affixes in item_type_slots.values():
            for affix in affixes:
                if affix not in affix_order:
                    affix_order.append(affix)
    return affix_order


def build_essence_crafting_data() -> dict:
    assumedBonusTypeMap = get_most_common_bonus_type()
    assumedBonusTypeMap['Perform'] = 'Enhancement'
    assumedBonusTypeMap['Spell Lore'] = 'Equipment'
    assumedBonusTypeMap['Songblade'] = 'Bool'
    assumedBonusTypeMap['Spell Focus Mastery'] = 'Equipment'
    assumedBonusTypeMap['Negative Amplification'] = 'Profane'
    wiki_levels, wiki_progression = load_essence_crafting_progression_from_wiki()
    itemTypes = load_essence_crafting_item_types_from_wiki()

    output = {}
    progression = {}
    output['progression'] = progression
    output['itemTypes'] = itemTypes
    output['bonusTypes'] = assumedBonusTypeMap
    wiki_keys_used = set()

    compounds: dict[str, dict] = {}
    unvalued_duals: dict[str, list[str]] = {}

    def get_component_progression(component: str) -> list | None:
        wiki_key = get_wiki_progression_key(component)
        if wiki_key in wiki_progression and any(value is not None for value in wiki_progression[wiki_key]):
            wiki_keys_used.add(wiki_key)
            values = list(wiki_progression[wiki_key])
        elif component in NON_SCALING_AFFIXES or assumedBonusTypeMap.get(component) == 'Bool':
            values = [1] * len(wiki_levels)
        else:
            return None
        return [1] * len(values) if assumedBonusTypeMap.get(component) == 'Bool' else values

    unprogressed: list[str] = []
    for affix in get_essence_crafting_affix_order(itemTypes):
        dual = parse_dual_affix(affix)
        if dual is not None:
            components = {component: get_component_progression(component) for component in dual[1]}
            missing = [component for component, values in components.items() if values is None]
            if missing:
                unvalued_duals[affix] = missing
            else:
                # The in-game name is what the crafting device offers; the site shows it.
                compounds[affix] = {'name': dual[0], 'affixes': components}
            continue

        wiki_key = get_wiki_progression_key(affix)
        if wiki_key in wiki_progression and any(value is not None for value in wiki_progression[wiki_key]):
            wiki_keys_used.add(wiki_key)
            progVals = wiki_progression[wiki_key]
        elif affix in NON_SCALING_AFFIXES:
            progVals = [1] * len(wiki_levels)
        else:
            unprogressed.append(affix)
            continue

        if assumedBonusTypeMap.get(affix) == 'Bool':
            # Checklist affixes only need to be present. The wiki lists some
            # (Bashing, Shield Spikes, Vampirism) with damage dice ("1d6").
            progVals = [1] * len(progVals)

        progression[affix] = progVals

    if unprogressed:
        raise ValueError(f'Unable to find Essence Crafting progressions for {unprogressed}')

    component_progressions = {
        f'{option}: {component}': values
        for option, compound in compounds.items()
        for component, values in compound['affixes'].items()
    }
    for affix, values in {**progression, **component_progressions}.items():
        non_numeric = [value for value in values if isinstance(value, str)]
        if non_numeric:
            raise ValueError(f'Non-numeric Essence Crafting progression for {affix}: {non_numeric[0]!r}')

    # The wiki has no Essence Crafting values for some dual prefixes' effects
    # (Speed, Deception, Heightened Awareness...). Leave those duals out until it does.
    if unvalued_duals:
        print(f'Essence Crafting: skipping {len(unvalued_duals)} dual prefixes with effects the wiki gives no values for:')
        for option, missing in unvalued_duals.items():
            print(f'  {option}: {", ".join(missing)}')
        for slots in itemTypes.values():
            for slot, options in slots.items():
                slots[slot] = [option for option in options if option not in unvalued_duals]

    if compounds:
        output['compounds'] = compounds

    compound_affixes = {component for compound in compounds.values() for component in compound['affixes']}

    # Only keep bonus types for things that are actually used by Essence Crafting.
    delKeys = []
    for k,_ in assumedBonusTypeMap.items():
        if k not in progression and k not in compound_affixes:
            delKeys.append(k)

    for k in delKeys:
        del assumedBonusTypeMap[k]

    # A non-scaling option is the unnumbered variant the item parser renames,
    # so it gets the items' name (Underwater Action is Water Breathing). The
    # site maps the option to it through "affixes" and looks its bonus type up
    # by that name; the option keeps its own, which build URLs carry.
    renamed = {
        option: BOOL_VARIANT_NAMES[option]
        for option in progression
        if option in NON_SCALING_AFFIXES and option in BOOL_VARIANT_NAMES
    }
    if renamed:
        output['affixes'] = renamed
        for option, affix in renamed.items():
            assumedBonusTypeMap.pop(option, None)
            assumedBonusTypeMap[affix] = 'Bool'

    max_level = get_max_known_level(wiki_levels, wiki_keys_used, wiki_progression, 34)
    output['maxLevel'] = max_level
    def fit_to_max_level(values: list) -> list:
        if len(values) < max_level:
            values = values + [values[-1]] * (max_level - len(values))
        return values[:max_level]

    for affix, values in progression.items():
        progression[affix] = fit_to_max_level(values)
    for compound in compounds.values():
        for component, values in compound['affixes'].items():
            compound['affixes'][component] = fit_to_max_level(values)

    return output


def parse_essence_crafting() -> None:
    output = build_essence_crafting_data()
    write_json(output, 'essence-crafting')


if __name__ == "__main__":
    parse_essence_crafting()
