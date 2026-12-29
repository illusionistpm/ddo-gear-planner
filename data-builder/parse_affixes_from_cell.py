from bs4 import BeautifulSoup
import requests
import re
import json
import collections
from roman_numerals import int_from_roman_numeral
from write_json import write_json
from read_json import read_json
from get_inverted_synonym_map import get_inverted_synonym_map
from allowed_bonus_types import get_allowed_bonus_types, get_parser_bonus_type_regex, normalize_bonus_type
from compound_affixes import load_compound_affixes
from build_affix_groups import get_all_skills
from provenance_io import attach_affix_provenance
import copy


def add_affix_provenance(affix, source_text, source_tooltip, parser_source):
    if not attach_affix_provenance() or not isinstance(affix, dict):
        return affix

    if source_text:
        affix['sourceText'] = cleanup_whitespace(cleanup_unicode(source_text))
    if source_tooltip:
        affix['sourceTooltip'] = cleanup_whitespace(cleanup_unicode(source_tooltip))
    affix['parserSource'] = parser_source
    return affix


def get_has_tooltip_spans(tag):
    return tag.find_all('span', class_='has_tooltip')


def get_top_level_tooltip_spans(tag):
    """The effects on a line: tooltip spans not nested inside another's tooltip. A tooltip can
    carry its own, for damage dice ("deal an extra [15d6] Piercing Damage"), and those are part
    of the effect around them, not effects of their own."""
    return [span for span in get_has_tooltip_spans(tag) if not span.find_parent('span', class_='tooltip')]


def get_text_map_from_tooltip_span(span):
    textMap = {}
    spanCopy = copy.copy(span)
    tooltipSpan = spanCopy.find("span", {"class": "tooltip"})
    if tooltipSpan:
        textMap["tooltip"] = cleanup_unicode(tooltipSpan.getText()).strip()
        tooltipSpan.decompose()
    textMap["text"] = cleanup_unicode(spanCopy.getText()).strip()
    return textMap


# A dice expression on its own: "6d6", "+2d4", "7d20+72".
BARE_DICE_PATTERN = re.compile(r'^\+?\d+d\d+(?:\s*[+-]\s*\d+)?$')


def is_bare_dice_text(text):
    return bool(BARE_DICE_PATTERN.match(cleanup_whitespace(text or '')))


def get_affix_map_list_from_multi_tooltip_tag(tag):
    # The wiki gives damage dice their own tooltip ("Freezing [6d6]"), so a line with a proc
    # carries a second span that is only the dice. Parsed alone, that span became a Bool affix
    # literally named "6d6", with nothing to say which proc or element it belonged to.
    return [
        convert_affix_text_map_to_affix_map(text_map)
        for text_map in (get_text_map_from_tooltip_span(span) for span in get_top_level_tooltip_spans(tag))
        if not is_bare_dice_text(text_map.get('text'))
    ]


def get_primary_tooltip_text(tag):
    span = tag.find('span', class_='has_tooltip')
    if not span:
        return None

    text_map = get_text_map_from_tooltip_span(span)
    return cleanup_whitespace(strip_trailing_colon(text_map.get('text', '')))


def tooltip_bonus_targets_affix(words, affix_name):
    if not words or not affix_name:
        return False

    search = re.search(r'[Bb]onus(?:</a>)?(?: to)?(?: your)?(?: the)?(.*?)(?:\.|<)', words)
    if not search:
        return False

    target = cleanup_whitespace(BeautifulSoup(search.group(1), 'html.parser').getText()).lower()
    return affix_name.lower() in target


TOOLTIP_BONUS_TYPES = get_allowed_bonus_types() | {'Natural Armor'}


def is_tooltip_bonus_type(value):
    return normalize_bonus_type(value) in TOOLTIP_BONUS_TYPES


def is_weapon_damage_proc_affix(name):
    if not isinstance(name, str):
        return False

    weapon_damage_proc_names = {
        'Acid Blast',
        'Acid Guard',
        'Acidic',
        'Acid',
        'Antimagic Spike',
        'Anarchic',
        'Anarchic Blast',
        'Anarchic Burst',
        'Axiomatic',
        'Axiomatic Blast',
        'Axiomatic Burst',
        'Banishing',
        'Bashing',
        'Bloodletter',
        'Bewildering',
        'Blazing',
        'Bleeding',
        'Bludgeoning',
        'Chilling',
        'Coruscating',
        'Critical Befouling',
        'Critical Weakening',
        'Critical Wounding',
        'Crushing',
        'Destructive Acid',
        'Disintegrate',
        'Electrifying',
        'Energy Siphon',
        'Echoes of Angdrelve',
        'Entropic',
        'Feeding',
        'Flaming',
        'Flaming Burst',
        'Evil Blast',
        'Feybane',
        'Fiery',
        'Fire Guard',
        'Flaming Blast',
        'Force Blast',
        'Freezing',
        'Freezing Ice',
        'Fracturing',
        'Frost',
        'Gashing',
        'Ghostbane',
        'Good Blast',
        'Heartseeker',
        'Holy',
        'Holy Blast',
        'Holy Burst',
        'Impactful',
        'Improved Bashing',
        'Icy Blast',
        'Jolting',
        'Maiming',
        'Magma Surge',
        'Negativity',
        'Negative Blast',
        'Nightshade Venom',
        'Paralyzing',
        'Percussive Maintenance',
        'Piercing',
        'Poison',
        'Poison Blast',
        'Poisonous',
        'Reverberating',
        'Ribcracker',
        'Screeching',
        'Shock',
        'Shocking Blast',
        'Slashing',
        'Smashing',
        'Solar',
        'Solar Guard',
        'Sonic Guard',
        'Sonic Blast',
        'Stabbing',
        'Staggering',
        'Shrieking',
        'Sirocco',
        'Telekinetic',
        'The Dragging of the Depths',
        'Thorn Guard',
        'Thorny Crown of Madness',
        'Tidal',
        'Toxic',
        'Unholy',
        'Unholy Burst',
        'Undead Guard',
        'Vampirism',
        'Weakening',
        'Wild Frenzy',
        'Wind Frenzy',
        'Wounding',
    }

    return name in weapon_damage_proc_names or name.endswith(' Bane') or name.endswith('bane')


def convert_weapon_damage_proc_to_bool(affix):
    if (
        isinstance(affix, dict)
        and 'value' in affix
        and 'type' not in affix
        and is_weapon_damage_proc_affix(affix.get('name'))
    ):
        affix['type'] = 'Bool'
        affix['value'] = 1
    return affix


def apply_known_affix_type_defaults(affix):
    if not isinstance(affix, dict) or 'type' in affix:
        return affix

    name = affix.get('name')
    if not isinstance(name, str):
        return affix

    if name in {
        'Efficient Metamagic - Embolden',
        'Efficient Metamagic - Empower',
        'Efficient Metamagic - Empower Healing',
        # Alchemist's Lore's spelling; the synonym table renames it after this
        'Efficient Metamagic - Empower Heal',
        'Efficient Metamagic - Enlarge',
        'Efficient Metamagic - Extend',
        'Efficient Metamagic - Heighten',
        'Efficient Metamagic - Intensify',
        'Efficient Metamagic - Maximize',
        'Efficient Metamagic - Quicken',
    }:
        affix['type'] = 'Enhancement'
    elif name in {'Magical Efficiency', 'Minor Spell Penetration', 'Power', 'Wizardry'}:
        affix['type'] = 'Enhancement'
    elif name == 'Spell Focus Mastery':
        affix['type'] = 'Equipment'
    elif name == 'Hardened Exterior':
        affix['type'] = 'Profane'
    elif name in {'Mystic Incite', 'Distant Incite'}:
        affix['type'] = 'Enhancement'
    # The tooltip names no type, but Essence Crafting's Insightful Tendon Slice
    # is the Insight counterpart, and Slavers' recipe lists it as Enhancement.
    elif name == 'Tendon Slice':
        affix['type'] = 'Enhancement'
    elif name == 'Improved Deception':
        affix['type'] = 'Enhancement'
    # Deception III to IX ("On sneak attack: +N to Attack Rolls") name no bonus
    # type. Deception +N says Enhancement, as does the Slavers recipe; the other
    # types are the Insightful, Quality and set-bonus flavours.
    elif name == 'Deception' and 'value' in affix:
        affix['type'] = 'Enhancement'
    elif name in {
        'Arcane Augmentation',
        'Arcane Casting Dexterity',
        'Divine Augmentation',
        'Enhanced Ki',
        'Extra Smites',
        'Linguistics',
        'Maximum Charge Tier',
        'Raging Strength',
        'Smite Evil Charges',
        'Craftable Rune Arm',
        'Axeblock',
        'Hammerblock',
        'Spearblock',
    } or name.startswith('Rune Arm Imbue: ') or name.endswith(' Arcane Casting Dexterity') or name.endswith(' Arcane Augmentation') or name.endswith(' Fire Augmentation'):
        affix['type'] = 'Untyped'
    elif name == 'Negative Energy Absorption':
        affix['type'] = 'Enhancement'

    return affix


# Item effects that are each an Enhancement bonus to Concealment, so only the
# highest applies (see https://ddowiki.com/page/Concealment). The wiki lists
# most by name alone, at these fixed values; a few items (The Sixth Toe of
# the Shadow King's Smoke Screen is 40%) give their own value, which wins.
# affix_synonyms.json then files them all under Concealment.
CONCEALMENT_FIXED_VALUES = {
    'Dusk': 10,
    'Blurry': 20,
    'Smoke Screen': 20,
    'Lesser Displacement': 25,
}


