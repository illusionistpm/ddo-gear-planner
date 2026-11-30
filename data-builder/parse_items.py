from typing import Any, Literal, cast

from bs4 import BeautifulSoup
import copy
from provenance_io import strip_provenance
import os
import re
import collections
from write_json import write_json
from read_json import read_json
from parse_affixes_from_cell import canonicalize_affix_name, parse_affixes_from_cell, get_fake_bonuses
from get_inverted_synonym_map import get_inverted_synonym_map
from compound_affixes import expand_single_affix
from parse_rare_loot import get_rare_loot_from_snapshot
from parse_vota_items import get_vota_enchantment_cells, is_vota_placeholder
from shadowscale import SHADOWSCALE_SYSTEM, SHADOWSCALE_UPGRADE_SYSTEM, add_shadowscale_upgrade_options
from upgrade_tiers import UPGRADE_TIER_SYSTEM, UpgradeTier, as_cell, get_replaced_entry, get_upgrade_entry, has_tier_markers, split_upgrade_tiers
from get_snapshot_path import get_snapshot_path
from parse_set_page import load_set_members
from item_sources import LOCATION_HEADERS, SourceResolver, raid_crafting_sources, extract_sources, find_location_column, load_source_resolver, merge_resolved_source_packs, report_multi_source_entries

from parse_alchemical_crafting import get_alchemical_crafting_systems, get_slots_added
from weapon_stats import get_type_critical_profiles, parse_critical_profile, parse_damage
from typedefs import SetAugment, CatMap, AugmentNameTransformMap, CraftingSystems, Sets, Affix, Item

# Joke and event items whose enchantments cell is empty. They have nothing
# to plan around, and the empty cell parses as an affix with no name.
EXCLUDED_ITEMS = {
    'Lousy Chain Docent?',
    'Lousy Chainshirt',
    'Lucky Hat',
    'Pumpkin Head',
    'Skull Head',
}


def include_page(fileName: str) -> bool:
    return not (fileName.startswith('Collars') or fileName.startswith('Cosmetic_'))


def add_cat_to_map(catMap: CatMap, slot: str, array: list[str]) -> None:
    for category in array:
        catMap[category] = slot


def build_cat_map() -> CatMap:
    catMap = collections.defaultdict(lambda: 'Weapon')

    add_cat_to_map(catMap, 'Armor', ['Cloth armor', 'Heavy armor', 'Medium armor', 'Light armor', 'Cloth armor', 'Docents'])
    add_cat_to_map(catMap, 'Offhand', ['Bucklers', 'Small shields', 'Large shields', 'Tower shields', 'Orbs', 'Rune Arms'])
    add_cat_to_map(catMap, 'Helm', ['Head items'])
    add_cat_to_map(catMap, 'Goggles', ['Eye items'])
    add_cat_to_map(catMap, 'Cloak', ['Back items'])
    add_cat_to_map(catMap, 'Belt', ['Waist items'])
    add_cat_to_map(catMap, 'Boots', ['Feet items'])
    add_cat_to_map(catMap, 'Bracers', ['Wrist items'])
    add_cat_to_map(catMap, 'Gloves', ['Hand items'])
    add_cat_to_map(catMap, 'Necklace', ['Neck items'])
    add_cat_to_map(catMap, 'Ring', ['Finger items'])
    add_cat_to_map(catMap, 'Trinket', ['Trinket items'])
    add_cat_to_map(catMap, 'Collar', ['Collars'])
    add_cat_to_map(catMap, 'Quiver', ['Quiver items'])

    return catMap


def specialize_nearly_complete_crafting_for_item(craftingSystems: CraftingSystems, crafting_system_name: str, item: Item|SetAugment) -> None:
    if not crafting_system_name.startswith('Nearly Complete: '):
        return

    system = craftingSystems.get(crafting_system_name)
    wildcard_options = system.get('*') if isinstance(system, dict) else None
    if not isinstance(wildcard_options, list):
        return

    item_options = [
        {key: value for key, value in option.items() if key != 'ml'}
        for option in wildcard_options
        if isinstance(option, dict) and option.get('ml') == item['ml']
    ]
    if item_options:
        system[item['name']] = item_options


