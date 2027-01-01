import pytest
from bs4 import BeautifulSoup

import parse_essence_crafting as module


def build_wiki_progression(values):
    assert len(values) == 36
    return ''.join(f'<td>{value}</td>' for value in values)


def build_wiki_html(spell_power_35='??', spell_power_36='??', extra_rows=''):
    levels = ''.join(f'<th>{level}</th>' for level in range(1, 37))
    spell_power = list(range(101, 135)) + [spell_power_35, spell_power_36]
    insightful_spell_power = list(range(51, 85)) + ['??', '??']
    universal_lore = [7] * 34 + ['??', '??']
    spell_focus = [2] * 34 + [13, 14]
    return f'''
        <table class="wikitable mw-datatable">
            <tr><th>Min Level</th>{levels}</tr>
            <tr><th>Spellpower</th>{build_wiki_progression(spell_power)}</tr>
            <tr><th>Ins. Spellpower</th>{build_wiki_progression(insightful_spell_power)}</tr>
            <tr><th>Lore (all)</th>{build_wiki_progression(universal_lore)}</tr>
            <tr><th>Spell Focus (one type)</th>{build_wiki_progression(spell_focus)}</tr>
            {extra_rows}
        </table>
    '''


def stub_dependencies(monkeypatch, written, wiki_html, extra_bonus_types=None, extra_prefixes=()):
    monkeypatch.setattr(module, 'get_most_common_bonus_type', lambda: {
        'Songblade': 'Enhancement',
        'Fire Spell Power': 'Equipment',
        'Spell Lore': 'Equipment',
        'Evocation Focus': 'Equipment',
        **(extra_bonus_types or {}),
    })
    monkeypatch.setattr(module, 'load_essence_crafting_item_types_from_wiki', lambda: {
        'Melee': {
            'Prefix': [
                'Songblade',
                'Fire Spell Power',
                'Insightful Fire Spell Power',
                'Spell Lore',
                'Evocation Focus',
                *extra_prefixes,
            ],
            'Suffix': [],
            'Extra': [],
        },
    })
    monkeypatch.setattr(
        module,
        'load_essence_crafting_progression_from_wiki',
        lambda: module.get_essence_crafting_progression_from_wiki(BeautifulSoup(wiki_html, 'html.parser')),
    )
    monkeypatch.setattr(module, 'write_json', lambda data, name: written.setdefault(name, data))


def test_parse_essence_crafting_uses_wiki_values_and_caps_at_known_levels(monkeypatch):
    written = {}
    stub_dependencies(monkeypatch, written, build_wiki_html())

    module.parse_essence_crafting()

    output = written['essence-crafting']
    assert output['maxLevel'] == 34
    assert len(output['progression']['Songblade']) == 34
    assert output['progression']['Songblade'][-1] == 1
    assert output['bonusTypes']['Songblade'] == 'Bool'
    assert output['progression']['Fire Spell Power'][0] == 101
    assert output['progression']['Fire Spell Power'][-1] == 134
    assert output['progression']['Insightful Fire Spell Power'][0] == 51
    assert output['progression']['Insightful Fire Spell Power'][-1] == 84
    assert output['progression']['Spell Lore'][0] == 7
    assert output['progression']['Evocation Focus'][-1] == 2
    assert output['bonusTypes']['Fire Spell Power'] == 'Equipment'
    assert output['bonusTypes']['Spell Lore'] == 'Equipment'
    assert 'affixes' not in output
    assert 'Combustion' not in output['bonusTypes']
    assert output['itemTypes']['Melee']['Prefix'] == [
        'Songblade',
        'Fire Spell Power',
        'Insightful Fire Spell Power',
        'Spell Lore',
        'Evocation Focus',
    ]


def test_parse_essence_crafting_raises_max_level_when_wiki_values_are_known(monkeypatch):
    written = {}
    wiki_html = build_wiki_html(spell_power_35=135, spell_power_36=136)
    wiki_html = wiki_html.replace('<td>??</td>', '<td>85</td>')
    stub_dependencies(monkeypatch, written, wiki_html)

    module.parse_essence_crafting()

    output = written['essence-crafting']
    assert output['maxLevel'] == 36
    assert output['progression']['Fire Spell Power'][-2:] == [135, 136]
    assert output['progression']['Songblade'][-2:] == [1, 1]


def test_get_essence_crafting_affixes_from_wiki_cell_expands_grouped_affixes():
    soup = BeautifulSoup('''
        <td>
            <div>
                <ul>
                    <li>Spell Power (Combustion, Corrosion, Devotion, Glaciation, Impulse, Magnetism, Nullification, Radiance, Reconstruction, Resonance)</li>
                    <li>Insightful Spell Power (Combustion, Corrosion, Devotion, Glaciation, Impulse, Magnetism, Nullification, Radiance, Reconstruction, Resonance)</li>
                    <li>Spell Lore (one type)</li>
                    <li>Skills:
                        <ul>
                            <li>Spellsight</li>
                            <li>Move Silently</li>
                        </ul>
                    </li>
                    <li>Efficient Metamagic (Empower, Enlarge, Extend, Empower Healing, Maximize)</li>
                    <li>Armor Destroying (Armor Piercing + Destruction)</li>
                    <li>Watchful ( Heightened Awareness + Dodge )</li>
                </ul>
            </div>
        </td>
    ''', 'html.parser')

    affixes = module.get_essence_crafting_affixes_from_cell(soup.find('td'))

    assert affixes == [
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
        'Spellcraft',
        'Move Silently',
        'Efficient Metamagic - Empower',
        'Efficient Metamagic - Enlarge',
        'Efficient Metamagic - Extend',
        'Efficient Metamagic - Empower Healing',
        'Efficient Metamagic - Maximize',
        'Armor Destroying (Armor-Piercing + Destruction)',
        'Watchful (Heightened Awareness + Dodge)',
    ]


