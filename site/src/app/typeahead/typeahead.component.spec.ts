import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AppModule } from '../app.module';
import { TypeaheadComponent } from './typeahead.component';

describe('TypeaheadComponent', () => {
  let component: TypeaheadComponent;
  let fixture: ComponentFixture<TypeaheadComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ AppModule ]
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(TypeaheadComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('when the term matches nothing', () => {
    const note = () => (fixture.nativeElement as HTMLElement).querySelector('.typeahead-empty')!.textContent!.trim();

    async function type(text: string) {
      const input = (fixture.nativeElement as HTMLElement).querySelector('input')!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      // Past the search's debounce.
      await new Promise(resolve => setTimeout(resolve, 250));
      fixture.detectChanges();
      return input;
    }

    beforeEach(() => {
      component.source = [{ name: 'Sword of Shadow' }];
    });

    it('says so, where a blank box would look like a search that never ran', async () => {
      await type('zzzz');
      expect(note()).toBe('No matches');
    });

    it('says nothing while there are results, or once the box is left', async () => {
      await type('sword');
      expect(note()).toBe('');

      const input = await type('zzzz');
      input.dispatchEvent(new Event('blur'));
      fixture.detectChanges();
      expect(note()).toBe('');
    });
  });

  describe('on a touch screen', () => {
    // A stand-in for the part of the page the on-screen keyboard leaves visible.
    class FakeViewport extends EventTarget {
      offsetTop = 0;
      height = 400;
    }
    let viewport: FakeViewport;
    let originalMatchMedia: typeof window.matchMedia;
    let originalViewport: PropertyDescriptor | undefined;
    let touchFixture: ComponentFixture<TypeaheadComponent>;
    let input: HTMLInputElement;
    const room = () => document.documentElement.style.getPropertyValue('--typeahead-room');

    beforeEach(() => {
      originalMatchMedia = window.matchMedia;
      originalViewport = Object.getOwnPropertyDescriptor(window, 'visualViewport');
      window.matchMedia = ((query: string) => ({ matches: query !== '(pointer: fine)', media: query })) as unknown as typeof window.matchMedia;
      viewport = new FakeViewport();
      Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });

      touchFixture = TestBed.createComponent(TypeaheadComponent);
      touchFixture.detectChanges();
      input = (touchFixture.nativeElement as HTMLElement).querySelector('input')!;
      input.scrollIntoView = vi.fn();
      input.getBoundingClientRect = () => ({ top: 100, bottom: 140 }) as DOMRect;
    });

    afterEach(() => {
      touchFixture.destroy();
      window.matchMedia = originalMatchMedia;
      if (originalViewport) {
        Object.defineProperty(window, 'visualViewport', originalViewport);
      } else {
        delete (window as { visualViewport?: unknown }).visualViewport;
      }
    });

    it('opens the results under the field, never flipped above it', () => {
      expect(touchFixture.componentInstance.placement).toBe('bottom-start');
    });

    it('scrolls the field up and fits the results above the keyboard while it has focus', () => {
      input.dispatchEvent(new Event('focus'));
      expect(input.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' });
      expect(room()).toBe('252px'); // 400 visible - 140 under the field - 8 margin

      // The keyboard comes up: less room, and the field is put back at the top.
      viewport.height = 300;
      viewport.dispatchEvent(new Event('resize'));
      expect(input.scrollIntoView).toHaveBeenCalledTimes(2);
      expect(room()).toBe('152px');

      input.dispatchEvent(new Event('blur'));
      expect(room()).toBe('');
      viewport.dispatchEvent(new Event('resize'));
      expect(input.scrollIntoView).toHaveBeenCalledTimes(2);
    });

    it('lets go of the page when destroyed with focus', () => {
      input.dispatchEvent(new Event('focus'));
      touchFixture.destroy();
      expect(room()).toBe('');
    });
  });
});