CRAFTING_SYSTEM_ORDER = {
    'Sun Augment Slot': 0,
    'Moon Augment Slot': 1,
    'Green Augment Slot': 2,
    'Orange Augment Slot': 3,
    'Purple Augment Slot': 4,
    'Red Augment Slot': 5,
    'Yellow Augment Slot': 6,
    'Blue Augment Slot': 7,
    'Colorless Augment Slot': 8,
}


def crafting_system_sort_key(crafting_system_name: str) -> tuple[int, str|int]:
    if crafting_system_name in CRAFTING_SYSTEM_ORDER:
        return (1, CRAFTING_SYSTEM_ORDER[crafting_system_name])

    return (0, crafting_system_name.lower())


def sort_item_crafting_systems(item: Item|SetAugment) -> None:
    if 'crafting' in item:
        item['crafting'].sort(key=crafting_system_sort_key)


def normalize_item_name_for_metadata(name: str) -> str:
    return name.replace('\xa0', ' ').strip()


RARE_SOURCE_LOCATIONS = {
    'Catalyst Crafting',
}


def get_legendary_green_steel_crafting_systems(item: Item|SetAugment) -> list[str]:
    if not item['name'].startswith('Legendary Green Steel '):
        return []

    item_type = 'Weapon' if item['slot'] == 'Weapon' else 'Equipment'
    return [
        f'T1 ({item_type})',
        f'T2 ({item_type})',
        f'T3 ({item_type})',
    ]


def add_alchemical_crafting_systems(craftingSystems: CraftingSystems, item: Item|SetAugment, systemNames: list[str]) -> None:
    """Give an Alchemical prototype its tiers, and list the augment slots their options add.

    A slot the item already has (Toven's Prototype's own Green Augment Slot) stays
    open, so the item gets its own copy of the tier without that slot to add: it
    can't list a second slot of one colour.
    """
    ownSlots = set(item.get('crafting', []))
    addedSlots: list[str] = []
    for systemName in systemNames:
        system = craftingSystems.get(systemName)
        if not isinstance(system, dict) or '*' not in system:
            continue
        slots = get_slots_added(cast(Any, system))
        if any(slot in ownSlots for slot in slots):
            itemOptions = copy.deepcopy(system['*'])
            for option in itemOptions:
                if 'addsCrafting' in option:
                    option['addsCrafting'] = [slot for slot in option['addsCrafting'] if slot not in ownSlots]
                    if not option['addsCrafting']:
                        del option['addsCrafting']
            system[item['name']] = itemOptions
        addedSlots += [slot for slot in slots if slot not in ownSlots and slot not in addedSlots]
    add_item_crafting_systems(item, systemNames + addedSlots)


def add_item_crafting_systems(item: Item|SetAugment, crafting_system_names: list[str]) -> None:
    if not crafting_system_names:
        return

    if 'crafting' not in item:
        item['crafting'] = []

    for crafting_system_name in crafting_system_names:
        if crafting_system_name not in item['crafting']:
            item['crafting'].append(crafting_system_name)


def expand_affix_names_with_compounds(affixNames: list[str]) -> set[str]:
    expandedAffixNames = set()

    for affixName in affixNames:
        expandedAffixes = expand_single_affix({'name': affixName})
        for affix in expandedAffixes:
            expandedAffixName = affix.get('name')
            if isinstance(expandedAffixName, str):
                expandedAffixNames.add(canonicalize_affix_name(expandedAffixName, affix.get('type')))

    return expandedAffixNames


def rename_enhancement_bonus(affix: Affix, item: Item|SetAugment) -> None:
    """An Enhancement Bonus is to the weapon's or the armor's, by what the item is."""
    if affix['name'] == 'Enhancement Bonus':

        # create some booleans to reduce duplication and increase readability
        isArmor = False
        isShield = False

        # assume that all item types that go in to the armor slot are armors
        if item['slot'] == 'Armor':
            isArmor = True

        # identify shield items based on item type
        if item['type'] in ('Bucklers', 'Large shields', 'Small shields', 'Tower shields'):
            isShield = True

        # for armor and shield items - enhancement bonus becomes an enhancement type bonus to Enhancement Bonus (Armor)
        # Enhancement Bonus (Armor) is then bubbled up as enhancement bonus to Armor Class via affix groups
        if isArmor or isShield:
            affix['name'] = 'Enhancement Bonus (Armor)'

        # assume that every item in your weapon slot that is not a shield and is not an orb is a weapon
        # for weapon items - enhancement bonus becomes an enhancement type bonus to Enhancement Bonus (Weapon)
        # Enhancement Bonus (Weapon is then bubbled up as an enhancement bonus to Accuracy and Damage via affix groups
        if item['slot'] in ('Weapon', 'Offhand') and not (isShield or item['type'] == 'Orbs'):
            affix['name'] = 'Enhancement Bonus (Weapon)'


