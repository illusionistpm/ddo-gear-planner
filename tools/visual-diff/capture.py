"""Capture deterministic screenshots of the planner for before/after CSS diffs.

    python capture.py shots/baseline                 # against ng serve --port 4300
    python capture.py shots/after --base-url http://localhost:4299
    python capture.py shots/after --viewport desktop # just the 1440px pass

Every scene loads a pinned build URL into a fresh browser context with
localStorage seeded (theme, active tab, onboarding) and animations off, then
drives the UI into one state, grows the viewport until no scrolling panel hides
anything, and takes a full-page screenshot - once per theme, per viewport. The
build lives entirely in the URL, so a pinned URL pins the content.

Three viewports, because the layout is genuinely different at each: the page
chrome restacks below 768px, and the two compact rails stop rendering below
992px. The phone pass is 360px - the narrowest width this app supports, rather
than a comfortable one above it - and emulates touch, or the (pointer: coarse)
rules that size tap targets would not apply.

Screenshots are only comparable on the same machine: font rasterisation and
GPU compositing differ elsewhere. Don't commit them as a baseline.
"""
import argparse
import json
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable
from urllib.parse import urlencode

from playwright.sync_api import Page, sync_playwright

@dataclass(frozen=True)
class Viewport:
    name: str
    width: int
    height: int
    touch: bool = False


VIEWPORTS = [
    Viewport('desktop', 1440, 900),
    Viewport('tablet', 768, 1024, touch=True),
    Viewport('mobile', 360, 800, touch=True),
]

# Set pieces from two sets (so set bonuses render), a slot left empty for the
# suggestions drawer, tracked affixes both covered and uncovered, a checklist
# (Bool) affix, and one non-gear entry.
RICH_BUILD = urlencode([
    ('Ring1', 'Black Pearl Ring'),
    ('Helm', 'Explorer of the Depths'),
    ('Goggles', 'Legendary Amethyst Loupe'),
    ('Bracers', 'Adamantine Bracers'),
    ('Armor', 'Chainmail of the First Snow'),
    ('Belt', 'Direwolf Belt'),
    ('tracked', 'Constitution'),
    ('tracked', 'Physical Sheltering'),
    ('tracked', 'Armor Class'),
    ('tracked', 'Fortification'),
    ('tracked', 'Wisdom'),
    ('tracked', 'Doublestrike'),
    ('tracked', 'Eversight'),
    ('nongear', json.dumps([{
        'id': '1', 'affixName': 'Constitution', 'bonusType': 'Insight',
        'kind': 'value', 'value': 2, 'label': 'Past life',
    }])),
])


# The rich build with augments in it, so the shopping list has crafting rows
# under its items, one augment the build needs twice, and one from the store.
SHOPPING_BUILD = RICH_BUILD + '&' + urlencode([
    ('craft_0_slot', 'Ring1'),
    ('craft_0_system', 'Blue Augment Slot'),
    ('craft_0_selected', 'Sapphire of Healing Amplification +50'),
    ('craft_1_slot', 'Ring1'),
    ('craft_1_system', 'Yellow Augment Slot'),
    ('craft_1_selected', 'Crystallized Drop of Tea'),
    ('craft_2_slot', 'Belt'),
    ('craft_2_system', 'Green Augment Slot'),
    ('craft_2_selected', 'Emerald of Arcane Empowerment'),
    ('craft_3_slot', 'Bracers'),
    ('craft_3_system', 'Green Augment Slot'),
    ('craft_3_selected', 'Emerald of Arcane Empowerment'),
])


def click(selector: str) -> Callable[[Page], None]:
    return lambda page: page.locator(selector).first.click()


def hover(selector: str) -> Callable[[Page], None]:
    return lambda page: page.locator(selector).first.hover()


def click_slot(slot: str) -> Callable[[Page], None]:
    return lambda page: (page.locator('app-equipment-slot-card')
                         .filter(has_text=slot).locator('.slot-select-button').first.click())


def open_shopping_list(page: Page) -> None:
    """The toolbar button, or on a phone the overflow menu's item."""
    button = page.locator('.shopping-list-open').first
    if button.is_visible():
        button.click()
    else:
        page.locator('.build-overflow-toggle').first.click()
        page.locator('.build-overflow-item', has_text='Shopping list').first.click()



