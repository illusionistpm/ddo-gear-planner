"""Lists the feats, buffs and spells in DDOBuilder whose bonuses compete with gear.

DDOBuilder adds most non-gear bonuses straight onto a stat's total, but an effect it
flags <ApplyAsItemEffect/> stacks like gear: only the best of each bonus type counts,
gear included. Titan's Blood's Legendary +10% hit points is one. When the planner
takes DDOBuilder's gear out of a pasted total, such an effect decides how much of
the gear's share was really counted, so the import records the ones a character has
as Non-gear entries (docs/ddobuilder-paste-design.md, section 4).

Reads a DDOBuilder checkout's data files and the planner's data/, and writes
site/src/app/build/ddobuilder/ddobuilder-effects.json:

  {"sources": [{"name": ..., "kind": "feat" | "spell" | "buff",
                "effects": [{"affix": planner affix, "type": planner bonus type, "value": n}]}]}

Only effects whose affix and bonus type some item, crafting option, set or filigree in
data/ also carries are kept: anything else can't compete with gear. Effects in DDOBuilder's
gear files (augments, set bonuses, filigree, item clickies) are gear to the planner too,
and effects behind a stance or other requirement are left out.

    python tools/ddobuilder-effects/build_effects.py ../DDOBuilderV2/Output/DataFiles

Enhancements and destinies aren't read yet: finding which ranks a character took needs
their section of the export, which the import doesn't parse yet.
"""
import argparse
import json
import os
import re
import sys
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'site', 'src', 'app', 'build', 'ddobuilder', 'ddobuilder-effects.json')
DATA = os.path.join(ROOT, 'data')

ABILITIES = ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma']

# DDOBuilder's spell power elements -> the planner's affix stems.
SPELL_POWER = {'Acid': 'Acid', 'Cold': 'Cold', 'Electric': 'Electric', 'Fire': 'Fire', 'Force': 'Force',
               'Light': 'Light', 'Alignment': 'Alignment', 'Negative': 'Negative', 'Positive': 'Positive',
               'Physical': 'Physical', 'Poison': 'Poison', 'Repair': 'Repair', 'Rust': 'Rust', 'Sonic': 'Sonic',
               'Untyped': 'Untyped', 'Evil': 'Evil'}
LORE = {'Acid': 'Acid Lore', 'Cold': 'Cold Lore', 'Electric': 'Lightning Lore', 'Fire': 'Fire Lore',
        'Force': 'Force Lore', 'Positive': 'Healing Lore', 'Negative': 'Negative Lore', 'Sonic': 'Sonic Lore',
        'Repair': 'Repair Lore', 'Poison': 'Poison Lore', 'Light': 'Light Lore', 'Alignment': 'Alignment Lore'}
INTENSITY = {'Acid': 'Acid Intensity', 'Cold': 'Ice Intensity', 'Electric': 'Lightning Intensity', 'Fire': 'Fire Intensity',
             'Force': 'Kinetic Intensity', 'Positive': 'Healing Intensity', 'Negative': 'Void Intensity',
             'Sonic': 'Sonic Intensity', 'Repair': 'Repair Intensity', 'Poison': 'Poison Intensity',
             'Light': 'Radiance Intensity'}
SAVES = {'Fortitude': 'Fortitude Save', 'Reflex': 'Reflex Save', 'Will': 'Will Save'}

# DDOBuilder's bonus type names that differ from the planner's.
BONUS = {'Insightful': 'Insight'}

SIMPLE = {
    'MeleePower': ['Melee Power'], 'RangedPower': ['Ranged Power'],
    'PRR': ['Physical Sheltering'], 'MRR': ['Magical Sheltering'],
    'Hitpoints': ['False Life'], 'HitpointsPercent': ['False Life (%)'],
    'DodgeBonus': ['Dodge'], 'ACBonus': ['Armor Class'], 'Fortification': ['Fortification'],
    'Doublestrike': ['Doublestrike'], 'Doubleshot': ['Doubleshot'], 'Strikethrough': ['Strikethrough'],
    'HealingAmplification': ['Healing Amplification'], 'NegativeHealingAmplification': ['Negative Amplification'],
    'RepairAmplification': ['Repair Amplification'], 'FortificationBypass': ['Armor-Piercing'],
    'UniversalSpellPower': ['Universal Spell Power'], 'UniversalSpellCriticalDamage': ['Universal Spell Critical Damage'],
}