def test_dual_prefix_effects_take_their_usual_names():
    assert module.get_dual_affix_option('Airwarded ( Electric Resistance + Electric Absorption )') == \
        'Airwarded (Electric Resistance + Electricity Absorption)'
    assert module.get_dual_affix_option('Swift ( Speed + Reflex Save )') == 'Swift (Speed + Reflex)'
    # Bare Resistance is the saving throw bonus, not Spell Saves (Spellwarded has that).
    assert module.get_dual_affix_option('Protected ( Protection + Resistance )') == 'Protected (Protection + Resistance)'
    assert module.get_dual_affix_option('Spellwarded ( Spell Resistance + Spell Saves )') == \
        'Spellwarded (Spell Resistance + Spell Saves)'
    assert module.parse_dual_affix('Spell Power (Combustion, Corrosion)') is None


def test_spell_lore_parentheticals_have_distinct_meanings():
    all_types = module.expand_essence_crafting_wiki_affix('Spell Lore (all types)')
    universal = module.expand_essence_crafting_wiki_affix('Spell Lore (universal)')
    one_type = module.expand_essence_crafting_wiki_affix('Spell Lore (one type)')

    assert all_types == ['Spell Lore']
    assert universal == ['Spell Lore']
    assert one_type == module.SPELL_LORE_AFFIXES


def test_parse_essence_crafting_gives_checklist_affixes_listed_with_dice_a_value_of_1(monkeypatch):
    written = {}
    dice = ['1d6'] * 8 + ['2d6'] * 26 + ['??', '??']
    wiki_html = build_wiki_html(extra_rows=f'<tr><th>Bashing</th>{build_wiki_progression(dice)}</tr>')
    stub_dependencies(monkeypatch, written, wiki_html, {'Bashing': 'Bool'}, ['Bashing'])

    module.parse_essence_crafting()

    assert written['essence-crafting']['progression']['Bashing'] == [1] * 34


def test_parse_essence_crafting_rejects_dice_for_non_checklist_affixes(monkeypatch):
    written = {}
    dice = ['1d6'] * 34 + ['??', '??']
    wiki_html = build_wiki_html(extra_rows=f'<tr><th>Bashing</th>{build_wiki_progression(dice)}</tr>')
    stub_dependencies(monkeypatch, written, wiki_html, {'Bashing': 'Enhancement'}, ['Bashing'])

    with pytest.raises(ValueError, match='Non-numeric'):
        module.parse_essence_crafting()


def test_essence_crafting_names_immunities_as_items_do_but_keeps_its_other_names():
    assert module.normalize_essence_crafting_wiki_affix('Blindness Immunity') == 'Immunity to Blindness'
    assert module.normalize_essence_crafting_wiki_affix('Ins. Blindness Immunity') == 'Insightful Immunity to Blindness'
    # Synonyms that aren't immunities would rename options saved build URLs carry.
    assert module.normalize_essence_crafting_wiki_affix('Vitality') == 'Vitality'
    assert module.normalize_essence_crafting_wiki_affix('Striding') == 'Striding'


def test_dual_prefixes_give_each_effect_its_own_progression(monkeypatch):
    written = {}
    stub_dependencies(
        monkeypatch,
        written,
        build_wiki_html(),
        extra_bonus_types={'Vorpal': 'Bool', 'Holy Blast': 'Bool', 'Speed': 'Enhancement'},
        extra_prefixes=(
            'Attuned (Fire Spell Power + Evocation Focus)',
            'Honed (Vorpal + Holy Blast)',
            'Swift (Speed + Fire Spell Power)',
        ),
    )

    module.parse_essence_crafting()

    output = written['essence-crafting']
    compounds = output['compounds']
    assert compounds['Attuned (Fire Spell Power + Evocation Focus)'] == {
        'name': 'Attuned',
        'affixes': {
            'Fire Spell Power': output['progression']['Fire Spell Power'],
            'Evocation Focus': output['progression']['Evocation Focus'],
        },
    }
    # Checklist effects only need to be present.
    assert compounds['Honed (Vorpal + Holy Blast)'] == {
        'name': 'Honed',
        'affixes': {'Vorpal': [1] * 34, 'Holy Blast': [1] * 34},
    }
    assert output['bonusTypes']['Vorpal'] == 'Bool'
    # The wiki has no Essence Crafting value for Speed, so Swift is left out.
    assert 'Swift (Speed + Fire Spell Power)' not in compounds
    assert 'Speed' not in output['bonusTypes']
    assert output['itemTypes']['Melee']['Prefix'][-2:] == [
        'Attuned (Fire Spell Power + Evocation Focus)',
        'Honed (Vorpal + Holy Blast)',
    ]
    assert not any(option in output['progression'] for option in compounds)


