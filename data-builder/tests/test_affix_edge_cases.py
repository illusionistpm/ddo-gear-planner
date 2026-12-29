from bs4 import BeautifulSoup
import pytest

import parse_affixes_from_cell
from parse_affixes_from_cell import get_text_map_from_tag, convert_affix_text_map_to_affix_map, translate_list_tag_to_affix_map, get_fake_bonuses, convert_weapon_damage_proc_to_bool


def test_get_text_map_without_tooltip():
    html = '<li>Accuracy +2</li>'
    li = BeautifulSoup(html, 'html.parser').li
    tm = get_text_map_from_tag(li)
    assert 'text' in tm and 'tooltip' not in tm


def test_percentage_name_appends_percent():
    tm = {'text': 'Armor Class +5%', 'tooltip': ''}
    am = convert_affix_text_map_to_affix_map(tm)
    assert am['name'].startswith('Armor Class')


def test_once_every_parses_as_untyped_bool():
    tm = {'text': 'Once every three seconds when you take damage', 'tooltip': ''}
    am = convert_affix_text_map_to_affix_map(tm)
    assert am['type'] == 'Untyped'
    assert am['value'] == 1


@pytest.mark.parametrize('name, expected', [
    ('Enhanced Haggle +3', 'Haggle +3'),
    ('Enhanced Disable Device +5', 'Disable Device +5'),
    ('Enhanced Ki +3', 'Enhanced Ki +3'),
    ('Enhanced Bloodrage', 'Enhanced Bloodrage'),
    ('Enhanced Ghostly', 'Enhanced Ghostly'),
    ('Enhanced Jet Propulsion', 'Enhanced Jet Propulsion'),
    # The skill has to be the whole name, bar a value.
    ('Enhanced Heal +5', 'Heal +5'),
    ('Enhanced Healing', 'Enhanced Healing'),
    ('Enhanced Heal Critical Wounds - 50 Charges', 'Enhanced Heal Critical Wounds - 50 Charges'),
])
def test_enhanced_is_stripped_only_before_a_skill(monkeypatch, name, expected):
    # Enhanced Ghostly is also a compound affix, which is kept whole regardless; take that away.
    monkeypatch.setattr(parse_affixes_from_cell, 'load_compound_affixes', lambda: {})

    assert parse_affixes_from_cell.strip_bonus_types(name) == expected


def test_translate_list_tag_detects_unique_property_required():
    html = '<li>Special Effect (if Quarterstaff)</li>'
    li = BeautifulSoup(html, 'html.parser').li
    aff = translate_list_tag_to_affix_map('Test Item', li, {}, get_fake_bonuses(), 10, {}, {})
    assert 'uniquePropertyRequired' in aff
    assert aff['uniquePropertyRequired'] == 'Quarterstaff' or ('requireQuarterstaff' in aff.get('uniquePropertyRequired', {}))


