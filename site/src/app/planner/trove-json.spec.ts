import { TroveJsonError, TroveJsonFile, equippedSlot, isTroveSnapshotName, parseTroveJson } from './trove-json';

const HASH = 'ABCDEF0123456789ABCDEF0123456789';
const ACCOUNT = HASH.slice(0, 12);

function file(name: string, data: unknown, path = `Trove/Thrane/${HASH}/${name}`): TroveJsonFile {
  return { name, path, text: JSON.stringify(data) };
}

/** A character's inventory file, as Dungeon Helper 5 writes it (trimmed to the fields read). */
function inventory(name: string, items: unknown[], lastUpdated = '2026-12-22T03:38:53Z') {
  return file(`${name}-1494-inventory.json`, {
    CharacterId: 1494, Name: name, LastUpdated: lastUpdated, Inventory: items,
    SchemaVersion: 4, Server: 'Thrane', SubscriptionKeyHash: HASH
  });
}

const crossbow = {
  Container: 'Equipped', Tab: 410, Name: 'Dinosaur Bone Light Crossbow', Binding: 'BoundToAccount',
  EquipsToFlags: 8192, EquipsTo: ['Main Hand']
};
const ringOnSecondFinger = {
  Container: 'Equipped', Tab: 4, Name: 'The Theurgy of Spring', Binding: 'BoundToCharacter',
  EquipsToFlags: 96, EquipsTo: ['First Finger', 'Second Finger']
};
const augmentsInBag = { Container: 'Inventory', Tab: 6, Name: 'Sapphire of Snowpeaks Speed', Quantity: 2, Binding: 'None' };

