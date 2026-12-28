import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { loadAccentParams, saveAccentParams } from '../accent/accent-storage';
import { DEFAULT_ACCENT_PARAMS, type AccentParams } from '../accent/generate-from-accent';
import { toHex } from '../../palette/color';
import { ImageReader } from './image-reader';
import { ImageTool } from './image-tool';

/** 10×10: mostly dark, with a blue band and a smaller red one. jsdom has no `ImageData`. */
function pixels(): ImageData {
  const data = new Uint8ClampedArray(400);
  for (let i = 0; i < 100; i++) {
    data.set(i < 60 ? [32, 32, 40, 255] : i < 90 ? [51, 102, 255, 255] : [224, 48, 48, 255], i * 4);
  }
  return { data, width: 10, height: 10, colorSpace: 'srgb' } as ImageData;
}

describe('ImageTool', () => {
  let fixture: ComponentFixture<ImageTool>;
  let element: HTMLElement;
  let read: (file: Blob) => Promise<ImageData>;

  async function create(): Promise<void> {
    TestBed.configureTestingModule({
      imports: [ImageTool],
      providers: [
        provideRouter([]),
        { provide: ImageReader, useValue: { read: (file: Blob) => read(file) } },
      ],
    });
    fixture = TestBed.createComponent(ImageTool);
    element = fixture.nativeElement;
    await fixture.whenStable();
  }

  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    read = async () => pixels();
  });
  afterEach(() => vi.restoreAllMocks());

  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  async function open(name = 'wall.png'): Promise<void> {
    const input = element.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [new File([], name)], configurable: true });
    input.dispatchEvent(new Event('change'));
    await settle();
  }

  async function click(text: string): Promise<void> {
    [...element.querySelectorAll<HTMLElement>('button, p-togglebutton')]
      .find((button) => button.textContent?.trim() === text)!
      .click();
    await fixture.whenStable();
  }

  async function selectRamp(name: string): Promise<void> {
    element.querySelector<HTMLInputElement>(`input[type=radio][value=${name}]`)!.click();
    await fixture.whenStable();
  }

  const candidates = () => [...element.querySelectorAll<HTMLButtonElement>('.candidate')];

  /** The palette being edited, as saved when leaving the tool. */
  function saved(): AccentParams {
    fixture.destroy();
    return loadAccentParams()!;
  }

  it('should use the best accent of the image and leave the ramps alone', async () => {
    await create();
    await open();
    expect(candidates().map((button) => button.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
    ]);
    const { accent, sources } = saved();
    expect(toHex(accent)).toBe('#3366ff');
    expect(sources).toEqual({});
  });

  it('should let the user take another candidate', async () => {
    await create();
    await open();
    candidates()[1].click();
    await fixture.whenStable();
    expect(toHex(saved().accent)).toBe('#e03030');
  });

  it('should suggest ramp colors only when asked to, and drop them again', async () => {
    await create();
    await open();
    await click('Every ramp');
    expect(element.querySelectorAll('.ramp small')).toHaveLength(4);
    await click('Accent only');
    expect(element.querySelector('.ramps')).toBeNull();
    expect(saved().sources).toEqual({});
  });

  it('should set and clear the color of one ramp', async () => {
    await create();
    await open();
    await click('Every ramp');
    await selectRamp('green');
    candidates()[0].click();
    await fixture.whenStable();
    await selectRamp('red');
    await click('Generate red from accent');
    const { sources } = saved();
    expect(Object.keys(sources).sort()).toEqual(['blue', 'green', 'neutral']);
  });

  it('should pick from the image with the keyboard', async () => {
    await create();
    await open();
    const picker = element.querySelector<HTMLElement>('[role=application]')!;
    const press = (key: string) => picker.dispatchEvent(new KeyboardEvent('keydown', { key }));
    press('ArrowDown'); // Shows the crosshair in the center.
    for (let i = 0; i < 10; i++) press('ArrowDown');
    press('Enter');
    await fixture.whenStable();
    const { h } = saved().accent;
    // The bottom row averages the red band with the blue above it: neither, but in between.
    expect(h).toBeGreaterThan(270);
    expect(h).toBeLessThan(385);
  });

  it('should show the ramps of a palette that already has their colors', async () => {
    saveAccentParams({
      ...DEFAULT_ACCENT_PARAMS,
      sources: { red: { mode: 'oklch', l: 0.6, c: 0.1, h: 20 } },
    });
    await create();
    expect(element.querySelector('.ramps')).not.toBeNull();
  });

  it('should keep the palette when the file is not an image', async () => {
    read = () => Promise.reject(new Error('Not an image'));
    await create();
    await open('notes.txt');
    expect(element.querySelector('[role=status]')?.textContent).toContain('could not be read');
    expect(element.querySelector('app-image-picker')).toBeNull();
  });

  it('should ignore an image that finishes loading after a newer one', async () => {
    const pending: ((image: ImageData) => void)[] = [];
    read = () => new Promise((resolve) => pending.push(resolve));
    await create();
    await open('first.png');
    await open('second.png');
    pending[1](pixels());
    pending[0](pixels());
    await settle();
    expect(element.querySelector('[role=status]')?.textContent).toContain('second.png');
  });
});
