import type { DdoBuilderExport, DdoBuilderSpellElement, DdoBuilderStatLabel } from '../build/ddobuilder/ddobuilder-forum-parse';

/**
 * A character's stat totals with the planner's gear: what DDOBuilder reported, less what
 * DDOBuilder's own gear gave (the baseline), plus what the planner's gear gives.
 *
 *   baseline       = DDOBuilder's total − P(DDOBuilder's gear, the imported Non-gear entries)
 *   with this gear = baseline + P(the planner's gear, the Non-gear card's entries)
 *
 * P is the planner's own total for the stat's affix (affixTotal), so within a bonus type the
 * best of gear and a competing buff counts, as in the game and in DDOBuilder. See
 * docs/ddobuilder-paste-design.md, section 4.
 *
 * A few stats also move with an ability score that gear changes (hit points with Constitution,
 * each save with its ability, AC with Dexterity): their total adds the change in that
 * ability's modifier.
 */

export type Ability = 'Str' | 'Dex' | 'Con' | 'Int' | 'Wis' | 'Cha';

export interface CharacterStatDef {
  /** Stable id: the param's key for it. */
  key: string;
  label: string;
  /** The planner affix whose total is the gear's part; null for a stat the planner's gear can't give. */
  affix: string | null;
  percent?: boolean;
  /** DDOBuilder prints a cap after it. */
  cap?: 'MRR' | 'Dodge';
  /** It moves with this ability's modifier, times the character's level when `perLevel`. */
  derived?: { ability: Ability; perLevel?: boolean };
  /** Why the total is only approximate; absent when it's exact. */
  approx?: string;
  /** One of the defenses every build sees, tracked or not. */
  defense?: boolean;
}

const ABILITY_AFFIX: Record<Ability, string> = {
  Str: 'Strength', Dex: 'Dexterity', Con: 'Constitution', Int: 'Intelligence', Wis: 'Wisdom', Cha: 'Charisma',
};

/** The planner's affix names for each DDOBuilder spell element: spell power, lore (crit chance), intensity (crit damage). */
const ELEMENTS: ReadonlyArray<[DdoBuilderSpellElement, string, string | null, string | null, string | null]> = [
  // [DDOBuilder element, label, spell power, lore, intensity]
  ['Acid', 'Acid', 'Acid Spell Power', 'Acid Lore', 'Acid Intensity'],
  ['Cold', 'Cold', 'Cold Spell Power', 'Cold Lore', 'Ice Intensity'],
  ['Electric', 'Electric', 'Electric Spell Power', 'Lightning Lore', 'Lightning Intensity'],
  ['Fire', 'Fire', 'Fire Spell Power', 'Fire Lore', 'Fire Intensity'],
  ['Force/Untyped', 'Force', 'Force Spell Power', 'Force Lore', 'Kinetic Intensity'],
  ['Light/Alignment', 'Light', 'Light Spell Power', 'Light Lore', 'Radiance Intensity'],
  ['Negative', 'Negative', 'Negative Spell Power', 'Negative Lore', 'Void Intensity'],
  ['Positive', 'Positive', 'Positive Spell Power', 'Healing Lore', 'Healing Intensity'],
  ['Sonic', 'Sonic', 'Sonic Spell Power', 'Sonic Lore', 'Sonic Intensity'],
  ['Repair', 'Repair', 'Repair Spell Power', 'Repair Lore', 'Repair Intensity'],
  ['Poison', 'Poison', 'Poison Spell Power', 'Poison Lore', 'Poison Intensity'],
  ['Physical', 'Physical', 'Physical Spell Power', 'Physical Lore', null],
  ['Rust', 'Rust', 'Rust Spell Power', 'Rust Lore', null],
  ['Evil', 'Evil', 'Evil Spell Power', 'Evil Lore', null],
  ['Untyped', 'Untyped', 'Untyped Spell Power', 'Untyped Lore', null],
  ['Chaos', 'Chaos', null, null, null],
];