def test_elemental_and_save_resistance_rows_keep_their_own_progressions(monkeypatch):
    written = {}
    elemental = list(range(4, 40))
    insightful_elemental = list(range(1, 37))
    saves = [12] * 36
    wiki_html = build_wiki_html(extra_rows=(
        f'<tr><th>Resistance</th>{build_wiki_progression(elemental)}</tr>'
        f'<tr><th>Ins. Resistance</th>{build_wiki_progression(insightful_elemental)}</tr>'
        f'<tr><th>Resistance (save)</th>{build_wiki_progression(saves)}</tr>'
    ))
    stub_dependencies(
        monkeypatch, written, wiki_html,
        {'Fire Resistance': 'Enhancement', 'Resistance': 'Resistance'},
        ['Fire Resistance', 'Insightful Fire Resistance', 'Resistance'],
    )

    module.parse_essence_crafting()

    progression = written['essence-crafting']['progression']
    assert progression['Fire Resistance'] == elemental[:34]
    assert progression['Insightful Fire Resistance'] == insightful_elemental[:34]
    assert progression['Resistance'] == saves[:34]


def test_essence_crafting_table_rejects_rows_that_normalize_to_one_key():
    wiki_html = build_wiki_html(extra_rows=(
        f'<tr><th>Resistance (save)</th>{build_wiki_progression([1] * 36)}</tr>'
        f'<tr><th>Resistance (Save)*</th>{build_wiki_progression([2] * 36)}</tr>'
    ))

    with pytest.raises(ValueError, match="collide on 'Resistance'"):
        module.get_essence_crafting_progression_from_wiki(BeautifulSoup(wiki_html, 'html.parser'))



SPLIT_PREFIX_HEADER = '<tr><th>Dual Prefixes</th><th>Single Prefixes</th><th>Suffixes</th><th>Extra</th></tr>'


def build_slot_table(heading, single='Strength', dual='Flowing ( Speed + Dodge )'):
    # As the wiki has had it since 6 December 2026: the heading names the
    # type, and the line above the table only the slot it is worn in.
    return (f'<h2>{heading} [ edit ]</h2><p><b>Equipment slot:</b> Off Hand</p><table class="wikitable">{SPLIT_PREFIX_HEADER}'
            f'<tr><td><ul><li>{dual}</li></ul></td><td><ul><li>{single}</li></ul></td>'
            '<td><ul><li>Wisdom</li></ul></td><td><ul><li>Insightful Wisdom</li></ul></td></tr></table>')


def build_single_prefix_table(heading, prefix):
    return (f'<h2>{heading} [ edit ]</h2><table class="wikitable">'
            '<tr><th>Prefixes</th><th>Suffixes</th><th>Extra</th></tr>'
            f'<tr><td><ul><li>{prefix}</li></ul></td><td><ul><li>Wisdom</li></ul></td><td></td></tr></table>')


def build_slots_soup(headings, extra=''):
    return BeautifulSoup(
        ''.join(build_single_prefix_table(heading, heading) if heading == 'Rune Arms' else build_slot_table(heading, single=heading)
                for heading in headings) + extra,
        'html.parser')


def test_slot_tables_are_read_by_their_section_heading():
    item_types = module.get_essence_crafting_item_types_from_wiki(build_slots_soup(module.ESSENCE_CRAFTING_SECTIONS))
    assert set(item_types) == set(module.ESSENCE_CRAFTING_ITEM_TYPES)
    assert 'Shields' in item_types['Shield']['Prefix']
    assert item_types['Orb']['Prefix'][:2] == ['Flowing (Speed + Dodge)', 'Orbs']
    assert item_types['Orb']['Suffix'][:1] == ['Wisdom']
    assert item_types['Orb']['Extra'][:1] == ['Insightful Wisdom']
    assert item_types['Rune Arm']['Prefix'] == ['Rune Arms']
    assert 'Weapons' in item_types['Melee']['Prefix']
    assert 'Weapons' in item_types['Ranged']['Prefix']
    assert item_types['Melee']['Prefix'] is not item_types['Ranged']['Prefix']


def test_a_cell_spanning_prefix_and_suffix_columns_is_listed_under_both():
    # The Trinkets table's shared enchantments, below a heading row of their
    # own, between the dual prefixes and extras that span every row.
    table = ('<h2>Trinkets [ edit ]</h2><table class="wikitable">' + SPLIT_PREFIX_HEADER
             + '<tr><td rowspan="3"><ul><li>Flowing ( Speed + Dodge )</li></ul></td>'
             '<td><ul><li>Strength</li></ul></td><td><ul><li>Wisdom</li></ul></td><td rowspan="3"><ul><li>Insightful Wisdom</li></ul></td></tr>'
             '<tr><th colspan="2">Shared Enchantments</th></tr>'
             '<tr><td colspan="2"><ul><li>Dexterity</li></ul></td></tr></table>')
    headings = [heading for heading in module.ESSENCE_CRAFTING_SECTIONS if heading != 'Trinkets']
    trinket = module.get_essence_crafting_item_types_from_wiki(build_slots_soup(headings, table))['Trinket']
    assert trinket['Prefix'][:3] == ['Flowing (Speed + Dodge)', 'Strength', 'Dexterity']
    assert trinket['Suffix'][:2] == ['Wisdom', 'Dexterity']
    assert trinket['Extra'][:1] == ['Insightful Wisdom']


