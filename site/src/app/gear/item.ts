import { Affix } from '../affixes/affix';
import { AffixService } from '../affixes/affix.service';
import { Craftable, CraftableOptionFilter } from './craftable';
import { CraftableOption } from './craftable-option';
import { CraftableInit, RawItem, WeaponDamage } from './game-data-types';
import { ITEM_BONUS_KINDS, ItemBonuses, masterworksLevels } from './item-bonus';
import { MasterworksEstimate, masterworksScaling, MasterworksSource } from './masterworks-scaling';
import { getPackKeys } from './pack-filter';

/** Raw item data, optionally with crafting slots given as objects rather than system names. */
export type ItemInit = Omit<RawItem, 'crafting'> & { crafting?: Array<string | CraftableInit | Craftable> };
import itemTypesList from '@data/item-types.json';

const itemTypes = itemTypesList as Record<string, { attributes: Array<string>; critical?: string }>;

/** One of an item's own affixes as shown after its chosen upgrades (Item.getUpgradedOwnAffixes). */
export interface UpgradedAffix {
    affix: Affix;
    /** The item's own affix this one replaced, or null if it's the item's own. */
    replaced: Affix | null;
    /** The chosen option that replaced it. */
    by: CraftableOption | null;
    /** The item's own affix, when its Masterworks curse raised it to `affix`; otherwise null. */
    raisedFrom: Affix | null;
    /** How its Masterworks curse treats the item's own value; null without one, or for an upgrade's value. */
    masterworks: MasterworksEstimate | null;
}

/** The slots of an Essence Crafted item whose options scale with its ML. */
const ESSENCE_CRAFTING_SLOTS: ReadonlySet<string> = new Set(['Prefix', 'Suffix', 'Extra']);

/** Where an item gets its best value of an affix and bonus type (Item._findBestMatch). */
interface BestMatch {
    craftable: Craftable | null;
    option: CraftableOption | null;
    value: number;
    /** A Masterworks curse the value needs the item to carry, when it doesn't yet. */
    curse: CraftableOption | null;
}

export class Item {
    name!: string;
    slot!: string;
    type!: string;
    ml!: number;
    affixes: Array<Affix> = Array<Affix>();
    url!: string;
    rare!: boolean;
    // Defaulted, so an item built bare (`new Item(null)`, then filled in) still has none rather than undefined.
    private sets: Array<string> = [];
    crafting!: Array<Craftable>;
    quests!: Array<string>;
    /** The pack filter keys of its sources (see pack-filter.ts), worked out once. */
    packKeys!: ReadonlyArray<string>;
    artifact!: boolean;
    /** A weapon's [W] multiplier and dice, or null (not a weapon, or the wiki lists none). */
    damage: WeaponDamage | null = null;
    /** Its own critical profile where it differs from its type's; see getCriticalProfile. */
    private critical = '';
    /** The Mythic Boost, Reaper bonus and Curse this copy carries. Game data's items carry none. */
    bonuses: ItemBonuses = {};

    rawCrafting: Array<string> = Array<string>();

    /**
     * Builds from raw items.json data (whose `crafting` lists system names,
     * resolved later by GearDbService), from an init object whose crafting
     * slots are objects or Craftables, or as a deep copy of another Item.
     * Craftables are always deep-copied.
     */
    constructor(json: ItemInit | Item | null) {
        if (!json) {
            return;
        }
        this.name = json.name;
        this.slot = json.slot;
        this.type = json.type || '';
        this.ml = Number(json.ml || 0);
        for (const affixJSON of json.affixes || []) {
            this.affixes.push(new Affix(affixJSON));
        }
        this.sets = (json instanceof Item ? json.sets : json.sets) || [];
        this.url = json.url || '';
        this.rare = !!json.rare;
        this.quests = json.quests || [];
        this.packKeys = json instanceof Item ? json.packKeys : getPackKeys(this.quests);
        this.artifact = !!json.artifact;
        this.damage = json.damage ?? null;
        this.critical = (json instanceof Item ? json.critical : json.critical) ?? '';
        this.crafting = Array<Craftable>();

        if (json instanceof Item) {
            this.rawCrafting = json.rawCrafting;
            // The options are immutable and shared, so copying the map is a full copy.
            this.bonuses = { ...json.bonuses };
        }
        for (const crafting of json.crafting || []) {
            if (typeof crafting === 'string') {
                this.rawCrafting.push(crafting);
            } else if (crafting instanceof Craftable) {
                this.crafting.push(Item.copyCraftable(crafting));
            } else {
                const options = (crafting.options || []).map(option => new CraftableOption(option));
                this.crafting.push(new Craftable(crafting.name, options));
            }
        }
    }

    private static copyCraftable(source: Craftable): Craftable {
        return source.clone();
    }