def open_still_needed(page: Page) -> None:
    """A friend's still-needed page for the build on screen, its live socket
    pinned (worker/src/live.ts): the build as the planner encodes it (its
    URL's b=), and an owner who has shared nothing yet, so everything is
    listed - in an arranged order, so the page is seen to follow one."""
    page.wait_for_function("location.search.includes('b=')")
    blob = page.evaluate("new URLSearchParams(location.search).get('b')")
    message = json.dumps({
        'kind': 'list', 'name': 'Test Build', 'blob': blob, 'needed': None, 'route': {}, 'version': '2026-01-01T00:00:00.000Z',
        'order': {'packs': ['Sinister Secret of Saltmarsh', 'Hunter and Hunted', 'Fables of the Feywild', ''],
                  'quests': ['The Haunting of Saltmarsh', 'Saltmarsh']}})
    # Never connected to the server: the route answers for it.
    page.route_web_socket('**/api/build/s1/live', lambda ws: ws.send(message))
    page.goto(page.url.split('/?')[0] + '/still-needed/s1/test-build')
    page.wait_for_selector('.shopping-section')


def open_group_run(page: Page) -> None:
    """A group run's page, its live socket pinned (worker/src/live.ts): two
    characters sharing the build on screen, one of them having ticked part
    of it off, so rows carry both characters' chips, one struck through.
    Signed out, so it's the page as a friend with the link sees it."""
    page.wait_for_function("location.search.includes('b=')")
    blob = page.evaluate("new URLSearchParams(location.search).get('b')")

    def member(build_id: str, name: str, needed: object) -> dict:
        return {'buildId': build_id, 'characterName': name, 'list': {
            'name': 'Test Build', 'blob': blob, 'needed': needed, 'route': {}, 'order': None,
            'version': '2026-01-01T00:00:00.000Z'}}
    message = json.dumps({
        'kind': 'group', 'name': 'Saturday run', 'picks': {}, 'order': None, 'version': '2026-01-01T00:00:00.000Z',
        'members': [member('b1', 'Kira', None), member('b2', 'Thane', [])]})
    page.route_web_socket('**/api/groups/g1/live*', lambda ws: ws.send(message))
    page.goto(page.url.split('/?')[0] + '/list/g1#t=token')
    page.wait_for_selector('.shopping-member-chip')


@dataclass
class Scene:
    name: str
    build: str = RICH_BUILD
    tab: str = 'equipment'
    onboarding_done: bool = True
    steps: list[Callable[[Page], None]] = field(default_factory=list)


SCENES = [
    Scene('empty-onboarding', build='', onboarding_done=False),
    Scene('empty', build=''),
    Scene('equipment'),
    Scene('equipment-hover-affix', steps=[hover('app-gear-description .hover-helper')]),
    Scene('affixes-category', tab='affixes'),
    Scene('affixes-scarcity', tab='affixes', steps=[click('button:has-text("Scarcity")')]),
    Scene('affixes-hover-chip', tab='affixes', steps=[hover('button.tracked-bonus-chip')]),
    Scene('filters', steps=[click('.planner-filter-toggle')]),
    Scene('share-menu', steps=[click('button.build-action-button:has-text("Share")')]),
    Scene('slot-drawer', steps=[click_slot('Weapon')]),
    Scene('bonus-type-drawer', tab='affixes', steps=[click('button.tracked-bonus-chip')]),
    Scene('bonus-type-preview', tab='affixes',
          steps=[click('button.tracked-bonus-chip'), click('app-items-with-bonus-type .item-preview-link')]),
    Scene('set-drawer', steps=[click('.set-link')]),
    Scene('set-preview', steps=[click('.set-link'), click('app-items-in-set .item-preview-link')]),
    # Wide, the goal search is always there; on a phone it unfolds from its icon.
    Scene('goal-search', tab='affixes',
          steps=[click('.goals-bar-search-toggle:visible, .goals-bar-search input:visible')]),
    Scene('crafting-slots', build=SHOPPING_BUILD, steps=[click('.equipment-view-switch button:has-text("Crafting slots")')]),
    Scene('shopping-list', build=SHOPPING_BUILD, steps=[open_shopping_list]),
    Scene('shopping-list-share', build=SHOPPING_BUILD, steps=[open_shopping_list, click('app-own-list-actions .list-action')]),
    Scene('shopping-list-arrange', build=SHOPPING_BUILD, steps=[open_shopping_list, click('.shopping-list-arrange')]),
    Scene('still-needed', build=SHOPPING_BUILD, steps=[open_still_needed]),
    Scene('group-run', build=SHOPPING_BUILD, steps=[open_group_run]),
]

THEMES = ['light', 'dark']

