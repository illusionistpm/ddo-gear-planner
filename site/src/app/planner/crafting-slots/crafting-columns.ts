/**
 * Splits the crafting view's cards into columns, keeping their order: the
 * first column takes the first few cards, the next the few after, so the view
 * reads down each column and then across, as its DOM and tab order do.
 *
 * The columns come out as even as that order allows: the split with the least
 * sum of squared column heights, which spreads cards over every column (one
 * that only kept the tallest column down left columns empty beside a tall
 * Filigree). Every column has a card while there are enough cards; any left
 * over are empty, at the end.
 *
 * Heights are in the weights given - not rendered pixels, on purpose. A card's
 * weight is its slot count, which filling a slot doesn't change, so a card
 * never jumps to another column under the player's cursor; measured heights
 * moved every card after one whenever an augment's name wrapped or a filigree
 * went in. Cards move only when the weights or the column count do.
 *
 * Returns `columns` arrays of indexes into `weights`.
 */
export function splitIntoColumns(weights: readonly number[], columns: number): number[][] {
  const count = Math.max(1, Math.floor(columns));
  const used = Math.min(count, weights.length);
  const result: number[][] = [];
  if (used > 0) {
    const prefix = [0];
    for (const weight of weights) {
      prefix.push(prefix[prefix.length - 1] + weight);
    }
    const n = weights.length;
    // cost[j][i]: the least cost of the first i cards in j non-empty columns; from[j][i]: where the last one starts.
    const cost = Array.from({ length: used + 1 }, () => new Array<number>(n + 1).fill(Infinity));
    const from = Array.from({ length: used + 1 }, () => new Array<number>(n + 1).fill(0));
    cost[0][0] = 0;
    for (let j = 1; j <= used; j++) {
      for (let i = j; i <= n; i++) {
        for (let start = j - 1; start < i; start++) {
          const height = prefix[i] - prefix[start];
          const candidate = cost[j - 1][start] + height * height;
          if (candidate < cost[j][i]) {
            cost[j][i] = candidate;
            from[j][i] = start;
          }
        }
      }
    }
    let end = n;
    for (let j = used; j >= 1; j--) {
      const start = from[j][end];
      result.unshift(Array.from({ length: end - start }, (_, offset) => start + offset));
      end = start;
    }
  }
  while (result.length < count) {
    result.push([]);
  }
  return result;
}
