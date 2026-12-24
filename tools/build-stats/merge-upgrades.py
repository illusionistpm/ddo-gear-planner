#!/usr/bin/env python3
"""Merges the reports of upgrade-swaps.spec.ts shards (UPGRADE_EVAL_SHARD=k/n) into one, printed as JSON.

Usage: python3 tools/build-stats/merge-upgrades.py shard-0.json shard-1.json ... > upgrades.json

Owner counts are summed per shard, so an owner whose builds fall in two shards counts twice there;
the per-build numbers are exact.
"""
import json
import sys
from collections import Counter


def add_counts(into, pairs):
    for key, count in pairs:
        into[key] += count


def main(paths):
    reports = [json.load(open(path)) for path in paths]
    merged = {'corpus': {}, 'tally': Counter(), 'byTrackedCount': {}, 'owners': Counter()}
    corpus = Counter()
    for report in reports:
        for key, value in report['corpus'].items():
            if key in ('total', 'decoded', 'finished'):
                corpus[key] = value
            else:
                corpus[key] += value
        merged['tally'].update(report['tally'])
        merged['owners'].update(report['owners'])
        for bucket, row in report['byTrackedCount'].items():
            into = merged['byTrackedCount'].setdefault(bucket, Counter())
            into.update(row)
    merged['corpus'] = dict(corpus)
    gains = sorted(g for report in reports for g in report['bestFreeGain']['values'])
    quantile = lambda q: round(gains[int(q * (len(gains) - 1))], 2) if gains else None
    merged['bestFreeGain'] = {'p25': quantile(0.25), 'median': quantile(0.5), 'p75': quantile(0.75)}
    for key in ('freeSinglesPerBuild', 'trackedNeedsPerBuild'):
        counts = Counter()
        for report in reports:
            counts.update({int(k): v for k, v in report[key].items()})
        merged[key] = dict(sorted(counts.items()))
    for key in ('buildsWithAFreeSwapInSlot', 'freeSinglesBySlot', 'improvedByBestFreeSingle', 'lostByBestTradeWhereNothingIsFree'):
        counts = Counter()
        for report in reports:
            add_counts(counts, report[key])
        merged[key] = counts.most_common(40)
    merged['examples'] = [example for report in reports for example in report['examples']]
    merged['tally'] = dict(merged['tally'])
    merged['owners'] = dict(merged['owners'])
    merged['byTrackedCount'] = {k: dict(v) for k, v in merged['byTrackedCount'].items()}
    json.dump(merged, sys.stdout, indent=1)


if __name__ == '__main__':
    main(sys.argv[1:])
