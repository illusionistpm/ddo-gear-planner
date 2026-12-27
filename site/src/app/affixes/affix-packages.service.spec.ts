import { TestBed } from '@angular/core/testing';

import { AppModule } from '../app.module';

import { AffixPackagesService, DAMAGE_BOOSTS } from './affix-packages.service';
import { EquippedService } from '../planner/equipped.service';

describe('AffixPackagesService', () => {
  let service: AffixPackagesService;
  let equipped: EquippedService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppModule]
    })
      .compileComponents();
  });

  beforeEach(() => {
    service = TestBed.inject(AffixPackagesService);
    equipped = TestBed.inject(EquippedService);
    // Adding whole bundles would otherwise queue a lot of idle-time availability warmup that outlives the test.
    vi.spyOn(TestBed.inject(EquippedService) as any, '_scheduleAvailabilityWarmup').mockReturnValue(undefined);
    equipped.setImportantAffixes([]);
  });

  describe('summarize', () => {
    it('names the selected packages and spell powers, and counts the goals beyond them', () => {
      service.addPackage('Basic');
      service.addPackage('Caster');
      equipped.addImportantAffixes(service.spellpowerPackages.get('Fire')!);
      equipped.addImportantAffixes(['Strength', 'Stunning']);

      expect(service.summarize(equipped.getImportantAffixes())).toEqual({
        packages: ['Basic', 'Caster', 'Fire'],
        otherCount: 2
      });
    });

    it('counts an affix and its percentage companion as one goal', () => {
      equipped.addImportantAffixes(['Strength', 'Armor Class', 'False Life']);
      expect(service.summarize(equipped.getImportantAffixes()).otherCount).toBe(3);
    });

    it('does not name a package with a goal removed; what is left of it counts as goals', () => {
      service.addPackage('Trapping');
      equipped.removeImportantAffix('Spot');

      const summary = service.summarize(equipped.getImportantAffixes());
      expect(summary.packages).toEqual([]);
      expect(summary.otherCount).toBe(equipped.getImportantAffixes().size);
    });

    it('still names a package with a goal banned: left out on purpose, not given up', () => {
      service.addPackage('Basic');
      service.addPackage('Melee');
      equipped.banAffix('Deathblock');

      const summary = service.summarize(equipped.getImportantAffixes());
      expect(summary.packages).toEqual(['Basic', 'Melee']);
      expect(summary.otherCount).toBe(0);
      // Sharing stays exact about what is tracked.
      expect(service.describeGoalsForSharing(equipped.getImportantAffixes()).packages)
        .toContainEqual({ name: 'Basic', without: ['Deathblock'] });
    });

    it('does not name a package whose goals are all banned', () => {
      equipped.setBannedAffixes(service.packages.get('Trapping')!);
      expect(service.summarize(equipped.getImportantAffixes()).packages).toEqual([]);
    });

    it('is empty with nothing tracked', () => {
      expect(service.summarize(new Set())).toEqual({ packages: [], otherCount: 0 });
    });
  });

  describe('describeGoalsForSharing', () => {
    it('names a package with up to three goals taken out, with what is missing, and lists the rest singly', () => {
      service.addPackage('Basic');
      service.addPackage('Melee');
      equipped.removeImportantAffix('Deathblock');
      equipped.removeImportantAffix('Undying');
      equipped.addImportantAffixes(['Strength']);

      expect(service.describeGoalsForSharing(equipped.getImportantAffixes())).toEqual({
        packages: [{ name: 'Basic', without: ['Deathblock', 'Undying'] }, { name: 'Melee', without: [] }],
        others: ['Strength']
      });
    });

    it('breaks a package with more than three goals taken out into its goals, a percent companion folded into its goal', () => {
      service.addPackage('Basic');
      for (const affix of ['Deathblock', 'Undying', 'Speed', 'Dodge']) {
        equipped.removeImportantAffix(affix);
      }

      const { packages, others } = service.describeGoalsForSharing(equipped.getImportantAffixes());

      expect(packages).toEqual([]);
      expect(others).toContain('False Life');
      expect(others).not.toContain('False Life (%)');
      expect(others).toHaveLength(service.packages.get('Basic')!.length - 4);
    });

    it('lists a small package\'s goals singly when naming it and what is missing would be no shorter', () => {
      // Fire has three goals: "Fire (without one)" is two entries, the same as its other two.
      const rest = service.spellpowerPackages.get('Fire')!.slice(1);
      equipped.addImportantAffixes(rest);

      expect(service.describeGoalsForSharing(equipped.getImportantAffixes())).toEqual({ packages: [], others: rest });
    });

    it('leaves the goals bar\'s summary as it was: a package with a goal taken out is not named there', () => {
      service.addPackage('Basic');
      equipped.removeImportantAffix('Deathblock');

      expect(service.summarize(equipped.getImportantAffixes()).packages).toEqual([]);
    });
  });

  it('names the goals beyond the selected packages, the ones summarize counts', () => {
    service.addPackage('Basic');
    equipped.addImportantAffixes(['Strength', 'Stunning']);

    expect(service.describeGoals(equipped.getImportantAffixes())).toEqual({
      packages: ['Basic'],
      others: ['Strength', 'Stunning']
    });
  });

  it('starts an empty build on the Basic package', () => {
    service.addDefaultPackage();

    expect(service.isSelected(service.packages.get('Basic'), equipped.getImportantAffixes())).toBe(true);
    expect(service.isSelected(service.packages.get('Melee'), equipped.getImportantAffixes())).toBe(false);
  });

  it('leaves a build that already tracks something alone', () => {
    equipped.addImportantAffix('Strength');

    service.addDefaultPackage();

    expect(equipped.getImportantAffixes().has('Strength')).toBe(true);
    expect(equipped.getImportantAffixes().has('Dodge')).toBe(false);
  });

  it('needs a start while nothing, or only Basic, is tracked', () => {
    expect(service.needsStart()).toBe(true);

    service.addDefaultPackage();
    expect(service.needsStart()).toBe(true);

    equipped.removeImportantAffix('Dodge');
    expect(service.needsStart()).toBe(true);
  });

  it('stops needing a start once anything beyond Basic is tracked', () => {
    service.addDefaultPackage();

    equipped.addImportantAffix('Strength');

    expect(service.needsStart()).toBe(false);
  });

  it('counts a focus package on its own as a start', () => {
    service.addPackage('Melee');

    expect(service.needsStart()).toBe(false);
  });

  it('tracks Ghostly through its parts: incorporeality in Basic, the miss-chance bypass in Melee and Ranged', () => {
    expect(service.packages.get('Basic')).toContain('Incorporeality');
    expect(service.packages.get('Basic')).not.toContain('Ghostly');
    expect(service.packages.get('Melee')).toContain('Incorporeal Bypass');
    expect(service.packages.get('Ranged')).toContain('Incorporeal Bypass');
  });

  it('names Melee and Tank together, the tank\'s threat increase standing in for Melee\'s threat reduction', () => {
    service.addPackage('Melee');
    service.addPackage('Tank');
    const tracked = equipped.getImportantAffixes();

    expect(tracked.has('Incite')).toBe(true);
    expect(tracked.has('Diversion')).toBe(false);
    expect(service.summarize(tracked)).toEqual({ packages: ['Melee', 'Tank'], otherCount: 0 });
    expect(service.describeGoalsForSharing(tracked).packages).toEqual([
      { name: 'Melee', without: [] }, { name: 'Tank', without: [] }
    ]);
  });

  it('does not name Tank for a melee build: threat reduction never stands in for threat increase', () => {
    service.addPackage('Melee');
    equipped.addImportantAffix('Intimidate');

    expect(service.summarize(equipped.getImportantAffixes()).packages).toEqual(['Melee']);
  });

  it('never treats an empty list as selected', () => {
    expect(service.isSelected([], new Set())).toBe(false);
    expect(service.isSelected(undefined, new Set(['Strength']))).toBe(false);
  });

  describe('what the packages hold', () => {
    it('offers canonical affix names in spellpower bundles', () => {
      expect(service.spellpowerPackages.get('Healing')).toContain('Positive Spell Power');
      expect(service.spellpowerPackages.get('Healing')).not.toContain('Devotion');
      expect(service.spellpowerPackages.get('Cold')).toContain('Cold Lore');
      expect(service.spellpowerPackages.get('Cold')).toContain('Ice Intensity');
      expect(service.spellpowerPackages.get('Cold')).not.toContain('Ice Lore');
      expect(service.spellpowerPackages.get('Cold')).not.toContain('Cold Intensity');

      expect(service.spellpowerPackageKeys).toContain('Electric');
      expect(service.spellpowerPackageKeys).not.toContain('Lightning');
      expect(service.spellpowerPackages.get('Electric')).toContain('Electric Spell Power');
      expect(service.spellpowerPackages.get('Electric')).toContain('Lightning Lore');
      expect(service.spellpowerPackages.get('Electric')).toContain('Lightning Intensity');
      expect(service.spellpowerPackages.get('Electric')).not.toContain('Magnetism');
      expect(service.spellpowerPackages.get('Electric')).not.toContain('Electric Lore');
      expect(service.spellpowerPackages.get('Electric')).not.toContain('Electric Intensity');

      expect(service.spellpowerPackages.get('Light & Alignment')).toContain('Radiance');
      expect(service.spellpowerPackages.get('Light & Alignment')).toContain('Radiance Lore');
      expect(service.spellpowerPackages.get('Light & Alignment')).toContain('Radiance Intensity');
      expect(service.spellpowerPackages.get('Light & Alignment')).not.toContain('Light Spell Power');
      expect(service.spellpowerPackages.get('Light & Alignment')).not.toContain('Light Lore');
      expect(service.spellpowerPackages.get('Light & Alignment')).not.toContain('Light Intensity');

      expect(service.spellpowerPackages.get('Poison')).toContain('Poison Spell Power');
      expect(service.spellpowerPackages.get('Poison')).toContain('Poison Lore');
      expect(service.spellpowerPackages.get('Poison')).toContain('Poison Intensity');
      expect(service.spellpowerPackages.get('Poison')).not.toContain('Void Intensity');

      expect(service.spellpowerPackages.get('Repair')).toContain('Repair Spell Power');
      expect(service.spellpowerPackages.get('Repair')).toContain('Rust Spell Power');
      expect(service.spellpowerPackages.get('Repair')).toContain('Repair');
      expect(service.spellpowerPackages.get('Repair')).not.toContain('Reconstruction');
    });

    it('uses individual saves and explicit sheltering affixes in the basic bundle', () => {
      expect(service.packages.get('Basic')).toContain('Fortitude Save');
      expect(service.packages.get('Basic')).toContain('Reflex Save');
      expect(service.packages.get('Basic')).toContain('Will Save');
      expect(service.packages.get('Basic')).toContain('Physical Sheltering');
      expect(service.packages.get('Basic')).toContain('Magical Sheltering');
      expect(service.packages.get('Basic')).toContain('Immunity to Fear');
      expect(service.packages.get('Basic')).toContain('Undying');
      expect(service.packages.get('Basic')).not.toContain('Resistance');
      expect(service.packages.get('Basic')).not.toContain('Sheltering');
    });

    it('tracks each elemental absorption in the basic bundle rather than the group', () => {
      for (const element of ['Acid', 'Cold', 'Fire', 'Electric']) {
        expect(service.packages.get('Basic')).toContain(`${element} Absorption`);
      }
      expect(service.packages.get('Basic')).not.toContain('Elemental Absorption');
    });

    // Saved builds that track these rarely cover them: about 1% for Sonic Absorption and 8% for
    // Immunity to Blindness (docs/suggestions-analysis.md, "Bundles: what people drop, and what they add").

    it('leaves Sonic Absorption and Immunity to Blindness out of the basic bundle', () => {
      expect(service.packages.get('Basic')).not.toContain('Sonic Absorption');
      expect(service.packages.get('Basic')).not.toContain('Immunity to Blindness');
    });

    it('tracks Sneak Attack Dice and Greater Marksmanship in the ranged bundle', () => {
      expect(service.packages.get('Ranged')).toContain('Sneak Attack Dice');
      expect(service.packages.get('Ranged')).toContain('Greater Marksmanship');
    });

    it('offers Enhanced Bloodrage among the other damage boosts, not Blood Rage', () => {
      expect(DAMAGE_BOOSTS).toContain('Enhanced Bloodrage');
      expect(DAMAGE_BOOSTS).not.toContain('Blood Rage');
      expect(DAMAGE_BOOSTS).not.toContain('Bloodrage');
    });

    it('tracks threat, Intimidate and AC in the tank bundle, and threat reduction in the melee one', () => {
      expect(service.packages.get('Tank')).toEqual(['Incite', 'Intimidate', 'Armor Class']);
      expect(service.packages.get('Melee')).toContain('Diversion');
    });

    it('leaves what the basic bundle already tracks out of the melee and ranged bundles', () => {
      const basic = service.packages.get('Basic')!;

      expect(service.packages.get('Melee')!.filter(affix => basic.includes(affix))).toEqual([]);
      expect(service.packages.get('Ranged')!.filter(affix => basic.includes(affix))).toEqual([]);
    });

    it('does not include universal spell affixes in the caster bundle', () => {
      expect(service.packages.get('Caster')).not.toContain('Universal Spell Power');
      expect(service.packages.get('Caster')).not.toContain('Universal Spell Lore');
      expect(service.packages.get('Caster')).not.toContain('Universal Spell Critical Damage');
      expect(service.packages.get('Caster')).toContain('Spellcraft');
      expect(service.packages.get('Caster')).toContain('Concentration');
      expect(service.packages.get('Caster')).toContain('Magical Efficiency');
    });

    it('includes Seeker in both the melee and ranged bundles', () => {
      expect(service.packages.get('Melee')).toContain('Seeker');
      expect(service.packages.get('Ranged')).toContain('Seeker');
    });

    it('leaves the damage procs out of Melee and Ranged: they are offered one by one', () => {
      for (const boost of DAMAGE_BOOSTS) {
        expect(service.packages.get('Melee')).not.toContain(boost);
        expect(service.packages.get('Ranged')).not.toContain(boost);
      }
    });
  });
});
