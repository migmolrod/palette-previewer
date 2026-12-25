import {
  Component,
  computed,
  effect,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { colorName } from '../../../palette/color-name';
import { toHex, type Oklch } from '../../../palette/color';
import { colorAt } from '../image-colors';

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Arrow key directions. */
const DIRECTIONS: Readonly<Record<string, Point>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

/** Fraction of the image's longest side that an arrow key moves with Shift; alone, one pixel. */
const BIG_STEP = 0.05;

/** Image pixels across the magnifier; odd, so that one is in the center. */
const LENS_PIXELS = 33;

/**
 * Picks colors off an image with the pointer, or with the keyboard: arrows move the point
 * and Enter or Space picks its color. A magnifier shows the pixels around it.
 */
@Component({
  selector: 'app-image-picker',
  template: `
    <div
      class="frame"
      role="application"
      tabindex="0"
      aria-describedby="image-picker-help"
      [attr.aria-label]="'Pick the ' + target() + ' color from the image'"
      (keydown)="pressed($event)"
    >
      <canvas
        #canvas
        class="image"
        (pointermove)="moveTo($event)"
        (pointerleave)="point.set(null)"
        (click)="clicked($event)"
      ></canvas>
      @if (point(); as at) {
        <span
          class="lens"
          [style.left.%]="((at.x + 0.5) / image().width) * 100"
          [style.top.%]="((at.y + 0.5) / image().height) * 100"
        >
          <canvas #lens [width]="lensPixels" [height]="lensPixels"></canvas>
          <span class="sample"></span>
        </span>
      }
    </div>
    <small id="image-picker-help">
      Click the image to set the {{ target() }} color, or move pixel by pixel with the arrow keys
      (Shift for larger steps) and press Enter.
    </small>
    <p class="readout" aria-live="polite">
      @if (hovered(); as color) {
        <span class="chip" [style.background-color]="color.hex"></span>
        {{ color.hex }} {{ color.name }}
      }
    </p>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .frame {
      position: relative;
      border-radius: var(--p-content-border-radius);

      &:focus-visible {
        outline: var(--p-focus-ring-width) var(--p-focus-ring-style) var(--p-focus-ring-color);
        outline-offset: var(--p-focus-ring-offset);
      }
    }

    .image {
      display: block;
      width: 100%;
      height: auto;
      border-radius: inherit;
      cursor: none; /* The magnifier marks the spot. */
    }

    .lens {
      position: absolute;
      z-index: 1;
      width: 8.25rem;
      height: 8.25rem;
      border: 2px solid #fff;
      border-radius: 50%;
      box-shadow:
        0 0 0 1px #000,
        0 0.25rem 1rem rgb(0 0 0 / 50%);
      background: var(--p-content-background);
      overflow: hidden;
      transform: translate(-50%, -50%);
      pointer-events: none;

      canvas {
        display: block;
        width: 100%;
        height: 100%;
        image-rendering: pixelated;
      }
    }

    /* The 3×3 pixels that are averaged. */
    .sample {
      position: absolute;
      inset: calc(50% - 50% * 3 / 33);
      outline: 1px solid #fff;
      box-shadow: 0 0 0 2px #000;
    }

    small {
      color: var(--p-text-muted-color);
    }

    .readout {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      min-height: 1.25rem;
      margin: 0;
      font-family: ui-monospace, monospace;
      font-size: 0.8125rem;
    }

    .chip {
      width: 1.25rem;
      height: 1.25rem;
      border-radius: 0.25rem;
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--p-text-color) 25%, transparent);
    }
  `,
})
export class ImagePicker {
  readonly image = input.required<ImageData>();
  /** Name of what the picked color is for. */
  readonly target = input.required<string>();
  readonly picked = output<Oklch>();

  protected readonly lensPixels = LENS_PIXELS;

  /** Image pixel the magnifier is centered on. */
  protected readonly point = signal<Point | null>(null);
  protected readonly hovered = computed(() => {
    const point = this.point();
    const color = point && colorAt(this.image(), point.x, point.y);
    return color ? { hex: toHex(color), name: colorName(color) } : null;
  });

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly lens = viewChild<ElementRef<HTMLCanvasElement>>('lens');

  constructor() {
    effect(() => {
      const image = this.image();
      const canvas = this.canvas().nativeElement;
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext('2d')?.putImageData(image, 0, 0);
      this.point.set(null);
    });
    effect(() => {
      const point = this.point();
      const context = this.lens()?.nativeElement.getContext('2d');
      if (!point || !context) return;
      const center = (LENS_PIXELS - 1) / 2;
      context.clearRect(0, 0, LENS_PIXELS, LENS_PIXELS);
      context.putImageData(this.image(), center - point.x, center - point.y);
    });
  }

  protected moveTo(event: MouseEvent): void {
    const { width, height } = this.image();
    const box = this.canvas().nativeElement.getBoundingClientRect();
    this.setPoint(
      ((event.clientX - box.left) / box.width) * width,
      ((event.clientY - box.top) / box.height) * height,
    );
  }

  protected clicked(event: MouseEvent): void {
    this.moveTo(event);
    this.pick();
  }

  protected pressed(event: KeyboardEvent): void {
    const { width, height } = this.image();
    const direction = DIRECTIONS[event.key];
    const point = this.point();
    if (direction) {
      const step = event.shiftKey ? Math.max(1, Math.max(width, height) * BIG_STEP) : 1;
      if (point) this.setPoint(point.x + direction.x * step, point.y + direction.y * step);
      else this.setPoint(width / 2, height / 2);
    } else if (event.key === 'Enter' || event.key === ' ') {
      this.pick();
    } else {
      return;
    }
    event.preventDefault();
  }

  private setPoint(x: number, y: number): void {
    const { width, height } = this.image();
    this.point.set({ x: clampIndex(x, width), y: clampIndex(y, height) });
  }

  private pick(): void {
    const point = this.point();
    const color = point && colorAt(this.image(), point.x, point.y);
    if (color) this.picked.emit(color);
  }
}

function clampIndex(value: number, size: number): number {
  return Math.min(size - 1, Math.max(0, Math.floor(value)));
}
