import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { BehaviorSubject, of, throwError } from 'rxjs';

import { BuildUrlCodecService } from '../build/build-url-codec.service';
import { BuildsService } from '../build/builds.service';
import { GearDbService } from '../gear/gear-db.service';
import { isAugmentSystemName } from '../gear/augment-slots';
import { CraftableOption } from '../gear/craftable-option';
import { Item } from '../gear/item';
import { AuthService } from '../shared/auth.service';
import { BuildCompareComponent } from './build-compare.component';

/** Two rings with the same affix of the same bonus type at different values, and nothing crafted. */
function ringsDifferingIn(gearDb: GearDbService): { weak: Item; strong: Item; affix: string; weakValue: number; strongValue: number } {
  const rings = gearDb.getGearBySlot('Ring1').filter(ring => !ring.crafting?.length && !ring.getSets().length && !ring.artifact);
  for (const weak of rings) {
    for (const affix of weak.affixes) {
      const strong = rings.find(other => other !== weak && other.affixes.some(candidate => candidate.name === affix.name
        && candidate.type === affix.type && candidate.value > affix.value)
        && weak.affixes.filter(mine => mine.name === affix.name).length === 1
        && other.affixes.filter(theirs => theirs.name === affix.name).length === 1);
      if (strong && typeof affix.value === 'number' && affix.value > 0 && affix.type !== 'Penalty' && affix.type !== 'Bool') {
        const strongValue = strong.affixes.find(candidate => candidate.name === affix.name)!.value;
        return { weak, strong, affix: affix.name, weakValue: affix.value, strongValue };
      }
    }
  }
  throw new Error('No two rings differ in one affix');
}

