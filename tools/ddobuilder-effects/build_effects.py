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
                "effects": [{"affix": planner affix, "type": planner bonus type, "value": n,
                             "stance": the stance it needs, if any}]},
               {"name": ..., "kind": "enhancement", "tree": ...,
                "effects": [{"affix": ..., "type": ..., "values": [n at rank 1, rank 2, ...]}]}]}

An enhancement's name is the one DDOBuilder's Forum Export prints: its display name after the
first colon ("Shadowdancer: Cover of Darkness" prints as "Cover of Darkness"; a selection
"Item: Choice" as "Choice"), under its tree's "Tree - Points spent: N" heading. Destinies and
reaper trees are enhancement trees too.

A trance's effect ("Divine Might": half the Charisma modifier as Insight attack and damage) has
"halfAbilityMod": the ability, instead of a value; the import works it out from the character's
score. Effects that need a stance are kept: trances are kept on.

Only effects whose affix and bonus type some item, crafting option, set or filigree in
data/ also carries are kept: anything else can't compete with gear. Effects in DDOBuilder's
gear files (augments, set bonuses, filigree, item clickies) are gear to the planner too,
and effects behind a requirement other than a stance are left out.

    python tools/ddobuilder-effects/build_effects.py ../DDOBuilderV2/Output/DataFiles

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
                if node['name'] in SAVES.values():
                    # A bonus to one save of a type gear gives is one an all-saves bonus competes with.
                    pairs.add(('Resistance', node['type']))
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)

    for name in ('items.json', 'crafting.json', 'sets.json', 'filigree.json', 'essence-crafting.json', 'affix-groups.json'):
        path = os.path.join(DATA, name)
        if os.path.exists(path):
            with open(path, encoding='utf-8') as f:
                walk(json.load(f))
    return pairs


def text(element, tag):
    found = element.find(tag)
    return found.text.strip() if found is not None and found.text else None


def number(value):
    return int(value) if float(value).is_integer() else value


ABILITY_SOURCES = {f'Snapshot{name}': name for name in ABILITIES} | {name: name for name in ABILITIES}


def stance_only(effect):
    """The stance an effect needs, when a stance is all it needs; '' with no requirements; None otherwise."""
    requirements = effect.find('Requirements')
    if requirements is None:
        return ''
    found = [r for r in requirements.iter('Requirement')]
    if requirements.find('RequiresOneOf') is not None or requirements.find('RequiresNoneOf') is not None:
        return None
    if found and all(text(r, 'Type') == 'Stance' for r in found):
        return text(found[0], 'Item')
    return None


def flagged_effects(owner, gear, ranks=None):
    """(affix, bonus type, amounts, AType, minimum rank, stance, ability) for the owner's flagged effects the
    planner's gear competes with. A stance-only requirement is kept (trances are kept on); `ability` names the
    ability whose modifier, halved, is the amount (HalfAbilityMod)."""
    for effect in owner.findall('Effect'):
        if effect.find('ApplyAsItemEffect') is None:
            continue
        stance = stance_only(effect)
        if stance is None:
            continue
        atype = text(effect, 'AType')
        ability = None
        if atype == 'HalfAbilityMod':
            ability = ABILITY_SOURCES.get(text(effect, 'StackSource') or '')
            if not ability:
                continue
            amounts = [0.0]
        elif atype in ('Simple', 'Stacks'):
            if atype == 'Stacks' and ranks is not None and len((effect.findtext('Amount') or '').split()) > ranks:
                continue  # its stacks count something else - a set's pieces - not the enhancement's ranks
            amount = effect.find('Amount')
            try:
                amounts = [float(part) for part in (amount.text or '').split()]
            except (AttributeError, ValueError):
                continue
            if not amounts:
                continue
        else:
            continue
        bonus = BONUS.get(text(effect, 'Bonus') or '', text(effect, 'Bonus'))
        items = [item.text.strip() for item in effect.findall('Item') if item.text]
        min_rank = int(text(effect, 'Rank') or 1)
        for effect_type in [t.text.strip() for t in effect.findall('Type') if t.text]:
            for affix in planner_affixes(effect_type, items):
                if (affix, bonus) in gear:
                    yield affix, bonus, amounts, atype, min_rank, stance, ability


def extras(stance, ability):
    return {**({'stance': stance} if stance else {}), **({'halfAbilityMod': ability} if ability else {})}


def effects_of(owner, gear):
    """The owner's (feat's, spell's, buff's) flagged effects the planner's gear competes with."""
    return [{'affix': affix, 'type': bonus, **({} if ability else {'value': number(amounts[0])}), **extras(stance, ability)}
            for affix, bonus, amounts, atype, _, stance, ability in flagged_effects(owner, gear) if atype != 'Stacks']


def ranked_effects_of(owner, ranks, gear):
    """An enhancement's flagged effects, valued at each rank (0 below the rank one starts at)."""
    effects = []
    for affix, bonus, amounts, atype, min_rank, stance, ability in flagged_effects(owner, gear, ranks):
        if min_rank > ranks:
            continue  # starts at a rank the enhancement doesn't have: DDOBuilder never counts it either
        if ability:
            effects.append({'affix': affix, 'type': bonus, **extras(stance, ability)})
            continue
        values = []
        for rank in range(1, ranks + 1):
            if rank < min_rank:
                values.append(0)
            elif atype == 'Simple':
                values.append(number(amounts[0]))
            else:
                values.append(number(amounts[min(rank, len(amounts)) - 1]))
        effects.append({'affix': affix, 'type': bonus, 'values': values, **extras(stance, None)})
    return effects


def printed_name(display_name):
    """The name the Forum Export prints: after the first colon, as ForumExportDlg's AddEnhancementTree trims it."""
    colon = display_name.find(':')
    return display_name[colon + 2:] if colon >= 0 else display_name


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

    tree_dir = os.path.join(args.datafiles, 'EnhancementTrees')
    for file_name in sorted(os.listdir(tree_dir)):
        if not file_name.endswith('.xml'):
            continue
        for tree in parse(os.path.join(tree_dir, file_name)).iter('EnhancementTree'):
            tree_name = text(tree, 'Name')
            for item in tree.iter('EnhancementTreeItem'):
                item_name = text(item, 'Name') or ''
                ranks = int(text(item, 'Ranks') or 1)
                owners = [(item_name, item, ranks)]
                selector = item.find('Selector')
                if selector is not None:
                    for selection in selector.findall('EnhancementSelection'):
                        owners.append((f'{item_name}: {text(selection, "Name")}', selection, ranks))
                for display_name, owner, owner_ranks in owners:
                    effects = ranked_effects_of(owner, owner_ranks, gear)
                    if effects:
                        name = printed_name(display_name)
                        key = (name, 'enhancement', tree_name)
                        sources.setdefault(key, {'name': name, 'kind': 'enhancement', 'tree': tree_name, 'effects': []})['effects'].extend(effects)

    result = {'sources': sorted(sources.values(), key=lambda source: (source['kind'], source.get('tree', ''), source['name']))}
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(result, f, indent=1, ensure_ascii=False)
        f.write('\n')
    print(f'{len(result["sources"])} sources, {sum(len(s["effects"]) for s in result["sources"])} effects -> {OUT}',
          file=sys.stderr)


if __name__ == '__main__':
    main()
