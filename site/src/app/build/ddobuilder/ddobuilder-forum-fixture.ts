/**
 * Synthesized DDOBuilder Forum Exports for specs, written the way ForumExportDlg.cpp writes
 * them - never pasted forum posts (CLAUDE.md). The numbers are made up.
 */

export interface FixtureGearItem {
  slot: string;
  item: string;
  /** Augment lines as DDOBuilder prints them: "Blue: Sapphire of Dodge +12". */
  augments?: string[];
  /** Full "Gear" (not Simple): effect descriptions up to their first colon. */
  effects?: string[];
  sets?: string[];
  /** Under the artifact or Weapon1: [name, rare]. */
  filigrees?: Array<[string, boolean]>;
}

type Abilities = Record<'Str' | 'Dex' | 'Con' | 'Int' | 'Wis' | 'Cha', [number, number, number]>;

export interface FixtureOptions {
  name?: string;
  classes?: string;
  abilities?: Abilities;
  hp?: number;
  prr?: number;
  mrr?: number;
  mrrCap?: number;
  ac?: number;
  dodge?: number;
  dodgeCap?: number;
  fort?: number;
  sr?: number;
  healAmp?: number;
  saves?: [number, number, number];
  weaponDamage?: { melee: number; ranged: number; doublestrike: number; doubleshot: number };
  spellPowers?: Array<[string, number, number, number]>;
  gear?: { setName: string; items: FixtureGearItem[] };
  alternateGear?: { setName: string; items: FixtureGearItem[] };
  buffs?: string[];
  feats?: Array<[number, string, string]>;
  /** Trees and their abilities: [tree, [[tier, name, ranks]]]. Under Epic Destinies with `destinies`, else Enhancements. */
  enhancements?: Array<[string, Array<[string, string, number]>]>;
  destinies?: boolean;
  /** Section order: the exporter lets the player reorder them. */
  order?: Array<'saves' | 'weaponDamage' | 'spellPowers' | 'gear' | 'alternateGear' | 'buffs' | 'feats' | 'enhancements'>;
}

const DEFAULT_ABILITIES: Abilities = {
  Str: [8, 2, 24], Dex: [10, 2, 30], Con: [16, 2, 46], Int: [10, 2, 20], Wis: [8, 2, 18], Cha: [18, 2, 78],
};

function pad(value: string | number, width: number, left = false): string {
  const text = String(value);
  return left ? text.padEnd(width) : text.padStart(width);
}