def keep_best_of_each_bonus(affixes: list[Affix]) -> list[Affix]:
    """Drops an affix another one of the same name and bonus type outvalues, keeping order."""
    def value(affix: Affix) -> float:
        try:
            return float(affix.get('value'))
        except (TypeError, ValueError):
            return 0

    kept: list[Affix] = []
    for affix in affixes:
        same = next((k for k in kept if k['name'] == affix['name'] and k.get('type') == affix.get('type')), None)
        if same is None:
            kept.append(affix)
        elif value(affix) > value(same):
            kept[kept.index(same)] = affix
    return kept


def _same_bonus(a: Affix, b: Affix) -> bool:
    return a['name'] == b['name'] and a.get('type') == b.get('type')


def add_upgrade_tier_options(craftingSystems: CraftingSystems, item: Item|SetAugment, upgrades: list[UpgradeTier]) -> None:
    """An 'Upgrade Tier' choice for an item that upgrades in place: one option per tier
    above the first, holding everything gained up to it. An effect of the item's own an
    upgrade replaces goes in the option's `replaces` (with `by`, the name of what takes
    its place, when that differs), and a slot an upgrade adds in its `addsCrafting`: the
    item lists the slot, and the planner opens it only once a tier adding it is chosen.
    Run once the item's own affixes have their final names."""
    gained: list[Affix] = []
    replaced: list[Affix] = []
    slots: list[str] = []
    options = []
    for upgrade in upgrades:
        for affix in upgrade.gained + [side for pair in upgrade.replaced for side in pair if side is not None]:
            change_lost_purpose_affix_name(affix, item)
            rename_enhancement_bonus(affix, item)

        for left, right in upgrade.replaced:
            by = right['name'] if right is not None else None
            own = next((affix for affix in item['affixes'] if _same_bonus(affix, left)), None)
            if own is not None:
                if not any(_same_bonus(own, earlier) for earlier in replaced):
                    entry = copy.deepcopy(own)
                    if by is not None and by != own['name']:
                        entry['by'] = by
                    replaced.append(entry)
                continue
            # It replaces an earlier tier's effect: that one goes, and whatever it replaced
            # is now replaced by this tier's.
            gained = [affix for affix in gained if not _same_bonus(affix, left)]
            for earlier in replaced:
                if earlier.get('by', earlier['name']) == left['name'] and by is not None:
                    if by == earlier['name']:
                        earlier.pop('by', None)
                    else:
                        earlier['by'] = by

        gained = keep_best_of_each_bonus(gained + upgrade.gained)
        slots += [slot for slot in upgrade.slots if slot not in slots]
        if gained or replaced or slots:
            option: dict[str, Any] = {'name': f'Tier {upgrade.tier}', 'affixes': copy.deepcopy(gained)}
            if replaced:
                option['replaces'] = copy.deepcopy(replaced)
            if slots:
                option['addsCrafting'] = list(slots)
            options.append(option)

    if options:
        craftingSystems.setdefault(UPGRADE_TIER_SYSTEM, {})[item['name']] = options
        add_item_crafting_systems(item, [UPGRADE_TIER_SYSTEM])


