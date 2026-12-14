import itemTypesList from '@data/item-types.json';

const itemTypes = itemTypesList as Record<string, { attributes: ReadonlyArray<string> }>;

/** Every item type carrying all of `attributes` ("one-handed" and "melee", say), in the data's order. */
export function typesWithAttributes(attributes: ReadonlyArray<string>): string[] {
  return Object.keys(itemTypes).filter(type => {
    const own = itemTypes[type]?.attributes ?? [];
    return attributes.every(attribute => own.includes(attribute));
  });
}

/** A named set of item types offered as one choice. */
export interface ItemTypeFamily {
  label: string;
  types: string[];
}

export const ALL_WEAPON_TYPES = typesWithAttributes(['weapon']);
export const MELEE_WEAPON_TYPES = typesWithAttributes(['melee']);
export const RANGED_WEAPON_TYPES = [...typesWithAttributes(['ranged']), ...typesWithAttributes(['thrown'])];
export const OFFHAND_TYPES = typesWithAttributes(['offhand']);
export const ARMOR_TYPES = typesWithAttributes(['armor']);

/** Warforged and Bladeforged wear these, and nothing else in the Armor slot; nobody else can. */
export const DOCENT_TYPE = 'Docents';
/** Lightest first, as players think of them. */
export const BODY_ARMOR_TYPES = ['Cloth armor', 'Light armor', 'Medium armor', 'Heavy armor']
  .filter(type => ARMOR_TYPES.includes(type));

/**
 * The weapons a character needs a feat (or a class) to use well. The data doesn't mark them,
 * so they're listed here. Rune Arms are exotic too, but they're offhands.
 */
export const EXOTIC_WEAPON_TYPES = ['Bastard Swords', 'Dwarven War Axes', 'Kamas', 'Khopeshes', 'Kukris',
  'Great Crossbows', 'Repeating Light Crossbows', 'Repeating Heavy Crossbows', 'Shurikens']
  .filter(type => ALL_WEAPON_TYPES.includes(type));


/**
 * Each melee weapon's damage type, as ddowiki gives it. The data doesn't carry it, and it's how
 * players sort melee weapons: Weapon Focus and its line of feats are taken per damage type.
 */
const MELEE_DAMAGE_TYPES: Record<string, 'Slashing' | 'Piercing' | 'Bludgeoning'> = {
  'Bastard Swords': 'Slashing', 'Battle Axes': 'Slashing', 'Dwarven War Axes': 'Slashing', 'Falchions': 'Slashing',
  'Great Axes': 'Slashing', 'Great Swords': 'Slashing', 'Hand Axes': 'Slashing', 'Kamas': 'Slashing',
  'Khopeshes': 'Slashing', 'Kukris': 'Slashing', 'Long Swords': 'Slashing', 'Scimitars': 'Slashing', 'Sickles': 'Slashing',
  'Daggers': 'Piercing', 'Heavy Picks': 'Piercing', 'Light Picks': 'Piercing', 'Rapiers': 'Piercing', 'Short Swords': 'Piercing',
  'Clubs': 'Bludgeoning', 'Great Clubs': 'Bludgeoning', 'Handwraps': 'Bludgeoning', 'Heavy Maces': 'Bludgeoning',
  'Light Hammers': 'Bludgeoning', 'Light Maces': 'Bludgeoning', 'Mauls': 'Bludgeoning', 'Morningstars': 'Bludgeoning',
  'Quarterstaffs': 'Bludgeoning', 'War Hammers': 'Bludgeoning'
};

/** The melee weapon types the data has, of one damage type. */
export function meleeTypesDealing(damage: string): string[] {
  return MELEE_WEAPON_TYPES.filter(type => MELEE_DAMAGE_TYPES[type] === damage);
}

/** One way of splitting a group's weapons into chips ("Damage": slashing, piercing, bludgeoning). Every type is in one family. */
export interface WeaponFacet {
  label: string;
  families: ItemTypeFamily[];
}

/**
 * Melee or ranged weapons, and the facets a player narrows them by. A type is allowed by the chips
 * when its family is on in every facet; exotics, which take a feat, are a separate yes or no.
 */
export interface WeaponGroup {
  label: string;
  types: string[];
  facets: WeaponFacet[];
}

const nonEmpty = (families: ItemTypeFamily[]) => families.filter(family => family.types.length > 0);

export const MELEE_WEAPONS: WeaponGroup = {
  label: 'Melee',
  types: MELEE_WEAPON_TYPES,
  facets: [
    { label: 'Damage', families: nonEmpty(['Slashing', 'Piercing', 'Bludgeoning'].map(label => ({ label, types: meleeTypesDealing(label) }))) },
    {
      label: 'Hands', families: nonEmpty([
        { label: 'One-handed', types: MELEE_WEAPON_TYPES.filter(type => typesWithAttributes(['one-handed']).includes(type)) },
        { label: 'Two-handed', types: MELEE_WEAPON_TYPES.filter(type => typesWithAttributes(['two-handed']).includes(type)) }
      ])
    }
  ]
};

const thrown = typesWithAttributes(['thrown']);

export const RANGED_WEAPONS: WeaponGroup = {
  label: 'Ranged',
  types: RANGED_WEAPON_TYPES,
  facets: [{
    label: 'Type', families: nonEmpty([
      { label: 'Bows', types: RANGED_WEAPON_TYPES.filter(type => type.endsWith('Bows')) },
      { label: 'Crossbows', types: RANGED_WEAPON_TYPES.filter(type => type.endsWith('Crossbows')) },
      { label: 'Thrown', types: RANGED_WEAPON_TYPES.filter(type => thrown.includes(type)) }
    ])
  }]
};

/** Weapon types a character holds in both hands: they leave the offhand empty. */
export const TWO_HANDED_WEAPON_TYPES = typesWithAttributes(['two-handed']);

const shields = OFFHAND_TYPES.filter(type => /shields|Bucklers/.test(type));

export const OFFHAND_FAMILIES: ItemTypeFamily[] = [
  { label: 'Shields', types: shields },
  { label: 'Orbs', types: OFFHAND_TYPES.filter(type => type === 'Orbs') },
  { label: 'Rune Arms', types: OFFHAND_TYPES.filter(type => type === 'Rune Arms') }
];
