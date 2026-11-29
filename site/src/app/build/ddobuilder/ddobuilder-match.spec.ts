import { bestMatch, matchWords } from './ddobuilder-match';

const candidate = (name: string, affixWords = '') => ({
  value: name,
  nameWords: matchWords(name),
  allWords: new Set([...matchWords(name), ...matchWords(affixWords)]),
});

describe('DDOBuilder name matching', () => {
  it('reduces names to their words and numbers', () => {
    expect([...matchWords('+2 Festive Wisdom')]).toEqual(['2', 'festive', 'wisdom']);
    expect([...matchWords('Ruby of Acid (6d6)')]).toEqual(['ruby', 'acid', '6', 'd6']);
    expect([...matchWords('Insightful Strength 35.0')]).toEqual(['insight', 'strength', '35']);
    expect([...matchWords('Shattered Device: +3 PRR')]).toEqual(['shattered', 'device', '3', 'physical', 'resistance', 'rating']);
  });

  it('finds the planner name sharing the most words', () => {
    const candidates = [candidate('Diamond of Festive Wisdom +2'), candidate('Diamond of Wisdom +2')];
    expect(bestMatch('+2 Festive Wisdom', candidates)?.value).toBe('Diamond of Festive Wisdom +2');
  });

  it('lets an affix explain a word the name leaves out', () => {
    expect(bestMatch('Topaz of Deadly 11', [candidate('Topaz of Damage +11', 'Deadly 11 Competence')])?.value)
      .toBe('Topaz of Damage +11');
  });

  it('refuses a candidate missing a word the query has, rather than a near miss', () => {
    expect(bestMatch('Sapphire of Negative Healing Amplification 57', [candidate('Sapphire of Healing Amplification +57')]))
      .toBeNull();
  });

  it('accepts a missing word the caller expects to be missing', () => {
    expect(bestMatch('Horn: Fossilized Amber', [candidate('Fossilized Amber')], new Set(['horn']))?.value)
      .toBe('Fossilized Amber');
  });

  it('needs half the words in common', () => {
    expect(bestMatch('Ruby of Electric Damage 4', [candidate('Ruby of Acid (4d6)')])).toBeNull();
  });
});
