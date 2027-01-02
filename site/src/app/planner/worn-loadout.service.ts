import { Injectable } from '@angular/core';

import { AffixService } from '../affixes/affix.service';
import { FiligreeDbService } from '../gear/filigree-db.service';
import { GearDbService } from '../gear/gear-db.service';
import { Item } from '../gear/item';
import { LoadoutData, LoadoutTranslation, translateWornLoadout } from './trove-loadout';
import { BuildingFor, buildingForParams, UserGearService } from './user-gear.service';

/**
 * What a character is wearing, as the last Trove folder import saw it, made into a build for
 * the planner to load (see trove-loadout.ts).
 */
@Injectable({
  providedIn: 'root'
})
export class WornLoadoutService {
  constructor(
    private readonly userGear: UserGearService,
    private readonly gearDb: GearDbService,
    private readonly affixes: AffixService,
    private readonly filigreeDb: FiligreeDbService
  ) { }

  /** The characters there's worn gear for: none until a folder import. */
  getCharacters(): BuildingFor[] {
    return this.userGear.getCharactersWithWornGear()
      .map(({ name, account, server }) => ({ name, ...(account ? { account } : {}), ...(server ? { server } : {}) }));
  }

  /** The character's gear as the params of a build for them, with what didn't come across; null with none known. */
  translate(character: BuildingFor): LoadoutTranslation | null {
    const worn = this.userGear.getWornItems(character);
    if (!worn.length) {
      return null;
    }
    const translation = translateWornLoadout(worn, this.loadoutData());
    return { ...translation, params: { ...translation.params, ...buildingForParams(character) } };
  }

  private loadoutData(): LoadoutData {
    return wornLoadoutData(this.gearDb, this.affixes, this.filigreeDb);
  }
}

/** What translating a loadout needs, from the game data's services. */
export function wornLoadoutData(gearDb: GearDbService, affixes: AffixService, filigreeDb: FiligreeDbService): LoadoutData {
  return {
    findItem: (slot, name) => gearDb.findGearBySlot(slot, name),
    essenceCraftedItems: (slot, ml) => (gearDb.getFilteredGearBySlot(slot) ?? [])
      .filter(item => item.isGeneratedEssenceCraftingBlank())
      .map(blank => {
        const item = new Item(blank);
        gearDb.essenceCrafting.setItemToML(item, ml);
        return item;
      }),
    canonicalAffix: name => affixes.getCanonicalName(name),
    isGroupMember: (affix, group) => affixes.isGroupMember(affix, group),
    filigreeNames: filigreeDb.getNames()
  };
}
