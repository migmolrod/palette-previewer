import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { saveAccentParams } from './accent-storage';
import { AccentTool } from './accent-tool';
import { DEFAULT_ACCENT_PARAMS } from './generate-from-accent';

describe('AccentTool', () => {
  let fixture: ComponentFixture<AccentTool>;

  async function create(): Promise<HTMLElement> {
    TestBed.configureTestingModule({ imports: [AccentTool], providers: [provideRouter([])] });
    fixture = TestBed.createComponent(AccentTool);
    await fixture.whenStable();
    return fixture.nativeElement;
  }

  beforeEach(() => localStorage.clear());

  it('should show the accent input inside the shared workspace', async () => {
    const element = await create();
    expect(element.querySelector('app-palette-workspace input#accent-color')).not.toBeNull();
    expect(element.querySelector('.sources')).toBeNull();
  });

  it('should tell which ramps have their own color, and generate them again', async () => {
    saveAccentParams({
      ...DEFAULT_ACCENT_PARAMS,
      sources: { red: { mode: 'oklch', l: 0.6, c: 0.1, h: 20 } },
    });
    const element = await create();
    expect(element.querySelector('.sources p')?.textContent).toContain('red');
    element.querySelector<HTMLButtonElement>('.sources button')!.click();
    await fixture.whenStable();
    expect(element.querySelector('.sources')).toBeNull();
  });
});
