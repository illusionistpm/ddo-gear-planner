import { TestBed } from '@angular/core/testing';

import { BuildUrlCodecService } from './build-url-codec.service';
import urlCodecDictionary from '@data/url-codec-dictionary.json';

/**
 * Property-style round-trip: for a few hundred generated param records,
 * decode(encode(record)) must preserve every value the codec keeps. Written
 * before the encoder was reworked to use build-param-keys' builders, so it
 * pins the wire behaviour rather than the implementation.
 *
 * The generator is seeded, so a failure names a reproducible case.
 */

const dictionary = urlCodecDictionary as {
  itemTypes: string[];
  packs: string[];
  craftingSystems: string[];
  filigrees: string[];
  aliases: Record<'itemTypes' | 'packs' | 'craftingSystems' | 'filigrees', Record<string, string>>;
};

// An aliased value decodes to its canonical name by design, so it can't
// round-trip unchanged. Filtered after the random draw to keep the seeded
// sequence stable as aliases are added.
const isUnaliased = (key: 'itemTypes' | 'packs') => (value: string) => !(value in dictionary.aliases[key]);

const SLOTS = [
  'Weapon', 'Offhand', 'Armor', 'Belt', 'Boots', 'Bracers', 'Cloak',
  'Gloves', 'Goggles', 'Helm', 'Necklace', 'Ring1', 'Ring2', 'Trinket', 'Quiver'
];

// Real item/affix names are full of punctuation the payload has to survive.
const ITEM_NAMES = [
  'Dinosaur Bone Great Crossbow', "Legendary Dread Isle's Curse", 'Ring of the Stormreaver, Greater',
  'Epic Elyd Edge: Fang', 'Cloak of Night (Heroic)', 'Bauble +5', 'Essence Crafting Ring',
];
const AFFIX_NAMES = ['Constitution', 'False Life (%)', 'Spell Lore', 'Doublestrike', 'Physical Sheltering'];
const BONUS_TYPES = ['Enhancement', 'Insight', 'Quality', 'Artifact', 'Bool'];

/** Deterministic PRNG (mulberry32) so a failing case is reproducible from its seed. */
function makeRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Params = Record<string, string | number | boolean | string[]>;

const ITEM_BONUS_NAMES = ['Mythic +4: Power', 'Reaper Ring Boost (2)', "Curse of the Anger's Heart"];

/**
 * Mythic Boosts, Reaper bonuses and Curses on some equipped slots. Drawn from their own stream, so
 * adding them left the cases the main stream generates as they were.
 */
function addItemBonuses(params: Params, random: () => number) {
  for (const slot of SLOTS.filter(slot => slot in params)) {
    for (const kind of ['mythic', 'reaper', 'curse']) {
      if (random() < 0.2) {
        params[`${kind}_${slot}`] = ITEM_BONUS_NAMES[Math.floor(random() * ITEM_BONUS_NAMES.length)];
      }
    }
  }
}