@pytest.mark.parametrize('affix, offered', [
    # Read off the crafting device's tooltips in game (issue 381). Rune arms aren't in
    # the tooltips, and "offhand / shield" doesn't say which, so neither is listed here.
    ('Insightful Positive Spell Power', {'Ring Extra', 'Trinket Extra', 'Gloves Extra', 'Melee Suffix', 'Ranged Suffix'}),
    ('Insightful Deadly', {'Trinket Extra', 'Melee Extra', 'Ranged Extra'}),
    ('Resistance', {'Bracers Prefix', 'Trinket Prefix', 'Helm Suffix', 'Trinket Suffix', 'Gloves Suffix'}),
    ('Insightful Spell Focus Mastery', {'Helm Extra', 'Trinket Extra'}),
    ('Insightful Evocation Focus', {'Goggles Suffix'}),
    ('Sonic Resistance', {'Cloak Prefix', 'Trinket Prefix', 'Armor Suffix', 'Ring Suffix', 'Trinket Suffix'}),
    ('Insightful Sonic Resistance', {'Bracers Prefix', 'Armor Extra', 'Cloak Suffix', 'Trinket Extra'}),
    ('Sonic Spell Power', {'Armor Prefix', 'Trinket Prefix', 'Gloves Prefix', 'Melee Prefix', 'Ranged Prefix',
                           'Ring Suffix', 'Trinket Suffix', 'Necklace Suffix'}),
    ('Perform', {'Ring Prefix', 'Trinket Prefix', 'Gloves Prefix', 'Bracers Extra', 'Trinket Extra'}),
    ('Insightful Perform', {'Trinket Extra', 'Gloves Extra'}),
])
def test_options_match_what_the_game_offers(affix, offered):
    item_types = module.load_essence_crafting_item_types_from_wiki()
    assert {f'{item_type} {location}' for item_type, locations in item_types.items() for location, affixes in locations.items()
            if affix in affixes and item_type not in ('Orb', 'Shield', 'Rune Arm')} == offered


def test_orbs_and_gloves_match_what_the_game_offers():
    item_types = module.load_essence_crafting_item_types_from_wiki()
    orb = item_types['Orb']
    assert {'Fortification', 'Spell Resistance'} <= set(orb['Prefix'])
    assert 'Fortitude' not in orb['Prefix']
    assert not {'Insightful Deadly', 'Insightful Spell Resistance'} & set(orb['Extra'])
    assert {'Insightful Assassinate', 'Insightful Combat Mastery'} <= set(item_types['Gloves']['Suffix'])


def test_melee_only_and_ranged_only_options_go_to_their_weapons():
    item_types = module.load_essence_crafting_item_types_from_wiki()
    melee = {affix for affixes in item_types['Melee'].values() for affix in affixes}
    ranged = {affix for affixes in item_types['Ranged'].values() for affix in affixes}
    assert {'Doublestrike', 'Melee Alacrity'} <= melee and not {'Doubleshot', 'Ranged Alacrity'} & melee
    assert {'Doubleshot', 'Ranged Alacrity'} <= ranged and not {'Doublestrike', 'Melee Alacrity'} & ranged


def test_a_suffixes_heading_split_over_two_cells_is_one_column_group():
    split = '<tr><th>Dual Prefixes</th><th>Single Prefixes</th><th>Suff</th><th>ixes</th><th>Extra</th></tr>'
    table = ('<h2>Trinkets [ edit ]</h2><table class="wikitable">' + split
             + '<tr><td><ul><li>Flowing ( Speed + Dodge )</li></ul></td><td><ul><li>Strength</li></ul></td>'
             '<td colspan="2"><ul><li>Wisdom</li></ul></td><td><ul><li>Insightful Wisdom</li></ul></td></tr></table>')
    headings = [heading for heading in module.ESSENCE_CRAFTING_SECTIONS if heading != 'Trinkets']
    trinket = module.get_essence_crafting_item_types_from_wiki(build_slots_soup(headings, table))['Trinket']
    assert trinket['Prefix'][:2] == ['Flowing (Speed + Dodge)', 'Strength']
    assert trinket['Suffix'][:1] == ['Wisdom']
    assert trinket['Extra'][:1] == ['Insightful Wisdom']


def test_tables_under_unknown_headings_are_all_reported_together():
    soup = build_slots_soup(['Tails', 'Wings'])
    with pytest.raises(ValueError, match=r"unknown headings: \['Tails', 'Wings'\]"):
        module.get_essence_crafting_item_types_from_wiki(soup)


