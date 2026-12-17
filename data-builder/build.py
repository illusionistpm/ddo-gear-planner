from download_wiki_pages import download_wiki_pages, clear_wiki_snapshot
from parse_set_page import parse_set_page
from parse_item_augment_page import parse_item_augment_page
from parse_items import parse_items
from parse_minor_artifacts import parse_minor_artifacts
from parse_filigree import parse_filigree
from parse_essence_crafting import parse_essence_crafting
from parse_item_bonuses import parse_item_bonuses
from build_affix_groups import build_affix_groups
from build_crafting import build_crafting
from build_synonyms import build_synonyms
from build_url_codec_dictionary import build_url_codec_dictionary
from affix_descriptions import write_affix_descriptions
from provenance_io import start_tooltip_capture
from get_data_stats import get_data_stats, diff_data_stats, get_data_stats_description, check_stats_thresholds, get_unresolved_sources_in_data
from validate_data import audit_data
from build_problems import describe_problems, post_to_discord
import argparse
from get_output_path import get_output_path
from get_snapshot_path import get_snapshot_path
from parse_item_types import parse_item_types
from parse_quests import parse_quests
import subprocess
import sys
import os
from datetime import datetime, timezone

from write_json import write_json
from write_preview import write_preview

DATA_BUILDER_DIR = os.path.dirname(os.path.abspath(__file__))


def ensure_data_builder_cwd():
    os.chdir(DATA_BUILDER_DIR)


def write_build_info():
    write_json({
        'builtAt': datetime.now(timezone.utc).isoformat(timespec='seconds')
    }, 'build-info')


class BuildFailed(SystemExit):
    """A build that stopped on purpose, with the reason to report."""
    def __init__(self, reason, details=(), code=1):
        super().__init__(code)
        self.reason = reason
        self.details = list(details)


def fail(reason, details=(), code=1):
    print(reason)
    for detail in details:
        print(f" - {detail}")
    raise BuildFailed(reason, details, code)


def build_data(clearSnapshot, previewDir=None, offline=False):
    """Build data/ and return its problems (see build_problems)."""
    ensure_data_builder_cwd()

    if offline and not os.path.isdir(get_snapshot_path()):
        fail(f"--offline needs the committed wiki snapshot, and '{get_snapshot_path()}' doesn't exist.")

    # Run unit tests first; fail the build if tests fail.
    try:
        print('Running unit tests...')
        tests_dir = os.path.join(DATA_BUILDER_DIR, 'tests')
        test_env = os.environ.copy()
        test_env.pop('DDO_AFFIX_PROVENANCE', None)
        # The committed-data checks run in PR Checks. Here they'd judge the
        # previous build's data, and an unresolved source - a new vendor or
        # event the wiki added - would stop every later update.
        result = subprocess.run([sys.executable, '-m', 'pytest', tests_dir, '-q', '-m', 'not committed_data'], env=test_env)
        if result.returncode != 0:
            fail('Data builder unit tests failed. Aborting data build.', code=result.returncode)
        print('Unit tests passed.')
    except FileNotFoundError:
        # If pytest isn't available, surface a clear error
        print('pytest not found in environment. Ensure dependencies are installed.')
        raise

    oldStats = get_data_stats()
    # Warnings already in the data aren't reported again; only the ones this
    # build adds.
    oldIssues = audit_data()

    if offline:
        print('#### Offline: building from the committed wiki snapshot')
    else:
        if clearSnapshot:
            clear_wiki_snapshot()

        download_wiki_pages()

        print('#### Download complete. Beginning data build')
    print(f"### Writing to '{get_output_path()}")
    # Every file written from here on hands its affixes' wiki tooltips to
    # write_affix_descriptions, which runs once they all have.
    start_tooltip_capture()
    build_synonyms()

    parse_essence_crafting()
    build_affix_groups()

    parse_set_page()
    parse_quests()

    # some crafting depends on the existence of sets
    # make sure to process crafting loop after sets
    build_crafting()

    parse_item_augment_page()
    parse_items()
    parse_minor_artifacts()
    # after parse_quests: generations resolve pack names against quests.json
    parse_filigree()

    parse_item_types()
    build_url_codec_dictionary()

    itemBonusWarnings = parse_item_bonuses()
    write_affix_descriptions()

    # builtAt records when the snapshot was fetched. An offline rebuild of the
    # same snapshot keeps it, so it reproduces data/ byte for byte.
    if not offline:
        write_build_info()

    newStats = get_data_stats()

    # Not failures: an unresolved source shows as free on the site until
    # source_packs.json names its pack.
    problems = describe_problems(oldIssues, audit_data(), get_unresolved_sources_in_data())

    # The Mythic Boost rules are written out in parse_item_bonuses; a change
    # to the page they came from, or a Reaper bonus it can't place, needs a
    # person to look.
    if itemBonusWarnings:
        problems.append('Item bonuses to check (data-builder/parse_item_bonuses.py):\n'
                        + ''.join(f" - {warning}\n" for warning in itemBonusWarnings))
    for problem in problems:
        print(problem)

    # Before the threshold check, so a build it aborts still leaves its
    # output to inspect.
    if previewDir:
        description = get_data_stats_description(newStats, diff_data_stats(newStats, oldStats))
        description += ''.join(f"{problem}\n\n" for problem in problems)
        write_preview(previewDir, description)

    thresholdViolations = check_stats_thresholds(newStats, oldStats)
    if thresholdViolations:
        fail('Data stats dropped more than 10% since the previous build. Aborting data build; '
             'if the drop is expected, investigate the parser output before re-running.',
             thresholdViolations)

    return problems


