import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { FieldsetModule } from 'primeng/fieldset';
import { SelectButtonModule } from 'primeng/selectbutton';
import { colorName } from '../../palette/color-name';
import { toHex, type Oklch } from '../../palette/color';
import { ColorInput } from '../../ui/color-input/color-input';
import { AccentStore } from '../accent/accent-store';
import { rampByName, type RampName, type RampSources } from '../accent/generate-from-accent';
import { PaletteWorkspace } from '../accent/palette-workspace/palette-workspace';
import { candidatesFor, findColors, suggestSources, type ImageColors } from './image-colors';
import { ImagePicker } from './image-picker/image-picker';
import { ImageReader } from './image-reader';

/** What to take from the image: only the accent, or a color for each ramp too. */
type Scope = 'accent' | 'ramps';

interface OpenedImage {
  readonly name: string;
  readonly pixels: ImageData;
  readonly colors: ImageColors;
}

const RAMPS: readonly RampName[] = [
  'accent',
  'neutral',
  'red',
  'yellow',
  'green',
  'cyan',
  'blue',
  'magenta',
];

/**
 * Generates a palette from the colors of an image. It suggests an accent, and optionally a color
 * per ramp; each can be replaced with another candidate or any color of the image. The image
 * itself is not kept: only the chosen colors are part of the palette.
 */
@Component({
  imports: [
    ButtonModule,
    ColorInput,
    FieldsetModule,
    FormsModule,
    ImagePicker,
    PaletteWorkspace,
    SelectButtonModule,
  ],
  providers: [AccentStore],
  selector: 'app-image-tool',
  styleUrl: './image-tool.scss',
  templateUrl: './image-tool.html',
})
export class ImageTool {
  protected readonly store = inject(AccentStore);
  private readonly reader = inject(ImageReader);

  protected readonly scopes: { label: string; value: Scope }[] = [
    { label: 'Accent only', value: 'accent' },
    { label: 'Every ramp', value: 'ramps' },
  ];
  /** Follows the palette when it has ramp colors, e.g. one opened from the library. */
  protected readonly scope = linkedSignal<RampSources, Scope>({
    source: this.store.sources,
    computation: (sources, previous) =>
      Object.keys(sources).length > 0 ? 'ramps' : (previous?.value ?? 'accent'),
  });

  private readonly selectedRamp = signal<RampName>('accent');
  /** Ramp that picked colors go to. */
  protected readonly target = computed(() =>
    this.scope() === 'accent' ? 'accent' : this.selectedRamp(),
  );
  /** Color the target ramp is built from; `null` while it is generated from the accent. */
  private readonly source = computed(() => this.sourceOf(this.target()));
  protected readonly generated = computed(() => this.source() === null);
  protected readonly targetColor = computed(
    () => this.source() ?? rampByName(this.store.result(), this.target())[500],
  );

  protected readonly ramps = computed(() =>
    RAMPS.map((name) => ({
      name,
      hex: toHex(rampByName(this.store.result(), name)[500]),
      generated: this.sourceOf(name) === null,
    })),
  );

  protected readonly image = signal<OpenedImage | null>(null);
  protected readonly candidates = computed(() => {
    const image = this.image();
    if (!image) return [];
    const source = this.source();
    const current = source && toHex(source);
    return candidatesFor(this.target(), image.colors).map((color) => {
      const hex = toHex(color);
      return { color, hex, label: `${colorName(color)} ${hex}`, selected: hex === current };
    });
  });

  protected readonly dragging = signal(false);
  /** Result of opening an image, announced to screen readers. */
  protected readonly status = signal('');
  /** Identifies the last opened file, so that a slower earlier one cannot replace it. */
  private lastOpened = 0;

  protected setScope(scope: Scope): void {
    if (scope === 'accent') this.store.setSources({});
    this.scope.set(scope);
    const image = this.image();
    if (scope === 'ramps' && image) this.store.setSources(suggestSources(image.colors));
  }

  protected select(ramp: RampName): void {
    this.selectedRamp.set(ramp);
  }

  /** Builds the target ramp from `color`. */
  protected assign(color: Oklch): void {
    const target = this.target();
    if (target === 'accent') this.store.setAccent(color);
    else this.store.setSource(target, color);
  }

  /** Generates the target ramp from the accent again. */
  protected clearTarget(): void {
    const target = this.target();
    if (target !== 'accent') this.store.setSource(target, null);
  }

  /** Takes the best candidates of the image, replacing the current choices. */
  protected applySuggestions({ colors }: OpenedImage): void {
    if (colors.accents.length > 0) this.store.setAccent(colors.accents[0]);
    if (this.scope() === 'ramps') this.store.setSources(suggestSources(colors));
  }

  protected choose(input: HTMLInputElement): void {
    const file = input.files?.[0];
    input.value = '';
    if (file) void this.open(file);
  }

  protected dropped(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    const file = event.dataTransfer?.files[0];
    if (file) void this.open(file);
  }

  protected dragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(true);
  }

  private async open(file: File): Promise<void> {
    const opened = ++this.lastOpened;
    this.status.set(`Reading ${file.name}…`);
    let pixels: ImageData;
    try {
      pixels = await this.reader.read(file);
    } catch {
      if (opened === this.lastOpened) {
        this.status.set(`${file.name} could not be read as an image`);
      }
      return;
    }
    if (opened !== this.lastOpened) return;
    const image = { name: file.name, pixels, colors: findColors(pixels) };
    this.image.set(image);
    this.applySuggestions(image);
    const count = image.colors.accents.length;
    this.status.set(
      count > 0
        ? `${file.name}: ${count} accent ${count === 1 ? 'candidate' : 'candidates'}`
        : `${file.name} has no vivid colors to suggest as accent; the current one is kept`,
    );
  }

  private sourceOf(ramp: RampName): Oklch | null {
    return ramp === 'accent' ? this.store.accent() : (this.store.sources()[ramp] ?? null);
  }
}