def test_missing_tables_are_reported_with_the_page_headings():
    soup = build_slots_soup(['Belts'])
    with pytest.raises(ValueError, match=r"Missing Essence Crafting item type tables: \['Armor', .*headings are \['Belts'\]"):
        module.get_essence_crafting_item_types_from_wiki(soup)


def test_parenthesized_progression_values_are_unknown_not_a_crash():
    # Since 22 December 2026 the wiki's Good Luck row gives "(2)" for values it
    # hasn't confirmed.
    assert module.parse_wiki_value('(2)') is None
    assert module.parse_wiki_value(' ( 3 ) ') is None
    assert module.parse_wiki_value('3') == 3
    assert module.parse_wiki_value('??') is None


def test_two_tables_for_one_item_type_are_rejected():
    soup = build_slots_soup(list(module.ESSENCE_CRAFTING_SECTIONS) + ['Orbs'])
    with pytest.raises(ValueError, match='Two Essence Crafting tables for Orb'):
        module.get_essence_crafting_item_types_from_wiki(soup)


@pytest.mark.parametrize('listing', ['Keen / Impact', 'Keen (Piercing and Slashing weapons)', 'Impact (Bludgeoning weapons)'])
def test_keen_and_impact_are_skipped_however_the_wiki_lists_them(listing):
    assert module.expand_essence_crafting_wiki_affix(listing) == []


def test_keen_eyed_is_not_mistaken_for_keen():
    assert module.expand_essence_crafting_wiki_affix('Keen-Eyed (Accuracy + Dodge)') == ['Keen-Eyed (Accuracy + Dodge)']


@pytest.mark.parametrize('listing', [
    'Ability Damaging (Strength, Dexterity, Constitution, Intelligence, Wisdom, Charisma) on a critical hit',
    'Critical Strength Damage',
    'Critical Dexteriry Damage',
])
def test_ability_damage_on_a_critical_hit_is_skipped_however_the_wiki_lists_it(listing):
    assert module.expand_essence_crafting_wiki_affix(listing) == []


@pytest.mark.parametrize('listing', [
    'Resistance (Fire, Cold, Acid, Electric, Sonic, Light, Negative, Poison)',
    'Resistance Fire, Cold, Acid, Electric, Sonic, Light, Negative, or\xa0Poison',
])
def test_elemental_resistance_is_expanded_with_or_without_parentheses(listing):
    assert module.expand_essence_crafting_wiki_affix(listing) == module.RESISTANCE_AFFIXES


@pytest.mark.parametrize('listing, expected', [
    ('Elemental Resistance Fire, Cold, Acid, Electric, Sonic, Light, Negative, or\xa0Poison', module.RESISTANCE_AFFIXES),
    ('Elemental Resistance Acid, Cold, Electric, Fire, Sonic, Light, Negative, or\xa0Poison', module.RESISTANCE_AFFIXES),
    ('Insightful Elemental Resistance Acid, Cold, Electric, Fire, Sonic, Light, Negative, or\xa0Poison',
     module.with_insightful_prefix(module.RESISTANCE_AFFIXES)),
    ('Elemental Absorption Acid, Cold, Electricity, Fire, or\xa0Sonic', module.ABSORPTION_AFFIXES),
    ('Healing Amplification (competence bonus)', ['Healing Amplification']),
    ('Negative Amplification (profane bonus)', ['Negative Amplification']),
    ('Repair Amplification (enhancement bonus)', ['Repair Amplification']),
    ('Typed Damaging Effect Acid, Cold, Electric, Fire, Sonic, Force, Poison, Negative, Evil, Light, Good, Law, or\xa0Chaos', []),
    ('Untyped Damaging Effect Bludgeon, Piercing, or\xa0Slashing (not added to damage type for DR breaking purpose)', []),
])
def test_entries_as_the_wiki_words_them_since_6_december_2026(listing, expected):
    assert module.expand_essence_crafting_wiki_affix(listing) == expected


@pytest.mark.parametrize('listing, expected', [
    ('Healing Amplification (competence)', ['Healing Amplification']),
    ('Negative Amplification (Profane)', ['Negative Amplification']),
    ('Resistance One of Acid, Cold, Electric, Fire, Sonic, Light, Negative, or Poison', module.RESISTANCE_AFFIXES),
    ('Elemental Resistance One of Acid, Cold, Electric, Fire, Sonic, Light, Negative, or Poison', module.RESISTANCE_AFFIXES),
    ('Elemental Damaging Effect One of : Acid, Cold, Electric, Fire, Sonic, Force, Negative, Poison, or Light', []),
    ('Alignment Damaging Effect One of : Evil, Good, Law, or Chaos (types the base damage)', []),
    ('Physical Damaging Effect One of Bludgeon, Piercing, or Slashing (doesn\'t type the base damage)', []),
])
def test_entries_as_the_wiki_words_them_since_7_december_2026(listing, expected):
    assert module.expand_essence_crafting_wiki_affix(listing) == expected


