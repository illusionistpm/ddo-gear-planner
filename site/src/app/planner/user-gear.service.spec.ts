import { TestBed } from '@angular/core/testing';

import { QueryParamsService } from '../build/query-params.service';
import { TroveRow, TroveWornItem } from './trove-json';
import { troveNameKey, UserGearService } from './user-gear.service';

const STORAGE_KEY = 'ddo-user-gear';

const HEADER = 'SubscriptionHash,Character,Location,Tab,Name,Quantity,Binding';

function csv(...rows: string[]): string {
  return [HEADER, ...rows].join('\r\n');
}

describe('UserGearService', () => {
  let service: UserGearService;
  const valid = new Set(['dinosaur bone light crossbow', 'celestial sapphire ring', 'drow scimitar']);

  const clearStorage = () => {
    for (const key of [STORAGE_KEY, 'ddo-user-gear-characters', 'ddo-user-gear-count-worn-elsewhere',
      'ddo-user-gear-worn']) {
      localStorage.removeItem(key);
    }
  };

  beforeEach(() => {
    clearStorage();
    TestBed.configureTestingModule({});
    service = TestBed.inject(UserGearService);
  });

  afterEach(clearStorage);

  describe('importFromTroveCsv', () => {
    it('keeps known items with where each copy is, quoted or not', () => {
      const count = service.importFromTroveCsv(csv(
        'HASH,-,SharedBank,Main,"Dinosaur Bone Light Crossbow",1,BtA',
        'HASH,Khalarim,Inventory,6,Celestial Sapphire Ring,1,BtA',
      ), valid);

      expect(count).toEqual({ items: 2, augments: 0 });
      expect(service.getItemLocations('Dinosaur Bone Light Crossbow'))
        .toEqual([{ character: '-', account: 'HASH', location: 'SharedBank', tab: 'Main', quantity: 1, binding: 'BtA' }]);
      expect(service.getItemLocations('Celestial Sapphire Ring'))
        .toEqual([{ character: 'Khalarim', account: 'HASH', location: 'Inventory', tab: '6', quantity: 1, binding: 'BtA' }]);
    });

    it('reads how many copies each spot holds, and leaves unbound copies unmarked', () => {
      service.importFromTroveCsv(csv('HASH,Khalarim,Inventory,6,Drow Scimitar,3,None'), valid);

      expect(service.getItemLocations('Drow Scimitar'))
        .toEqual([{ character: 'Khalarim', account: 'HASH', location: 'Inventory', tab: '6', quantity: 3 }]);
    });

    it('reads an export without the Quantity and Binding columns', () => {
      service.importFromTroveCsv(['SubscriptionHash,Character,Location,Tab,Name', 'HASH,A,Bank,Main,Drow Scimitar']
        .join('\n'), valid);

      expect(service.getItemLocations('Drow Scimitar')).toEqual([{ character: 'A', account: 'HASH', location: 'Bank', tab: 'Main' }]);
    });

    it('drops names that aren\'t known items, and the header', () => {
      const count = service.importFromTroveCsv(csv('HASH,Khalarim,Inventory,6,Diamond of Heal +20,1,None'), valid);

      expect(count).toEqual({ items: 0, augments: 0 });
      expect(service.hasItem('Diamond of Heal +20')).toBe(false);
      expect(service.hasItem('Name')).toBe(false);
    });

    it('collects every location of a name, matching case-insensitively, and counts rows kept', () => {
      const count = service.importFromTroveCsv(csv(
        'HASH,Khalarim,Inventory,Main,Celestial Sapphire Ring,1,BtA',
        'HASH,-,SharedBank,Main,"celestial sapphire ring",1,BtA',
      ), valid);

      expect(count).toEqual({ items: 2, augments: 0 });
      expect(service.hasItem('CELESTIAL SAPPHIRE RING')).toBe(true);
      expect(service.getItemLocations('Celestial Sapphire Ring')?.map(location => location.character))
        .toEqual(['Khalarim', '-']);
    });

    it('keeps augments too when given their names, counting them apart', () => {
      const count = service.importFromTroveCsv(csv(
        'HASH,Khalarim,Inventory,6,Diamond of Heal +20,2,None',
        'HASH,Khalarim,Inventory,6,Drow Scimitar,1,BtA',
      ), valid, new Set(['diamond of heal +20']));

      expect(count).toEqual({ items: 1, augments: 1 });
      expect(service.getItemLocations('Diamond of Heal +20'))
        .toEqual([{ character: 'Khalarim', account: 'HASH', location: 'Inventory', tab: '6', quantity: 2 }]);
    });

    it('matches names however their spaces are doubled', () => {
      service.importFromTroveCsv(csv('HASH,A,Bank,Main,Spines of the Manticore:  Reflex (Rare),1,None'), valid,
        new Set([troveNameKey('Spines of the Manticore: Reflex (Rare)')]));

      expect(service.hasItem('Spines of the Manticore: Reflex (Rare)')).toBe(true);
    });

    it('reads a +N Drow item as its base name', () => {
      service.importFromTroveCsv(csv('HASH,Khalarim,Inventory,Main,+6Drow Scimitar,1,BtA'), valid);

      expect(service.hasItem('Drow Scimitar')).toBe(true);
    });

    it('skips lines with too few fields', () => {
      expect(service.importFromTroveCsv('just,three,fields\n\n', valid)).toEqual({ items: 0, augments: 0 });
    });

    it('replaces what an earlier import loaded', () => {
      service.importFromTroveCsv(csv('HASH,A,Bank,Main,Drow Scimitar,1,BtA'), valid);
      service.importFromTroveCsv(csv('HASH,A,Bank,Main,Celestial Sapphire Ring,1,BtA'), valid);

      expect(service.hasItem('Drow Scimitar')).toBe(false);
      expect(service.hasItem('Celestial Sapphire Ring')).toBe(true);
    });
  });

  it('announces each import and clear', () => {
    let changes = 0;
    service.userItemsChanged$.subscribe(() => changes++);

    service.importFromTroveCsv(csv('HASH,A,Bank,Main,Drow Scimitar,1,BtA'), valid);
    service.clear();

    expect(changes).toBe(2);
  });

  describe('building for one character', () => {
    // Khalarim and Gargret on one account, Denthalia on another; a shared bank; a ring worn by Gargret.
    const rows = csv(
      'HASH,Khalarim,Inventory,6,Drow Scimitar,1,BtC',
      'HASH,Gargret,Bank,Main,Celestial Sapphire Ring,1,BtC',
      'HASH,-,SharedBank,Main,Dinosaur Bone Light Crossbow,1,BtA',
      'OTHER,Denthalia,Bank,Main,Dinosaur Bone Light Crossbow,1,None',
    );
    const worn = (character: string, binding?: string): TroveRow => ({
      itemName: 'Celestial Sapphire Ring',
      location: { character, account: 'HASH', location: 'Equipped', tab: '', slot: 'First Finger', ...(binding ? { binding } : {}) }
    });

    const characters = [{ name: 'Gargret', account: 'HASH', server: 'Thrane' }, { name: 'Khalarim', account: 'HASH', server: 'Thrane' }];

    it('lists the characters the import names, without the shared banks', () => {
      service.importFromTroveCsv(rows, valid);

      expect(service.getCharacters()).toEqual([
        { name: 'Denthalia', account: 'OTHER' }, { name: 'Gargret', account: 'HASH' }, { name: 'Khalarim', account: 'HASH' },
      ]);
    });

    it('counts every copy until a character is chosen', () => {
      service.importFromTroveCsv(rows, valid);

      expect(service.hasItem('Celestial Sapphire Ring')).toBe(true);
      expect(service.getItemLocations('Dinosaur Bone Light Crossbow')?.length).toBe(2);
    });

    it('then leaves out gear bound to another character, and gear on another account', () => {
      service.importFromTroveCsv(rows, valid);
      service.setBuildingFor({ name: 'Khalarim', account: 'HASH' });

      expect(service.hasItem('Drow Scimitar')).toBe(true);
      expect(service.hasItem('Celestial Sapphire Ring')).toBe(false);
      expect(service.getItemLocations('Dinosaur Bone Light Crossbow')?.map(l => l.character)).toEqual(['-']);
      service.setBuildingFor(null);
      expect(service.getItemLocations('Celestial Sapphire Ring')?.length).toBe(1);
    });

    it('counts gear another character wears unless told not to, but never their bound gear', () => {
      service.importRows([worn('Gargret')], valid, new Set(), characters);
      service.setBuildingFor({ name: 'Khalarim', account: 'HASH' });
      expect(service.knowsWornGear).toBe(true);
      expect(service.hasItem('Celestial Sapphire Ring')).toBe(true);

      service.setCountWornElsewhere(false);
      expect(service.hasItem('Celestial Sapphire Ring')).toBe(false);

      service.setBuildingFor({ name: 'Gargret', account: 'HASH' });
      expect(service.hasItem('Celestial Sapphire Ring')).toBe(true);

      service.setCountWornElsewhere(true);
      service.importRows([worn('Gargret', 'BtC')], valid, new Set(), characters);
      service.setBuildingFor({ name: 'Khalarim', account: 'HASH' });
      expect(service.hasItem('Celestial Sapphire Ring')).toBe(false);
    });

    it('announces each choice, keeping the worn gear switch for the next visit', () => {
      service.importFromTroveCsv(rows, valid);
      let changes = 0;
      service.userItemsChanged$.subscribe(() => changes++);
      service.setBuildingFor({ name: 'Khalarim', account: 'HASH' });
      service.setBuildingFor({ name: 'Khalarim', account: 'HASH' });
      service.setCountWornElsewhere(false);

      const fresh = new UserGearService(TestBed.inject(QueryParamsService));
      fresh.loadFromStorage();
      expect(changes).toBe(2);
      expect(fresh.getCountWornElsewhere()).toBe(false);
    });

    describe('as part of the build', () => {
      let queryParams: QueryParamsService;
      const load = (params: Record<string, string>) => queryParams.applyDecodedBuildParams(params);

      beforeEach(() => {
        queryParams = TestBed.inject(QueryParamsService);
        load({});
      });

      it('puts the name and server in the build, never the account', () => {
        service.importRows([worn('Gargret')], valid, new Set(), characters);
        queryParams.holdingUrl(() => service.setBuildingFor(characters[1]));
        expect(queryParams.getCombinedParams()).toEqual({ character: 'Khalarim', server: 'Thrane' });

        queryParams.holdingUrl(() => service.setBuildingFor(null));
        expect(queryParams.getCombinedParams()).toEqual({});
      });

      it('follows the build loaded, and a build for no one counts every copy', () => {
        service.importRows([worn('Gargret', 'BtC')], valid, new Set(), characters);

        load({ character: 'Khalarim', server: 'Thrane' });
        expect(service.hasItem('Celestial Sapphire Ring')).toBe(false);
        load({ character: 'Gargret', server: 'Thrane' });
        expect(service.hasItem('Celestial Sapphire Ring')).toBe(true);
        load({});
        expect(service.getBuildingFor()).toBeNull();
        expect(service.hasItem('Celestial Sapphire Ring')).toBe(true);
      });

      it('keeps a character the Trove data lacks, and matches them once it has them', () => {
        load({ character: 'Khalarim', server: 'Thrane' });
        service.importRows([worn('Gargret', 'BtC')], valid, new Set(), [characters[0]]);
        expect(service.getBuildingForCharacter()).toBeNull();
        expect(service.hasItem('Celestial Sapphire Ring')).toBe(true);

        service.importRows([worn('Gargret', 'BtC')], valid, new Set(), characters);
        expect(service.getBuildingForCharacter()).toEqual(characters[1]);
        expect(service.hasItem('Celestial Sapphire Ring')).toBe(false);

        service.clear();
        expect(service.getCharacters()).toEqual([]);
        expect(queryParams.getCombinedParams()).toEqual({ character: 'Khalarim', server: 'Thrane' });
      });

      it('tells characters of one name on two servers apart, and matches by name when a server isn\'t known', () => {
        const namesakes = [{ name: 'Khalarim', account: 'A1', server: 'Thrane' }, { name: 'Khalarim', account: 'A2', server: 'Cormyr' }];
        service.importRows([], valid, new Set(), namesakes);
        load({ character: 'Khalarim', server: 'Cormyr' });
        expect(service.getBuildingForCharacter()).toEqual(namesakes[1]);
        load({ character: 'Khalarim', server: 'Shadowdale' });
        expect(service.getBuildingForCharacter()).toBeNull();

        service.importFromTroveCsv(rows, valid);
        expect(service.getBuildingForCharacter()).toEqual({ name: 'Khalarim', account: 'HASH' });
      });
    });
  });

  describe('the last import', () => {
    afterEach(() => localStorage.removeItem('ddo-user-gear-import'));

    it('records the file, its counts and when, and keeps them for the next visit', () => {
      service.recordImport('TroveExport.csv', { items: 12, augments: 3 }, new Date('2026-11-20T10:00:00Z'));

      const fresh = new UserGearService(TestBed.inject(QueryParamsService));
      fresh.loadFromStorage();
      expect(fresh.getImportInfo()).toEqual({ fileName: 'TroveExport.csv', items: 12, augments: 3, loadedAt: '2026-11-20T10:00:00.000Z' });
    });

    it('forgets it on Clear', () => {
      service.recordImport('TroveExport.csv', { items: 1, augments: 0 });
      service.clear();

      expect(service.getImportInfo()).toBeNull();
      expect(localStorage.getItem('ddo-user-gear-import')).toBeNull();
    });
  });

  describe('storage', () => {
    it('persists an import and loads it into a fresh service', () => {
      service.importFromTroveCsv(csv('HASH,A,Bank,Main,Drow Scimitar,1,BtA'), valid);

      const stored = [{ character: 'A', account: 'HASH', location: 'Bank', tab: 'Main', quantity: 1, binding: 'BtA' }];
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual([{ itemName: 'Drow Scimitar', locations: stored }]);

      const fresh = new UserGearService(TestBed.inject(QueryParamsService));
      fresh.loadFromStorage();
      expect(fresh.getItemLocations('drow scimitar')).toEqual(stored);
    });

    it('keeps an import for the visit when storage is full', () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });

      expect(() => service.importFromTroveCsv(csv('HASH,A,Bank,Main,Drow Scimitar,1,BtA'), valid)).not.toThrow();
      expect(service.hasItem('Drow Scimitar')).toBe(true);
    });

    it('ignores corrupt storage', () => {
      localStorage.setItem(STORAGE_KEY, '{not json');
      const fresh = new UserGearService(TestBed.inject(QueryParamsService));

      expect(() => fresh.loadFromStorage()).not.toThrow();
      expect(fresh.hasItem('Drow Scimitar')).toBe(false);
    });

    it('keeps what each character wears until a CSV import, which doesn\'t say', () => {
      const worn: TroveWornItem[] = [
        { character: 'Khalarim', account: 'HASH', slot: 'Head', name: 'Helm', augments: [], filigrees: [] },
        { character: 'Gargret', account: 'HASH', slot: 'Feet', name: 'Boots', augments: [], filigrees: [] }
      ];
      const characters = [{ name: 'Gargret', account: 'HASH' }, { name: 'Khalarim', account: 'HASH' }, { name: 'Idle', account: 'HASH' }];
      service.importRows([], new Set(), new Set(), characters, worn);

      const fresh = new UserGearService(TestBed.inject(QueryParamsService));
      fresh.loadFromStorage();
      expect(fresh.getWornItems({ name: 'Khalarim', account: 'HASH' })).toEqual([worn[0]]);
      expect(fresh.getCharactersWithWornGear().map(c => c.name)).toEqual(['Gargret', 'Khalarim']);

      fresh.importFromTroveCsv(csv('HASH,A,Bank,Main,Drow Scimitar,1,BtA'), valid);
      expect(fresh.getWornItems({ name: 'Khalarim', account: 'HASH' })).toEqual([]);
      expect(localStorage.getItem('ddo-user-gear-worn')).toBeNull();
    });

    it('forgets everything on clear', () => {
      service.importFromTroveCsv(csv('HASH,A,Bank,Main,Drow Scimitar,1,BtA'), valid);
      service.clear();

      expect(service.hasItem('Drow Scimitar')).toBe(false);
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    });
  });
});