    getSets(): string[] {
        const craftedSets: string[] = this.crafting?.map( (craftable) => craftable.selected.set ).filter( (set) => set ) ?? [];
        if (craftedSets.length > 0) {
            return craftedSets;
        } else {
            return this.sets;
        }
    }

    /** The sets the item belongs to on its own, which a set augment replaces (see getSets). */
    getOwnSets(): string[] {
        return this.sets.slice();
    }

    hasTypeAttribute(attribute: string) {
        return !!this.type && (itemTypes[this.type]?.attributes || []).includes(attribute);
    }

    /** A weapon's critical profile ("19-20/x2"): its own, else its type's; '' for anything else. */
    getCriticalProfile(): string {
        return this.critical || (this.damage ? itemTypes[this.type]?.critical ?? '' : '');
    }

    /** A weapon's damage as the wiki writes it, "5.8[1d8+2]"; '' without one. */
    getDamageDescription(): string {
        return this.damage ? `${+this.damage.w.toFixed(2)}[${this.damage.dice}]` : '';
    }

    isTwoHandedWeapon() {
        return this.hasTypeAttribute('weapon') && this.hasTypeAttribute('two-handed');
    }

    isCrossbow() {
        return !!this.type && /Crossbows$/.test(this.type);
    }

    isRuneArm() {
        return this.type === 'Rune Arms' || this.name === 'Essence Crafting Rune Arm';
    }

    isEssenceCrafted() {
        return this.crafting && this.crafting.find(opt => opt.name === 'Prefix');
    }

    isGeneratedEssenceCraftingBlank() {
        return !!this.name && this.name.startsWith('Essence Crafting ');
    }

    getURL() {
        return 'http://ddowiki.com' + this.url;
    }

    /**
     * Whether a crafting slot can be used. A slot another slot's option adds - the augment
     * slot an upgrade tier adds - is there only while a chosen option adds it; any other
     * slot always is. (Augment Slot 2's own rule is isCraftingSlotAvailable's.)
     */
    isCraftingSlotOpen(craftable: Craftable): boolean {
        let added = false;
        for (const other of this.crafting ?? []) {
            if (other === craftable) {
                continue;
            }
            if (other.selected?.addsCrafting.includes(craftable.name)) {
                return true;
            }
            added ||= other.canAddCraftingSystem(craftable.name);
        }
        return !added;
    }

    /**
     * Whether the item's other choices allow this option. One that must share an element
     * with other tiers (Legendary Alchemical Tier 3 takes Tier 1's or Tier 2's) is allowed
     * while one of them is still empty - it can yet be crafted to match - or matches.
     */
    isOptionAllowed(option: CraftableOption): boolean {
        if (!option.elementFrom.length) {
            return true;
        }
        return option.elementFrom.some(systemName => {
            const chosen = this.getCraftingByName(systemName)?.selected?.element;
            return !chosen || chosen === option.element;
        });
    }

    /** The options chosen in its open crafting slots. */
    private chosenOptions(): CraftableOption[] {
        return this.chosenCraftables().map(craftable => craftable.selected);
    }

    /** Its open crafting slots with an option chosen. */
    private chosenCraftables(): Craftable[] {
        return (this.crafting ?? []).filter(craftable => craftable.selected && this.isCraftingSlotOpen(craftable));
    }

    /** How many levels higher its Masterworks curse powers its effects; 0 without one. */
    masterworksLevels(): number {
        return masterworksLevels(this.bonuses.curse);
    }

    /**
     * Whether a Masterworks curse scales this slot's options: an Essence Crafting slot's are
     * built for the item's ML. Other crafting - augments, named items' slots (Viktranium,
     * Isle of Dread...) - holds fixed values, which players report the curse leaves alone.
     */
    private isScaledBySlotLevel(craftable: Craftable): boolean {
        return ESSENCE_CRAFTING_SLOTS.has(craftable.name) && !!this.isEssenceCrafted();
    }

    /**
     * The level its values are those of: its ML, or a few levels more for an item whose values run
     * ahead of it, as raid items' and artifacts' often do (MasterworksScaling.levelsAhead).
     */
    masterworksLevel(): number {
        const scaling = masterworksScaling();
        if (!scaling) {
            return this.ml;
        }
        // Keyed by ML: an Essence Crafted item's changes in place.
        if (this.levelsAheadCache?.ml !== this.ml) {
            this.levelsAheadCache = { ml: this.ml, ahead: scaling.levelsAhead(this.ml, this.affixes, this) };
        }
        return this.ml + this.levelsAheadCache.ahead;
    }
    private levelsAheadCache?: { ml: number; ahead: number };

