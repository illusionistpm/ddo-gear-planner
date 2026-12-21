/**
 * The URL fragment saying the Equipment panel shows the Upgrades view (single-item swaps that
 * raise tracked affixes) rather than the gear cards: `#upgrades`. View state, like the crafting
 * slots view's `#crafting` (crafting-slots-link.ts): the build URL codec never sees it.
 */
export const UPGRADES_FRAGMENT = 'upgrades';

/** Whether a URL's fragment (with or without its '#') says the Upgrades view is open. */
export function isUpgradesFragment(fragment: string | null | undefined): boolean {
  return (fragment ?? '').replace(/^#/, '') === UPGRADES_FRAGMENT;
}
