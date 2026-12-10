import { splitIntoColumns } from './crafting-columns';

describe('splitIntoColumns', () => {
  it('keeps the cards in order, down each column then across', () => {
    expect(splitIntoColumns([2, 2, 2, 2], 2)).toEqual([[0, 1], [2, 3]]);
  });

  it('balances the columns as well as order allows', () => {
    // A tall card first gets a column of its own; the short ones share the rest.
    expect(splitIntoColumns([10, 2, 3, 2, 5, 1], 3)).toEqual([[0], [1, 2, 3], [4, 5]]);
  });

  it('uses every column, even when one card is taller than the rest put together', () => {
    expect(splitIntoColumns([20, 2, 2, 2, 2, 2, 2], 4)).toEqual([[0], [1, 2], [3, 4], [5, 6]]);
  });

  it('pads with empty columns when there are fewer cards than columns', () => {
    expect(splitIntoColumns([3, 1], 4)).toEqual([[0], [1], [], []]);
  });

  it('puts everything in one column when only one fits', () => {
    expect(splitIntoColumns([3, 1, 2], 1)).toEqual([[0, 1, 2]]);
  });

  it('treats a column count below one as one', () => {
    expect(splitIntoColumns([3, 1], 0)).toEqual([[0, 1]]);
  });

  it('handles no cards', () => {
    expect(splitIntoColumns([], 3)).toEqual([[], [], []]);
  });

  it('takes half-row weights exactly', () => {
    expect(splitIntoColumns([2.5, 2.5, 5], 2)).toEqual([[0, 1], [2]]);
  });
});