    /**
     * How a Masterworks curse `levels` higher treats this value on the item - one of its own, or
     * (`source` 'essence') an Essence Crafting option's; null for a Bool effect or no levels.
     */
    masterworksEstimate(name: string, type: string, value: number, levels: number = this.masterworksLevels(),
        source: MasterworksSource = 'item'): MasterworksEstimate | null {
        // Checked first: the curves are built on first use, which no item without a curse should cost.
        if (!levels || !Affix.isRealType(type)) {
            return null;
        }
        const scaling = masterworksScaling();
        if (!scaling) {
            return null;
        }
        return scaling.classify(name, type, Number(value), this.masterworksLevel(), levels, source);
    }

    /**
     * The value of an affix as a Masterworks curse `levels` higher leaves it on this item: its
     * curve's value there if it's on the curve at the item's level (masterworks-scaling.ts), else
     * null. An estimate - the game doesn't say which effects scale.
     */
    masterworksValue(name: string, type: string, value: number, levels: number = this.masterworksLevels(),
        source: MasterworksSource = 'item'): number | null {
        const estimate = this.masterworksEstimate(name, type, value, levels, source);
        return estimate?.kind === 'raised' ? estimate.value : null;
    }

    /** The affix as its Masterworks curse leaves it: a raised copy, or the affix itself. */
    private raisedByMasterworks(affix: Affix, levels: number, source: MasterworksSource = 'item'): Affix {
        const raised = this.masterworksValue(affix.name, affix.type, affix.value, levels, source);
        if (raised === null) {
            return affix;
        }
        const copy = new Affix({ name: affix.name, type: affix.type, value: raised });
        copy.description = affix.description;
        return copy;
    }

    /**
     * Its own affixes as its chosen upgrades leave them: one an option replaces shows as
     * the option's affix that takes its place (`replaced` holding the original, `by` the
     * option), or not at all if nothing does. The option's other affixes aren't here.
     */
    getUpgradedOwnAffixes(): UpgradedAffix[] {
        const chosen = this.chosenOptions().filter(option => option.replaces.length);
        const levels = this.masterworksLevels();
        const shown: UpgradedAffix[] = [];
        for (const affix of this.affixes) {
            const by = chosen.find(option => option.replacesAffix(affix));
            if (!by) {
                // An upgrade's value is its own, authored for the tier; only the item's own scale.
                const raised = this.raisedByMasterworks(affix, levels);
                shown.push({ affix: raised, replaced: null, by: null, raisedFrom: raised === affix ? null : affix,
                    masterworks: this.masterworksEstimate(affix.name, affix.type, affix.value, levels) });
                continue;
            }
            const replacement = by.replacementFor(affix);
            if (replacement && !shown.some(row => row.affix === replacement)) {
                shown.push({ affix: replacement, replaced: affix, by, raisedFrom: null, masterworks: null });
            }
        }
        return shown;
    }

    /** A chosen option's affixes as the item's Masterworks curse leaves them. */
    getRaisedOptionAffixes(craftable: Craftable): Affix[] {
        const affixes = craftable.selected?.affixes ?? [];
        const levels = this.isScaledBySlotLevel(craftable) ? this.masterworksLevels() : 0;
        return affixes.map(affix => levels ? this.raisedByMasterworks(affix, levels, 'essence') : affix);
    }

    getActiveAffixes() {
        const chosen = this.chosenCraftables();
        const levels = this.masterworksLevels();
        let activeAffixes = this.affixes
            .filter(affix => !chosen.some(craftable => craftable.selected.replacesAffix(affix)))
            .map(affix => this.raisedByMasterworks(affix, levels));

        for (const craftable of chosen) {
            if (craftable.selected.affixes) {
                activeAffixes = activeAffixes.concat(this.getRaisedOptionAffixes(craftable));
            }
        }

        for (const kind of ITEM_BONUS_KINDS) {
            const bonus = this.bonuses[kind];
            if (bonus) {
                activeAffixes = activeAffixes.concat(bonus.affixes);
            }
        }

        return activeAffixes;
    }

    canHaveBonusType(affixName: string, bonusType: string, affixSvc: AffixService, allowColoredAugmentSystem: boolean = false) {
        return this.getMatchingBonusType(affixName, bonusType, affixSvc, allowColoredAugmentSystem) != null;
    }

    /**
     * Where the item gets the most of this affix and bonus type, and how much:
     * [null, value] for its own affixes, [crafting system, value] for a crafting
     * option `isAllowed` lets through (any, by default), or null if it can't have
     * it. Its own affixes win a tie, then the earlier crafting system.
     */
    /**
     * Where the item gets the most of this affix and bonus type, and how much: [source, value],
     * the source null for its own affixes or else what to choose - a crafting system, a
     * Masterworks curse, or both ("Prefix, Curse of Major Masterworks"). `masterworksCurse`,
     * when given, is a curse the item may take for more, if it carries no curse yet.
     */
    getMatchingBonusType(
        affixName: string,
        bonusType: string,
        affixSvc: AffixService,
        allowColoredAugmentSystem: boolean = false,
        isAllowed?: CraftableOptionFilter,
        masterworksCurse?: CraftableOption
    ): [string | null, number] | null {
        const best = this._findBestMatch(affixName, bonusType, affixSvc, allowColoredAugmentSystem, isAllowed, masterworksCurse);
        if (!best) {
            return null;
        }
        const source = [best.craftable?.name, best.curse?.name].filter(name => name).join(', ');
        return [source || null, best.value];
    }