function generate(random: () => number, bonusRandom?: () => number): Params {
  const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)];
  const chance = (p: number) => random() < p;
  const params: Params = {};

  const equipped = SLOTS.filter(() => chance(0.4));
  for (const slot of equipped) {
    params[slot] = pick(ITEM_NAMES);
    if (chance(0.3)) {
      params['ml_' + slot] = Math.floor(random() * 34) + 1;
    }
  }

  // Crafting triples are indexed contiguously: the codec renumbers them on
  // decode, and drops any triple missing one of its three parts.
  let craftIndex = 0;
  for (const slot of equipped) {
    if (chance(0.3)) {
      params[`craft_${craftIndex}_slot`] = slot;
      params[`craft_${craftIndex}_system`] = pick(dictionary.craftingSystems);
      params[`craft_${craftIndex}_selected`] = `${pick(AFFIX_NAMES)}: ${pick(BONUS_TYPES)}`;
      craftIndex++;
    }
  }

  if (chance(0.7)) {
    const low = Math.floor(random() * 30) + 1;
    params['levelrange'] = `${low},${low + Math.floor(random() * 6)}`;
  }
  if (chance(0.5))
    params['raids'] = chance(0.5);
  if (chance(0.5))
    params['rare'] = chance(0.5);
  if (chance(0.4))
    params['hiddentypes'] = dictionary.itemTypes.filter(() => chance(0.2)).filter(isUnaliased('itemTypes')).join(',');
  if (chance(0.4))
    params['hiddenpacks'] = dictionary.packs.filter(() => chance(0.2)).filter(isUnaliased('packs')).join(',');
  if (chance(0.6))
    params['tracked'] = AFFIX_NAMES.filter(() => chance(0.5));
  if (chance(0.3)) {
    params['nongear'] = JSON.stringify([{
        id: '1', affixName: pick(AFFIX_NAMES), bonusType: pick(BONUS_TYPES),
        kind: chance(0.5) ? 'value' : 'ignored', value: Math.floor(random() * 20), label: 'Past life',
      }]);
  }
  // An unrecognised key rides along in the passthrough field.
  if (chance(0.2))
    params['someFutureKey'] = 'value';

  // Drawn last so the cases above stay what they were before filigree. A name outside the
  // dictionary travels as itself.
  if (chance(0.3)) {
    const filigreeName = () => chance(0.9) ? pick(dictionary.filigrees) : 'Some Future Set: Strength';
    const slots = (max: number) => Array.from({ length: Math.floor(random() * (max + 1)) },
      () => chance(0.3) ? [filigreeName(), 1] : [filigreeName()]);
    const filigree: Record<string, unknown> = {};
    const weapon = slots(10);
    const artifact = slots(5);
    if (weapon.length)
      filigree['w'] = weapon;
    if (artifact.length)
      filigree['a'] = artifact;
    if (Object.keys(filigree).length)
      params['filigree'] = JSON.stringify(filigree);
  }

  // Drawn after filigree, for the same reason: the earlier cases keep their draws.
  if (chance(0.3))
    params['banned'] = AFFIX_NAMES.filter(() => chance(0.2));

  // Drawn after bans, for the same reason.
  if (chance(0.3)) {
    const stat = (key: string) => `${key}:${Math.floor(random() * 400) - 50}:${Math.floor(random() * 1500)}`;
    params['chartotals'] = ['1', `l${Math.floor(random() * 36) + 1}`, 'd2026-12-19', `s${chance(0.8) ? 1 : 0}`,
      stat('Str'), stat('HP'), `MRR:80:120:100`, stat('sp.Fire')].join('~');
  }

  if (bonusRandom) {
    addItemBonuses(params, bonusRandom);
  }

  return params;
}

/**
 * What the codec keeps: values as strings, with empty ones dropped. A
 * repeatable param (`tracked`) stays an array even with a single value.
 */
function expected(params: Params): Record<string, string | string[]> {
  const kept: Record<string, string | string[]> = {};
  for (const [key, value] of Object.entries(params)) {
    const values = (Array.isArray(value) ? value : [value]).map(String);
    if (!values.length || values.every(entry => entry === '')) {
      continue;
    }
    kept[key] = Array.isArray(value) ? values : values[0];
  }
  return kept;
}

describe('BuildUrlCodecService round-trip properties', () => {
  let service: BuildUrlCodecService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(BuildUrlCodecService);
  });

  it('preserves every kept param across encode/decode, for 200 generated builds', () => {
    const random = makeRandom(20260919);
    const bonusRandom = makeRandom(266);

    for (let i = 0; i < 200; i++) {
      const params = generate(random, bonusRandom);
      const decoded = service.decode(service.encode(params));
      const want = expected(params);
      const context = `case ${i}: ${JSON.stringify(params)}`;

      expect(decoded, context).not.toBeNull();
      expect(Object.keys(decoded ?? {}).sort(), context).toEqual(Object.keys(want).sort());

      for (const [key, value] of Object.entries(want)) {
        const actual = decoded?.[key];
        if (key === 'hiddentypes' || key === 'hiddenpacks') {
          // Dictionary sets come back in dictionary order, not input order.
          expect(String(actual).split(',').sort(), `${context} [${key}]`).toEqual(String(value).split(',').sort());
        }
        else {
          expect(actual, `${context} [${key}]`).toEqual(value);
        }
      }
    }
  });

  it('is stable: re-encoding a decoded record reproduces it exactly', () => {
    const random = makeRandom(7);
    const bonusRandom = makeRandom(266);

    for (let i = 0; i < 50; i++) {
      const once = service.decode(service.encode(generate(random, bonusRandom)));
      const twice = service.decode(service.encode(once ?? {}));

      expect(twice, `case ${i}: ${JSON.stringify(once)}`).toEqual(once);
    }
  });
});