describe('BuildCompareComponent', () => {
  let fixture: ComponentFixture<BuildCompareComponent>;
  let signedIn: BehaviorSubject<boolean>;
  let signIn: ReturnType<typeof vi.fn>;
  let saved: Record<string, { name: string; blob: string }>;
  let navigate: ReturnType<typeof vi.spyOn>;
  let rings: ReturnType<typeof ringsDifferingIn>;

  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent!.replace(/\s+/g, ' ');
  const button = (label: string) => Array.from(el().querySelectorAll<HTMLButtonElement>('button'))
    .find(candidate => (candidate.getAttribute('aria-label') ?? candidate.textContent?.replace(/\s+/g, ' ').trim()) === label);
  const row = (name: string) => Array.from(el().querySelectorAll<HTMLElement>('.compare-row'))
    .find(candidate => candidate.querySelector('.compare-name')?.textContent?.trim().startsWith(name));
  const cells = (name: string) => Array.from(row(name)!.querySelectorAll('.compare-row-summary .num')).map(cell => cell.textContent!.trim());

  async function create(a: string | null, b: string | null, { signedInAtStart = true } = {}): Promise<void> {
    signedIn = new BehaviorSubject(signedInAtStart);
    signIn = vi.fn();
    await TestBed.configureTestingModule({
      imports: [BuildCompareComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { isAuthenticated$: signedIn, signIn } },
        { provide: BuildsService, useValue: {
          listMine: () => of(Object.entries(saved).map(([shortId, build], index) =>
            ({ id: `id${index}`, shortId, name: build.name }))),
          getByShortId: (shortId: string) => saved[shortId]
            ? of(saved[shortId])
            : throwError(() => new HttpErrorResponse({ status: 404 })),
        } },
      ]
    }).compileComponents();
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture = TestBed.createComponent(BuildCompareComponent);
    fixture.componentRef.setInput('a', a);
    fixture.componentRef.setInput('b', b);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({});
    const codec = TestBed.inject(BuildUrlCodecService);
    rings = ringsDifferingIn(TestBed.inject(GearDbService));
    saved = {
      old1: { name: 'Old rings', blob: codec.encode({ Ring1: rings.weak.name, tracked: [rings.affix, 'Fortification'] }) },
      new1: { name: 'New rings', blob: codec.encode({ Ring1: rings.strong.name, tracked: [rings.affix] }) },
    };
    TestBed.resetTestingModule();
  });

  it('shows each tracked affix in both builds, with the change', async () => {
    await create('old1', 'new1');

    const change = rings.strongValue - rings.weakValue;
    expect(cells(rings.affix)).toEqual([String(rings.weakValue), String(rings.strongValue), `+${change}`]);
    expect(text()).toContain('1 higher');
    expect(text()).toContain('0 lower');
    expect(el().querySelectorAll('select').length).toBe(2);
    expect(Array.from(el().querySelectorAll('select')).map(select => select.selectedOptions[0].textContent!.trim()))
      .toEqual(['Old rings', 'New rings']);
    expect(text()).toContain(`${rings.weak.name}`);
    expect(text()).toContain(`${rings.strong.name}`);
  });

  describe('a Trove character', () => {
    const TROVE_KEYS = ['ddo-user-gear-characters', 'ddo-user-gear-worn'];
    afterEach(() => TROVE_KEYS.forEach(key => localStorage.removeItem(key)));

    /** What the Trove import on this browser saw Khalarim wearing. */
    function wearing(...items: Array<{ slot: string; name: string }>): void {
      localStorage.setItem('ddo-user-gear-characters', JSON.stringify([{ name: 'Khalarim', account: 'HASH' }]));
      localStorage.setItem('ddo-user-gear-worn', JSON.stringify(items.map(item =>
        ({ character: 'Khalarim', account: 'HASH', ...item, augments: [], filigrees: [] }))));
    }

    it('compares what a character wears with a plan, signed in or not', async () => {
      wearing({ slot: 'First Finger', name: rings.strong.name }, { slot: 'Hands', name: 'Rapid 15 Gloves of Resistance 11' });
      await create('old1', 'trove:Khalarim', { signedInAtStart: false });

      const change = rings.strongValue - rings.weakValue;
      expect(cells(rings.affix)).toEqual([String(rings.weakValue), String(rings.strongValue), `+${change}`]);
      const after = el().querySelector<HTMLSelectElement>('#compare-pick-b')!;
      expect(after.selectedOptions[0].textContent!.trim()).toBe('Khalarim (current gear)');
      expect(after.querySelector('optgroup')?.label).toBe('Your Trove characters');
      expect(el().querySelector('.compare-missed-worn')?.textContent).toContain('Gloves: Rapid 15 Gloves of Resistance 11');
      expect(el().querySelectorAll<HTMLAnchorElement>('.compare-open')[1].getAttribute('href')).toMatch(/^\/\?b=z1\./);
    });

    it('says when this browser has no Trove data for the character', async () => {
      await create('old1', 'trove:Khalarim');

      expect(text()).toContain('This browser has no Trove data for this character');
    });
  });

  it('hides unchanged affixes until Changes only is turned off', async () => {
    await create('old1', 'new1');
    expect(row('Fortification')).toBeUndefined();

    const toggle = el().querySelector<HTMLInputElement>('.compare-toggle input')!;
    expect(toggle.checked).toBe(true);
    toggle.click();
    fixture.detectChanges();

    expect(cells('Fortification')).toEqual(['0', '0', '—']);
    expect(row('Fortification')!.textContent).toContain('tracked in Before');
  });

  it('breaks a row down by bonus type, with what gives each side its value and the change', async () => {
    await create('old1', 'new1');

    const lines = Array.from(row(rings.affix)!.querySelectorAll('.compare-breakdown-row:not(.compare-breakdown-head)'));
    const line = lines.find(candidate => candidate.textContent!.includes(rings.weak.name))!;
    const sources = Array.from(line.querySelectorAll<HTMLElement>('.compare-source'))
      .map(source => [source.textContent!.trim(), source.title]);

    expect(sources).toEqual([[rings.weak.name, 'Ring 1'], [rings.strong.name, 'Ring 1']]);
    expect(line.querySelector('.compare-same')).toBeNull();
    expect(line.querySelector('.compare-delta')!.textContent!.trim()).toBe(`+${rings.strongValue - rings.weakValue}`);
  });

  it('says After is the same as Before rather than listing the same sources again', async () => {
    // Nothing changed, so Changes only starts off and every row shows.
    await create('old1', 'old1');

    const line = row(rings.affix)!.querySelector('.compare-breakdown-row:not(.compare-breakdown-head)')!;
    const [before, after] = Array.from(line.querySelectorAll('.compare-breakdown-side'));

    expect(before.textContent).toContain(rings.weak.name);
    expect(after.textContent).not.toContain(rings.weak.name);
    expect(after.textContent).toContain('Same as before');
  });

  it('names an augment rather than its gear, with an eye that tells which gear it\'s in', async () => {
    TestBed.configureTestingModule({});
    const gearDb = TestBed.inject(GearDbService);
    const codec = TestBed.inject(BuildUrlCodecService);
    let found: { ring: Item; system: string; option: CraftableOption } | null = null;
    for (const ring of gearDb.getGearBySlot('Ring1')) {
      const craft = ring.crafting?.find(candidate => isAugmentSystemName(candidate.name));
      const option = craft?.options.find(candidate => candidate.affixes?.length && candidate.name
        && typeof candidate.affixes[0].value === 'number' && candidate.affixes[0].type !== 'Bool');
      if (craft && option) {
        found = { ring, system: craft.name, option };
        break;
      }
    }
    const { ring, system, option } = found!;
    const affix = option.affixes[0].name;
    saved['aug1'] = { name: 'Augmented', blob: codec.encode({
      Ring1: ring.name, tracked: [affix],
      craft_0_slot: 'Ring1', craft_0_system: system, craft_0_selected: option.getParamDescription(),
    }) };
    saved['bare1'] = { name: 'Bare', blob: codec.encode({ Ring1: ring.name, tracked: [affix] }) };
    TestBed.resetTestingModule();
    await create('aug1', 'bare1');

    const augment = Array.from(row(affix)!.querySelectorAll<HTMLElement>('.compare-source'))
      .find(source => source.textContent!.includes(option.name!))!;
    expect(augment).toBeDefined();
    expect(augment.textContent).not.toContain(ring.name);
    expect(augment.querySelector('.tap-tooltip-trigger')!.getAttribute('title')).toBe(`In ${ring.name} (Ring 1)`);
  });

  it('shows an on/off affix as the planner\'s checkboxes, under Checklist', async () => {
    TestBed.configureTestingModule({});
    const gearDb = TestBed.inject(GearDbService);
    const vorpal = gearDb.getGearBySlot('Weapon').find(weapon => weapon.affixes.some(affix => affix.name === 'Vorpal'))!;
    const codec = TestBed.inject(BuildUrlCodecService);
    saved['sharp1'] = { name: 'Sharp', blob: codec.encode({ Weapon: vorpal.name, tracked: ['Vorpal'] }) };
    saved['blunt1'] = { name: 'Blunt', blob: codec.encode({ tracked: ['Vorpal'] }) };
    TestBed.resetTestingModule();
    await create('sharp1', 'blunt1');

    const [before, after, change] = Array.from(row('Vorpal')!.querySelectorAll('.compare-row-summary .num'));
    expect(before.querySelector('.fa-square-check')).not.toBeNull();
    expect(after.querySelector('.fa-square')).not.toBeNull();
    expect(change.textContent!.trim()).toBe('Lost');
    expect(row('Vorpal')!.querySelector('.compare-breakdown-type')!.textContent!.trim()).toBe('Checklist');
  });

  it('says so when a build is missing, and still shows the other', async () => {
    await create('old1', 'gone1');

    expect(text()).toContain('No saved build with this link');
    expect(el().querySelectorAll('select')[0].selectedOptions[0].textContent!.trim()).toBe('Old rings');
    expect(el().querySelector('.compare-row')).toBeNull();
  });

  it('says so when a build can\'t be read', async () => {
    saved['bad1'] = { name: 'Ancient', blob: 'not a build' };
    await create('old1', 'bad1');

    expect(text()).toContain('saved in a format this page can no longer read');
  });

  it('asks to sign in to pick builds, still showing the ones the link names', async () => {
    await create('old1', 'new1', { signedInAtStart: false });

    expect(el().querySelector('select')).toBeNull();
    expect(Array.from(el().querySelectorAll('.compare-picked')).map(picked => picked.textContent!.trim()))
      .toEqual(['Old rings', 'New rings']);
    expect(row(rings.affix)).toBeDefined();

    button('Sign in to pick from your builds')!.click();
    expect(signIn).toHaveBeenCalled();
  });

  it('swaps the two builds, and picks another', async () => {
    await create('old1', 'new1');

    button('Swap Before and After')!.click();
    expect(navigate).toHaveBeenCalledWith('/compare/new1/old1', { replaceUrl: true });

    const after = el().querySelectorAll('select')[1];
    after.value = 'old1';
    after.dispatchEvent(new Event('change'));
    expect(navigate).toHaveBeenCalledWith('/compare/old1/old1');
  });

  it('asks for the other build when the link names only one', async () => {
    await create('old1', null);

    expect(text()).toContain('Pick two builds');
    expect(el().querySelectorAll('select')[1].selectedOptions[0].textContent!.trim()).toBe('Pick a build…');
  });
});
