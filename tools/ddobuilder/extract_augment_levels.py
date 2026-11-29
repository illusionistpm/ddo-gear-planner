"""Writes the level ladder of each DDOBuilder augment chosen by level.

A .DDOBuild file stores such an augment as its name and an index
("Diamond of Constitution", 8), not its value: the values live in DDOBuilder's
own data files. The planner's DDOBuilder import needs them to find the
matching tier, so this copies just that much - the name, the minimum level of
each tier and its value - out of a DDOBuilder V2 checkout.

    git clone --depth 1 https://github.com/Maetrim/DDOBuilderV2
    python tools/ddobuilder/extract_augment_levels.py DDOBuilderV2

Rerun it when DDOBuilder adds or rescales such augments.
"""
import json
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / 'site/src/app/build/ddobuilder/ddobuilder-augment-levels.json'


def numbers(text):
    return [float(n) if '.' in n else int(n) for n in (text or '').split()]


def main(checkout):
    folder = Path(checkout) / 'Output/DataFiles/Augments'
    files = sorted(folder.glob('*.xml'))
    if not files:
        sys.exit(f'No augment files in {folder}')
    ladders = {}
    for path in files:
        for augment in ET.parse(path).getroot().iter('Augment'):
            name = (augment.findtext('Name') or '').strip()
            if not name or augment.find('ChooseLevel') is None:
                continue
            levels = numbers(augment.findtext('Levels'))
            values = numbers(augment.findtext('LevelValue'))
            if levels:
                ladders[name] = {'levels': levels, 'values': values[:len(levels)]}
    # One augment a line, so a rerun's diff reads.
    lines = [f'  {json.dumps(name)}: {json.dumps(ladder)}' for name, ladder in sorted(ladders.items())]
    OUT.write_text('{\n' + ',\n'.join(lines) + '\n}\n', encoding='utf-8')
    print(f'{len(ladders)} augments written to {OUT}')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
