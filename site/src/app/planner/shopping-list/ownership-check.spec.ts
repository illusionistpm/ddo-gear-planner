import { buildOwnershipCheck } from './ownership-check';
import type { ShoppingEntry } from './shopping-list-types';
import { acquirePatch } from './shopping-list-view-model';

function entry(init: Partial<ShoppingEntry> & { key: string }): ShoppingEntry {
  return {
    kind: 'gear', identity: init.key, label: init.key, system: null, ml: 0, sources: [], sourceInherited: false,
    rare: false, artifact: false, wikiUrl: null, troveName: null, parentKey: null, details: [], ...init,
  };
}

const helm = entry({ key: 'g|Helm|Helm', label: 'Helm' });
const ruby = entry({ key: 'a|Helm|Red#1|Ruby', kind: 'augment', label: 'Ruby', parentKey: helm.key, troveName: 'Ruby' });
const ring = entry({ key: 'g|Ring2|Ring', label: 'Ring', troveName: 'Ring' });
const stray = entry({ key: 'f|weapon|Filigree|n#1', kind: 'filigree', label: 'Filigree', parentKey: 'g|Weapon|Gone' });
const trove = { locationsFor: (name: string) => name === 'Ruby' ? [{ character: 'Ana', location: 'Bank', tab: '' }] : undefined };

describe('buildOwnershipCheck', () => {
  it('lists each gear slot with what goes into its item, and anything without one last', () => {
    const check = buildOwnershipCheck([helm, ruby, ring, stray], {}, trove);

    expect(check.groups.map(group => [group.slot, group.rows.map(row => row.label)])).toEqual([
      ['Helm', ['Helm', 'Ruby']], ['Ring 2', ['Ring']], ['Other', ['Filigree']],
    ]);
    expect(check.groups[0].rows.map(row => row.kindLabel)).toEqual([null, 'Augment']);
  });

  it('counts the trove as got unless unticked, and says where it is', () => {
    const check = buildOwnershipCheck([helm, ruby, ring], {}, trove);
    expect(check.groups[0].rows[1]).toEqual(expect.objectContaining({ got: true, ownedLocations: [expect.objectContaining({ character: 'Ana' })] }));
    expect(check.got).toBe(1);

    const unticked = buildOwnershipCheck([helm, ruby, ring], { [ruby.key]: 0, [ring.key]: 1 }, trove);
    expect(unticked.groups[0].rows[1].got).toBe(false);
    expect(unticked.got).toBe(1);
    expect(unticked.total).toBe(3);
  });
});

describe('acquirePatch', () => {
  it('stores only what differs from the trove', () => {
    const entries = [helm, ruby];
    expect(acquirePatch([helm.key, ruby.key], true, entries, {}, trove)).toEqual({ [helm.key]: 1 });
    expect(acquirePatch([helm.key, ruby.key], false, entries, { [helm.key]: 1 }, trove)).toEqual({ [helm.key]: null, [ruby.key]: 0 });
  });
});