@pytest.mark.parametrize('listing, expected', [
    ('(Alignment) Effect One of Chaos , Evil , Good , or Law', []),
    ('(Element) Absorption One of : Acid, Cold, Electricity, Fire, or Sonic', module.ABSORPTION_AFFIXES),
    ('(School) Focus One of : Divination • Enchantment • Conjuration • Evocation • Illusion • Necromancy • Transmutation • Abjuration • Innate Attack',
     module.SPELL_FOCUS_AFFIXES),
    ('Insightful (School) Focus One of : Divination • Enchantment • Conjuration • Evocation • Illusion • Necromancy • Transmutation • Abjuration • Innate Attack',
     module.with_insightful_prefix(module.SPELL_FOCUS_AFFIXES)),
    ('(Spell Power) One of : Combustion , Corrosion , Devotion , Glaciation , Impulse , Magnetism , Nullification , Radiance , Reconstruction , or Resonance',
     module.SPELL_POWER_AFFIXES),
    ('Insightful (Spell Power) One of : Combustion , Corrosion , Devotion , Glaciation , Impulse , Magnetism , Nullification , Radiance , Reconstruction , or Resonance',
     module.INSIGHTFUL_SPELL_POWER_AFFIXES),
    ('(Element) Resistance One of : Fire , Cold , Acid , Electric , Sonic , Light , Negative , or Poison', module.RESISTANCE_AFFIXES),
    ('Insightful (Element) Resistance One of : Fire , Cold , Acid , Electric , Sonic , Light , Negative , or Poison',
     module.with_insightful_prefix(module.RESISTANCE_AFFIXES)),
    ('(Element) Lore One of : Acid, Fire, Ice, Lightning, Healing, Kinetic, Light, Repair, Sonic, or Void', module.SPELL_LORE_AFFIXES),
])
def test_entries_as_the_wiki_words_them_since_8_december_2026(listing, expected):
    assert module.expand_essence_crafting_wiki_affix(listing) == expected


@pytest.mark.parametrize('listing, expected', [
    ('(Hazard) Ward One Of : Disease Or Poison', ['Poison Ward', 'Disease Ward']),
    ('Insightful (Hazard) Ward One Of : Disease Or Poison', ['Insightful Poison Ward', 'Insightful Disease Ward']),
    ('(School) Resistance One Of Only : Enchantment Or Illusion', ['Enchantment Resistance', 'Illusion Resistance']),
    ('( Saving Throw ) To One Of : Fortitude , Reflex , Or Will (Bonus)', ['Fortitude', 'Reflex', 'Will']),
    ('(Healing Energy) Amplification One Of : Positive| , Negative , Or Repair|',
     ['Healing Amplification', 'Negative Amplification', 'Repair Amplification']),
    ('(Energy) Resistance One of : Fire , Cold , Acid , Electric , Sonic , Light , Negative , or Poison', module.RESISTANCE_AFFIXES),
    ('Insightful (Energy) Resistance One of : Fire , Cold', module.with_insightful_prefix(module.RESISTANCE_AFFIXES)),
    ('(Energy) Lore One of : Acid, Fire, Ice, Lightning, Healing, Kinetic, Light, Repair, Sonic, or Void', module.SPELL_LORE_AFFIXES),
    ('( Spell Power ) One of : Combustion , Corrosion', module.SPELL_POWER_AFFIXES),
    ('Spell Lore (all NRG)', ['Spell Lore']),
    ('(Elemental) Effect One Of : Acid, Cold', []),
    ('(Creature) Bane One Of : Aberration, Animal', []),
    ('(Physical) Effect One Of : Bludgeon, Piercing, Or Slashing', []),
    ('(Ability) Damaging One Of : Strength , Dexteriry', []),
])
def test_entries_as_the_wiki_words_them_since_9_december_2026(listing, expected):
    assert module.expand_essence_crafting_wiki_affix(listing) == expected


@pytest.mark.parametrize('listing, expected', [
    # Any label, spacing or capitals for the kind: it isn't read.
    ('(Elemental Type) Resistance One of : Fire , Cold , Acid', module.RESISTANCE_AFFIXES),
    ('(  energy  ) absorption one of: acid, cold, electricity, fire, or sonic', module.ABSORPTION_AFFIXES),
    ('Insightful (Magic School) Focus One of : Enchantment • Illusion', module.with_insightful_prefix(module.SPELL_FOCUS_AFFIXES)),
    ('Insightful (Element) Spell Power One of : Combustion , Glaciation', module.INSIGHTFUL_SPELL_POWER_AFFIXES),
    ('(Save) One of only : Fortitude or Will', ['Fortitude', 'Reflex', 'Will']),
    # Bonus types and footnote marks around an option.
    ('(Amp) Amplification One of : (competence) Positive , (profane) Negative , or (enhancement) Repair|',
     ['Healing Amplification', 'Negative Amplification', 'Repair Amplification']),
    # Any on-hit damage choice, whatever it is a choice of.
    ('(Energy) Effect One of : Acid, Cold', []),
    ('(Outsider) Bane One of : Chaotic Outsider, Evil Outsider', []),
    # A choice of affixes no family holds: each option with the noun, as it is.
    ('(Sheltering) Sheltering One of : Physical or Magical', ['Physical Sheltering', 'Magical Sheltering']),
    ('Insightful (Alacrity) Alacrity One of : Melee or Ranged', ['Insightful Melee Alacrity', 'Insightful Ranged Alacrity']),
])
def test_any_choice_written_kind_noun_one_of_is_read_by_its_options(listing, expected):
    assert module.expand_essence_crafting_wiki_affix(listing) == expected