const HP_APPROX = 'Percentage hit point bonuses from enhancements aren\'t counted.';
const AC_APPROX = 'Your armor\'s maximum Dexterity bonus and percentage AC bonuses aren\'t counted.';

/** Which DDOBuilder number each stat reads, beside its definition. */
const HEADER_STATS: ReadonlyArray<[DdoBuilderStatLabel, CharacterStatDef]> = [
  ...(Object.keys(ABILITY_AFFIX) as Ability[]).map((ability): [DdoBuilderStatLabel, CharacterStatDef] =>
    [ability, { key: ability, label: ABILITY_AFFIX[ability], affix: ABILITY_AFFIX[ability] }]),
  ['HP', { key: 'HP', label: 'Hit Points', affix: 'False Life', derived: { ability: 'Con', perLevel: true }, approx: HP_APPROX, defense: true }],
  ['PRR', { key: 'PRR', label: 'PRR', affix: 'Physical Sheltering', defense: true }],
  ['MRR', { key: 'MRR', label: 'MRR', affix: 'Magical Sheltering', cap: 'MRR', defense: true }],
  ['AC', { key: 'AC', label: 'Armor Class', affix: 'Armor Class', derived: { ability: 'Dex' }, approx: AC_APPROX, defense: true }],
  ['Dodge', { key: 'Dodge', label: 'Dodge', affix: 'Dodge', percent: true, cap: 'Dodge', defense: true }],
  ['Fort', { key: 'Fort', label: 'Fortification', affix: 'Fortification', percent: true, defense: true }],
  ['SR', { key: 'SR', label: 'Spell Resistance', affix: 'Spell Resistance' }],
  ['+Healing Amp', { key: 'HAmp', label: 'Healing Amplification', affix: 'Healing Amplification' }],
  ['-Healing Amp', { key: 'NAmp', label: 'Negative Amplification', affix: 'Negative Amplification' }],
  ['Repair Amp', { key: 'RAmp', label: 'Repair Amplification', affix: 'Repair Amplification' }],
  ['Fortitude', { key: 'FortSave', label: 'Fortitude Save', affix: 'Fortitude Save', derived: { ability: 'Con' }, defense: true }],
  ['Reflex', { key: 'RefSave', label: 'Reflex Save', affix: 'Reflex Save', derived: { ability: 'Dex' }, defense: true }],
  ['Will', { key: 'WillSave', label: 'Will Save', affix: 'Will Save', derived: { ability: 'Wis' }, defense: true }],
  ['Melee Power', { key: 'MP', label: 'Melee Power', affix: 'Melee Power' }],
  ['Ranged Power', { key: 'RP', label: 'Ranged Power', affix: 'Ranged Power' }],
  ['Doublestrike', { key: 'DS', label: 'Doublestrike', affix: 'Doublestrike', percent: true }],
  ['Doubleshot Chance', { key: 'DSh', label: 'Doubleshot', affix: 'Doubleshot', percent: true }],
  ['Fortification Bypass', { key: 'FBy', label: 'Fortification Bypass', affix: 'Armor-Piercing', percent: true }],
];

const SPELL_STATS: ReadonlyArray<[DdoBuilderSpellElement, 'power' | 'critChance' | 'critMultiplier', CharacterStatDef]> =
  ELEMENTS.flatMap(([element, label, power, lore, intensity]) => [
    [element, 'power', { key: `sp.${label}`, label: `${label} Spell Power`, affix: power }],
    [element, 'critChance', { key: `lo.${label}`, label: `${label} Crit Chance`, affix: lore, percent: true }],
    [element, 'critMultiplier', { key: `cr.${label}`, label: `${label} Crit Damage`, affix: intensity, percent: true }],
  ] as Array<[DdoBuilderSpellElement, 'power' | 'critChance' | 'critMultiplier', CharacterStatDef]>);