def get_items_from_page(
    itemPageURL: str,
    craftingSystems: CraftingSystems,
    sets: Sets,
    rareItemNames: set[str]|None = None,
    sourceResolver: SourceResolver|None = None,
    multiSourceEntries: list[list[str]]|None = None,
    votaCells: dict[str, Any]|None = None,
    looselyNamedSets: set[str]|None = None,
) -> Any:
    synonymMap = get_inverted_synonym_map()
    votaCells = votaCells or {}
    rareItemNames = rareItemNames or set()
    sourceResolver = sourceResolver or SourceResolver({})

    craftableAffixNames = (
        'Craftable',
        'Craftable (hidden)',
        'Craftable Rune Arm' # Handling craftable rune arms is non-trivial
    )
    craftableRunearmsAffixesLost = {
        'Flame Warden': ['Fire Resistance', 'Reflex Save'],
        'Thought Spike (starter)': ['Starter', 'Will Save'],
        'Thought Spike': ['Will Save'],
        'Candlelight': ['Lesser Undead Guard'],
        'Flicker': ['Power', 'Reflex Save'],
        'Chimera\'s Breath': [], # No losses
        'Chulchannad\'s Claw': ['Cold Absorption', 'Cold Resistance'],
        'Khyber\'s Fury': ['Fortification'],
        'Strinati\'s Hand Cannon': ['Wizardry'],
        'Coronach (historic)': [], # No losses, assumedly
        'Coronach': [], # No losses
        'Ol\' Ironsides': [], # TODO: Unknown crafting losses
        'The Devourer\'s Hunger': ['Glaciation', 'False Life'], 
        'The Pea Shooter': ['Potency', 'Acid Resistance'],
        'Hand of the Tombs': ['Fire Resistance'],
        'Recoyle': ['Impulse', 'Anathema'],
        'The Disciplinator': ['Fortification', 'Physical Sheltering', 'Fortitude Save'],
        'Titan\'s Fist': ['Intelligence', 'Kinetic Lore'],
        'Trial by Fire': ['False Life', 'Fire Resistance'],
        'Arcing Sky (level 13)': ['Dodge', 'Electric Resistance'],
        'Chill of Winter (level 13)': ['Cold Resistance'],
        'The Turmoil Within (level 13)': [], # TODO: Unknown crafting losses
        'Tira\'s Splendor': ['Healing Amplification', 'Deathblock'],
        'Glorious Obscenity': ['Spot', 'Seeker'],
        'Animus': [], # No losses
        'Lucid Dreams': ['Potency', 'Spell Lore', 'Mind Drain', 'Will Save'],
        'Toven\'s Hammer': ['Potency', 'Fortification'],
        'Epic Coronach': [], # TODO: Is this one really craftable? Doesn't look like the case from wiki's screenshot
        # These don't actually lose anything
        'Acid Rune Arm': [],
        'Fire Rune Arm': [],
        'Force Rune Arm': [],
        'Ice Rune Arm': [],
        'Lightning Rune Arm': [],
        'Radiant Rune Arm': [],
        'Greater Acid Rune Arm': [],
        'Greater Fire Rune Arm': [],
        'Greater Force Rune Arm': [],
        'Greater Ice Rune Arm': [],
        'Greater Lightning Rune Arm': [],
        'Greater Radiant Rune Arm': [],
    }
    rangedWeaponTypes = (
        'Repeating Light Crossbows', 'Throwing Daggers', 'Darts', 'Long Bows', 'Shurikens', 'Repeating Heavy Crossbows', 'Heavy Crossbows', 'Throwing Axes', 'Great Crossbows', 'Throwing Hammers', 'Short Bows', 'Light Crossbows'
    )

    print("Parsing " + itemPageURL)
    page = open(itemPageURL, "r", encoding='utf-8').read()

    soup = BeautifulSoup(page, 'html.parser')

    title = soup.find(id='firstHeading').getText()
    category = title.split(':')[-1]

    cols = {}

    items = []

    tables = soup.find_all('table', class_='wikitable')
    if not tables:
        print(f"Skipping {itemPageURL}: no wikitable found")
        return items

    def score_table(table):
        header = table.find('tr')
        if header is None:
            return 0
        headers = {cell.getText().strip() for cell in header.find_all(['th', 'td'])}
        score = 0
        if 'Item' in headers:
            score += 100
        if 'Bind' in headers:
            score += 50
        if set(LOCATION_HEADERS) & headers:
            score += 40
        if {'ML', 'Minimum level'} & headers:
            score += 20
        if {'Enchantments', 'Special Abilities'} & headers:
            score += 10
        return score

    table = max(tables, key=score_table)
    if score_table(table) == 0:
        print(f"Skipping {itemPageURL}: no data table found")
        return items

    tbody = table.find('tbody')
    if tbody is not None:
        table = tbody

    header_row = table.find('tr')
    for idx, col in enumerate(header_row.find_all(['th', 'td'])):
        cols[col.getText().strip()] = idx

    if 'Minimum level' in cols:
        cols['ML'] = cols['Minimum level']

    equippable_columns = {'Enchantments', 'Special Abilities', 'AC', 'SB'}
    if not equippable_columns & cols.keys():
        print(f"Skipping {itemPageURL}: non-equippable page")
        return items

    rows = table.find_all('tr', recursive=False)
    if not rows:
        print(f"Skipping {itemPageURL}: no rows found")
        return items

    questIdx = find_location_column(cols)
    if questIdx is None:
        print(f"Skipping {itemPageURL}: missing quest/location column")
        return items

    # For some reason, the header is showing up as a row
    if rows and rows[0].find_all(['th', 'td']):
        rows.pop(0)

    catMap = build_cat_map()
    typeCriticalProfiles = get_type_critical_profiles()
    damageIdx = cols.get('Damage and Type', cols.get('Damage'))

    fakeBonuses = get_fake_bonuses()

    for row in rows:
        fields = row.find_all('td', recursive=False)

        if len(fields) <= max(cols.values()):
            print(f"Skipping malformed row in {itemPageURL}: expected at least {max(cols.values())+1} columns, got {len(fields)}")
            continue

        if 'Drops on leaving adventure' in fields[cols['Bind']].getText():
            continue

        itemLink = fields[cols['Item']].find('a')
        if itemLink is None:
            print(f"Skipping row in {itemPageURL}: missing item link")
            continue

        if itemLink.getText().strip() in EXCLUDED_ITEMS:
            continue

        rawML = fields[cols['ML']].getText().strip()
        if rawML != 'None' and not rawML.isdigit():
            print(f"Skipping row in {itemPageURL}: non-numeric ML {rawML!r}")
            continue

        item: Item|SetAugment = {
            'type': category,
            'slot': catMap[category],
            'name': itemLink.getText().strip(),
            'url': itemLink['href'].strip(),
            'ml': 1 if rawML == 'None' else int(rawML),
            'affixes': [],
        }

        # Uncomment and edit to stop at a particular item
        # if item['name'] == "Diabolist's Robe":
        #     a = 1

        if damageIdx is not None and item['slot'] == 'Weapon':
            damage = parse_damage(fields[damageIdx].getText(' ', strip=True))
            if damage is not None:
                item['damage'] = damage
            if 'Unusual Characteristics' in cols:
                critical = parse_critical_profile(fields[cols['Unusual Characteristics']].getText(' ', strip=True))
                # Only where it differs from the type's (item-types.json), to keep items.json small.
                if critical is not None and critical != typeCriticalProfiles.get(category):
                    item['critical'] = critical

        # If we're doing an Armor page, add an entry for the Armor Class
        if 'AC' in cols:
            acBonus = fields[cols['AC']].getText().strip()
            if acBonus.startswith('+'):
                acBonus = acBonus[1:]

            # Robes have 0 AC - no need to include them in the list.
            # Docents have a more complicated expression that I'm not parsing, so if it's not a simple
            # number, just skip it.
            if acBonus != '0' and acBonus.isnumeric():
                item['affixes'].append({
                    'name': 'Armor Class',
                    'value': acBonus,
                    'type': 'Armor',
                })

        # If we're doing a Shield page, add an entry for the (Shield) Armor Class bonus
        if 'SB' in cols:
            acBonus = fields[cols['SB']].getText().strip()
            if acBonus.startswith('+'):
                acBonus = acBonus[1:]

            if acBonus != '0' and acBonus.isnumeric():
                item['affixes'].append({
                    'name': 'Armor Class',
                    'value': acBonus,
                    'type': 'Shield',
                })

        row_text = row.getText(' ', strip=True)
        quests = sourceResolver.store_last(extract_sources(fields[questIdx], row_text, sourceResolver.knows, multiSourceEntries))
        quests = raid_crafting_sources(item['name'], quests)
        if quests:
            item['quests'] = quests

        lowered_row_text = row_text.lower()
        is_rare_drop_row = 'rare drop' in lowered_row_text
        is_rare_source_location = bool(quests) and all(quest in RARE_SOURCE_LOCATIONS for quest in quests)
        if normalize_item_name_for_metadata(item['name']) in rareItemNames or is_rare_drop_row or is_rare_source_location:
            item['rare'] = True
            if 'rare drop in any legendary sharn quest' in lowered_row_text:
                quests = ['Sharn quests']
                item['quests'] = quests

        # Resolved for the pack map and the unresolved-source report; the
        # site derives an item's packs from its sources.
        sourceResolver.resolve_item(quests)

        affixes = []
        # Per upgrade tier, what it changes on the item as it drops.
        upgrades: list[UpgradeTier] = []
        if 'Enchantments' in cols or 'Special Abilities' in cols:
            affixesIdx = cols['Enchantments'] if 'Enchantments' in cols else cols['Special Abilities']
            cell = fields[affixesIdx]
            if is_vota_placeholder(cell):
                cell = votaCells.get(item['name'])
                if cell is None:
                    print(f"No enchantments for {item['name']}: its row says VotAU and the VotA category page doesn't list it")

            def parse_cell(cell):
                return parse_affixes_from_cell(item['name'], cell, synonymMap, fakeBonuses, item['ml'], craftingSystems, sets)

            if cell is not None and has_tier_markers(cell):
                baseEntries, tiers = split_upgrade_tiers(cell)
                affixes = parse_cell(as_cell(baseEntries))
                for tier, entries in tiers:
                    upgrade = UpgradeTier(tier)
                    for affix in parse_cell(as_cell([get_upgrade_entry(entry) for entry in entries])):
                        if affix['name'] in craftingSystems:
                            # A slot belongs to the item, closed until a tier that adds it is chosen.
                            affixes.append(affix)
                            upgrade.slots.append(affix['name'])
                        elif affix['name'] in sets:
                            # Sets aren't affixes: the item has the set at any tier.
                            affixes.append(affix)
                        else:
                            upgrade.gained.append(affix)
                    for entry in entries:
                        left = get_replaced_entry(entry)
                        if left is None:
                            continue
                        before = parse_cell(as_cell([left]))
                        after = parse_cell(as_cell([get_upgrade_entry(entry)]))
                        # A change the planner can't see ("Sonic Guard +2 -> +3", both Bool) - which
                        # the tooltips the build may attach (provenance_io) would otherwise tell apart.
                        if strip_provenance(before) == strip_provenance(after):
                            continue
                        by = after[0] if len(after) == 1 else None
                        upgrade.replaced += [(affix, by) for affix in before]
                    upgrades.append(upgrade)
            elif cell is not None:
                affixes = parse_cell(cell)

        # Detect all the sets that we picked up as affixes, under the set's own name
        set_affix_names = {}
        for aff in affixes:
            set_name = find_set_named(aff['name'], sets)
            if set_name is not None:
                set_affix_names[aff['name']] = set_name
                if set_name != aff['name'] and looselyNamedSets is not None:
                    looselyNamedSets.add(set_name)

        # Move them over to the set list and remove from affixes
        for set_name in set_affix_names.values():
            if 'sets' not in item:
                item['sets'] = []
            if set_name not in item['sets']:
                item['sets'].append(set_name)

        affixes[:] = [affix for affix in affixes if affix['name'] not in set_affix_names]

        item['affixes'].extend(affixes)

        remove = []

        for affix in item['affixes']:
            affix = change_lost_purpose_affix_name(affix, item)

            if affix['name'] in craftingSystems:
                if 'crafting' not in item.keys():
                    item['crafting'] = []

                # *** temporary solution until more long term solution can be built out
                # *** using ddowiki artifact properties on items and item based crafting support in crafting system map
                # unique case exists where we need to hard code support to use a custom crafting system for isle of dread quarterstaffs
                if ((item['name'] in [
                        'Attuned Bone Quarterstaff',
                        'Dinosaur Bone Quarterstaff',
                    ])
                    and (affix['name'] in [
                        'Fang (Weapon)',
                        'Scale (Weapon)',
                    ])):
                    affix['name'] = affix['name'] + ' (quarterstaff)'
                elif ((item['name'] in [
                        'Calamitous Quarterstaff',
                    ])
                    and (affix['name'] in [
                        'Dolorous Slot (Weapon)',
                        'Melancholic Slot (Weapon)',
                    ])):
                    affix['name'] = affix['name'] + ' (quarterstaff)'
                elif ((item['name'] in [
                        'Dinosaur Bone Belt',
                        'Dinosaur Bone Boots',
                        'Dinosaur Bone Bracers',
                        'Dinosaur Bone Gloves',
                        'Dinosaur Bone Necklace',
                        'Dinosaur Bone Ring',
                    ])
                    and (affix['name'] in [
                        'Claw (Accessory)',
                        'Fang (Accessory)',
                        'Horn (Accessory)',
                        'Scale (Accessory)',
                    ])
                    ):
                    affix['name'] = affix['name'] + ' (artifact)'

                if 'augmentColors' in affix:
                    item.setdefault('augmentUpgrades', {})[affix['name']] = affix.pop('augmentColors')

                assert 'crafting' in item
                item['crafting'].append(affix['name'])
                specialize_nearly_complete_crafting_for_item(craftingSystems, affix['name'], item)
                remove.append(affix)

            rename_enhancement_bonus(affix, item)

        for affix in remove:
            item['affixes'].remove(affix)

        add_upgrade_tier_options(craftingSystems, item, upgrades)

        if any(affix['name'] == SHADOWSCALE_SYSTEM for affix in item['affixes']):
            addedSystems = add_shadowscale_upgrade_options(craftingSystems, item, parse_cell)
            if addedSystems is not None:
                # The upgrade's choices replace the flag that says it's available.
                item['affixes'] = [affix for affix in item['affixes'] if affix['name'] != SHADOWSCALE_SYSTEM]
                add_item_crafting_systems(item, [SHADOWSCALE_UPGRADE_SYSTEM, *addedSystems])

        add_item_crafting_systems(item, get_legendary_green_steel_crafting_systems(item))

        # An Alchemical prototype's flag gives way to the tiers bound onto it.
        for affix in [*item['affixes']]:
            alchemicalSystems = get_alchemical_crafting_systems(affix['name'])
            if alchemicalSystems is not None:
                item['affixes'].remove(affix)
                add_alchemical_crafting_systems(craftingSystems, item, alchemicalSystems)

        # Post-process craftable items
        if any(itemAffix['name'] in craftableAffixNames for itemAffix in item['affixes']):
            craftableAffixes = tuple(itemAffix for itemAffix in item['affixes'] if itemAffix['name'] in craftableAffixNames)
            for craftableAffix in craftableAffixes:
                item['affixes'].remove(craftableAffix)

            isCraftableRunearm = any(craftableAffix['name'] == 'Craftable Rune Arm' for craftableAffix in craftableAffixes)
            if isCraftableRunearm:
                affixesToLose = expand_affix_names_with_compounds(craftableRunearmsAffixesLost[item['name']])

                # check for misspellings and bs
                for affixToLose in affixesToLose:
                    assert any(affix for affix in item['affixes'] if affix['name'] == affixToLose)

                for affix in [*item['affixes']]:
                    if affix['name'] in affixesToLose:
                        item['affixes'].remove(affix)

            if 'crafting' not in item:
                item['crafting'] = []

            match (item['slot'], item['type']):
                case ('Weapon', weaponType) if weaponType in rangedWeaponTypes:
                    slot = 'Ranged'
                case ('Weapon', _):
                    slot = 'Melee'
                case ('Offhand', 'Rune Arms'):
                    slot = 'Rune Arm'
                case ('Offhand', 'Orbs'):
                    slot = 'Orb'
                case ('Offhand', _):
                    slot = 'Shield'
                case _:
                    slot = item['slot']

            item['crafting'].append(f'Essence Crafting: {slot} - Prefix')
            item['crafting'].append(f'Essence Crafting: {slot} - Suffix')
            item['crafting'].append(f'Essence Crafting: {slot} - Extra')

        sort_item_crafting_systems(item)
        items.append(item)

    return items


