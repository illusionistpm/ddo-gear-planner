"""Checks of the affix parsers against the wiki pages themselves, over every line in wiki-snapshot/.

Both kinds of bug here had shipped: a rule added to one parser and not the other ("Riposte +6" gave
+3 from an augment), and a value on the wrong scale ("Parrying VIII" gave +8, not +4). Neither
fails a build or looks odd in data/; what gives them away is the other parser, and the tooltip.
"""
import glob
import os
import re

import pytest
from bs4 import BeautifulSoup

from compound_affixes import expand_single_affix, load_compound_affixes
from get_inverted_synonym_map import get_inverted_synonym_map
from get_snapshot_path import get_snapshot_path
from parse_affixes_from_cell import (
    convert_affix_text_map_to_affix_map,
    get_fake_bonuses,
    get_text_map_from_tag,
    get_top_level_tooltip_spans,
    translate_list_tag_to_affix_map,
)


def _lines(*folders, naming=None):
    """Each distinct one-effect line with a tooltip, on the folders' pages. The pages take half a
    minute to parse whole, so lines are cut out and deduplicated first; naming keeps those that
    mention one of these names."""
    found = set()
    for folder in folders:
        for path in glob.glob(os.path.join(get_snapshot_path(folder), '*.html')):
            with open(path, encoding='utf-8') as fh:
                found.update(re.findall(r'<li\b(?:(?!<li\b).)*?</li>', fh.read(), re.DOTALL))
    wanted = re.compile('|'.join(rf'>{re.escape(name)}\b' for name in naming)) if naming else None
    for html in sorted(found):
        if 'has_tooltip' not in html or wanted and not wanted.search(html):
            continue
        li = BeautifulSoup(html, 'html.parser').li
        if len(get_top_level_tooltip_spans(li)) == 1:
            yield html


def _li(html):
    return BeautifulSoup(html, 'html.parser').li


def _item_affixes(html):
    affixes = translate_list_tag_to_affix_map('Item', _li(html), get_inverted_synonym_map(), get_fake_bonuses(), 20, {}, {})
    return affixes if isinstance(affixes, list) else [affixes]


def _comparable(affix):
    return affix['name'], affix['type'], str(affix['value']).lstrip('+')


# Lines the two parsers may read differently, by the start of the label.
PARSERS_DIFFER = {
    # The item parser names the enchantment; the augment parser, the one stat it gives.
    'Sight Beyond Sight',
    'Litany of the Dead II - Ability Bonus',
}


@pytest.mark.committed_data
def test_items_and_augments_read_a_line_the_same_way():
    differ, excepted = {}, set()
    for html in _lines('item_augments'):
        text_map = get_text_map_from_tag(_li(html))
        # Clickies are named after the charges in one and "clicky" in the other.
        if re.search(r'\d+ Charges?\b', text_map['text']):
            continue
        label = text_map['text']
        item = [_comparable(affix) for affix in _item_affixes(html)]
        augment = [_comparable(convert_affix_text_map_to_affix_map(text_map))]
        if item != augment:
            if label in PARSERS_DIFFER:
                excepted.add(label)
            else:
                differ[label] = {'as an item': item, 'as an augment': augment}

    # A rule about an effect goes in finalize_affix, which both parsers end in.
    assert differ == {}
    # Exact, so an exception that stops applying is taken off the list.
    assert excepted == PARSERS_DIFFER


@pytest.mark.committed_data
def test_a_compound_gives_the_numbers_its_tooltip_states():
    compounds = load_compound_affixes()
    wrong, checked = {}, set()
    for html in _lines('items', 'item_augments', 'vota_items', naming=compounds):
        text_map = get_text_map_from_tag(_li(html))
        tooltip = text_map['tooltip'].split(':', 1)[-1]
        # A clicky's tooltip gives its caster level and charges, not what the spell does.
        # Some name a spell without numbers ("the benefit of the spell Protection from Evil").
        stated = set(re.findall(r'[0-9]+', tooltip))
        if 'Charges:' in tooltip or not stated:
            continue
        for affix in _item_affixes(html):
            if affix['name'] not in compounds:
                continue
            checked.add(affix['name'])
            given = {str(abs(int(part['value']))) for part in expand_single_affix(affix) if part['type'] != 'Bool'}
            if not given <= stated:
                wrong[text_map['text']] = {'gives': sorted(given), 'tooltip': tooltip.strip()}

    assert wrong == {}
    # That the lines were found at all
    assert {'Riposte', 'Parrying', 'Elemental Manipulation'} <= checked
