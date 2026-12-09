import { CraftableOption } from './craftable-option';

describe('CraftableOption', () => {
  it('should create an instance', () => {
    expect(new CraftableOption(null)).toBeTruthy();
  });

  it('is within a maximum level at or above its ML, however low its ML is', () => {
    expect(new CraftableOption({ ml: 1 }).isWithinMaxLevel(20)).toBe(true);
    expect(new CraftableOption({ ml: 20 }).isWithinMaxLevel(20)).toBe(true);
    expect(new CraftableOption({ ml: 21 }).isWithinMaxLevel(20)).toBe(false);
    expect(new CraftableOption({}).isWithinMaxLevel(1)).toBe(true);
  });

  it('still matches the pre-rescale description of a Wizardry tier option from a saved build', () => {
    const option = new CraftableOption({ affixes: [{ name: 'Wizardry', type: 'Enhancement', value: '150' }] });

    expect(option.getParamDescription()).toBe('Wizardry150');
    expect(option.matchesParamDescription('Wizardry150')).toBe(true);
    expect(option.matchesParamDescription('Wizardry6')).toBe(true);
    expect(option.matchesParamDescription('Wizardry10')).toBe(false);
  });

  it.each([
    ['Deception1', 'Improved Deception', 'Enhancement', '3'],
    ['Finesse1', 'Finesse', 'Enhancement', '2'],
    ['Underwater Action1', 'Water Breathing', 'Bool', 1],
  ])('still matches the old Bool description %s of an option a saved build chose', (legacy, name, type, value) => {
    const option = new CraftableOption({ affixes: [{ name, type, value }] });

    expect(option.getParamDescription()).toBe(`${name}${value}`);
    expect(option.matchesParamDescription(legacy)).toBe(true);
  });

  it('still matches the descriptions saved builds carry from before immunities became "Immunity to X"', () => {
    const essence = new CraftableOption({ affixes: [{ name: 'Immunity to Blindness', type: 'Bool', value: 1 }] });
    const greenSteel = new CraftableOption({
      affixes: [
        { name: 'Immunity to Blindness', type: 'Bool', value: 1 },
        { name: 'Proof Against Disease', type: 'Insight', value: '4' },
      ]
    });

    expect(essence.getParamDescription()).toBe('Immunity to Blindness1');
    expect(essence.matchesParamDescription('Blindness Immunity1')).toBe(true);
    expect(greenSteel.getParamDescription()).toBe('Immunity to Blindness1|Proof Against Disease4');
    expect(greenSteel.matchesParamDescription('Blindness Immunity1|Proof Against Disease4')).toBe(true);
  });

  it.each([
    ['Inherent Fire Resistance -25', [{ name: 'Fire Resistance', type: 'Insight', value: '25' }]],
    ['Inherent Cold Resistance -17', [{ name: 'Cold Resistance', type: 'Competence', value: '17' }]],
    ['Undying64|. Only the highest value of each Autoheal type applies8', [
      { name: 'Undying', type: 'Enhancement', value: '64' },
      { name: 'Positive Autoheal', type: 'Insight', value: '8' },
    ]],
    ['Bane6', [{ name: 'Natural Bane', type: 'Bool', value: 1 }]],
  ])('still matches the misparsed description %s a saved build carries', (legacy, affixes) => {
    const option = new CraftableOption({ affixes });

    expect(option.matchesParamDescription(legacy)).toBe(true);
  });

  it('still matches the old name of the dual prefix the wiki renamed Acid Resistant', () => {
    const option = new CraftableOption({ name: 'Acid Resistant', affixes: [] });

    expect(option.matchesParamDescription('Acid Resistant')).toBe(true);
    expect(option.matchesParamDescription('Acid Resistance')).toBe(true);
    expect(new CraftableOption({ name: 'Frozen', affixes: [] }).matchesParamDescription('Acid Resistance')).toBe(false);
  });

  it('carries the quests it comes from, sharing the data array', () => {
    const quests = ['One Dame Thing After Another'];
    const option = new CraftableOption({ name: 'Crystallized Unicorn Tear', quests });

    expect(option.quests).toBe(quests);
    expect(new CraftableOption(option).quests).toBe(quests);
  });

  it('has no quests when the data lists none', () => {
    expect(new CraftableOption(null).quests).toEqual([]);
    expect(new CraftableOption({ name: 'Diamond of Balance' }).quests).toEqual([]);
    expect(new CraftableOption({ quests: [] }).quests).toEqual([]);
  });

  it('describes compound affix options', () => {
    const option = new CraftableOption({
      affixes: [
        {
          name: 'Dexterity Skills',
          type: 'Competence',
          value: '22',
        },
        {
          name: 'False Life',
          type: 'Profane',
          value: '28',
        },
      ],
    });

    expect(option.describe()).toBe('Dexterity Skills +22 Competence, False Life +28 Profane');
  });

  it('matches grouped affix components when affix service is supplied', () => {
    const affixSvc = {
      ungroupAffix: () => [
        {
          name: 'Speed',
          type: 'Enhancement',
          value: 30,
        },
      ],
    } as any;
    const option = new CraftableOption({
      affixes: [
        {
          name: 'Swiftness',
          type: 'Enhancement',
          value: '15',
        },
      ],
    });

    expect(option.getMatchingBonusType('Speed', 'Enhancement', affixSvc)).toBe(30);
  });
});
