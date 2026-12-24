import { UserItemLocationTooltipPipe } from './user-item-location-tooltip.pipe';

describe('UserItemLocationTooltipPipe', () => {
  const pipe = new UserItemLocationTooltipPipe();

  it('lists each location on its own line', () => {
    expect(pipe.transform([
      { character: 'Khalarim', location: 'Inventory', tab: '6' },
      { character: '-', location: 'SharedBank', tab: '' },
    ])).toBe('Khalarim: Inventory (Tab: 6)\nShared bank');
  });

  it('adds a count above one, and marks character-bound copies', () => {
    expect(pipe.transform([
      { character: 'Khalarim', location: 'Inventory', tab: '6', quantity: 3, binding: 'BtC' },
      { character: '-', location: 'SharedBank', tab: 'Main', quantity: 1, binding: 'BtA' },
    ])).toBe('Khalarim: Inventory (Tab: 6) ×3 · BtC\nShared bank (Tab: Main)');
  });

  it('says a worn copy is being worn, and in which slot', () => {
    expect(pipe.transform([
      { character: 'Gargret Kilmalk', location: 'Equipped', tab: '', slot: 'Second Finger', binding: 'BtA' },
      { character: 'Khalarim', location: 'Equipped', tab: '' },
    ])).toBe('Gargret Kilmalk: wearing it (Second Finger)\nKhalarim: wearing it');
  });

  it('is empty with nowhere to list', () => {
    expect(pipe.transform(undefined)).toBe('');
    expect(pipe.transform([])).toBe('');
  });
});