def write_failed_preview(previewDir, failure):
    """A preview for a branch run whose build raised before writing its own.

    A parser that a wiki edit breaks raises before build_data writes the
    preview, which would leave the run with no artifact - and the changed
    snapshot page the fix has to be written against exists only on the
    runner. This publishes the pages downloaded so far, with the failure.
    """
    if not previewDir or os.path.exists(os.path.join(previewDir, 'summary.md')):
        return
    try:
        write_preview(previewDir, f"**The build failed** - the data files are as far as it got.\n\n```\n{failure}\n```",
                      title='Data preview (build failed)')
    except Exception as e:
        # Never mask the build's own failure.
        print(f'Could not write the failed build\'s preview: {type(e).__name__}: {e}', file=sys.stderr)


def run(clearSnapshot, discordURL, previewDir=None, offline=False):
    """build_data, posting to Discord only when something is wrong.

    The caller decides whether a run posts: the Data Auto Updater passes a
    webhook only on master, whose runs also write a preview, so that a failed
    nightly leaves its downloaded pages for the fix.
    """
    try:
        problems = build_data(clearSnapshot, previewDir, offline=offline)
    except BuildFailed as e:
        write_failed_preview(previewDir, '\n'.join([e.reason, *(f" - {d}" for d in e.details)]))
        if discordURL:
            post_to_discord(discordURL, 'Data build failed', ['\n'.join([e.reason, *(f" - {d}" for d in e.details)])])
        raise
    except Exception as e:
        write_failed_preview(previewDir, f"{type(e).__name__}: {e}")
        if discordURL:
            post_to_discord(discordURL, 'Data build failed', [f"{type(e).__name__}: {e}"])
        raise

    if problems and discordURL:
        post_to_discord(discordURL, 'Data build has problems', problems)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--clear-snapshot', default=False, action='store_true',
                      help='delete wiki-snapshot/ and download every page again')
    mode.add_argument('--offline', default=False, action='store_true',
                      help='build from the committed wiki-snapshot/ without contacting the wiki')
    parser.add_argument('--discord', help='webhook to post to when the build fails or has problems')
    parser.add_argument('--preview-dir', help='write the build output, a diff and a summary here')
    args = parser.parse_args()

    # build_data changes into data-builder/, so resolve this first.
    previewDir = os.path.abspath(args.preview_dir) if args.preview_dir else None
    run(args.clear_snapshot, args.discord, previewDir, offline=args.offline)