export const CHARACTER_STATS: ReadonlyArray<CharacterStatDef> = [
  ...HEADER_STATS.map(([, def]) => def),
  ...SPELL_STATS.map(([, , def]) => def),
];

const STAT_BY_KEY = new Map(CHARACTER_STATS.map(def => [def.key, def]));

export function characterStatDef(key: string): CharacterStatDef | undefined {
  return STAT_BY_KEY.get(key);
}

/** What DDOBuilder reported for each stat it printed, by stat key. */
export function reportedStats(parsed: DdoBuilderExport): Map<string, { total: number; cap?: number }> {
  const stats = new Map<string, { total: number; cap?: number }>();
  for (const [label, def] of HEADER_STATS) {
    const total = parsed.stats[label];
    if (total !== undefined) {
      stats.set(def.key, def.cap && parsed.caps[def.cap] !== undefined ? { total, cap: parsed.caps[def.cap] } : { total });
    }
  }
  for (const [element, column, def] of SPELL_STATS) {
    const row = parsed.spellPowers[element];
    if (row) {
      stats.set(def.key, { total: row[column] });
    }
  }
  return stats;
}

// --- The baseline ----------------------------------------------------------------------------

export interface BaselineStat {
  /** The character without gear: DDOBuilder's total less its gear's share. Equal to `reported` without a gear list. */
  base: number;
  /** DDOBuilder's total. */
  reported: number;
  cap?: number;
}

export interface CharacterBaseline {
  level: number | null;
  /** The import's day, as yyyy-mm-dd. */
  date: string;
  /** The paste had a gear list, so the gear's share was taken out. */
  separated: boolean;
  stats: Map<string, BaselineStat>;
}

/**
 * The baseline from what DDOBuilder reported and what its gear gives (`gearTotal(affix)`:
 * the planner's total for the affix over DDOBuilder's gear and the imported entries), or with
 * `gearTotal` null - no gear list - the reported totals as they are.
 */
export function baselineOf(reported: Map<string, { total: number; cap?: number }>, level: number | null, date: string,
    gearTotal: ((affix: string) => number) | null): CharacterBaseline {
  const stats = new Map<string, BaselineStat>();
  for (const [key, { total, cap }] of reported) {
    const def = STAT_BY_KEY.get(key)!;
    const share = gearTotal && def.affix ? gearTotal(def.affix) : 0;
    stats.set(key, { base: total - share, reported: total, ...(cap !== undefined ? { cap } : {}) });
  }
  return { level, date, separated: !!gearTotal, stats };
}

export interface CharacterTotal {
  def: CharacterStatDef;
  /** With the planner's gear; null when DDOBuilder's gear couldn't be taken out, or the planner can't give the stat. */
  total: number | null;
  /** DDOBuilder's total. */
  reported: number;
  /** total − reported, when there's a total. */
  change: number | null;
  cap?: number;
}

/** An ability score's modifier. */
export function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

/**
 * Every stat's total with the planner's gear: `gearTotal(affix)` is the planner's total for the
 * affix over its own gear and the Non-gear card's entries.
 */
export function characterTotalsOf(baseline: CharacterBaseline, gearTotal: (affix: string) => number): Map<string, CharacterTotal> {
  const totals = new Map<string, CharacterTotal>();
  const direct = (def: CharacterStatDef, stat: BaselineStat): number | null =>
    baseline.separated && def.affix ? stat.base + gearTotal(def.affix) : null;
  // Abilities first: the derived stats read them.
  const abilityNow = new Map<Ability, number>();
  for (const ability of Object.keys(ABILITY_AFFIX) as Ability[]) {
    const stat = baseline.stats.get(ability);
    const total = stat ? direct(STAT_BY_KEY.get(ability)!, stat) : null;
    if (stat && total !== null) {
      abilityNow.set(ability, total);
    }
  }
  for (const [key, stat] of baseline.stats) {
    const def = STAT_BY_KEY.get(key);
    if (!def) {
      continue;
    }
    let total = direct(def, stat);
    if (total !== null && def.derived) {
      const before = baseline.stats.get(def.derived.ability)?.reported;
      const after = abilityNow.get(def.derived.ability);
      if (before !== undefined && after !== undefined) {
        const multiplier = def.derived.perLevel ? baseline.level ?? 0 : 1;
        total += (abilityModifier(after) - abilityModifier(before)) * multiplier;
      }
    }
    totals.set(key, {
      def, total, reported: stat.reported, change: total === null ? null : total - stat.reported,
      ...(stat.cap !== undefined ? { cap: stat.cap } : {}),
    });
  }
  return totals;
}