def planner_affixes(effect_type, items):
    """The planner affixes a DDOBuilder effect type with these <Item>s gives."""
    if effect_type in SIMPLE:
        return SIMPLE[effect_type]
    if effect_type == 'AbilityBonus':
        return ABILITIES if 'All' in items else [item for item in items if item in ABILITIES]
    if effect_type == 'SaveBonus':
        if 'All' in items:
            return ['Resistance']
        return [SAVES[item] for item in items if item in SAVES]
    if effect_type == 'SpellPower':
        return [SPELL_POWER[item] + ' Spell Power' for item in items if item in SPELL_POWER]
    if effect_type == 'SpellLore':
        return [LORE[item] for item in items if item in LORE]
    if effect_type == 'SpellCriticalDamage':
        return [INTENSITY[item] for item in items if item in INTENSITY]
    if items and items != ['All']:
        return []  # a weapon type or school: narrower than the planner's affix
    return {'Weapon_Damage': ['Deadly'], 'Weapon_Attack': ['Accuracy'],
            'Weapon_AttackAndDamage': ['Accuracy', 'Deadly']}.get(effect_type, [])


def gear_affix_types():
    """Every (affix, bonus type) the planner's data gives gear: items, crafting, sets, filigree."""
    pairs = set()

    def walk(node):
        if isinstance(node, dict):
            if isinstance(node.get('name'), str) and isinstance(node.get('type'), str) and 'value' in node:
                pairs.add((node['name'], node['type']))
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)

    for name in ('items.json', 'crafting.json', 'sets.json', 'filigree.json', 'essence-crafting.json'):
        path = os.path.join(DATA, name)
        if os.path.exists(path):
            with open(path, encoding='utf-8') as f:
                walk(json.load(f))
    return pairs


def text(element, tag):
    found = element.find(tag)
    return found.text.strip() if found is not None and found.text else None


def effects_of(owner, gear):
    """The owner's (feat's, spell's, buff's) flagged effects the planner's gear competes with."""
    effects = []
    for effect in owner.findall('Effect'):
        if effect.find('ApplyAsItemEffect') is None or effect.find('Requirements') is not None:
            continue
        if text(effect, 'AType') != 'Simple':
            continue
        amount = effect.find('Amount')
        try:
            value = float((amount.text or '').split()[0])
        except (AttributeError, IndexError, ValueError):
            continue
        bonus = BONUS.get(text(effect, 'Bonus') or '', text(effect, 'Bonus'))
        items = [item.text.strip() for item in effect.findall('Item') if item.text]
        for effect_type in [t.text.strip() for t in effect.findall('Type') if t.text]:
            for affix in planner_affixes(effect_type, items):
                if (affix, bonus) in gear:
                    effects.append({'affix': affix, 'type': bonus, 'value': int(value) if value.is_integer() else value})
    return effects


def parse(path):
    with open(path, encoding='utf-8-sig', errors='replace') as f:
        # DDOBuilder's files are mostly well-formed; a stray ampersand is the usual exception.
        return ET.fromstring(re.sub(r'&(?![a-zA-Z]+;|#\d+;)', '&amp;', f.read()))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('datafiles', help="a DDOBuilder checkout's Output/DataFiles")
    args = parser.parse_args()
    gear = gear_affix_types()

    sources = {}

    def add(name, kind, owner):
        effects = effects_of(owner, gear)
        if name and effects:
            sources.setdefault((name, kind), {'name': name, 'kind': kind, 'effects': []})['effects'].extend(effects)

    feat_files = [os.path.join(args.datafiles, 'Feats.xml')]
    for folder in ('Classes', 'Races'):
        directory = os.path.join(args.datafiles, folder)
        feat_files += [os.path.join(directory, name) for name in sorted(os.listdir(directory)) if name.endswith('.xml')]
    for path in feat_files:
        for feat in parse(path).iter('Feat'):
            add(text(feat, 'Name'), 'feat', feat)
    for spell in parse(os.path.join(args.datafiles, 'Spells.xml')).iter('Spell'):
        add(text(spell, 'Name'), 'spell', spell)
    buffs = parse(os.path.join(args.datafiles, 'SelfAndPartyBuffs.xml'))
    for buff in list(buffs.iter('OptionalBuff')) + list(buffs.iter('Buff')):
        add(text(buff, 'Name'), 'buff', buff)

    result = {'sources': sorted(sources.values(), key=lambda source: (source['kind'], source['name']))}
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(result, f, indent=1, ensure_ascii=False)
        f.write('\n')
    print(f'{len(result["sources"])} sources, {sum(len(s["effects"]) for s in result["sources"])} effects -> {OUT}',
          file=sys.stderr)


if __name__ == '__main__':
    main()