# Runs before any app script on every page load.
SEED_SCRIPT = """
([theme, tab, onboardingDone]) => {
  localStorage.clear();
  localStorage.setItem('ddo-gear-planner-theme', theme);
  localStorage.setItem('ddo-gear-planner-active-tab', tab);
  localStorage.setItem('ddo-planner-onboarding-state-v1',
    JSON.stringify({ completed: onboardingDone, dismissed: onboardingDone }));
  // The scenes are the planner's: a bare '/' would otherwise open the start page.
  localStorage.setItem('ddo-gear-planner-open-planner-directly', '1');
  const kill = document.createElement('style');
  kill.textContent = '*, *::before, *::after { animation: none !important; transition: none !important;'
    + ' caret-color: transparent !important; }';
  document.addEventListener('DOMContentLoaded', () => document.head.appendChild(kill));
}
"""


def settle(page: Page) -> None:
    """Wait out network, fonts, and EquippedService's idle-callback warmup repaints."""
    page.wait_for_load_state('networkidle')
    page.evaluate('document.fonts.ready')
    # Both callbacks need a timeout: some views keep scheduling idle work, so a
    # bare requestIdleCallback may never fire.
    page.evaluate('new Promise(r => requestIdleCallback(() => requestIdleCallback(r, { timeout: 2000 }),'
                  ' { timeout: 2000 }))')
    page.wait_for_timeout(300)


# The page itself never scrolls: each planner panel, drawer and page body scrolls inside a
# box sized to the viewport, so full_page=True alone captures one screen of each and
# nothing below it. Returns how far the tallest such box overflows, skipping boxes that
# kept their height through the last resize (a fixed max-height that will never grow).
OVERFLOW_SCRIPT = """
() => {
  const seen = window.__visualDiffHeights ??= new WeakMap();
  let excess = 0;
  for (const el of document.querySelectorAll('*')) {
    if (!/(auto|scroll)/.test(getComputedStyle(el).overflowY) || !el.clientHeight) {
      continue;
    }
    const before = seen.get(el);
    seen.set(el, el.clientHeight);
    if (before === el.clientHeight) {
      continue;
    }
    excess = Math.max(excess, el.scrollHeight - el.clientHeight);
  }
  return excess;
}
"""

# Chromium refuses screenshots taller than this.
MAX_HEIGHT = 16000


def fit_viewport_to_content(page: Page) -> None:
    """Grow the viewport until no scrolling box has anything hidden below its fold."""
    for _ in range(5):
        excess = page.evaluate(OVERFLOW_SCRIPT)
        if excess <= 1:
            return
        size = page.viewport_size
        height = min(size['height'] + excess, MAX_HEIGHT)
        if height == size['height']:
            return
        page.set_viewport_size({'width': size['width'], 'height': height})
        page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))')
        page.wait_for_timeout(300)


def capture(out_dir: Path, base_url: str, only: set[str], viewports: list[Viewport]) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for scene in SCENES:
            if only and scene.name not in only:
                continue
            for viewport in viewports:
                for theme in THEMES:
                    context = browser.new_context(
                        viewport={'width': viewport.width, 'height': viewport.height},
                        device_scale_factor=1, has_touch=viewport.touch,
                        color_scheme=theme, reduced_motion='reduce')
                    page = context.new_page()
                    page.add_init_script(
                        f'({SEED_SCRIPT})({json.dumps([theme, scene.tab, scene.onboarding_done])})')
                    page.goto(f'{base_url}/?{scene.build}' if scene.build else f'{base_url}/')
                    page.wait_for_selector('app-main')
                    settle(page)
                    for step in scene.steps:
                        step(page)
                        settle(page)
                    fit_viewport_to_content(page)
                    # Moving the mouse would change the page, so hover scenes keep it where it is.
                    path = out_dir / f'{scene.name}.{viewport.name}.{theme}.png'
                    page.screenshot(path=str(path), full_page=True, animations='disabled',
                                    mask=[page.locator('.filters-meta')])
                    print(path.name)
                    context.close()
        browser.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('out_dir', type=Path)
    parser.add_argument('--base-url', default='http://localhost:4300')
    parser.add_argument('--only', nargs='*', default=[], help='scene names to capture (default: all)')
    parser.add_argument('--viewport', nargs='*', default=[],
                        help=f'viewports to capture (default: all of {[v.name for v in VIEWPORTS]})')
    args = parser.parse_args()
    unknown = set(args.only) - {s.name for s in SCENES}
    if unknown:
        sys.exit(f'unknown scenes: {sorted(unknown)}')
    unknown_viewports = set(args.viewport) - {v.name for v in VIEWPORTS}
    if unknown_viewports:
        sys.exit(f'unknown viewports: {sorted(unknown_viewports)}')
    viewports = [v for v in VIEWPORTS if not args.viewport or v.name in args.viewport]
    capture(args.out_dir, args.base_url.rstrip('/'), set(args.only), viewports)


if __name__ == '__main__':
    main()