/** The BBCode export (format 0), before FormatExportData. */
export function forumExportBbcode(options: FixtureOptions = {}): string {
  const out: string[] = [];
  const w = (text: string) => out.push(text);
  const abilities = options.abilities ?? DEFAULT_ABILITIES;
  const ability = (name: keyof Abilities) => {
    const [base, tome, final] = abilities[name];
    return `${name}: ${pad(base, 5)} ${pad(tome, 4)} ${pad(final, 5)}`;
  };
  w('[font=courier]\r\n');
  w(`Character name: ${options.name ?? 'Testchar'}\r\n`);
  w(`Classes: ${options.classes ?? '20 Sorcerer, E10, L4'}\r\n`);
  w(`Race: ${pad('Human', 21, true)}Alignment: True Neutral\r\n\r\n`);
  w(`     Start Tome Final      HP: ${pad(options.hp ?? 1906, 10)}      Displacement: ${pad(0, 4)}%\r\n`);
  w(`${ability('Str')}      Unc Rng: ${pad(-46, 5)}      Incorp: ${pad(0, 10)}%\r\n`);
  w(`${ability('Dex')}      PRR: ${pad(options.prr ?? 112, 9)}      AC: ${pad(options.ac ?? 212, 15)}\r\n`);
  const mrr = options.mrrCap ? `${options.mrr ?? 94}/${options.mrrCap}` : String(options.mrr ?? 94);
  w(`${ability('Con')}      MRR: ${pad(mrr, 9)}      +Healing Amp: ${pad(options.healAmp ?? 40, 5)}\r\n`);
  w(`${ability('Int')}      Dodge: ${pad(options.dodge ?? 17, 4)}/${options.dodgeCap ?? 25}      -Healing Amp: ${pad(0, 5)}\r\n`);
  w(`${ability('Wis')}      Fort: ${pad(options.fort ?? 154, 7)}%      Repair Amp:   ${pad(0, 5)}\r\n`);
  w(`${ability('Cha')}      SR: ${pad(options.sr ?? 40, 10)}      BAB: ${pad(17, 14)}\r\n`);
  w('DR: 10/Good\r\nImmunities: Fear, Sleep\r\n\r\n');

  const sections: Record<string, () => void> = {
    saves: () => {
      const [fort, will, reflex] = options.saves ?? [61, 55, 48];
      const row = (header: string, sub: string, value: number) =>
        w(`[TR][TD]${header}[/TD][TD]${sub}[/TD][TD]${pad(value, 3)}[/TD][/TR]\r\n`);
      w('Saves:\r\n[TABLE]');
      row('Fortitude', '', fort);
      row('', 'vs Poison', fort + 4);
      row('Will', '', will);
      row('', 'vs Fear', will + 2);
      row('Reflex', '', reflex);
      row('', 'vs Traps', reflex + 1);
      w('[/TABLE]\r\nMarked with a* is no fail on a 1 if required DC met\r\n\r\n');
    },
    weaponDamage: () => {
      const damage = options.weaponDamage ?? { melee: 180, ranged: 60, doublestrike: 45, doubleshot: 0 };
      w('Weapon Damage\r\n[HR][/HR]\r\n');
      w(`Melee Power:  ${damage.melee}\r\n`);
      w(`Doublestrike: ${damage.doublestrike}%\r\nStrikethrough: 20%\r\n`);
      w('Mainhand damage ability multiplier: 1\r\nFortification Bypass: 25%\r\n');
      w(`Ranged Power: ${damage.ranged}\r\nDoubleshot Chance: ${damage.doubleshot}%\r\n\r\n`);
      w('Sneak Attack Attack bonus: 0\r\nSneak Attack Damage: 0d6+0\r\n\r\n');
      w('Main Hand: Base Damage 2.5[1d6]+12\r\n\r\n');
    },
    spellPowers: () => {
      const green = (text: string) => `[TD][COLOR=rgb(65, 168, 95)]${text}[/COLOR][/TD]`;
      w('[SIZE=3][TABLE]\r\n');
      w(`[TR]${green('Spell Power')}${green('Base')}${green('Critical Chance')}${green('Critical Multiplier')}[/COLOR][/TR]\r\n`);
      for (const [element, power, crit, mult] of options.spellPowers ?? [['Fire', 1148, 41, 95], ['Cold', 900, 30, 80]]) {
        w(`[TR][TD]${pad(element, 15, true)}[/TD][TD]${power}[/TD][TD]${crit}%[/TD][TD]${mult}[/TD][/TR]\r\n`);
      }
      w('[/TABLE][/SIZE]\r\n');
    },
    gear: () => options.gear && gearTable(options.gear, w),
    alternateGear: () => options.alternateGear && gearTable(options.alternateGear, w),
    buffs: () => {
      w('Self and Party Buffs\r\n[HR][/HR]\r\n');
      for (const buff of options.buffs ?? []) {
        w(`${buff}\r\n`);
      }
      w('\r\n');
    },
    enhancements: () => {
      if (!options.enhancements) {
        return;
      }
      w(options.destinies
        ? '[COLOR=rgb(184, 49, 47)][SIZE=6]Epic Destinies: 24 Destiny Points[/SIZE][/COLOR]\r\n'
        : '[COLOR=rgb(184, 49, 47)][SIZE=6]Enhancements: 80 APs[/SIZE][/COLOR]\r\n');
      w('[HR][/HR]\r\n');
      for (const [tree, abilities] of options.enhancements) {
        w(`[COLOR=rgb(65, 168, 95)][SIZE=5]${tree} - Points spent: 12[/SIZE][/COLOR]\r\n`);
        for (const [tier, name, ranks] of abilities) {
          w(`${tier} ${name}${ranks > 1 ? ` - ${ranks} Ranks` : ''}\r\n`);
        }
        w('[HR][/HR]\r\n');
      }
    },
    feats: () => {
      w('Class and Feat Selection\r\n[TABLE][TR][TD]Level[/TD][TD]Class[/TD][TD]Feats[/TD][/TR]\r\n');
      for (const [level, className, feat] of options.feats ?? []) {
        w(`[TR][TD]${level}[/TD][TD]${className}[/TD][TD]${feat}[/TD][/TR]\r\n`);
      }
      w('[/TABLE]\r\n');
    },
  };
  for (const section of options.order ?? ['saves', 'weaponDamage', 'spellPowers', 'gear', 'buffs', 'feats', 'enhancements']) {
    sections[section]();
  }
  w('[/font]\r\n');
  return out.join('');
}