// --- Display ---------------------------------------------------------------------------------

/** "1,214", "44%", "~1,955", "100/100": the total with the planner's gear, or DDOBuilder's without one. */
export function formatCharacterValue(total: CharacterTotal): string {
  const value = total.total ?? total.reported;
  const text = value.toLocaleString('en-US') + (total.def.percent ? '%' : '');
  const capped = total.cap !== undefined ? `${text}/${total.cap}${total.def.percent ? '%' : ''}` : text;
  return total.total !== null && total.def.approx ? `~${capped}` : capped;
}

/** "+66", "−7": the change from DDOBuilder's total; null when there's no change, or no total with the planner's gear. */
export function formatCharacterChange(total: CharacterTotal): string | null {
  if (total.change === null || total.change === 0) {
    return null;
  }
  return (total.change > 0 ? '+' : '\u2212') + Math.abs(total.change).toLocaleString('en-US');
}

/** What a total is, for its tooltip. */
export function describeCharacterTotal(total: CharacterTotal): string {
  const reported = `DDOBuilder: ${total.reported.toLocaleString('en-US')}${total.def.percent ? '%' : ''}, with its gear.`;
  if (total.total === null) {
    return `${reported} Tick Gear in DDOBuilder's Forum Export and import again to see it with the planner's gear.`;
  }
  return `${reported} With the planner's gear: ${formatCharacterValue(total)}.${total.def.approx ? ' ' + total.def.approx : ''}`;
}

// --- The `chartotals` param ------------------------------------------------------------------

/**
 * "1~l34~d2026-12-19~s1~Str:10:24~MRR:80:120:100~...": version, level, date, separated, then
 * each stat as key:base:reported[:cap]. Numbers only - never the paste, the character's name or
 * an item name.
 */
export function encodeBaseline(baseline: CharacterBaseline): string {
  const parts = ['1', `l${baseline.level ?? ''}`, `d${baseline.date}`, `s${baseline.separated ? 1 : 0}`];
  for (const [key, stat] of baseline.stats) {
    parts.push([key, stat.base, stat.reported, ...(stat.cap !== undefined ? [stat.cap] : [])].join(':'));
  }
  return parts.join('~');
}

export function decodeBaseline(raw: string | null | undefined): CharacterBaseline | null {
  if (!raw) {
    return null;
  }
  const [version, level, date, separated, ...stats] = raw.split('~');
  if (version !== '1' || !level?.startsWith('l') || !date?.startsWith('d') || !separated?.startsWith('s')) {
    return null;
  }
  const baseline: CharacterBaseline = {
    level: level.length > 1 && !Number.isNaN(Number(level.slice(1))) ? Number(level.slice(1)) : null,
    date: date.slice(1),
    separated: separated === 's1',
    stats: new Map(),
  };
  for (const entry of stats) {
    const [key, ...numbers] = entry.split(':');
    const values = numbers.map(Number);
    if (!STAT_BY_KEY.has(key) || values.length < 2 || values.length > 3 || values.some(Number.isNaN)) {
      continue;
    }
    baseline.stats.set(key, { base: values[0], reported: values[1], ...(values.length === 3 ? { cap: values[2] } : {}) });
  }
  return baseline;
}