def test_a_choice_of_something_unknown_reaches_the_progression_check_by_name():
    # It isn't dropped: build_essence_crafting_data fails naming 'Mythic Ward'.
    assert module.expand_essence_crafting_wiki_affix('(Hazard) Ward One of : Mythic') == ['Mythic Ward']


def test_any_kind_in_parentheses_heads_a_group():
    soup = BeautifulSoup(
        '<ul><li>( Attribute ) :<ul><li>Strength</li></ul></li>'
        '<li>Insightful (Skills) : Heal</li></ul>', 'html.parser')
    assert module.get_essence_crafting_affixes_from_cell(soup) == ['Strength', 'Insightful Heal']


def test_group_headings_in_parentheses_head_their_nested_items_and_insightful_applies_to_each():
    soup = BeautifulSoup(
        '<ul><li><i>(<a href="/page/Ability">Ability</a>) <i><b>:</b></i></i><ul><li>Constitution</li></ul></li>'
        '<li><i>(<a href="/page/Skill">Skill</a>) <i><b>:</b></i></i> Perform</li>'
        '<li><b>Insightful</b> <i>(<a href="/page/Skill">Skill</a>) <i><b>:</b></i></i>'
        '<ul><li>Diplomacy</li><li>Heal</li></ul></li></ul>', 'html.parser')
    assert module.get_essence_crafting_affixes_from_cell(soup) == [
        'Constitution', 'Perform', 'Insightful Diplomacy', 'Insightful Heal']


def test_items_wrapped_in_stray_italics_still_belong_to_their_list():
    soup = BeautifulSoup(
        '<ul><li>Spell Lore <i><span>(all NRG)</span><i></i></i></li><i><i>\n<li>Tendon Slice</li></i></i></ul>',
        'html.parser')
    assert module.get_essence_crafting_affixes_from_cell(soup) == ['Spell Lore', 'Tendon Slice']


def test_dual_prefix_effects_shown_in_a_tooltip_are_read_as_if_in_parentheses():
    soup = BeautifulSoup(
        '<ul><li><span class="popup has_tooltip with-icon basic">Watchful'
        '<span class="mw-valign-super"><span><img alt="" src="x.png"/></span></span>'
        '<span class="popup tooltip fill left below"><a href="/page/Heightened_Awareness">Heightened Awareness</a>'
        ' + <a href="/page/Dodge">Dodge</a></span></span></li></ul>', 'html.parser')
    assert module.get_essence_crafting_affixes_from_cell(soup) == ['Watchful (Heightened Awareness + Dodge)']


def element_prefix_cell(heading, variants):
    return BeautifulSoup(
        f'<ul><li><span class="popup has_tooltip">(element) {heading}'
        f'<span class="popup tooltip">(element) {heading} ⇒ {variants}</span></span></li></ul>', 'html.parser')


def test_element_prefixes_listed_as_one_entry_keep_the_names_their_options_had():
    # Since 10 December 2026 the wiki lists each "(element) X" family as one
    # entry, its variants after a "⇒".
    assert module.get_essence_crafting_affixes_from_cell(element_prefix_cell(
        'Resistant',
        'Acid (Earth) (Acid Resistance + Resistance), Flame (Fire Resistance + Resistance), '
        'Frost (Cold Resistance + Resistance), or Lightning (Electric Resistance + Resistance)')) == [
        'Acid Resistant (Acid Resistance + Resistance)',
        'Flame Resistant (Fire Resistance + Resistance)',
        'Frost Resistant (Cold Resistance + Resistance)',
        'Electric Resistant (Electric Resistance + Resistance)']
    attuned = module.get_essence_crafting_affixes_from_cell(element_prefix_cell(
        'Attuned',
        'Earth (Corrosion + Acid Absorption), Flame (Combustion + Fire Absorption), '
        'Frost (Glaciation + Cold Absorption), or Windswept (Lightning) (Magnetism + Electric Absorption)'))
    assert attuned[:3] == [
        'Earth Attuned (Acid Spell Power + Acid Absorption)',
        'Flame Attuned (Fire Spell Power + Fire Absorption)',
        'Frost Attuned (Cold Spell Power + Cold Absorption)']
    assert attuned[3] == 'Windswept (Electric Spell Power + Electricity Absorption)'


def test_element_prefix_aliases_in_parentheses_do_not_become_part_of_the_name():
    warded = module.get_essence_crafting_affixes_from_cell(element_prefix_cell(
        'Warded',
        'Earth (Acid Resistance + Acid Absorption), Fire (Flame) (Fire Resistance + Fire Absorption), '
        'Ice (Frost) (Cold Resistance + Cold Absorption), or Air (Lightning) (Electric Resistance + Electric Absorption)'))
    assert warded == [
        'Earthwarded (Acid Resistance + Acid Absorption)',
        'Firewarded (Fire Resistance + Fire Absorption)',
        'Icewarded (Cold Resistance + Cold Absorption)',
        'Airwarded (Electric Resistance + Electricity Absorption)']