function gearTable(gear: { setName: string; items: FixtureGearItem[] }, w: (text: string) => void) {
  w(`[COLOR=rgb(184, 49, 47)][SIZE=6]Equipped Gear Set: ${gear.setName}[/SIZE][/COLOR]\r\n`);
  w('[SIZE=3][TABLE]');
  const sub = (text: string) => w(`[TR][TD][/TD][TD]${text}[/TD][TD][/TD][/TR]\r\n`);
  for (const item of gear.items) {
    w(`[TR][TD][COLOR=rgb(65,168,95)]${item.slot}[/COLOR][/TD][TD][COLOR=rgb(250, 197, 28)]${item.item}[/COLOR][/TD]`
      + '[TD]Drops in: Somewhere[/TD][/TR]\r\n');
    (item.effects ?? []).forEach(sub);
    (item.augments ?? []).forEach(sub);
    (item.sets ?? []).forEach(set => sub(`[COLOR=rgb(65,168,95)]${set}[/COLOR]`));
    (item.filigrees ?? []).forEach(([name, rare], index) => sub(`Filigree ${index + 1}: ${name}${rare ? '(Rare)' : ''}`));
  }
  w('[/TABLE][/SIZE]\r\n');
}

/** FormatExportData: every other space of a run becomes U+00A0. */
export function withNoBreakSpaces(text: string): string {
  return text.split('\n').map(line => {
    const chars = [...line];
    for (let index = 0; index < chars.length; index += 2) {
      if (chars[index] === ' ' && (chars[index - 1] === ' ' || chars[index + 1] === ' ')) {
        chars[index] = '\u00a0';
      }
    }
    return chars.join('');
  }).join('\n');
}

/** ConvertToPlainText (format 1): tags dropped, tables drawn with | and +---+. */
export function toPlainText(bbcode: string): string {
  let content = bbcode
    .replace(/\[font=courier\]\r\n/g, '').replace(/\[\/font\]\r\n/g, '')
    .replace(/\[COLOR=[^\]]*\]/g, '').replace(/\[\/COLOR\]/g, '')
    .replace(/\[SIZE=\d\]/g, '').replace(/\[\/SIZE\]/g, '')
    .replace(/\[HR\]/g, '').replace(/\[\/HR\]/g, '');
  content = content.replace(/\[TABLE\](?:\r\n)?([\s\S]*?)\[\/TABLE\]/g, (_, body: string) => {
    const rows = [...body.matchAll(/\[TR\]([\s\S]*?)\[\/TR\]/g)]
      .map(row => [...row[1].matchAll(/\[TD\]([\s\S]*?)\[\/TD\]/g)].map(cell => cell[1]));
    const columns = Math.max(...rows.map(row => row.length));
    rows.forEach(row => { while (row.length < columns) row.push(''); });
    const widths = Array.from({ length: columns }, (_, column) => Math.max(...rows.map(row => row[column].length)));
    const rule = widths.map(width => '+' + '-'.repeat(width)).join('') + '+\r\n';
    let table = '';
    for (const row of rows) {
      if (row[0]) {
        table += rule;
      }
      table += row.map((cell, column) => '|' + cell.padEnd(widths[column])).join('') + '|\r\n';
    }
    return table + rule;
  });
  return content;
}