def parse_items() -> None:
    crafting = read_json('crafting')
    sets     = read_json('sets')
    rareItemNames = get_rare_loot_from_snapshot()
    sourceResolver = load_source_resolver()
    votaCells = get_vota_enchantment_cells()
    multiSourceEntries: list[list[str]] = []
    looselyNamedSets: set[str] = set()
    items    = []

    itemsPath            = get_snapshot_path('items')
    itemAugmentsFilename = 'Raw_data_Item_augments.html'

    fileList = os.listdir(itemsPath)

    # we reposition the Item_augments page to be at the beginning
    # so that proper crafting sets can be populuated
    # before equippable items are processed
    if itemAugmentsFilename in fileList:
        fileList.remove(itemAugmentsFilename)
        fileList.insert(0, itemAugmentsFilename)

    for file in fileList:
        if include_page(file):
            items.extend(get_items_from_page(os.path.join(itemsPath, file), crafting, sets, rareItemNames, sourceResolver, multiSourceEntries, votaCells, looselyNamedSets))

    add_unclaimed_set_members(items, sets, load_set_members(), looselyNamedSets, get_crafted_sets(crafting))

    report_multi_source_entries(multiSourceEntries)
    sourceResolver.report_unresolved()
    merge_resolved_source_packs(sourceResolver.resolved_source_packs)

    # Sort by name then slot (for a stable sort with Slaver's items, which have entries in multiple slots)
    items.sort(key=lambda x: (x['name'], x.get('slot', '')))
    write_json(items, 'items')

    # add sorting to crafting system entries
    for craftingSystemName in crafting.keys():
        for craftingSystemItem in crafting[craftingSystemName]:
            if isinstance(crafting[craftingSystemName][craftingSystemItem], list):
                crafting[craftingSystemName][craftingSystemItem].sort(key=lambda x: x['name'] if ('name' in x) else x['affixes'][0]['name'] if ('affixes' in x) else '')

    write_json(crafting, 'crafting')