def apply_concealment_value(affix, tooltip=''):
    if not isinstance(affix, dict) or affix.get('name') not in CONCEALMENT_FIXED_VALUES:
        return affix

    # A Bool's value is a presence flag, not a percentage.
    if affix.get('type') == 'Bool':
        affix.pop('value', None)

    if 'value' not in affix:
        tooltip_value = re.search(r'([0-9]+)%[^.]*\bconcealment\b', tooltip or '', re.IGNORECASE)
        affix['value'] = tooltip_value.group(1) if tooltip_value else str(CONCEALMENT_FIXED_VALUES[affix['name']])

    affix['type'] = 'Enhancement'
    return affix


# Unnumbered variants of affixes that elsewhere carry a type and a value, whose
# tooltip states the value. Left alone, the Bool catch-all puts them in the same
# list as the typed versions.
def apply_variant_type_and_value(affix, tooltip=''):
    if not isinstance(affix, dict):
        return affix

    name = affix.get('name')
    tooltip = tooltip or ''

    # Plain Deception is Improved Deception at +3: the same "hard to focus upon"
    # Bluff bonus and darkness proc, word for word. The Deception affix proper
    # is the sneak attack bonus, which this enchantment doesn't give.
    bluff = re.search(r'provides a \+([0-9]+) enhancement bonus to Bluff checks', tooltip)
    if name in ('Deception', 'Improved Deception') and bluff:
        affix['name'] = 'Improved Deception'
        affix['type'] = 'Enhancement'
        affix['value'] = bluff.group(1)

    elif name == 'Finesse':
        dexterity = re.search(r"grants a \+([0-9]+) enhancement bonus to the wielder's Dexterity", tooltip)
        if dexterity:
            affix['type'] = 'Enhancement'
            affix['value'] = dexterity.group(1)

    # "Passive: You gain the benefit of the spell Protection from Evil", which
    # is the +2 Deflection bonus Protection from Evil +2 spells out.
    elif name == 'Protection from Evil' and 'value' not in affix:
        affix['type'] = 'Deflection'
        affix['value'] = '2'

    return affix


# Unnumbered enchantments that are a different effect from the typed affix of
# the same name, so they get a name of their own rather than a value.
BOOL_VARIANT_NAMES = {
    # Celestia's light damage and blinding on a crit, not the spell power
    'Radiance': 'Radiance (enchantment)',
    # the old counterattack proc, not the AC and saves tiers
    'Riposte': 'Riposte (enchantment)',
    # breathing only; Underwater Action +N is a Competence bonus to Swim
    'Underwater Action': 'Water Breathing',
}


def rename_bool_variant(affix):
    if isinstance(affix, dict) and affix.get('type') == 'Bool' and affix.get('name') in BOOL_VARIANT_NAMES:
        affix['name'] = BOOL_VARIANT_NAMES[affix['name']]
    return affix


def convert_wizardry_tier_to_spell_points(affix, label):
    # Older named items list "Wizardry VI" and roman numerals parse as the tier (6), while newer
    # items list the spell points themselves ("Wizardry +195"). Wizardry Y is a +25*Y Enhancement
    # bonus to spell points (Magi and Archmagi are tiers IV and VIII; see compound_affixes.json),
    # so convert tiers to the same scale. Insightful/Quality Wizardry use a different scale and
    # keep the parsed value.
    if (
        affix.get('name') == 'Wizardry'
        and affix.get('type') == 'Enhancement'
        and 'value' in affix
        # a tier, not a tooltip-sourced spell point amount that already landed on the right scale
        and 0 < int(affix['value']) <= 20
        and re.search(r'(?<!Insightful )(?<!Insight )(?<!Quality )\bWizardry [IVXL]+\b', label)
    ):
        affix['value'] = str(int(affix['value']) * 25)
    return affix


def convert_flat_riposte_to_tier(affix, label):
    # Riposte values are tiers: Riposte VIII is tier 8, worth +4 AC and +4 saves (see compound_affixes.json).
    # The older Riposte +N gives the full N to both, which is tier 2N.
    if affix.get('name') != 'Riposte' or 'value' not in affix:
        return affix
    rank = label_rank(label)
    if rank:
        affix['value'] = str(rank)
    elif re.search(r'Riposte \+[0-9]+$', label):
        affix['value'] = str(int(affix['value']) * 2)
    return affix


def label_rank(label):
    """The Roman numeral a label ends in, as a number, or None. The parsers' own value for one of
    these can be the rank or the first number in the tooltip, so a rule about ranks reads it here."""
    rank = re.search(r' ([IVX]+)$', label)
    return int_from_roman_numeral(rank.group(1)) if rank else None