describe('parseTroveJson', () => {
  it('reads a character\'s inventory, marking what they wear and in which slot', () => {
    const result = parseTroveJson([inventory('Khalarim', [crossbow, ringOnSecondFinger, augmentsInBag])]);

    expect(result.rows).toEqual([
      { itemName: 'Dinosaur Bone Light Crossbow',
        location: { character: 'Khalarim', account: ACCOUNT, location: 'Equipped', tab: '', binding: 'BtA', slot: 'Main Hand' } },
      { itemName: 'The Theurgy of Spring',
        location: { character: 'Khalarim', account: ACCOUNT, location: 'Equipped', tab: '', binding: 'BtC', slot: 'Second Finger' } },
      { itemName: 'Sapphire of Snowpeaks Speed',
        location: { character: 'Khalarim', account: ACCOUNT, location: 'Inventory', tab: '6', quantity: 2 } },
    ]);
    expect(result.characters).toEqual([{ name: 'Khalarim', account: ACCOUNT, server: 'Thrane', lastUpdated: '2026-12-22T03:38:53Z' }]);
    expect(result.server).toBe('Thrane');
    expect(result.fileCount).toBe(1);
  });

  it('keeps what each character wears: augments, set upgrade, filigrees', () => {
    const helm = {
      Container: 'Equipped', Tab: 1, EquipsToFlags: 2, EquipsTo: ['Head'], Name: 'Legendary University Sentry\'s Helm',
      MinimumLevel: 32, MinorArtifact: false, SetBonus1Name: 'Legendary Delight of the Devourer',
      AugmentSlots: [
        { Name: 'Green Augment Slot', Color: 'Green', Effect: { Name: 'Legendary Undying Sapphire', Description: 'Slotted Effect: ...' } },
        // Dungeon Helper 4 could list a slot twice.
        { Name: 'Green Augment Slot', Color: 'Green', Effect: { Name: 'Legendary Undying Sapphire', Description: 'Slotted Effect: ...' } },
        { Name: 'Colorless Augment Slot', Color: 'Colorless' }
      ],
      Effects: [{ Name: 'Legendary Dust', Description: 'Attacks and offensive spells have a 50% chance...' }, { Name: 'Resistance +11' }]
    };
    const artifact = {
      ...ringOnSecondFinger, MinimumLevel: 33, MinorArtifact: true, AugmentSlots: [],
      Filigrees: [{ Name: 'Elemental Avatar: Wisdom (Rare)', Description: '+1 Wisdom.' }, { Description: '' }]
    };

    expect(parseTroveJson([inventory('Khalarim', [helm, artifact, augmentsInBag])]).worn).toEqual([
      {
        character: 'Khalarim', account: ACCOUNT, slot: 'Head', name: 'Legendary University Sentry\'s Helm', minimumLevel: 32,
        augments: [{ socket: 'Green Augment Slot', name: 'Legendary Undying Sapphire', description: 'Slotted Effect: ...' }],
        sockets: ['Green Augment Slot', 'Colorless Augment Slot'],
        effects: ['Legendary Dust', 'Resistance +11'],
        setBonus: 'Legendary Delight of the Devourer', filigrees: []
      },
      {
        character: 'Khalarim', account: ACCOUNT, slot: 'Second Finger', name: 'The Theurgy of Spring', minimumLevel: 33,
        minorArtifact: true, augments: [], filigrees: ['Elemental Avatar: Wisdom (Rare)', null]
      }
    ]);
  });

  it('reads Dungeon Helper 5\'s banks, which list items once with their tab', () => {
    const bank = file('Khalarim-1494-bank.json', {
      Name: 'Khalarim', Server: 'Thrane', SubscriptionKeyHash: HASH,
      PersonalBank: {
        Tabs: { '0': { Id: 0, Name: 'Main' }, '870': { Id: 870, Name: 'Hearts' } },
        Items: {
          a: { Container: 'Bank', TabName: 'Main', TabIId: 0, Quantity: 1, Name: 'Legendary Cranium Sphere', Binding: 'BoundToAccount' },
          b: { Container: 'Bank', TabIId: 870, Quantity: 1, Name: 'Celestial Sapphire Ring' },
        }
      },
      ReincarnationBank: {
        Tabs: { '0': { Id: 0, Name: 'Main' } },
        Items: { c: { Container: 'TrCache', TabName: 'Main', Quantity: 1, Name: 'Epic Voice of the Master', Binding: 'BoundToCharacter' } }
      }
    });
    const account = file('account.json', {
      Server: 'Thrane', SubscriptionKeyHash: HASH,
      SharedBank: { Tabs: {}, Items: { d: { Container: 'SharedBank', TabName: 'Main', Quantity: 1, Name: 'Fragmented Wisdom Tome' } } },
      CraftingBank: { Tabs: {}, Items: {} }
    });

    expect(parseTroveJson([bank, account]).rows.map(row => [row.itemName, row.location])).toEqual([
      ['Legendary Cranium Sphere', { character: 'Khalarim', account: ACCOUNT, location: 'Bank', tab: 'Main', binding: 'BtA' }],
      ['Celestial Sapphire Ring', { character: 'Khalarim', account: ACCOUNT, location: 'Bank', tab: 'Hearts' }],
      ['Epic Voice of the Master',
        { character: 'Khalarim', account: ACCOUNT, location: 'Reincarnation Cache', tab: 'Main', binding: 'BtC' }],
      ['Fragmented Wisdom Tome', { character: '-', account: ACCOUNT, location: 'SharedBank', tab: 'Main' }],
    ]);
  });

  it('reads Dungeon Helper 4\'s banks, whose items sit in tabs and pages', () => {
    const bank = file('Khalarim-1-1480-bank.json', {
      Name: 'Khalarim-1', LastUpdated: null, Server: 'Thrane', SubscriptionKeyHash: HASH,
      PersonalBank: { Tabs: { '0': { Name: 'Main', Pages: { '1': { Items: [{ Quantity: 13, Name: 'Stolen Rubies' }] } } } } },
      ReincarnationBank: { Tabs: { '0': { Name: 'Main', Pages: {} } } }
    });

    const result = parseTroveJson([bank]);

    expect(result.rows).toEqual([
      { itemName: 'Stolen Rubies', location: { character: 'Khalarim-1', account: ACCOUNT, location: 'Bank', tab: 'Main', quantity: 13 } },
    ]);
    expect(result.characters).toEqual([{ name: 'Khalarim-1', account: ACCOUNT, server: 'Thrane' }]);
  });

  it('skips files that aren\'t Trove\'s, and empty stacks', () => {
    const result = parseTroveJson([
      { name: 'TroveExport.Inventory.csv', path: '', text: 'SubscriptionHash,Character' },
      inventory('Khalarim', [{ Container: 'Inventory', Tab: 1, Name: 'Potions of Haste', Quantity: 0 }]),
    ]);

    expect(result.rows).toEqual([]);
    expect(result.fileCount).toBe(1);
  });

  it('keeps the newer of two copies of a character\'s file', () => {
    const older = inventory('Khalarim', [augmentsInBag], '2026-12-15T01:39:16Z');
    const newer = inventory('Khalarim', [crossbow], '2026-12-22T03:38:53Z');

    expect(parseTroveJson([newer, older]).rows.map(row => row.itemName)).toEqual(['Dinosaur Bone Light Crossbow']);
    expect(parseTroveJson([older, newer]).rows.map(row => row.itemName)).toEqual(['Dinosaur Bone Light Crossbow']);
  });

  it('says why when there\'s nothing to read, or more than one server', () => {
    expect(() => parseTroveJson([])).toThrowError(TroveJsonError);
    expect(() => parseTroveJson([{ name: 'account.json', path: '', text: 'not json' }]))
      .toThrowError('account.json isn\'t a Trove file the planner can read.');
    const cormyr = file('Denthalia-9-inventory.json', { Name: 'Denthalia', Server: 'Cormyr', Inventory: [] });
    expect(() => parseTroveJson([inventory('Khalarim', []), cormyr]))
      .toThrowError('Those files come from 2 servers (Cormyr, Thrane). Choose one server\'s folder.');
  });

  it('normalizes names as the CSV import does', () => {
    const result = parseTroveJson([inventory('Khalarim', [{ Container: 'Inventory', Tab: 2, Name: '+6Drow Scimitar' }])]);

    expect(result.rows[0].itemName).toBe('Drow Scimitar');
  });
});

describe('equippedSlot', () => {
  it('names the one slot an item can go in', () => {
    expect(equippedSlot(crossbow)).toBe('Main Hand');
  });

  it('tells which finger a ring is on from its Tab', () => {
    expect(equippedSlot({ ...ringOnSecondFinger, Tab: 2 })).toBe('First Finger');
    expect(equippedSlot(ringOnSecondFinger)).toBe('Second Finger');
  });

  it('lists the choices when Tab doesn\'t say', () => {
    expect(equippedSlot({ ...ringOnSecondFinger, Tab: 99 })).toBe('First Finger or Second Finger');
  });
});

describe('isTroveSnapshotName', () => {
  it('knows Trove\'s file names', () => {
    expect(isTroveSnapshotName('account.json')).toBe(true);
    expect(isTroveSnapshotName('Gargret Kilmalk-149463212638389773-bank.json')).toBe(true);
    expect(isTroveSnapshotName('Khalarim-149463212636108727-inventory.json')).toBe(true);
    expect(isTroveSnapshotName('TroveExport.Inventory.csv')).toBe(false);
    expect(isTroveSnapshotName('settings.json')).toBe(false);
  });
});
