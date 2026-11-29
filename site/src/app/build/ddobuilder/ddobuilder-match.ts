/**
 * Finds the planner's counterpart of a DDOBuilder augment or filigree by its
 * words. The two tools name most things alike but not quite: DDOBuilder's
 * "Claw: +35 Physical Resistance Rating" is the planner's "Claw: Physical
 * Resistance Rating", its "+2 Festive Wisdom" the planner's "Diamond of Festive
 * Wisdom +2", its "Ruby of Acid Damage" at 6d6 the planner's "Ruby of Acid (6d6)".
 *
 * A candidate scores the overlap of its name's words with the query's (Jaccard),
 * and is ruled out when the query has a word that neither its name nor its
 * affixes have: "Sapphire of Negative Healing Amplification" must not become
 * "Sapphire of Healing Amplification" just because the planner lacks the
 * negative one. Numbers are exempt from that rule (DDOBuilder writes values
 * the planner's names leave out), and so are words the caller says are
 * expected to be missing (the slot's own name, "Horn" in "Horn: Fossilized Amber").
 */

const STOP_WORDS: ReadonlySet<string> = new Set(['of', 'the', 'a', 'an', 'and', 'to', 'with', 'slot', 'set', 'augment', 'damage', 'bonus']);
const STEMS: Readonly<Record<string, string>> = { insightful: 'insight' };
/** Abbreviations DDOBuilder uses where the planner spells the words out. */
const EXPANSIONS: Readonly<Record<string, readonly string[]>> = {
  prr: ['physical', 'resistance', 'rating'],
  mrr: ['magical', 'resistance', 'rating'],
};

/**
 * The lower-cased words and numbers of `text`: "+2 Festive Wisdom" is {2, festive, wisdom};
 * "6d6" is {6, d6}; "PRR" is {physical, resistance, rating}.
 */
export function matchWords(text: string): Set<string> {
  const words = new Set<string>();
  const spaced = text.toLowerCase().replace(/(\d+)d(\d+)/g, '$1 d$2');
  for (let word of spaced.split(/[^a-z0-9.]+/)) {
    word = word.replace(/^\.+|\.+$/g, '').replace(/^(\d+)\.0+$/, '$1');
    if (word && !STOP_WORDS.has(word)) {
      for (const expanded of EXPANSIONS[word] ?? [STEMS[word] ?? word]) {
        words.add(expanded);
      }
    }
  }
  return words;
}

export interface MatchCandidate<T> {
  value: T;
  /** The words of the candidate's name, which the score compares. */
  nameWords: ReadonlySet<string>;
  /** Every word the candidate is known by - its name, affix names, values and bonus types. */
  allWords: ReadonlySet<string>;
  /** Added to the score: a nudge towards, say, the augment colour DDOBuilder put it in. */
  bias?: number;
}

export interface MatchResult<T> {
  value: T;
  score: number;
}

/** The lowest score that counts as a match: half the words in common. */
export const MATCH_THRESHOLD = 0.5;

export function bestMatch<T>(
  query: string,
  candidates: Iterable<MatchCandidate<T>>,
  allowedMissing: ReadonlySet<string> = new Set()
): MatchResult<T> | null {
  const queryWords = matchWords(query);
  if (!queryWords.size) {
    return null;
  }
  let best: MatchResult<T> | null = null;
  for (const candidate of candidates) {
    let shared = 0;
    for (const word of queryWords) {
      if (candidate.nameWords.has(word)) {
        shared++;
      }
    }
    const union = queryWords.size + candidate.nameWords.size - shared;
    const overlap = union ? shared / union : 0;
    if (overlap < 1 && hasUnexplainedWord(queryWords, candidate.allWords, allowedMissing)) {
      continue;
    }
    const score = overlap + (candidate.bias ?? 0);
    if (overlap >= MATCH_THRESHOLD && (!best || score > best.score)) {
      best = { value: candidate.value, score };
    }
  }
  return best;
}

function hasUnexplainedWord(queryWords: ReadonlySet<string>, known: ReadonlySet<string>, allowed: ReadonlySet<string>): boolean {
  for (const word of queryWords) {
    if (!/^\d/.test(word) && !known.has(word) && !allowed.has(word)) {
      return true;
    }
  }
  return false;
}