@pytest.mark.parametrize(
    'html,expected',
    [
        (
            '<li>+5% Quality bonus to Light and Alignment Spell Crit Damage.</li>',
            {'name': 'Light and Alignment Spell Crit Damage', 'type': 'Quality', 'value': '5'},
        ),
        (
            '<li><span class="has_tooltip">Search <span class="tooltip">+1 Insight bonus to Search</span></span></li>',
            {'name': 'Search', 'type': 'Insight', 'value': '1'},
        ),
        (
            '<li>Striding 30%</li>',
            {'name': 'Striding', 'type': 'Enhancement', 'value': '30'},
        ),
        (
            '<li>Deathblock</li>',
            {'name': 'Deathblock', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li><span class="has_tooltip">Ghostly <span class="tooltip">Ghostly: Enemy attacks have a 10% chance to miss you due to incorporeality. You receive a +5 Enhancement bonus to your Hide and Move Silently skills.</span></span></li>',
            {'name': 'Ghostly', 'type': 'Bool', 'value': 1},
        ),
        (
            # "Enhanced" is a bonus type only before a skill; see ENHANCED_SKILL_PREFIX
            '<li><span class="has_tooltip">Enhanced Ghostly <span class="tooltip">Enhanced Ghostly: Enemy attacks have a 15% chance to miss you due to incorporeality. You receive a +5 enhancement bonus to your Hide and Move Silently skills.</span></span></li>',
            {'name': 'Enhanced Ghostly', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li><span class="has_tooltip">Songblade <span class="tooltip">Songblade: +2 enhancement bonus to the Perform skill.</span></span></li>',
            {'name': 'Songblade', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li>Holy 4</li>',
            {'name': 'Holy', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li>Evil Outsider Bane 4</li>',
            {'name': 'Evil Outsider Bane', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li>Feybane 2</li>',
            {'name': 'Feybane', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li>Poisonous 3</li>',
            {'name': 'Poisonous', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li>Destructive Acid +2</li>',
            {'name': 'Destructive Acid', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li>Holy Burst 4</li>',
            {'name': 'Holy Burst', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li>Axiomatic 4</li>',
            {'name': 'Axiomatic', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li><span class="has_tooltip">Heartseeker IV<span class="tooltip">Heartseeker IV: On Critical Hit: 9 to 54 Piercing damage from weapons with a x2 Critical Multiplier.</span></span></li>',
            {'name': 'Heartseeker', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li><span class="has_tooltip">Energy Siphon V<span class="tooltip">Energy Siphon V: On Hit: Gain 25 Temporary Spellpoints which last for up to 1 minute.</span></span></li>',
            {'name': 'Energy Siphon', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li><span class="has_tooltip">Solar Guard III<span class="tooltip">Solar Guard III: When Hit in Melee: Deals 3 to 12 Light damage to your attacker.</span></span></li>',
            {'name': 'Solar Guard', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li><span class="has_tooltip">Improved Deception +9<span class="tooltip">Improved Deception: This item provides a +9 enhancement bonus to Bluff checks and your weapons have a chance to make the target vulnerable to sneak attacks.</span></span></li>',
            {'name': 'Improved Deception', 'type': 'Enhancement', 'value': '9'},
        ),
        (
            '<li><span class="has_tooltip">Good Blast 3<span class="tooltip">Good Blast 3: This weapon sings of virtue, dealing 3d6 Good damage on a successful hit, and an additional 3d6 Good damage on a critical hit.</span></span></li>',
            {'name': 'Good Blast', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li><span class="has_tooltip">Paralyzing 45<span class="tooltip">Paralyzing 45: Any creature struck by this weapon must succeed on a DC 45 Will save or be paralyzed.</span></span></li>',
            {'name': 'Paralyzing', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li><span class="has_tooltip">Sundering V<span class="tooltip">Sundering V: On Hit: Your target suffers a -1 Penalty to Fortitude Saving Throws.</span></span></li>',
            {'name': 'Sundering', 'type': 'Enhancement', 'value': '10'},
        ),
        (
            '<li><span class="has_tooltip">Tendon Slice +6<span class="tooltip">Tendon Slice +6: On Hit: 6% chance to slow target\'s movement by 50% for 6 seconds.</span></span></li>',
            {'name': 'Tendon Slice', 'type': 'Enhancement', 'value': '6'},
        ),
        (
            '<li><span class="has_tooltip">Sundering V<span class="tooltip">Sundering V: On Hit: Your target suffers a -1 Penalty to Fortitude Saving Throws for 6 seconds. Passive: The DC of the saving throw to resist your Sunder combat feats is increased by 10.</span></span></li>',
            {'name': 'Sundering', 'type': 'Enhancement', 'value': '10'},
        ),
        (
            '<li><span class="has_tooltip">Dazing IV<span class="tooltip">Dazing IV: On Hit: Your target suffers a -1 Penalty to Will Saving Throws for 6 seconds. Passive: The DC of the saving throw to resist your Stunning Blow and Stunning Fist combat feats is increased by 8.</span></span></li>',
            {'name': 'Dazing', 'type': 'Enhancement', 'value': '8'},
        ),
        (
            '<li><span class="has_tooltip">Echoes of Angdrelve 6<span class="tooltip">Echoes of Angdrelve 6: Each strike from this weapon deals an additional 6d6 Acid damage on each hit.</span></span></li>',
            {'name': 'Echoes of Angdrelve', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li><span class="has_tooltip">Antimagic Spike 117<span class="tooltip">Antimagic Spike 117: When scoring a critical hit, the target must make a DC 117 Fortitude save or be unable to cast spells.</span></span></li>',
            {'name': 'Antimagic Spike', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li><span class="has_tooltip">Magical Efficiency 5%<span class="tooltip">Magical Efficiency 5%: You take a 5% Enhancement discount to the Spell Point cost of your spells.</span></span></li>',
            {'name': 'Magical Efficiency', 'type': 'Enhancement', 'value': '5'},
        ),
        (
            '<li><span class="has_tooltip">Efficient Metamagic - Maximize II<span class="tooltip">Efficient Metamagic - Maximize II: The additional spell point cost for using the Maximize Metamagic feat is reduced by 4 SP.</span></span></li>',
            {'name': 'Efficient Metamagic - Maximize', 'type': 'Enhancement', 'value': '2'},
        ),
        (
            '<li><span class="has_tooltip">Wizardry II<span class="tooltip">Wizardry II: This item grants the wearer +50 maximum spell points. Sorcerers and Favored Souls gain up to double spell points from items.</span></span></li>',
            {'name': 'Wizardry', 'type': 'Enhancement', 'value': '50'},
        ),
        (
            '<li><span class="has_tooltip">Power I<span class="tooltip">Power I: This item grants the wearer +10 maximum spell points.</span></span></li>',
            {'name': 'Power', 'type': 'Enhancement', 'value': '1'},
        ),
        (
            '<li>Minor Spell Penetration VII</li>',
            {'name': 'Minor Spell Penetration', 'type': 'Enhancement', 'value': '7'},
        ),
        (
            '<li><span class="has_tooltip">Hardened Exterior 2<span class="tooltip">Hardened Exterior 2: You gain a +2 profane bonus to AC.</span></span></li>',
            {'name': 'Hardened Exterior', 'type': 'Profane', 'value': '2'},
        ),
        (
            '<li><span class="has_tooltip">Mystic Incite +23<span class="tooltip">Mystic Incite +23: +23% bonus to increased threat generation from spell damage</span></span></li>',
            {'name': 'Mystic Incite', 'type': 'Enhancement', 'value': '23'},
        ),
        (
            '<li><span class="has_tooltip">Linguistics 10%<span class="tooltip">Linguistics: This item reduced the cooldowns of your Social skills by 10%.</span></span></li>',
            {'name': 'Linguistics', 'type': 'Untyped', 'value': '10'},
        ),
        (
            '<li><span class="has_tooltip">Enhanced Ki +3<span class="tooltip">Enhanced Ki +3: Increases the rate at which the user gains ki with each successful attack.</span></span></li>',
            {'name': 'Enhanced Ki', 'type': 'Untyped', 'value': '3'},
        ),
        (
            '<li><span class="has_tooltip">Enhanced Bloodrage<span class="tooltip">Enhanced Bloodrage: This weapon is enhanced by blood - your blood!</span></span></li>',
            {'name': 'Enhanced Bloodrage', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li><span class="has_tooltip">Blood Rage<span class="tooltip">Blood Rage: Anytime you are hit there is a chance that you will fall into a Blood Rage.</span></span></li>',
            {'name': 'Blood Rage', 'type': 'Bool', 'value': 1},
        ),
        (
            '<li><span class="has_tooltip">Extra Smites 2<span class="tooltip">Extra Smites 2: +2 Smite Evil uses per rest. Smite Evil uses regenerate 10% faster.</span></span></li>',
            {'name': 'Extra Smites', 'type': 'Untyped', 'value': '2'},
        ),
        (
            '<li><span class="has_tooltip">Lesser Arcane Casting Dexterity<span class="tooltip">Lesser Arcane Casting Dexterity: This ability reduces the arcane spell failure chance by -5%.</span></span></li>',
            {'name': 'Lesser Arcane Casting Dexterity', 'type': 'Untyped', 'value': '5'},
        ),
        (
            '<li><span class="has_tooltip">Lesser Arcane Augmentation I<span class="tooltip">Lesser Arcane Augmentation I: Increases the wearer\'s caster level when casting first level sorcerer or wizard spells by one.</span></span></li>',
            {'name': 'Lesser Arcane Augmentation', 'type': 'Untyped', 'value': '1'},
        ),
        (
            '<li><span class="has_tooltip">Spearblock V<span class="tooltip">Spearblock V: Passive: Reduces physical damage taken by 10, except from Bludgeoning or Slashing weapons.</span></span></li>',
            {'name': 'Spearblock', 'type': 'Untyped', 'value': '5'},
        ),
        (
            '<li><span class="has_tooltip">Negative Energy Absorption +20%<span class="tooltip">Negative Energy Absorption +20%: This effect absorbs 20% of all negative damage the character would have taken.</span></span></li>',
            {'name': 'Negative Energy Absorption', 'type': 'Enhancement', 'value': '20'},
        ),
        (
            '<li><span class="has_tooltip">False Life +5<span class="tooltip">False Life: +5% Legendary bonus to your maximum hit points.</span></span></li>',
            {'name': 'False Life (%)', 'value': '5', 'type': 'Legendary'},
        ),
        (
            '<li><span class="has_tooltip">Legendary Deadly +13<span class="tooltip">Legendary Deadly +13: +13 Legendary bonus to weapon damage.</span></span></li>',
            {'name': 'Deadly', 'type': 'Legendary', 'value': '13'},
        ),
        (
            '<li><span class="has_tooltip">Legendary Accuracy +20<span class="tooltip">Legendary Accuracy +20: +20 Legendary bonus to attack rolls.</span></span></li>',
            {'name': 'Accuracy', 'type': 'Legendary', 'value': '20'},
        ),
        (
            '<li><span class="has_tooltip">Legendary Armor-Piercing +5%<span class="tooltip">Legendary Armor-Piercing +5%: +5% Legendary bonus to Fortification Bypass.</span></span></li>',
            {'name': 'Armor-Piercing', 'type': 'Legendary', 'value': '5'},
        ),
        (
            '<li><span class="has_tooltip">Legendary Conditioning +15%<span class="tooltip">Legendary Conditioning +15%: You have a +15% Legendary bonus to Maximum Hit Points.</span></span></li>',
            {'name': 'Conditioning (%)', 'type': 'Legendary', 'value': '15'},
        ),
        (
            '<li><span class="has_tooltip">Sacred Ground Lore<span class="tooltip">Sacred Ground Lore: Passive: Your Acid, Light, and Alignment spells gain a 15% Equipment bonus to their chance to critical hit.</span></span></li>',
            {'name': 'Sacred Ground Lore', 'type': 'Equipment', 'value': '15'},
        ),
        (
            '<li><span class="has_tooltip">Sacred Ground Lore +22<span class="tooltip">Sacred Ground Lore: Passive: Your Acid, Light, and Alignment spells gain a 22% Equipment bonus to their chance to critical hit.</span></span></li>',
            {'name': 'Sacred Ground Lore', 'type': 'Equipment', 'value': '22'},
        ),
        (
            '<li><span class="has_tooltip">Power of the Sacred Ground +148<span class="tooltip">Power of the Sacred Ground: Passive: +148 Equipment bonus to Acid, Light, and Alignment Spell Power.</span></span></li>',
            {'name': 'Power of the Sacred Ground', 'type': 'Equipment', 'value': '148'},
        ),
        (
            '<li><span class="has_tooltip">Competence Elemental Resistance - 5<span class="tooltip">Competence Elemental Resistance - 5: This item provides a +5 Competence bonus to your Acid, Cold, Fire, and Electrical resistances.</span></span></li>',
            {'name': 'Elemental Resistance', 'type': 'Competence', 'value': '5'},
        ),
        (
            '<li><span class="has_tooltip">Insight Elemental Resistance - 10<span class="tooltip">Insight Elemental Resistance - 10: This item provides a +10 Insight bonus to your Acid, Cold, Fire, and Electrical resistances.</span></span></li>',
            {'name': 'Elemental Resistance', 'type': 'Insight', 'value': '10'},
        ),
        (
            '<li><span class="has_tooltip">Lifesealed +28<span class="tooltip">Lifesealed +28: You are immune to magical effects that cause instant death. In addition, you have a +28% enhancement bonus to Negative Energy Absorption.</span></span></li>',
            {'name': 'Lifesealed', 'type': 'Enhancement', 'value': '28'},
        ),
        (
            '<li><span class="has_tooltip">Riposte VIII<span class="tooltip">Riposte VIII: When Missed by an attack: Deals 8d4 damage to your attacker. Passive: +4 Insight bonus to Armor Class, +4 Insight bonus to Fortitude, Reflex, and Will Saving Throws.</span></span></li>',
            {'name': 'Riposte', 'type': 'Insight', 'value': '8'},
        ),
        (
            '<li><span class="has_tooltip">Riposte VII<span class="tooltip">Riposte VII: When Missed by an attack: Deals 7d4 damage to your attacker. Passive: +4 Insight bonus to Armor Class, +3 Insight bonus to Fortitude, Reflex, and Will Saving Throws.</span></span></li>',
            {'name': 'Riposte', 'type': 'Insight', 'value': '7'},
        ),
        (
            '<li><span class="has_tooltip">Riposte +6<span class="tooltip">Riposte +6: This item enchants its user with incredible awareness and speed, granting a +6 Insight bonus to AC and to Saves.</span></span></li>',
            {'name': 'Riposte', 'type': 'Insight', 'value': '12'},
        ),
        (
            '<li>Maximum Charge Tier: III</li>',
            {'name': 'Maximum Charge Tier', 'type': 'Untyped', 'value': '3'},
        ),
        (
            '<li><span class="has_tooltip">Rune Arm Imbue: Acid II<span class="tooltip">Rune Arm Imbue: Acid II: Wearing this Rune Arm will imbue any weapon you wield, dealing 2d4 points of Acid damage per hit.</span></span></li>',
            {'name': 'Rune Arm Imbue: Acid', 'type': 'Untyped', 'value': '2'},
        ),
        (
            # The prefix names the bonus type, as "Insightful" does; the type is from the tooltip's link.
            '<li><span class="has_tooltip"><a href="/page/Reflex_save" title="Reflex save">Determined Reflex Save +2</a><span class="tooltip"><b><a href="/page/Reflex_save" title="Reflex save">Determined Reflex Save +2</a>:</b> This item gives a +2 <a href="/page/Determination_bonus" title="Determination bonus">Determination bonus</a> to your Reflex saves.</span></span></li>',
            {'name': 'Reflex Save', 'type': 'Determination', 'value': '2'},
        ),
        (
            # The tooltip links the affix's own page as title="Sneak Attack Bonus": not a bonus type.
            '<li><span class="has_tooltip"><a href="/page/Sneak_Attack_Bonus" title="Sneak Attack Bonus">  Sneak Attack Bonus +2</a><span class="tooltip"><b><a href="/page/Sneak_Attack_Bonus" title="Sneak Attack Bonus">  Sneak Attack Bonus +2</a></b> : Provides a +2 Enhancement modifier to your attack bonus and a +3 Enhancement bonus to damage for any attack that would qualify as a Sneak Attack, even if the wielder is not a Rogue.</span></span></li>',
            {'name': 'Sneak Attack Bonus', 'type': 'Enhancement', 'value': '2'},
        ),
    ],
)
def test_translate_list_tag_parameterized_quality_fixtures(html, expected):
    li = BeautifulSoup(html, 'html.parser').li
    aff = translate_list_tag_to_affix_map('Test Item', li, {}, get_fake_bonuses(), 10, {}, {})
    assert aff == expected


def test_translate_list_tag_does_not_bool_weapon_proc_without_rank():
    assert convert_weapon_damage_proc_to_bool({'name': 'Holy'}) == {'name': 'Holy'}


def test_translate_list_tag_maps_legendary_conditioning_to_false_life_percent():
    html = '<li><span class="has_tooltip">Legendary Conditioning +15%<span class="tooltip">Legendary Conditioning +15%: You have a +15% Legendary bonus to Maximum Hit Points.</span></span></li>'
    li = BeautifulSoup(html, 'html.parser').li
    aff = translate_list_tag_to_affix_map(
        'Baphomet Test',
        li,
        {'Conditioning (%)': 'False Life (%)'},
        get_fake_bonuses(),
        35,
        {},
        {},
    )
    assert aff == {'name': 'False Life (%)', 'type': 'Legendary', 'value': '15'}


def test_nested_crafting_option_keeps_multiple_affixes_grouped():
    html = '''
    <li>One of the following combinations:
      <ul>
        <li>
          <span class="popup has_tooltip"> Evocation Focus II
            <span class="popup tooltip"> Evocation Focus II: +2 Equipment bonus to the DC of Evocation spells.</span>
          </span>,
          <span class="popup has_tooltip">Kinetic Lore V
            <span class="popup tooltip">Kinetic Lore V: Passive: Your Force, Physical and Untyped spells gain a 15% Equipment bonus to their chance to critical hit.</span>
          </span>
        </li>
      </ul>
    </li>
    '''
    crafting_systems = {}
    aff = translate_list_tag_to_affix_map(
        'Belashyrra Test',
        BeautifulSoup(html, 'html.parser').li,
        {},
        get_fake_bonuses(),
        16,
        crafting_systems,
        {},
    )

    assert aff == {'name': 'One of the following combinations', 'type': 'Bool', 'value': 1}
    assert crafting_systems == {
        'One of the following combinations': {
            'Belashyrra Test': [
                {
                    'affixes': [
                        {'name': 'Evocation Focus', 'value': '2', 'type': 'Equipment'},
                        {'name': 'Kinetic Lore', 'value': '15', 'type': 'Equipment'},
                    ],
                },
            ],
        },
    }


@pytest.mark.parametrize('system_name', ['Sealed in Mist', 'Sealed in Undeath'])
def test_known_tooltip_crafting_system_ignores_embedded_effect_options(system_name):
    html = f'''
    <li>
      <span class="popup has_tooltip">{system_name}
        <span class="popup tooltip">
          <b>{system_name}:</b> This item seethes with a sealed power.
          <br /><br />Effect options:
          <span class="popup has_tooltip">Legendary Salt
            <span class="popup tooltip">Legendary Salt: Your attacks slow your enemies.</span>
          </span>
          <span class="popup has_tooltip">Legendary Ooze
            <span class="popup tooltip">Legendary Ooze: Your attacks summon oozes.</span>
          </span>
        </span>
      </span>
    </li>
    '''
    aff = translate_list_tag_to_affix_map(
        'Sealed Test Item',
        BeautifulSoup(html, 'html.parser').li,
        {},
        get_fake_bonuses(),
        30,
        {system_name: {'*': []}},
        {},
    )

    assert aff == {'name': system_name}


def augment_upgrade_li(upgrade, colors):
    """The wiki's markup for an "Upgradeable - <upgrade> Augment" entry, trimmed to its structure."""
    slots = ' or '.join(
        f'<span class="popup has_tooltip with-icon augment {color.lower()}"><span class="title">'
        f'<a href="/page/Augment_Slot" title="Augment Slot">{color} Augment Slot</a></span>'
        f'<span class="popup tooltip wide left below">{color} and Colorless</span></span>'
        for color in colors
    )
    return BeautifulSoup(
        f'<li><span class="popup has_tooltip with-icon basic">Upgradeable - {upgrade} Augment'
        f'<span class="popup tooltip wide left below"><b>Upgradeable - {upgrade} Augment:</b> This item can be '
        f'upgraded to contain a Yellow, Blue or Red (weapons and shields only) augment.</span></span> ({slots})</li>',
        'html.parser',
    ).li


@pytest.mark.parametrize(
    'upgrade,colors',
    [
        ('Primary', ['Yellow', 'Blue']),
        ('Primary', ['Yellow', 'Blue', 'Red']),
        ('Secondary', ['Green', 'Orange', 'Purple']),
    ],
)
def test_augment_upgrade_is_one_slot_offering_each_listed_colour(upgrade, colors):
    # The upgrade systems are known crafting systems, which must not short-circuit the colours away.
    crafting_systems = {f'Upgradeable - {upgrade} Augment': {'*': []}, 'Blue Augment Slot': {'*': []}}

    aff = translate_list_tag_to_affix_map('Epic Test Item', augment_upgrade_li(upgrade, colors), {}, get_fake_bonuses(), 26, crafting_systems, {})

    assert aff == {'name': f'Upgradeable - {upgrade} Augment', 'type': 'Bool', 'value': 1, 'augmentColors': colors}


@pytest.mark.parametrize(
    'html,expected_value',
    [
        ('<li>Dusk</li>', '10'),
        ('<li>Blurry</li>', '20'),
        ('<li>Smoke Screen</li>', '20'),
        ('<li>Lesser Displacement</li>', '25'),
        # The Sixth Toe of the Shadow King: an item's own value beats the fixed one.
        ('<li>Smoke Screen 40%</li>', '40'),
        ('<li><span class="has_tooltip">Smoke Screen <span class="tooltip">+40% Enhancement bonus to Concealment</span></span></li>', '40'),
    ],
)
def test_concealment_effects_parse_as_enhancement_concealment(html, expected_value):
    from get_inverted_synonym_map import get_inverted_synonym_map

    li = BeautifulSoup(html, 'html.parser').li
    aff = translate_list_tag_to_affix_map('Test Item', li, get_inverted_synonym_map(), get_fake_bonuses(), 10, {}, {})
    assert {key: aff[key] for key in ('name', 'type', 'value')} == {
        'name': 'Concealment',
        'type': 'Enhancement',
        'value': expected_value,
    }


@pytest.mark.parametrize(
    'text_map,expected_value',
    [
        ({'text': 'Blurry'}, '20'),
        ({'text': 'Smoke Screen 39%'}, '39'),
    ],
)
def test_concealment_effects_parse_from_text_map(text_map, expected_value):
    am = convert_affix_text_map_to_affix_map(text_map)
    assert {key: am[key] for key in ('name', 'type', 'value')} == {
        'name': 'Concealment',
        'type': 'Enhancement',
        'value': expected_value,
    }


@pytest.mark.parametrize(
    'html,expected_value',
    [
        # Older named items list the tier; Wizardry Y is +25*Y spell points.
        ('<li>Wizardry VI</li>', '150'),
        ('<li>Wizardry X</li>', '250'),
        # Newer items list the spell points themselves, which stay as-is.
        ('<li>Wizardry +60</li>', '60'),
        ('<li>Wizardry +9</li>', '9'),
    ],
)
def test_wizardry_tiers_are_converted_to_spell_points(html, expected_value):
    li = BeautifulSoup(html, 'html.parser').li
    aff = translate_list_tag_to_affix_map('Test Item', li, {}, get_fake_bonuses(), 10, {}, {})
    assert aff == {'name': 'Wizardry', 'type': 'Enhancement', 'value': expected_value}


def test_insightful_wizardry_tier_is_not_scaled_as_enhancement():
    li = BeautifulSoup('<li>Insightful Wizardry II</li>', 'html.parser').li
    aff = translate_list_tag_to_affix_map('Test Item', li, {}, get_fake_bonuses(), 10, {}, {})
    assert aff['value'] == '2'


@pytest.mark.parametrize('text', [
    '+2d6 Profane bonus to Sneak attack damage',
    '+2d6 Profane bonus to your Sneak Attack Dice.',
])
def test_sneak_attack_dice_are_sneak_attack_dice(text):
    # Shadow Killer's wording has no "your" and no full stop.
    li = BeautifulSoup(f'<li>{text}</li>', 'html.parser').li
    aff = translate_list_tag_to_affix_map('Test Item', li, {}, get_fake_bonuses(), 10, {}, {})
    assert (aff['name'], aff['type'], aff['value']) == ('Sneak Attack Dice', 'Profane', '2')



def dragons_edge_li(rank, tooltip_bypass=None):
    bypass = (
        f'+{tooltip_bypass}% <a href="/page/Enhancement_bonus" title="Enhancement bonus">Enhancement bonus</a> to bypass enemy '
        '<a href="/page/Fortification" title="Fortification">Fortification</a>. '
    ) if tooltip_bypass else ''
    return BeautifulSoup(
        f'<li><span class="has_tooltip">Dragon\'s Edge {rank}<span class="tooltip">Dragon\'s Edge {rank}: '
        f'{bypass}On Crit: {rank}d8 Bleeding Damage to those that are vulnerable to it.</span></span></li>',
        'html.parser',
    ).li


@pytest.mark.parametrize('rank, bypass', [('2', '8'), ('3', '9'), ('7', '23')])
def test_dragons_edge_value_is_its_tooltips_fortification_bypass(rank, bypass):
    # The rank isn't the bypass, and compound_affixes.json passes the value through to Armor-Piercing.
    aff = translate_list_tag_to_affix_map('Test Item', dragons_edge_li(rank, bypass), {}, get_fake_bonuses(), 10, {}, {})
    assert aff == {'name': "Dragon's Edge", 'type': 'Enhancement', 'value': bypass}


def test_dragons_edge_without_a_stated_bypass_raises_rather_than_keep_its_rank():
    with pytest.raises(ValueError, match="Dragon's Edge"):
        translate_list_tag_to_affix_map('Test Item', dragons_edge_li('7'), {}, get_fake_bonuses(), 10, {}, {})


@pytest.mark.parametrize('html', [
    '<td>\n</td>',
    '<td>\n<p>None\n</p>\n</td>',
    '<td>None</td>',
    '<td><ul><li>None</li></ul></td>',
])
def test_a_cell_with_no_enchantments_has_no_affixes(html):
    # Iskaryte's Gem's cell went from "None" to blank on 24 December 2026, which
    # became an affix with no name.
    cell = BeautifulSoup(html, 'html.parser').td
    assert parse_affixes_from_cell.parse_affixes_from_cell("Iskaryte's Gem", cell, {}, [], 13, {}, {}) == []


@pytest.mark.parametrize('rank, tier', [('+2', '4'), ('+6', '12')])
def test_flat_riposte_is_doubled_to_its_tier_on_augments_too(rank, tier):
    affix = convert_affix_text_map_to_affix_map({
        'text': f'Riposte {rank}',
        'tooltip': f'Riposte {rank}: This item enchants its user with incredible awareness and speed, '
                   f'granting a {rank} Insight bonus to AC and to Saves.',
    })

    assert (affix['name'], affix['type'], affix['value']) == ('Riposte', 'Insight', tier)


def _text_map(label, tooltip=''):
    return {'text': label, 'tooltip': f'{label}: {tooltip}'} if tooltip else {'text': label}


TEMPLATE_ERROR = ('The additional spell point cost for using the Maximize Metamagic feat is reduced by '
                  'Expression error: Unrecognized punctuation character "[". SP.')


@pytest.mark.parametrize('label, tooltip, expected', [
    # The wiki's own tooltip is broken: the value is the rank, not a default of 1
    ('Efficient Metamagic - Maximize III', TEMPLATE_ERROR, ('Efficient Metamagic - Maximize', 'Enhancement', '3')),
    ('Efficient Metamagic - Extend II', '', ('Efficient Metamagic - Extend', 'Enhancement', '2')),
    ('Arcane Augmentation IX', 'This item increases your caster level when casting first through ninth level sorcerer '
                               'or wizard spells by two.', ('Arcane Augmentation', 'Untyped', '2')),
    ('Improved Cold Augmentation IX', '', ('Improved Cold Augmentation', 'Untyped', '3')),
    ('Parrying VIII', 'Passive: +4 Insight bonus to Armor Class, +4 Insight bonus to Fortitude, Reflex, and Will '
                      'Saving throws.', ('Parrying', 'Insight', '4')),
    ('Parrying +4', '+4 Insight bonus to Armor Class, +4 Insight bonus to Saves.', ('Parrying', 'Insight', '4')),
    ('Elemental Manipulation', 'This item provides a +90 Equipment bonus to your Acid, Cold, Electric, and Fire '
                               'Spell Power.', ('Elemental Manipulation', 'Equipment', '90')),
])
def test_both_parsers_give_an_effect_its_stated_worth(label, tooltip, expected):
    text_map = _text_map(label, tooltip)
    tip = f'<span class="tooltip">{text_map["tooltip"]}</span>' if tooltip else ''
    li = BeautifulSoup(f'<li><span class="has_tooltip">{label}{tip}</span></li>', 'html.parser').li
    item = translate_list_tag_to_affix_map('Item', li, {}, get_fake_bonuses(), 20, {}, {})
    augment = convert_affix_text_map_to_affix_map(text_map)

    assert (item['name'], item['type'], item['value']) == expected
    assert (augment['name'], augment['type'], augment['value']) == expected


def test_a_stat_with_no_value_anywhere_raises_rather_than_default_to_one():
    with pytest.raises(ValueError, match='Efficient Metamagic - Maximize: no value'):
        convert_affix_text_map_to_affix_map(_text_map('Efficient Metamagic - Maximize', TEMPLATE_ERROR))
