import { Pipe, PipeTransform } from '@angular/core';
import { EQUIPPED_LOCATION, SHARED_CHARACTER } from '../planner/trove-json';
import { UserItemLocation } from '../planner/user-gear.service';

/** The export's names for the account-wide banks, which no one character holds. */
const LOCATION_NAMES: Readonly<Record<string, string>> = {
  SharedBank: 'Shared bank',
  SharedCrafting: 'Shared crafting bank'
};

/** "Inventory (Tab: 6)", "Bank (Tab: Main)", or "wearing it (Head)". */
function where(loc: UserItemLocation): string {
  if (loc.location === EQUIPPED_LOCATION) {
    return 'wearing it' + (loc.slot ? ` (${loc.slot})` : '');
  }
  return (LOCATION_NAMES[loc.location] ?? loc.location) + (loc.tab ? ' (Tab: ' + loc.tab + ')' : '');
}

@Pipe({ name: 'userItemLocationTooltip', standalone: false })
export class UserItemLocationTooltipPipe implements PipeTransform {
  transform(locations?: readonly UserItemLocation[] | null): string {
    if (!locations || locations.length === 0) return '';
    return locations.map(loc =>
      (loc.character === SHARED_CHARACTER ? where(loc) : `${loc.character}: ${where(loc)}`)
      + ((loc.quantity ?? 1) > 1 ? ` ×${loc.quantity}` : '')
      // Only the character it's bound to can use it.
      + (loc.binding === 'BtC' ? ' · BtC' : '')
    ).join('\n');
  }
}