def _set_name_key(name: str) -> str:
    key = name.strip().lower()
    return key[:-len(' set')] if key.endswith(' set') else key


def find_set_named(name: str, sets: Sets) -> str | None:
    """The set an item effect names, or None.

    Item rows name sets loosely: "Cooking By the Book" for Cooking by the Book,
    "Slice 'n Dice Set" for Slice 'n Dice. Case and a trailing " Set" don't count.
    """
    if name in sets:
        return name
    key = _set_name_key(name)
    for set_name in sets:
        if _set_name_key(set_name) == key:
            return set_name
    return None


def get_crafted_sets(craftingSystems: CraftingSystems) -> set[str]:
    """The sets a crafting option grants, such as the Slavers Set Bonus slots."""
    found = set()

    def walk(node):
        if isinstance(node, dict):
            if isinstance(node.get('set'), str):
                found.add(node['set'])
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)

    walk(craftingSystems)
    return found


def add_unclaimed_set_members(items: list[Item], sets: Sets, members: dict[str, list[str]], looselyNamed: set[str] = frozenset(), craftedSets: set[str] = frozenset()) -> None:
    """Give each set that no item names its members from the sets page.

    Some sets are never named on their items' rows: Secrets of the Artificers'
    sets (the items drop Nearly Finished) and DM's Vision. Others are named only
    loosely, and not on every piece: Slice names "Slice 'n Dice Set", Dice
    nothing. The sets page's Items lists are looser than item rows (they include
    upgrade chains and Gem of Many Facets), so a set an item names exactly keeps
    exactly the items that name it. So does a set a crafting option grants: the
    page lists the items that offer the choice (University gear, Page Regalia)
    as members of every set they can be crafted with.
    """
    claimed = ({set_name for item in items for set_name in item.get('sets', [])} - looselyNamed) | craftedSets
    by_name = collections.defaultdict(list)
    for item in items:
        by_name[item['name']].append(item)

    for set_name in sets:
        if set_name in claimed:
            continue
        for item_name in members.get(set_name, []):
            for item in by_name.get(item_name, []):
                item.setdefault('sets', [])
                if set_name not in item['sets']:
                    item['sets'].append(set_name)


def change_lost_purpose_affix_name(affix: Affix, item: Item) -> Any:
    if item['ml'] > 29 and affix['name'] == "Lost Purpose":
        affix['name'] = "Legendary Lost Purpose"

    return affix


if __name__ == "__main__":
    parse_items()