@pytest.mark.parametrize('listing, expected', [
    ('Willful (Willful ⇒ Wisdom + Will Save)', 'Willful (Wisdom + Will)'),
    ("Champion's (Champion'S ⇒ Speed + Combat Mastery)", "Champion's (Speed + Combat Mastery)"),
    ('Bullying (Bullying ⇒ Strength + Incite)', 'Bullying (Strength + Incite)'),
])
def test_dual_prefix_naming_itself_inside_its_parentheses_is_the_same_option(listing, expected):
    assert module.expand_essence_crafting_wiki_affix(listing) == [expected]


def cell_affixes(html):
    cell = BeautifulSoup(f'<td>{html}</td>', 'html.parser').find('td')
    return module.get_essence_crafting_affixes_from_cell(cell)


def test_an_abbreviated_insightful_reads_as_insightful():
    assert cell_affixes('<ul><li><abbr title="Insightful">Ins</abbr> <a>Diversion</a></li></ul>') == ['Insightful Diversion']


def test_a_tooltip_that_repeats_the_name_still_reads_as_parenthesised_effects():
    html = ('<ul><li><span class="has_tooltip">Assassin\'s<span class="tooltip">Assassin\'s ⇒ '
            '<a>Doublestrike</a> + <a>Deception</a></span></span></li></ul>')
    assert cell_affixes(html) == [module.get_dual_affix_option("Assassin's (Doublestrike + Deception)")]


def test_alternatives_in_a_tooltip_are_each_an_affix():
    html = ('<ul><li><span class="has_tooltip"><i>(range)</i> Alacrity<span class="tooltip"> ⇒ '
            '<a>Melee Alacrity</a> <i>(Melee only)</i> or <a>Ranged Alacrity</a><i>(Range or Thrown only)</i>'
            '</span></span></li></ul>')
    assert cell_affixes(html) == ['Melee Alacrity', 'Ranged Alacrity']


def test_footnote_marks_and_stray_italic_markup_are_ignored():
    html = '<ul><li><i>(Alignment)</i> Effect* <span class="tooltip"><b>One of : \'\'</b> Chaos, Evil</span></li></ul>'
    assert cell_affixes(html) == []


def test_skills_left_nested_under_an_insightful_item_stay_insightful():
    html = '<ul><li><abbr title="Insightful">Ins</abbr> Fortification<ul><li>Intimidate</li></ul></li></ul>'
    assert cell_affixes(html) == ['Insightful Fortification', 'Insightful Intimidate']


def test_a_cell_in_only_the_later_part_of_a_split_suffixes_heading_is_extra():
    header = '<tr><th>Single Prefixes</th><th>Suff</th><th>ixes</th><th>Extra</th></tr>'
    body = ('<tr><td><ul><li>Strength</li></ul></td><td colspan="2"><ul><li>Wisdom</li></ul></td>'
            '<td rowspan="2"><ul><li>Dodge</li></ul></td></tr>'
            '<tr><th colspan="2">Shared</th><td><ul><li>Fortification</li></ul></td></tr>')
    table = f'<h2>Trinkets [ edit ]</h2><table>{header}{body}</table>'
    headings = [heading for heading in module.ESSENCE_CRAFTING_SECTIONS if heading != 'Trinkets']
    trinket = module.get_essence_crafting_item_types_from_wiki(build_slots_soup(headings, table))['Trinket']
    assert trinket['Suffix'][:1] == ['Wisdom']
    assert 'Fortification' not in trinket['Suffix'][:3]
    assert trinket['Extra'][:2] == ['Dodge', 'Fortification']


@pytest.mark.parametrize('label, expected', [
    ('Bashing (Xd6)', 'Bashing'),
    ('Bane (Xd10)', 'Bane'),
    ('Shield Spikes (Xd6)', 'Shield Spikes'),
    ('Vampirism (Xd2)', 'Vampirism'),
    ('(Single School) resistance', 'Enchantment/Illusion Resistance'),
    ('Ins. (Single School) resistance', 'Insightful Enchantment/Illusion Resistance'),
    ('(Single Energy) Lore', 'Lore'),
    ('Spell Lore (All NRG)', 'Spell Lore'),
    ('(Energy) Resistance', 'Elemental Resistance'),
    ('Ins. (Energy) Resistance', 'Insightful Elemental Resistance'),
    ('Resistance(save)', 'Resistance'),
    ('Resistance (save)', 'Resistance'),
    ('Parrying (ins Saves)', 'Parrying'),
    ('Skill (safe UMD)', 'Skill'),
    ('Ins. Skill (safe UMD)', 'Insightful Skill'),
    ('Spell Penetration', 'Penetration'),
    ('Ins. Spell Penetration', 'Insightful Penetration'),
    # The older labels still read the same.
    ('Resistance', 'Elemental Resistance'),
    ('Lore (all)', 'Spell Lore'),
    ('Penetration', 'Penetration'),
])
def test_normalize_wiki_stat_name_reads_current_and_older_row_labels(label, expected):
    assert module.normalize_wiki_stat_name(label) == expected