    /**
     * Makes the choices getMatchingBonusType reports: its crafting option, and its Masterworks
     * curse. Changes nothing when the item's own affixes give at least as much, as a crafted
     * copy wouldn't stack with them.
     */
    selectMatchingBonusType(
        affixName: string,
        bonusType: string,
        affixSvc?: AffixService,
        isAllowed?: CraftableOptionFilter,
        masterworksCurse?: CraftableOption
    ) {
        const best = this._findBestMatch(affixName, bonusType, affixSvc, false, isAllowed, masterworksCurse);
        if (best?.craftable && best.option) {
            best.craftable.selected = best.option;
        }
        if (best?.curse) {
            this.bonuses = { ...this.bonuses, curse: best.curse };
        }
    }

    private _findBestMatch(
        affixName: string,
        bonusType: string,
        affixSvc: AffixService | undefined,
        allowColoredAugmentSystem: boolean,
        isAllowed: CraftableOptionFilter | undefined,
        masterworksCurse?: CraftableOption
    ): BestMatch | null {
        const best = this._findBestMatchAtLevels(affixName, bonusType, affixSvc, allowColoredAugmentSystem, isAllowed,
            this.masterworksLevels());
        // A curse it could take: only an item with none, so taking it replaces nothing.
        const curseLevels = this.bonuses.curse ? 0 : masterworksLevels(masterworksCurse);
        if (!curseLevels) {
            return best;
        }
        const cursed = this._findBestMatchAtLevels(affixName, bonusType, affixSvc, allowColoredAugmentSystem, isAllowed,
            curseLevels);
        return cursed && cursed.value > (best?.value ?? 0) ? { ...cursed, curse: masterworksCurse! } : best;
    }

    /** _findBestMatch with its effects raised as a Masterworks curse `levels` higher would. */
    private _findBestMatchAtLevels(
        affixName: string,
        bonusType: string,
        affixSvc: AffixService | undefined,
        allowColoredAugmentSystem: boolean,
        isAllowed: CraftableOptionFilter | undefined,
        levels: number
    ): BestMatch | null {
        let best: BestMatch | null = null;
        for (const ownAffix of this.affixes) {
            const affix = this.raisedByMasterworks(ownAffix, levels);
            const ungroupedAffixes = affixSvc ? affixSvc.ungroupAffix(affix).concat(affix) : [affix];
            for (const ungroupedAffix of ungroupedAffixes) {
                if (ungroupedAffix.name === affixName && ungroupedAffix.type === bonusType
                    && (!best || Number(ungroupedAffix.value) > Number(best.value))) {
                    best = { craftable: null, option: null, value: ungroupedAffix.value, curse: null };
                }
            }
        }

        for (const craftable of this.crafting ?? []) {
            // We sometimes want to skip the colored augments because they're so ubiquitous.
            if (!allowColoredAugmentSystem && craftable.isColoredAugmentSystem) {
                continue;
            }
            // A slot an upgrade adds isn't there to fill until the upgrade is chosen.
            if (!this.isCraftingSlotOpen(craftable)) {
                continue;
            }

            const match = craftable.getBestMatchingOption(affixName, bonusType, affixSvc,
                option => this.isOptionAllowed(option) && (!isAllowed || isAllowed(option)));
            if (!match) {
                continue;
            }
            const value = (this.isScaledBySlotLevel(craftable)
                ? this.masterworksValue(affixName, bonusType, match.value, levels, 'essence') : null) ?? Number(match.value);
            if (!best || value > Number(best.value)) {
                best = { craftable, option: match.option, value, curse: null };
            }
        }

        return best;
    }

    getValue(affixName: string, bonusType: string, affixSvc: AffixService, isAllowed?: CraftableOptionFilter,
        masterworksCurse?: CraftableOption) {
        const ret = this.getMatchingBonusType(affixName, bonusType, affixSvc, false, isAllowed, masterworksCurse);
        if (ret) {
            return ret[1];
        } else {
            return null;
        }
    }

    getCraftingByName(name: string) {
        if (!this.crafting) {
            return undefined;
        }

        for (const crafting of this.crafting) {
            if (crafting.name == name) {
                return crafting;
            }
        }
        return undefined;
    }
}