def convert_parrying_tier_to_bonus(affix, label):
    # Parrying +N gives +N to AC and saves, but the older Parrying VIII is a tier: +4 to each, as IV is +2 and I is +1.
    rank = label_rank(label)
    if affix.get('name') == 'Parrying' and rank:
        affix['value'] = str((rank + 1) // 2)
    return affix


def scales_with_its_value(name):
    components = load_compound_affixes().get(name, {}).get('components', [])
    return any(component['value']['mode'] not in ('fixed', 'boolean_one') for component in components)


def apply_compound_tooltip_value(affix, tooltip):
    """A compound whose parts take its value, but whose label has none, is worth what its tooltip says:
    "Elemental Manipulation: This item provides a +90 Equipment bonus to your Acid, Cold, ... Spell Power."."""
    if 'value' in affix or not scales_with_its_value(affix['name']):
        return affix
    bonus = re.search(r'\b([0-9]+)%? ([A-Za-z]+) bonus', tooltip or '', re.IGNORECASE)
    if bonus and is_tooltip_bonus_type(bonus.group(2).capitalize()):
        affix['value'] = bonus.group(1)
        affix['type'] = bonus.group(2).capitalize()
    return affix


def apply_flat_type_rules(affix, tooltip):
    """Effects whose tooltip leaves out the bonus type, or states a value that isn't the label's."""
    name = affix['name']

    # Old fortification (heavy/moderate/light) items don't have a type listed, but it's always enhancement
    if name == 'Fortification' and affix.get('value') in ['25', '75', '100'] and 'type' not in affix:
        affix['type'] = 'Enhancement'

    if name == 'Sheltering' and affix.get('type') == 'Physical':
        affix['type'] = 'Enhancement'

    if name == 'Striding' and 'type' not in affix:
        affix['type'] = 'Enhancement'

    if name in {'Dazing', 'Sundering'}:
        dc = re.search(r'DC of the saving throw to resist .*? is increased by ([0-9]+)', tooltip or '')
        if dc:
            affix['type'] = 'Enhancement'
            affix['value'] = dc.group(1)
        elif 'value' in affix and 'type' not in affix:
            affix['type'] = 'Enhancement'
            affix['value'] = str(int(affix['value']) * 2)

    return affix


FALSE_LIFE_VALUES = {
    'Lesser False Life': 5,
    'False Life': 10,
    'Improved False Life': 20,
    'Greater False Life': 30,
    'Superior False Life': 40,
    'Epic False Life': 45,
    'Improved Insightful False Life': 20,
}

RESISTANCE_VALUES = {
    'Lesser': 3,
    None: 10,
    'Improved': 20,
    'Greater': 30,
    'Superior': 40,
    'Sovereign': 40,
}


def missing_value(affix, label, tooltip):
    return ValueError(f'{affix["name"]}: no value in {label!r} (tooltip: {tooltip!r})')


def apply_named_tier_value(affix, label, tooltip):
    """The value of a False Life or Resistance whose tier is a word: Greater False Life, Improved Fire Resistance."""
    if 'value' in affix:
        return affix

    if affix['name'].endswith('False Life'):
        if affix['name'] not in FALSE_LIFE_VALUES:
            raise missing_value(affix, label, tooltip)
        affix['type'] = 'Insight' if 'Insightful' in affix['name'] else 'Enhancement'
        affix['value'] = str(FALSE_LIFE_VALUES[affix['name']])
        affix['name'] = 'False Life'

    elif affix['name'].endswith(' Resistance'):
        affix['name'] = affix['name'].replace('Inherent ', '')
        resistance = re.search(r'^(([A-Za-z]*) )?([A-Za-z]+) Resistance$', affix['name'])
        if resistance:
            if resistance.group(2) not in RESISTANCE_VALUES:
                raise missing_value(affix, label, tooltip)
            affix['value'] = str(RESISTANCE_VALUES[resistance.group(2)])
            affix['name'] = resistance.group(3) + ' Resistance'
        affix['type'] = 'Enhancement'

    return affix


def apply_label_rank(affix, label):
    """A numbered effect whose tooltip gives no number is worth its rank: the wiki's tooltip for
    Efficient Metamagic - Maximize III is a template error where the 3 should be."""
    rank = label_rank(label)
    if 'value' not in affix and 'type' in affix and affix['type'] != 'Bool' and rank:
        affix['value'] = str(rank)
    return affix


def finalize_affix(affix, label, tooltip, synonymMap, percent_text=None):
    """The last steps of both affix parsers: from the name, type and value read off a line to the
    affix that goes in data/.

    translate_list_tag_to_affix_map (items) and convert_affix_text_map_to_affix_map (augments, sets,
    crafting) read a line differently, but what an effect is worth can't depend on where it was
    listed. A rule about a particular effect belongs here, not in either parser: "Riposte +6" was
    once doubled to its tier in the item parser alone, which halved it on augments.
    percent_text is the text a "%" is looked for in, by default the label."""
    if affix.get('type') in ('Insightful', 'Natural Armor'):
        affix['type'] = {'Insightful': 'Insight', 'Natural Armor': 'Natural'}[affix['type']]

    affix = apply_flat_type_rules(affix, tooltip)
    affix = convert_flat_riposte_to_tier(affix, label)
    affix = convert_parrying_tier_to_bonus(affix, label)
    affix = convert_weapon_damage_proc_to_bool(affix)
    affix = apply_variant_type_and_value(affix, tooltip)
    had_type = 'type' in affix
    affix = apply_known_affix_type_defaults(affix)
    is_known_stat = 'type' in affix and not had_type
    affix = apply_concealment_value(affix, tooltip)
    affix = apply_named_tier_value(affix, label, tooltip)
    affix = apply_augmentation_caster_levels(affix, tooltip)
    affix = apply_fortification_bypass_value(affix, tooltip)
    affix = apply_compound_tooltip_value(affix, tooltip)
    affix = apply_label_rank(affix, label)
    affix = convert_wizardry_tier_to_spell_points(affix, label)

    if 'value' in affix and int(affix['value']) < 0:
        affix['type'] = 'Penalty'

    if 'value' not in affix:
        # Never default a stat to 1: that number would look as real as any other.
        has_a_number = is_known_stat or scales_with_its_value(affix['name'])
        if has_a_number and affix['name'] not in STATS_THAT_MAY_HAVE_NO_VALUE | BOOL_VARIANT_NAMES.keys():
            raise missing_value(affix, label, tooltip)
        # Present or absent, with nothing to count. A type picked up from its tooltip belongs to
        # something the tooltip mentions, as a set's does ("3 Pieces Equipped: +3 Artifact bonus ...").
        affix['type'] = 'Bool'
        affix['value'] = 1
    elif 'type' not in affix:
        # A number with no bonus type named anywhere: Corroding 7, Ice Guard 2, Illusory Death 3
        affix['type'] = 'Untyped'

    affix = rename_bool_variant(affix)
    affix['type'] = normalize_bonus_type(affix['type'])

    if '%' in (label if percent_text is None else percent_text):
        affix['name'] = percent_companion_name(affix['name'])

    # "Profane Natural Armor +5" is a Profane bonus to natural armor
    if affix['name'] == 'Natural Armor' and not affix['type'].endswith('Natural'):
        affix['type'] += ' Natural'
    if affix['name'] == 'Shield Armor Class' and not affix['type'].endswith('Shield'):
        affix['type'] += ' Shield'

    affix['name'] = canonicalize_affix_name(affix['name'], affix['type'])
    affix['name'] = synonymMap.get(affix['name'], affix['name'])

    return classify_legendary_false_life_percent_affix(affix)


# Known stats that some lines name without a number
STATS_THAT_MAY_HAVE_NO_VALUE = {'Maximum Charge Tier'}


def get_fake_bonuses():
    return set(['dodge', 'attack', 'combat', 'strength', 'dex', 'skills', 'ability'])


def cleanup_unicode(name):
    name = name.strip().replace('\u00a0', ' ')
    name = name.strip().replace('\u2014', '-')
    name = name.strip().replace('\u2019', '\'')
    return name


def cleanup_whitespace(name):
    return re.sub(r'\s+', ' ', name).strip()


def convert_roman_numerals(name):
    search = re.search(r'^(.*) ([IVXCMDL]+) *$', name)
    if search:
        return search.group(1) + " " + str(int_from_roman_numeral(search.group(2)))

    return name


# "Enhanced" is a bonus type only on skills ("Enhanced Haggle +3" is a +3 Enhancement bonus to Haggle).
# Anywhere else it's part of the name: Enhanced Ki, Enhanced Bloodrage and Enhanced Jet Propulsion are
# each a different effect from the name without it.
# The skill has to be the whole name, bar a value: Enhanced Heal Critical Wounds is a clicky, not Heal.
ENHANCED_SKILL_PREFIX = re.compile(r'^Enhanced ((?:' + '|'.join(get_all_skills()) + r')(?: \+?\d+)?)$')


def strip_bonus_types(name):
    if is_compound_affix_name(name):
        return name

    search = ENHANCED_SKILL_PREFIX.search(name)
    if search:
        return search.group(1)

    # "Determined Reflex Save +2" is a +2 Determination bonus to Reflex saves; the tooltip gives the type.
    search = re.search(r'^(Artifact|Competence|Determined|Enhancement|Equipment|Equipped|Exceptional|Festive|Inherent|Insight|Insightful|Profane(?! Experiment)|Quality|Sacred) (.*)$', name)
    if search:
        return search.group(2)

    return name


SAVE_NAMES = r'(Fortitude|Reflex|Will)'


def parse_special_affix_text(text):
    """Affix labels whose shape the general patterns misread. Returns the parts it can tell, or None."""
    text = cleanup_whitespace(text or '')
    bonus_type = get_parser_bonus_type_regex()

    # "Diversion 20% (Insight)"
    search = re.fullmatch(r"([A-Z][A-Za-z' ]+?) \+?(\d+)% \(" + bonus_type + r"\)", text)
    if search:
        return {'name': search.group(1), 'value': search.group(2), 'type': normalize_bonus_type(search.group(3))}

    # "Exceptional Resistance +2 (Reflex)": a bonus to one save
    search = re.fullmatch(r'(?:' + bonus_type + r' )?Resistance \+(\d+) \(' + SAVE_NAMES + r'\)', text)
    if search:
        return {'name': search.group(3) + ' Save', 'value': search.group(2),
                'type': normalize_bonus_type(search.group(1)) if search.group(1) else 'Resistance'}

    # "Good Luck - Reflex +1": Good Luck limited to one save
    search = re.fullmatch(r'Good Luck - ' + SAVE_NAMES + r' \+(\d+)', text)
    if search:
        return {'name': search.group(1) + ' Save', 'value': search.group(2), 'type': 'Luck'}

    # "Inherent Fire Resistance - 25": the tooltip gives the bonus type
    search = re.fullmatch(r'Inherent ([A-Za-z]+ Resistance) - (\d+)', text)
    if search:
        return {'name': search.group(1), 'value': search.group(2)}

    # "Insightful Positive Autoheal +8 every 10 seconds": unprefixed, the tooltip gives the bonus type
    search = re.fullmatch(r'(?:' + bonus_type + r' )?([A-Za-z]+ Autoheal) \+(\d+)(?: every \d+(?: seconds)?)?', text)
    if search:
        autoheal = {'name': search.group(2), 'value': search.group(3)}
        if search.group(1):
            autoheal['type'] = normalize_bonus_type(search.group(1))
        return autoheal

    return None


# Affixes whose label prefix can name the wrong bonus type, where the tooltip is right. Six late
# items' "Competence Elemental Resistance - 10" are "+10 Insight bonus to your Acid, Cold, Fire, and
# Electrical resistances", as their in-game screenshots show. Other affixes keep the label's type:
# their tooltips are the ones that are wrong ("Insightful Diversion +4%: +4% Enhancement bonus").
TOOLTIP_TYPE_OVER_LABEL = {'Elemental Resistance'}


def apply_tooltip_bonus_type_over_label(affix, tooltip):
    if affix.get('name') not in TOOLTIP_TYPE_OVER_LABEL:
        return affix
    search = re.search(r'\+(\d+)%? ([A-Za-z]+) bonus', tooltip or '')
    if search and search.group(1) == str(affix.get('value')) and is_tooltip_bonus_type(search.group(2)):
        affix['type'] = normalize_bonus_type(search.group(2))
    return affix


def has_balanced_parentheses(text):
    return text.count('(') == text.count(')')


# "Required Trait: Chaotic (UMD: 20)": who can use the item, and the Use Magic Device check to
# get around it. A flag, not a bonus.
USE_REQUIREMENT_PATTERN = re.compile(r'^(?:Required (Trait|Class)|(Class) Required): (.*?) \(UMD: ?\d+\)$')


def parse_use_requirement(text):
    search = USE_REQUIREMENT_PATTERN.match(cleanup_whitespace(text or ''))
    if not search:
        return None
    return {'name': f'Required {search.group(1) or search.group(2)}: {search.group(3)}', 'type': 'Bool', 'value': 1}


# "Arcane Augmentation IX: Increases the wearer's caster level when casting ninth level or lower
# sorcerer or wizard spells by two." The numeral is the highest spell level it covers; the bonus
# is the caster levels.
AUGMENTATION_CASTER_LEVELS = re.compile(r"caster level when casting .*? by (one|two|three|four|five)\b")
NUMBER_WORDS = {'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5}


def apply_augmentation_caster_levels(affix, tooltip):
    if not affix.get('name', '').endswith(' Augmentation'):
        return affix
    search = AUGMENTATION_CASTER_LEVELS.search(tooltip or '')
    if search:
        affix['value'] = str(NUMBER_WORDS[search.group(1)])
        affix['type'] = 'Untyped'
    elif re.fullmatch(r'Improved [A-Za-z]+ Augmentation', affix['name']):
        # Alchemical Crafting lists "Improved Cold Augmentation IX" with no tooltip. It's by three,
        # as Legendary The Cold of Night's tooltip for the same effect says.
        affix['value'] = '3'
        affix['type'] = 'Untyped'
    return affix


# ex: Dragon's Edge 7: +23% Enhancement bonus to bypass enemy Fortification. On Crit: 7d8 Bleeding Damage ...
FORTIFICATION_BYPASS = re.compile(r'\+([0-9]+)% ([A-Za-z]+) bonus to bypass (?:enemy |an enemy\'s )?Fortification\b', re.IGNORECASE)


def passes_value_to_armor_piercing(name):
    components = load_compound_affixes().get(name, {}).get('components', [])
    return any(
        component['name'] == 'Armor-Piercing' and component['value']['mode'] == 'same_as_affix_number'
        for component in components
    )


def apply_fortification_bypass_value(affix, tooltip):
    """A compound that is Armor-Piercing takes its value from the tooltip's bypass, not its rank.

    Dragon's Edge's rank isn't its bypass (rank 2 is 8%, 3 is 9%, 7 is 23%), so its
    value becomes the percent, which compound_affixes.json passes through to
    Armor-Piercing. The rank lives on in its on-crit bleed dice, which the tooltip states.
    A tooltip that doesn't state the bypass raises: left at its rank, the value would
    pass through as a wrong Armor-Piercing."""
    if not passes_value_to_armor_piercing(affix.get('name')):
        return affix
    search = FORTIFICATION_BYPASS.search(tooltip or '')
    if not search:
        raise ValueError(f'{affix["name"]}: no fortification bypass in its tooltip to take its value from: {tooltip!r}')
    affix['value'] = search.group(1)
    affix['type'] = search.group(2).capitalize()
    return affix


def strip_outside_commentary(text, label):
    """The tooltip's label alone, when everything else on the line is commentary around it:
    "Vitality +20 (only from chain end reward)", "Improved Deception +17 (Bug: ...)", or the
    wrapper in "Invisibility (Protection +2)". A qualifier the parser reads, "(if Quarterstaff)",
    stays."""
    if not label or text == label:
        return text
    if text.startswith(label):
        rest = text[len(label):].strip()
        if re.fullmatch(r'\((?!if )[^()]*(?:\([^()]*\)[^()]*)*\)', rest):
            return label
    if re.fullmatch(r"[A-Za-z' ]+\(\s*" + re.escape(label) + r'\s*\)', text):
        return label
    return text


def is_compound_affix_name(name):
    return isinstance(name, str) and name in load_compound_affixes()


def parse_compound_affix_text(text):
    if is_compound_affix_name(text):
        return {'name': text}

    search = parse_affix_name_and_value(text)
    if search and is_compound_affix_name(search['name']):
        return {
            'name': search['name'],
            'value': search['value'],
        }

    return None


def parse_affix_name_and_value(text):
    search = re.search(r'^(.*?)(?:\s+-)?\s+\+?([0-9]+)%?$', text)
    if not search:
        return None

    return {
        'name': search.group(1).strip(),
        'value': search.group(2).strip(),
    }


def parse_bonus_type_prefixed_affix_text(text):
    if parse_compound_affix_text(text):
        return None

    bonus_type_string = get_parser_bonus_type_regex()
    search = re.search(r'^' + bonus_type_string + r' (.*?)(?::)?(?:\s+-)?\s+\+?([0-9]+)%?$', text)
    if not search:
        return None

    return {
        'name': search.group(2).strip(),
        'type': search.group(1).strip(),
        'value': search.group(3).strip(),
    }


SPELL_POWER_CANONICAL_NAMES = {
    'Combustion': 'Fire Spell Power',
    'Corrosion': 'Acid Spell Power',
    'Devotion': 'Positive Spell Power',
    'Glaciation': 'Cold Spell Power',
    'Ice Spell Power': 'Cold Spell Power',
    'Impulse': 'Force Spell Power',
    'Lightning Spell Power': 'Electric Spell Power',
    'Magnetic': 'Electric Spell Power',
    'Magnetism': 'Electric Spell Power',
    'Nullification': 'Negative Spell Power',
    'Resonance': 'Sonic Spell Power',
}

SPELL_LORE_CANONICAL_NAMES = {
    'Combustion Lore': 'Fire Lore',
    'Corrosion Lore': 'Acid Lore',
    'Devotion Lore': 'Healing Lore',
    'Glaciation Lore': 'Cold Lore',
    'Ice Lore': 'Cold Lore',
    'Impulse Lore': 'Kinetic Lore',
    'Electric Lore': 'Lightning Lore',
    'Magnetic Lore': 'Lightning Lore',
    'Magnetism Lore': 'Lightning Lore',
    'Nullification Lore': 'Negative Lore',
    'Resonance Lore': 'Sonic Lore',
    'Void Lore': 'Negative Lore',
}

SPELL_INTENSITY_CANONICAL_NAMES = {
    'Combustion Intensity': 'Fire Intensity',
    'Corrosion Intensity': 'Acid Intensity',
    'Devotion Intensity': 'Healing Intensity',
    'Cold Intensity': 'Ice Intensity',
    'Glaciation Intensity': 'Ice Intensity',
    'Impulse Intensity': 'Kinetic Intensity',
    'Electric Intensity': 'Lightning Intensity',
    'Magnetic Intensity': 'Lightning Intensity',
    'Magnetism Intensity': 'Lightning Intensity',
    'Nullification Intensity': 'Void Intensity',
    'Positive Intensity': 'Healing Intensity',
    'Radiance Intensity': 'Radiance Intensity',
    'Reconstruction Intensity': 'Repair Intensity',
    'Resonance Intensity': 'Sonic Intensity',
}


def canonicalize_affix_name(name, affix_type=None):
    if not isinstance(name, str):
        return name

    hidden_effect_search = re.match(r'^Hidden [Ee]ffect:\s*(.*)$', name)
    if hidden_effect_search:
        name = hidden_effect_search.group(1).strip()

    proficiency_feat_search = re.match(r'^Feat:\s*(Proficiency:\s+.*)$', name)
    if proficiency_feat_search:
        name = proficiency_feat_search.group(1).strip()

    if name in SPELL_POWER_CANONICAL_NAMES and affix_type != 'Bool':
        return SPELL_POWER_CANONICAL_NAMES[name]

    if name in SPELL_LORE_CANONICAL_NAMES and affix_type != 'Bool':
        return SPELL_LORE_CANONICAL_NAMES[name]

    if name in SPELL_INTENSITY_CANONICAL_NAMES and affix_type != 'Bool':
        return SPELL_INTENSITY_CANONICAL_NAMES[name]

    dragonmark_search = re.fullmatch(r'(lesser|greater) dragonmarks?(?: (?:charge|charges|enhancement))?', name, re.IGNORECASE)
    if dragonmark_search:
        return f'{dragonmark_search.group(1).capitalize()} Dragonmark Charges'

    normalized_name = name.casefold()
    if 'damage' in normalized_name and 'helpless' in normalized_name:
        return 'Damage vs. the Helpless'

    return name


# Stats whose percentage bonus is a different, multiplicative affix from the flat one:
# "+10% Maximum Spell Points" is Maximum Spell Points (%), not more Wizardry.
PERCENT_COMPANION_NAMES = {
    'AC': 'AC (%)',
    'Armor Class': 'Armor Class (%)',
    'Conditioning': 'Conditioning (%)',
    'Maximum Spell Points': 'Maximum Spell Points (%)',
    'Maximum Spellpoints': 'Maximum Spell Points (%)',
}


def percent_companion_name(name):
    """The (%) affix for a stat stated as a percentage, or the name unchanged."""
    return PERCENT_COMPANION_NAMES.get(name, name)


def is_legendary_false_life_percent_affix(affix):
    if not isinstance(affix, dict):
        return False

    return (
        affix.get('name') == 'False Life'
        and normalize_bonus_type(affix.get('type')) == 'Legendary'
        and str(affix.get('value')) in {'5', '10'}
    )


def classify_legendary_false_life_percent_affix(affix):
    if is_legendary_false_life_percent_affix(affix):
        affix['name'] = 'False Life (%)'
    return affix


def parse_sacred_turn_undead_bonus(text, tooltip):
    combined = f'{text} {tooltip}'
    if not re.search(r'^Sacred\s+[+-]?\d+', text) and not re.search(r'^Sacred\s+[+-]?\d+', tooltip):
        return None
    if not re.search(r'(Turning Undead|Turn Undead|turn undead)', combined):
        return None

    search = re.search(r'Sacred\s+\+?([0-9]+)', combined)
    if not search:
        search = re.search(r'\+([0-9]+)\s+Enhancement bonus.*?(?:Turning Undead|Turn Undead)', combined, re.IGNORECASE)
    if not search:
        return None

    return {
        'name': 'Turn Undead',
        'type': 'Enhancement',
        'value': search.group(1),
    }


def parse_immunity_sentence(text):
    # A sentence granting an immunity, e.g. Facet of Psionic Intrusion's "You also
    # gain immunity to Mind-Altering Enchantments as if you were under the effects
    # of the Protection from Evil spell", is the affix "Immunity to X".
    search = re.fullmatch(r'You (?:also )?gain immunity to (.+?)(?: as if .*)?\.?', text.strip(), re.IGNORECASE)
    if not search:
        return None
    return {'name': 'Immunity to ' + search.group(1).strip(), 'type': 'Bool', 'value': 1}


def strip_charges(name):
    newName = re.sub(r'(-? \d+ Charges)?( *\(Recharged/[Dd]ay: *?(\d+|None)\))?', '', name)
    return newName.strip() + " clicky" if newName != name else name


AUGMENT_UPGRADE_PATTERN = re.compile(r'^(Upgradeable - (?:Primary|Secondary) Augment)')
AUGMENT_SLOT_PATTERN = re.compile(r'^([A-Za-z]+) Augment Slot$')


def parse_augment_upgrade(tag, primary_tooltip_text):
    """
    Necropolis 4 / Vol raid items: "Upgradeable - Primary Augment (Yellow Augment
    Slot or Blue Augment Slot)" is one slot that can become any one of those
    colours, not a slot of each. Returns the upgrade with its colour choices in
    'augmentColors', which parse_items lifts onto the item.
    """
    search = AUGMENT_UPGRADE_PATTERN.search(primary_tooltip_text or '')
    if not search:
        return None

    colors = []
    for span in get_has_tooltip_spans(tag)[1:]:
        slot = AUGMENT_SLOT_PATTERN.search(cleanup_whitespace(get_text_map_from_tooltip_span(span)['text']))
        if slot:
            colors.append(slot.group(1))

    return {'name': search.group(1), 'type': 'Bool', 'value': 1, 'augmentColors': colors}


def strip_necro4_upgrades(name):
    search = re.search(r'^(Upgradeable - [A-Za-z]+ Augment)', name)
    if search:
        return search.group(1)

    return name


def clean_up_old_augments(name):
    search = re.search(r'^([A-Za-z]+) Slot', name)
    if search:
        return search.group(1) + " Augment Slot"

    return name


def strip_preslotted_augments(name):
    search = re.search(r'^Empty ([A-Za-z]+ Augment Slot)', name)
    if search:
        return search.group(1)

    # The format switched to "{Color} Augment Slot: Empty"
    search = re.search(r'^([A-Za-z]+ Augment Slot)', name)
    if search:
        return search.group(1)

    return name


def strip_fixed_suffixes(name):
    for prefix in ["Attuned to Heroism", "Nearly Finished", "Hidden effect (Defiance)", "Visibility 1",
        "Visibility 2", "Jet Propulsion", "A Mysterious Effect", "Haggle +3 ", "Vampirism 1 ", "Unholy 9 ",
         "Cannith Combat Infusion", "Chitinous Covering", 'Upgradeable Item', 'Thunder-Forged']:
        if name.startswith(prefix):
            return prefix

    return name


def strip_text_commentary(name):
    for needle in ["(if Paladin)", "(if Paladin 20)"]:
        name = name.replace(needle, '')
    return name


#JAK: FIXME!! This should technically be a crafting system...
def cleanup_one_of_the_following(name):
    for match in ["Random effect, for example", "Contains a Random pair from the following"]:
        if name.startswith(match):
            return "<Multiple effects available>"

    return name


def add_default_one(name):
    return name + " 1" if name in ["Necromancy Focus"] else name


def x_skills_exceptional_bonus(name):
    search = re.search(r'^([A-Za-z]+ Skills) - Exceptional Bonus (.*)', name)
    if search:
        return search.group(1) + " " + search.group(2)

    return name


def sub_name(name):
    for pair in [
        ['Against the Slave Lords Set Bonus', 'Slaver\'s Set Bonus'],
        ['Slaver\'s Augment Slot', 'Green Augment Slot'],
        ['Legendary Slaver\'s Augment Slot', 'Green Augment Slot'],
        ['Fortification Penalty', 'Fortification'],
        ['Construct Fortification', 'Fortification'],
        ['all Spell DCs', 'Spell DCs'],
        ['all Spell DCs (note items display +4 for this bonus, but only +3 is actually granted)', 'Spell DCs'],
        ['+102 Enhancement bonus (Typo, it is actually an Equipment bonus) to all Spellpowers. If this is slotted in a Quarterstaff, also grants a +2 Exceptional bonus to Spell DCs.', '+102 Equipment bonus to all Spellpowers. If this is slotted in a Quarterstaff, also grants a +2 Exceptional bonus to Spell DCs.'],
        ]:
        if name == pair[0]:
            return pair[1]

    # For Isle of Dread, Lamordia, etc crafting. Anything where the crafting slot is of the format "Expansion: SLOT_NAME Slot (MaybeEquipmentType): Empty"
    dino_crafting_search = re.search(r'^(?:[A-Za-z \-\']+): ([A-Za-z]+) Slot (\([A-Za-z]+\))', name)
    if dino_crafting_search:
        return f"{dino_crafting_search.group(1)} {dino_crafting_search.group(2)}"

    name = name.replace('Spellcrit', 'Spell Crit')

    return name


def strip_trailing_colon(name):
    if len(name) > 0 and name[-1] == ':':
        return name[:-1]
    return name


def strip_leading_asterisk(name):
    if len(name) > 0 and name[0] == '*':
        return name[1:]
    return name


def addAffixToCraftingSystem(affix, keyName, discoveredCraftingSystem, sets):
    if affix['name'] in sets:
        discoveredCraftingSystem[keyName].append(affix)

    # if the affix name was NOT detected as being a set, create a sub "affixes" key with list entry and add THAT parent crafting key
    else:
        affixMap = {}
        affixMap['affixes'] = []
        affixMap['affixes'].append(affix)
        discoveredCraftingSystem[keyName].append(affixMap)


def addAffixesToCraftingSystem(affixes, keyName, discoveredCraftingSystem, sets):
    if len(affixes) == 1:
        addAffixToCraftingSystem(affixes[0], keyName, discoveredCraftingSystem, sets)
        return

    affixMap = {'affixes': []}
    for affix in affixes:
        if affix['name'] in sets:
            discoveredCraftingSystem[keyName].append(affix)
        else:
            affixMap['affixes'].append(affix)

    if affixMap['affixes']:
        discoveredCraftingSystem[keyName].append(affixMap)


# recursive function to parse through a list tag
# function will update crafting dict if a child list is detected in tag
# itemName, craftingSystem, and sets are used to help identify if crafting dict needs to be updated
def translate_list_tag_to_affix_map(itemName, tag, synonymMap, fakeBonuses, ml, craftingSystems, sets):
    aff = {}
    source_text = cleanup_whitespace(cleanup_unicode(tag.getText()))

    # check to see if the tag includes a child unordered list
    # this can be assumed to be a sign of a selectable property
    if tag.find('ul'):
        keyName = strip_trailing_colon(next(tag.stripped_strings))

        # check to see if the current list entry is an already known crafting system
        # this covers the augment slot lists
        if (keyName in craftingSystems) and ('*' in craftingSystems[keyName]):
            # only need to populate name entry, crafting and set detection done by outer item processing loop
            aff['name'] = keyName
            return aff

        # at this point, we have an unknown unordered list (name keyName) with some list entries inside
        else:
            # new crafting system detected
            # loop through all child list elements and buid crafting dict for this

            # only start recursion for certain entry names
            # wiki will eventually be standardized on "Random set" or "Random effect"
            for match in ["One of", "Random"]:
                if keyName.startswith(match):
                    discoveredCraftingSystem = {}
                    discoveredCraftingSystem[keyName] = []

                    for listEntry in (tag.find('ul')).find_all('li', recursive=False):
                        parsed_affix = translate_list_tag_to_affix_map(itemName, listEntry, synonymMap, fakeBonuses, ml, craftingSystems, sets)
                        if isinstance(parsed_affix, list):
                            addAffixesToCraftingSystem(parsed_affix, keyName, discoveredCraftingSystem, sets)
                        else:
                            addAffixToCraftingSystem(parsed_affix, keyName, discoveredCraftingSystem, sets)

                    if keyName not in craftingSystems:
                        craftingSystems[keyName] = {}

                    craftingSystems[keyName][itemName] = discoveredCraftingSystem[keyName]

    primary_tooltip_text = get_primary_tooltip_text(tag)
    augment_upgrade = parse_augment_upgrade(tag, primary_tooltip_text)
    if augment_upgrade:
        return add_affix_provenance(augment_upgrade, source_text, '', 'translate_list_tag_to_affix_map:augment-upgrade')

    if primary_tooltip_text in craftingSystems and '*' in craftingSystems[primary_tooltip_text]:
        aff['name'] = primary_tooltip_text
        return aff

    if not tag.find('ul') and len(get_top_level_tooltip_spans(tag)) > 1:
        return get_affix_map_list_from_multi_tooltip_tag(tag)

    tooltipSpan = tag.find('span', {'class': 'tooltip'})
    source_tooltip = cleanup_whitespace(cleanup_unicode(tooltipSpan.getText())) if tooltipSpan else ''
    labelSpan = tooltipSpan.find_parent('span', class_='has_tooltip') if tooltipSpan else None
    tooltip = tooltipSpan.extract() if tooltipSpan else None
    label = cleanup_whitespace(cleanup_unicode(labelSpan.getText())) if labelSpan else None
    words = str(tooltip)

    # Ignore child lists, which are typically lists of possible attributes,
    # such as for https://ddowiki.com/page/Item:The_Admiral_of_Bling
    for child in tag.find_all('li'):
        child.decompose()

    affixName = tag.getText()

    affixName = cleanup_unicode(affixName)
    affixName = cleanup_whitespace(affixName)
    affixName = strip_outside_commentary(affixName, label)
    affixLabel = affixName
    sacred_turn_undead_affix = parse_sacred_turn_undead_bonus(affixName, source_tooltip)
    if sacred_turn_undead_affix:
        return add_affix_provenance(sacred_turn_undead_affix, source_text, source_tooltip, 'translate_list_tag_to_affix_map:sacred-turn-undead')

    use_requirement = parse_use_requirement(affixName)
    if use_requirement:
        return add_affix_provenance(use_requirement, source_text, source_tooltip, 'translate_list_tag_to_affix_map:use-requirement')

    special_affix = parse_special_affix_text(affixName)
    if special_affix:
        aff.update(special_affix)

    compound_affix = parse_compound_affix_text(affixName) if not special_affix else None
    if compound_affix:
        aff.update(compound_affix)

    prefixed_bonus_type_affix = parse_bonus_type_prefixed_affix_text(affixName) if not special_affix else None
    if prefixed_bonus_type_affix:
        aff.update(prefixed_bonus_type_affix)
        aff = apply_tooltip_bonus_type_over_label(aff, source_tooltip)

    affixName = strip_bonus_types(affixName)
    affixName = strip_charges(affixName)
    affixName = strip_necro4_upgrades(affixName)
    affixName = strip_fixed_suffixes(affixName)
    affixName = strip_text_commentary(affixName)
    affixName = strip_preslotted_augments(affixName)
    affixName = strip_trailing_colon(affixName)
    affixName = strip_leading_asterisk(affixName)
    affixName = convert_roman_numerals(affixName)
    affixName = clean_up_old_augments(affixName)
    affixName = cleanup_one_of_the_following(affixName)
    affixName = add_default_one(affixName)
    affixName = x_skills_exceptional_bonus(affixName)

    affixName = affixName.strip()

    # begin logic to determine properties based on affix name

    # peel out string if this affix only applies to unique item property (Minor Artifact/Quarterstaff)
    affixNameSearch = re.search(r'^(.*)\(if (Quarterstaff|Minor Artifact)\).*$', affixName)
    if affixNameSearch:
        # remove the (if <UNIQUE PROPERTY>) string if found
        affixName = affixNameSearch.group(1).strip()
        # add a value to indicate this affix applies to items with unique property only
        aff['uniquePropertyRequired'] = affixNameSearch.group(2).strip()

    # ex: +5% Quality bonus to Light and Alignment Spell Crit Damage.
    affixNameSearch = re.search(r'^(?:You have a )?\+?([0-9]+)%? ([A-Za-z]+) [Bb]onus to (?:the )?([A-Za-z ]+)\.?$', affixName)
    if ((affixNameSearch) and ('name' not in aff)):
        aff['name'] = affixNameSearch.group(3).strip()
        aff['type'] = affixNameSearch.group(2).strip()
        aff['value'] = affixNameSearch.group(1).strip()

    # ex: +2d6 Profane bonus to your Sneak Attack Dice.
    affixNameSearch = re.search(r'^\+([0-9]+)(?:d6)? (.*?)(?: [Bb]onus to )(?:your )?(.*)\.$', affixName)
    if ((affixNameSearch) and ('name' not in aff)):
        aff['name'] = affixNameSearch.group(3).strip()
        aff['type'] = affixNameSearch.group(2).strip()
        aff['value'] = affixNameSearch.group(1).strip()

    # ex: +2d6 Profane bonus to Sneak attack damage (Shadow Killer). Dice of sneak attack
    # damage are Sneak Attack Dice; a flat bonus to it is Sneak Attack Damage.
    affixNameSearch = re.search(r'^\+([0-9]+)d6 ([A-Za-z]+) [Bb]onus to [Ss]neak [Aa]ttack (?:[Dd]amage|[Dd]ice)\.?$', affixName)
    if ((affixNameSearch) and ('name' not in aff)):
        aff['name'] = 'Sneak Attack Dice'
        aff['type'] = affixNameSearch.group(2)
        aff['value'] = affixNameSearch.group(1)

    # ex: +15 Enhancement Bonus
    affixNameSearch = re.search(r'^([+-]?\d+) (Enhancement|Orb) [Bb]onus$', affixName)
    if ((affixNameSearch) and ('name' not in aff)):
        aff['name'] = affixNameSearch.group(2) + ' Bonus'
        aff['type'] = affixNameSearch.group(2)
        aff['value'] = affixNameSearch.group(1)

    # ex: Doublestrike 16%
    affixNameSearch = re.search(r'^(.*?) (- )?\(?\+?(-?[0-9]+)\%?\)?$', affixName)
    # A number inside an unclosed parenthesis belongs to it, not to the name
    # ("Glacial Mint Bon Bon (Cone of Cold, CL 10)")
    if affixNameSearch and not has_balanced_parentheses(affixNameSearch.group(1)):
        affixNameSearch = None
    if ((affixNameSearch) and ('name' not in aff)):
        aff['name'] = affixNameSearch.group(1).strip()
        aff['value'] = affixNameSearch.group(3).strip()

    # ex: DR 15/Lawful
    affixNameSearch = re.search(r'^(DR) (\d+)/([A-Za-z\-]+)', affixName)
    if ((affixNameSearch) and ('name' not in aff)):
        aff['name'] = affixNameSearch.group(1)
        aff['type'] = affixNameSearch.group(3)
        aff['value'] = affixNameSearch.group(2)

    # ex: Action Boost Enhancement
    affixNameSearch = re.search(r'^.*(Action Boost Enhancement).*$', affixName)
    if ((affixNameSearch) and ('name' not in aff)):
        aff['name'] = affixNameSearch.group(1)

    # ex: Lesser Dragonmark Enhancement/Greater Dragonmark Enhancement
    affixNameSearch = re.search(r'^.*(Lesser|Greater)( Dragonmark Enhancement).*$', affixName)
    if ((affixNameSearch) and ('name' not in aff)):
        aff['name'] = affixNameSearch.group(1) + affixNameSearch.group(2)

    # if previous pass did not populate a name, then just put the full value of the enchantment name as the affix name
    if 'name' not in aff:
        aff['name'] = affixName.strip()

    aff['name'] = strip_trailing_colon(aff['name'])

    # *** must rework this to leverage synonym map at some point ***
    aff['name'] = sub_name(aff['name'])


    # begin logic to determine properties based on tooltip

    if (
        ('type' not in aff)
        and (tooltip)
        and ('Augment Slot' not in aff['name'])
        and (not is_compound_affix_name(aff['name']) or 'value' in aff)
    ):
        # Only a known bonus type counts. The tooltip repeats the affix's own label, so
        # "Sneak Attack Bonus +2" offers title="Sneak Attack Bonus" and the words "Attack Bonus"
        # ahead of the "+2 Enhancement bonus" that is its real type.
        def bonus_types_in(found):
            return sorted(set(
                value for value in found
                if not value.lower() in fakeBonuses and value[0].isupper() and is_tooltip_bonus_type(value)
            ))

        # Sometimes the tooltip has a hyperlink title. Those are convenient for picking up multi-word
        # bonuses like "Natural Armor"
        bonusTypeSearch = bonus_types_in(re.findall('title="([a-z ]+) bonus"', words, re.IGNORECASE))

        # Otherwise, fall back on just grabbing the previous word before "bonus"
        if not bonusTypeSearch:
            bonusTypeSearch = bonus_types_in(re.findall('([a-z]+) bonus', words, re.IGNORECASE))

        if bonusTypeSearch:
            aff['type'] = bonusTypeSearch[0].strip()

    # ex: Increases the damage of your 4th level and lower spells by 20%. ...
    tooltipSearch = re.search(r'^.*?damage.*spells.*?([0-9]+)%.*$', words)
    if ((tooltipSearch) and ('type' not in aff)):
        aff['type'] = 'Equipment'
        aff['value'] = tooltipSearch.group(1)

    # ex: ... Grants a +2 Profane bonus to all abilities.
    tooltipSearch = re.search(r'^.*?Grants a \+([0-9]+).*?bonus.*$', words)
    if ((tooltipSearch) and ('value' not in aff)):
        aff['value'] = tooltipSearch.group(1)

    # ex: +1 Insight bonus to Search
    tooltipSearch = re.search(r'^.*?\+([0-9]+)%?.*?[Bb]onus.*$', words)
    if ((tooltipSearch) and ('value' not in aff) and ('type' in aff) and tooltip_bonus_targets_affix(words, aff['name'])):
        aff['value'] = tooltipSearch.group(1)

    # ex: ... will increase the total number of Action Boosts you can use by 3. ...
    tooltipSearch = re.search(r'^.*?you can use by ([0-9]+).*$', words)
    if ((tooltipSearch) and ('value' not in aff)):
        aff['value'] = tooltipSearch.group(1)
        if ('type' not in aff):
            aff['type'] = 'Enhancement'

    # ex: ... reduces the arcane spell failure chance by -#%
    tooltipSearch = re.search(r'^.*?reduces the.*arcane spell failure.*chance by -([0-9]+)%.*$', words)
    if ((tooltipSearch) and ('value' not in aff)):
        aff['value'] = tooltipSearch.group(1)

    # case exists where Deathblock effect is previously detected, but really should be Negative Energy Absorption
    tooltipSearch = re.search(r'^.*?([0-9]+)%.*?([A-Za-z]+) [bB]onus.*(Negative Energy Absorption).*$', words)
    if tooltipSearch:
        if aff.get('name') != 'Lifesealed':
            aff['name'] = tooltipSearch.group(3)
        aff['type']  = tooltipSearch.group(2).capitalize()
        aff['value'] = tooltipSearch.group(1)

    # prefix affix with "Feat:" string to create consistency for affixes that grant feats
    tooltipSearch = re.search(r'^.*?grants you the (.*) feat.*$', words)
    if (tooltipSearch):
        aff['name'] = "Feat: " + tooltipSearch.group(1)

    # begin logic for name and type translations

    # unique cases exist where text in (tooltip) description does not correspond to bonus type
    # need to manually compensate
    if tag.getText().startswith('Insightful Natural Armor Bonus'):
        aff['type'] = 'Insight Natural'

    if tag.getText().startswith('Quality Armor Bonus'):
        aff['type'] = 'Quality'

    if tag.getText().startswith('Rough Hide'):
        aff['type'] = 'Primal Natural'

    if aff['name'] == 'Slaver\'s Set Bonus' and ml == 28:
        aff['name'] = 'Legendary Slaver\'s Set Bonus'

    aff = finalize_affix(aff, affixLabel, source_tooltip, synonymMap, percent_text=source_text)

    # Coronach (historic) lists "Maximum Charge Tier:" with no tier. A tier
    # that's only present or absent means nothing, so leave it out.
    if aff['name'] == 'Maximum Charge Tier' and aff['type'] == 'Bool':
        return []

    # case exists where affix is detected as being associated with a set
    # in those cases, add the set value and remove the value value and type value
    if aff['name'] in sets:
        aff['set'] = aff['name']
        if 'type' in aff:
            del(aff['type'])
        if 'value' in aff:
            del(aff['value'])

    # case exists where deathblock effect is added to other effects
    # append the deathblock effect to the detected effect when returning to caller
    tooltipSearch = re.search(r'^.*?immune to magical effects that can cause instant death.*$', words)
    if (tooltipSearch):
        affDeathblock = {
            'name'  : 'Deathblock',
            'type'  : 'Bool',
            'value' : 1,
        }

        aff = [
            add_affix_provenance(aff, source_text, source_tooltip, 'translate_list_tag_to_affix_map'),
            add_affix_provenance(affDeathblock, source_text, source_tooltip, 'translate_list_tag_to_affix_map:deathblock'),
        ]
    else:
        aff = add_affix_provenance(aff, source_text, source_tooltip, 'translate_list_tag_to_affix_map')

    return aff


def parse_affixes_from_cell(itemName, cell, synonymMap, fakeBonuses, ml, craftingSystems, sets):
    ret = []

    # some enhancements are starting to be modified to be wrapped in a collapsible class
    # determine if this cell contains any collapsible divs
    collapsibleDivList = cell.find_all('div', class_='mw-collapsible')
    if collapsibleDivList:
        for collapsibleDiv in collapsibleDivList:
            unorderedList = collapsibleDiv.find('ul')
            if unorderedList:
                unorderedListInCollapsibleContentDiv = collapsibleDiv.find('div', class_='mw-collapsible-content').find('ul')
                if unorderedListInCollapsibleContentDiv:
                    listTag = unorderedList.li
                    # start with limited scope and expand as data is updated
                    if listTag.getText().startswith('Random set'):
                        # create a tag which includes the proper formatting of the unordered list
                        listTag.append(unorderedListInCollapsibleContentDiv.find('ul'))

                        # add the newly created tag to the parent unordered list for processing in the next pass
                        cell.find('ul').append(listTag)

    # if the cell contains an unordered list (at any depth) collect list elements
    if cell.find('ul'):
        affixes = cell.find_all('ul', recursive=False)
        affixes = [ul.find_all('li', recursive=False) for ul in affixes]
        affixes = [item for sublist in affixes for item in sublist]

    else:
        affixes = [cell]

    for affix in affixes:
        # A blank cell, or one that says "None", is an item with no enchantments,
        # not an effect of that name.
        if affix.get_text(strip=True) in ('', 'None'):
            continue
        itemAffixMap = translate_list_tag_to_affix_map(itemName, affix, synonymMap, fakeBonuses, ml, craftingSystems, sets)
        if isinstance(itemAffixMap, list):
            for affixEntry in itemAffixMap:
                ret.append(affixEntry)
        else:
            ret.append(itemAffixMap)

    return ret


# parse an html tag object and return a map with up to two elements (text and tooltip)
def get_text_map_from_tag(tag):
    textMap = {}

    # create a shallow copy of tag so that when we modify inside this function it does not change value
    tagCopy = copy.copy(tag)

    # if tag contains any unordered lists, remove the contents before processing
    for ul_tag in tagCopy.find_all('ul'):
        ul_tag.decompose()

    # check if tag includes a span with class "has_tooltip"
    hasTooltipSpan = tagCopy.find("span", {"class": "has_tooltip"})
    if (hasTooltipSpan):
        # the span with class has_tooltip will include affix short name
        # as well as a span tag (tooltip) with affix description
        tooltipSpan = tagCopy.find("span", {"class": "tooltip"})

        # sometimes even though a "has_tooltip" span exists, no "tooltip" span exists
        if (tooltipSpan):
            # preserve the contents of the tooltip span in map element "tooltip"
            textMap["tooltip"] = cleanup_unicode(tooltipSpan.getText()).strip()

            # yank out the "tooltip" span from the element
            tooltipSpan.decompose()

        # preserve the remaining contents of the has_tooltip span in map element "text"
        textMap["text"] = cleanup_unicode(tagCopy.getText()).strip()
    else:
        # if no "has_tooltip" span was found, preserve all text in map element "text"
        textMap["text"] = tagCopy.getText().strip()

    return(textMap)


# parse a map of up to two elements {text : "", tooltip : ""}
# in to an affix map of three elements {name: "", type: "", value: ""}
def convert_affix_text_map_to_affix_map(textMap):
    affixMap = {}

    bonusTypeString = get_parser_bonus_type_regex()

    affixExceptionDetectionList = [
        "Crushing Wave(?: Guard)?",
        "(?:Improved )?Demonic Shield",
        "(?:Enhanced )?Ghostly",
        "Greater Marksmanship",
        "Occultation",
        "Relentless Fury",
        "Strength of Purpose",
    ]

    # convert list to regex capture group string
    affixExceptionDetectionString = "(?!" + "|".join(affixExceptionDetectionList) + ")"

    # remove text related to bug information sometimes included in affix text grab
    textMap["text"] = textMap["text"].split('Minor bug:', 1)[0].strip()

    sacred_turn_undead_affix = parse_sacred_turn_undead_bonus(textMap.get('text', ''), textMap.get('tooltip', ''))
    if sacred_turn_undead_affix:
        affixMap.update(sacred_turn_undead_affix)

    immunity_affix = parse_immunity_sentence(textMap['text'])
    if immunity_affix:
        affixMap.update(immunity_affix)

    special_affix = parse_special_affix_text(textMap["text"]) if 'name' not in affixMap else None
    if special_affix:
        affixMap.update(special_affix)

    compound_affix = parse_compound_affix_text(textMap["text"]) if 'name' not in affixMap else None
    if compound_affix:
        affixMap.update(compound_affix)

    # special case exists if affix requires unique property
    # detect those cases and create a unique flag that can be detected and operated on
    affixTextSearch = re.search(r'^(.*?)( \(if (?:Minor Artifact|Quarterstaff)\))$', textMap["text"])
    if (('name' not in affixMap) and (affixTextSearch)):
        textMap['text'] = affixTextSearch.group(1)

        if ('uniquePropertyRequired' not in affixMap):
            affixMap['uniquePropertyRequired'] = {}

        if (affixTextSearch.group(2) == ' (if Minor Artifact)'):
            affixMap['uniquePropertyRequired']['requireMinorArtifact'] = True

        if (affixTextSearch.group(2) == ' (if Quarterstaff)'):
            affixMap['uniquePropertyRequired']['requireQuarterstaff'] = True

    # detect if text is in format (affix bonus type) (affix bonus name) (affix bonus value)
    # ex : Artifact Universal Spell Power +20
    prefixed_bonus_type_affix = parse_bonus_type_prefixed_affix_text(textMap["text"])
    if (('name' not in affixMap) and (prefixed_bonus_type_affix)):
        affixMap.update(prefixed_bonus_type_affix)

    affixTextSearch = re.search(r'^([+-]?\d+) (Enhancement|Orb) [Bb]onus$', textMap["text"])
    if (('name' not in affixMap) and (affixTextSearch)):
        affixMap['name'] = affixTextSearch.group(2) + ' Bonus'
        affixMap['type'] = affixTextSearch.group(2)
        affixMap['value'] = affixTextSearch.group(1)

    # detect if text is in format (affix bonus type) (affix bonus name) (affix bonus value [roman numeral format])
    # ex: Insightful Spell Power V
    affixTextSearch = re.search(r'^' + bonusTypeString + r' (.*?) ([IVX]+)$', textMap["text"])
    if (('name' not in affixMap) and (affixTextSearch)):
        affixMap['name'] = affixTextSearch.group(2).strip()
        affixMap['type'] = affixTextSearch.group(1).strip()

        # assume that roman numeral in text means we search the tooltip for bonus value
        affixTooltipSearch = re.search(r'^.*?\+?([0-9]+)%?.*?$', textMap["tooltip"])
        if (affixTooltipSearch):
            affixMap['value'] = affixTooltipSearch.group(1).strip()

    # detect if text is in format (affix bonus value) (affix bonus type) (affix bonus name)
    # ex: +2% Artifact Bonus to Missile Deflection
    affixTextSearch = re.search(r'^(?!If (?:you also)? have)(?!Once).*?\+?([0-9]+)%? ' + bonusTypeString + r' (?:[Bb]onus )?(?:to )?(?:your )?(?:the )?(.*?)\.?$', textMap["text"])
    if (('name' not in affixMap) and (affixTextSearch)):
        affixMap['name'] = affixTextSearch.group(3).strip()
        affixMap['type'] = affixTextSearch.group(2).strip()
        affixMap['value'] = affixTextSearch.group(1).strip()

    # detect if text is in format (affix bonus name) (missing bonus type) (affix bonus value [integer format])
    # ex: Accuracy +2
    affixTextSearch = re.search(r'^(.*?) \+?([0-9]+)%?$', textMap["text"])
    if affixTextSearch and not has_balanced_parentheses(affixTextSearch.group(1)):
        affixTextSearch = None
    if (('name' not in affixMap) and (affixTextSearch)):
        affixMap['name'] = affixTextSearch.group(1).strip()
        affixMap['value'] = affixTextSearch.group(2).strip()

    # detect if text is in format (bonus value) (additional) (ability charges)
    # ex: +1 additional Rage Charge after resting
    # ex: +2 additional Bard Song Charges after resting
    affixTextSearch = re.search(r'^\+?([0-9]+).*additional (.*?)s? after.*$', textMap["text"])
    if (('name' not in affixMap) and (affixTextSearch)):
        affixMap['name'] = affixTextSearch.group(2)
        affixMap['value'] = affixTextSearch.group(1)

    # detect if text is in format (affix bonus value) (missing bonus type) (affix bonus name)
    # ex: +20% Offhand Strike Chance
    affixTextSearch = re.search(r'^\+?([0-9]+)%? (?![Cc]hance(?: On)?)(?!.*[Dd]amage)(?!.*every)(.*?)$', textMap["text"])
    if (('name' not in affixMap) and (affixTextSearch)):
        affixMap['name'] = affixTextSearch.group(2).strip()
        affixMap['value'] = affixTextSearch.group(1).strip()

    # detect if text is in format (affix bonus name) (missing bonus type) (affix bonus value [roman numeral format])
    # ex: Power II
    affixTextSearch = re.search(r'^(.*?) ([IVX]+)$', textMap["text"])
    if (('name' not in affixMap) and (affixTextSearch)):
        affixMap['name'] = affixTextSearch.group(1).strip()

        if ('tooltip' in textMap):
            # assume that roman numeral in text means we search the tooltip for bonus value
            affixTooltipSearch = re.search(r'^.*?\+?([0-9]+)%?.*?$', textMap["tooltip"])
            if (affixTooltipSearch):
                affixMap['value'] = affixTooltipSearch.group(1).strip()

    # case exists where tooltip contains affix that will be caught, but does not reflect the true nature of the affix
    # catch those cases before processing tooltip
    # ex: Once every three seconds when you take ...
    affixTextSearch = re.search(r'^Once every.*$', textMap["text"])
    if (('name' not in affixMap) and (affixTextSearch)):
        affixMap['name'] = textMap["text"].strip()
        affixMap['type'] = "Untyped"
        affixMap['value'] = 1

    # begin unique affix detection
    if (('name' not in affixMap) and ('tooltip' in textMap)):
        # check for Set bonus
        affixTextSearch = re.search(r'^.*[0-9]+ Pieces Equipped.*$', textMap["tooltip"])
        if (affixTextSearch):
            affixMap['name'] = textMap["text"]

        # check for Efficient Metamagic
        affixTextSearch = re.search(r'^.*The additional spell point cost for using the (.*) Metamagic feat is reduced by ([0-9]+) SP(?:\.)$', textMap["tooltip"])
        if (affixTextSearch):
            affixMap['name'] = "Efficient Metamagic - " + affixTextSearch.group(1).strip()
            affixMap['value'] = affixTextSearch.group(2).strip()

        # check for Arcane Casting Dexterity
        affixTextSearch = re.search(r'^.*(Arcane Casting Dexterity).*?([0-9]+).*$', textMap["tooltip"])
        if (affixTextSearch):
            affixMap['name'] = affixTextSearch.group(1).strip()
            affixMap['value'] = affixTextSearch.group(2).strip()

        # check for Action Boost/Rage/Dragonmark/... Charges
        affixTextSearch = re.search(r'^.* increase the total number of (.*) you can use by ([0-9]+).*$', textMap["tooltip"])
        if (('name' not in affixMap) and (affixTextSearch)):
            affixMap['name'] = affixTextSearch.group(1)
            affixMap['value'] = affixTextSearch.group(2)
            # matches the item-row parser, which types these the same way
            affixMap['type'] = 'Enhancement'

        # check if the tooltip indicates that this grants a feat
        affixTooltipSearch = re.search(r'^.*?grants you the (.*) feat.*$', textMap['tooltip'])
        if (affixTooltipSearch):
            # update the affix name to include "Feat:" qualifier
            affixMap['name'] = "Feat: " + affixTooltipSearch.group(1)

        # final pass where we try to calculate bonus name/type/value from tooltip
        affixTextSearch = re.search(r'^' + affixExceptionDetectionString + r'.*?\+?([0-9]+)%?.*?' + bonusTypeString + r'(?: [Bb]onus)?(?: to)?(?: your)?(.*?)\.?$', textMap["tooltip"])
        # Only a name-like rest is the stat: a tooltip that goes on ("... to Doublestrike chance. In
        # addition, ...") is an effect with more to it than one bonus, and stays under its label.
        if affixTextSearch and not re.fullmatch(r"[A-Za-z][A-Za-z0-9' ,/&-]{0,60}", affixTextSearch.group(3).strip()):
            affixTextSearch = None
        if (('name' not in affixMap) and (affixTextSearch)):
            affixMap['name'] = affixTextSearch.group(3).strip()
            affixMap['type'] = affixTextSearch.group(2).strip()
            affixMap['value'] = affixTextSearch.group(1).strip()

    if (
        ('type' not in affixMap)
        and ('tooltip' in textMap)
        and (not is_compound_affix_name(affixMap.get('name')) or 'value' in affixMap)
    ):
        affixTooltipSearch = re.search(r'^' + affixExceptionDetectionString + r'.*?' + bonusTypeString + r' (?:[Bb]onus|discount).*$', textMap["tooltip"])
        if (affixTooltipSearch):
            affixMap['type'] = affixTooltipSearch.group(1).strip()

    # unable to detect any affix name
    # populate affix name with the string from 'text' field as a final catch
    if ('name' not in affixMap):
        affixMap['name'] = textMap['text']

    affixMap = finalize_affix(affixMap, textMap['text'], textMap.get('tooltip', ''), get_inverted_synonym_map())

    add_affix_provenance(
        affixMap,
        textMap.get('text', ''),
        textMap.get('tooltip', ''),
        'convert_affix_text_map_to_affix_map',
    )

    return(affixMap)


def get_affix_map_list_from_tag(tag):
    affixMapList = []

    # if tag passed in is a unordered list (ul) tag, process each list item (li) tag as a unique affix
    if (tag.name == 'ul'):
        for li_tag in tag.find_all('li', recursive=False):
            if len(get_top_level_tooltip_spans(li_tag)) > 1:
                # a timed, stacking proc (ex: Crystallized Drop of Tea's "Once every three seconds when you take
                # physical damage, you get Psionic Universal Spell Power +8 ... up to +24") is not a passive bonus,
                # but each of its tooltips would otherwise parse as one
                if get_text_map_from_tag(li_tag)['text'].startswith('Once every'):
                    continue
                affixMapList.extend(get_affix_map_list_from_multi_tooltip_tag(li_tag))
            else:
                textMap = get_text_map_from_tag(li_tag)
                affixMap = convert_affix_text_map_to_affix_map(textMap)
                affixMapList.append(affixMap)

    return affixMapList


def get_item_property_map_from_tag(tag, setMap, craftingMap):
    itemPropertyMap = {}

    # if tag passed in is a unordered list (ul) tag, process each list item (li) tag
    if (tag.name == 'ul'):
        for li_tag in tag.find_all('li', recursive=False):

            textMap = get_text_map_from_tag(li_tag)

            # check to see if text from list element indicates this affix is related to a set
            if (textMap['text'] in setMap):
                if ('set' not in itemPropertyMap):
                    itemPropertyMap['set'] = []
                itemPropertyMap['set'].append(textMap['text'])

            # check to see if text from list element indicates this affix is related to a (known) crafting system
            elif (
                (textMap['text'] in craftingMap)
                and ('*' in craftingMap[textMap['text']])
                ):
                if ('crafting' not in itemPropertyMap):
                    itemPropertyMap['crafting'] = []
                itemPropertyMap['crafting'].append(textMap['text'])

            # if list element is not a set or known crafting system, process
            else:
                # check to see if this list element contains child unordered list
                # (indicator of an item based crafting system)
                innerUlTag = li_tag.find('ul')
                if (innerUlTag):
                    innerInnerUlTag = innerUlTag.find('ul')
                    if (innerInnerUlTag):

                        flatAffixMapList = get_affix_map_list_from_tag(innerInnerUlTag)

                        structuredAffixMapList = []
                        for affixEntry in flatAffixMapList:
                            structuredAffixMapList.append({
                                'affixes' : [
                                    affixEntry,
                                ],
                            })

                        if ('craftingSystem' not in itemPropertyMap):
                            itemPropertyMap['craftingSystem'] = []
                        itemPropertyMap['craftingSystem'].append({
                            'name' : textMap['text'],
                            'affixMapList' : structuredAffixMapList,
                        })

                else:
                    if ('affixes' not in itemPropertyMap):
                        itemPropertyMap['affixes'] = []
                    itemPropertyMap['affixes'].append(convert_affix_text_map_to_affix_map(textMap))

    return itemPropertyMap


# function that loops through a map searching for set references
# if a set reference is found in an affix map
# the set property will be created and the affix associated with the set will be deleted
def replace_item_set_affixes(itemMap):
    sets = read_json('sets')

    for key, value in itemMap.items():
        for ikey, ivalue in value.items():
            for iikey, iivalue in enumerate(ivalue):
                for iiikey, iiivalue in enumerate(iivalue['affixes']):
                    if (iiivalue['name'] in sets):
                        del itemMap[key][ikey][iikey]['affixes'][iiikey]

                        if (not itemMap[key][ikey][iikey]['affixes']):
                            del itemMap[key][ikey][iikey]['affixes']

                        itemMap[key][ikey][iikey]['set'] = iiivalue['name']

    return itemMap
