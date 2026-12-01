/**
 * Whether the primary pointer is a mouse or trackpad rather than a finger.
 *
 * Search boxes in drawers and pickers focus themselves on opening only when it
 * is: on a touch screen, focusing a text field raises the on-screen keyboard,
 * which covers most of the list the player opened the drawer to browse. Touch
 * users tap the search box when they want it, as in native list sheets.
 *
 * True when `matchMedia` is unavailable (jsdom), so specs see the desktop path.
 */
export function hasFinePointer(): boolean {
  return typeof window === 'undefined' || typeof window.matchMedia !== 'function'
    || window.matchMedia('(pointer: fine)').matches;
}
