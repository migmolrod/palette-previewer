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

/** Fraction of the image's longest side that an arrow key moves, alone and with Shift. */
const STEP = 0.01;
const BIG_STEP = 0.1;

/**
 * Picks colors off an image with the pointer, or with the keyboard: arrows move the crosshair
 * and Enter or Space picks the color under it.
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
        (pointermove)="moveTo($event)"
        (pointerleave)="point.set(null)"
        (click)="clicked($event)"
      ></canvas>
      @if (point(); as at) {
        <span
          class="crosshair"
          [style.left.%]="((at.x + 0.5) / image().width) * 100"
          [style.top.%]="((at.y + 0.5) / image().height) * 100"
        ></span>
      }
    </div>
    <small id="image-picker-help">
      Click the image to set the {{ target() }} color, or move with the arrow keys (Shift for larger
      steps) and press Enter.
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
      overflow: hidden;
      border-radius: var(--p-content-border-radius);

      &:focus-visible {
        outline: var(--p-focus-ring-width) var(--p-focus-ring-style) var(--p-focus-ring-color);
        outline-offset: var(--p-focus-ring-offset);
      }
    }

    canvas {
      display: block;
      width: 100%;
      height: auto;
      cursor: crosshair;
    }

    .crosshair {
      position: absolute;
      width: 0.875rem;
      height: 0.875rem;
      border: 2px solid #fff;
      border-radius: 50%;
      box-shadow:
        0 0 0 1px #000,
        inset 0 0 0 1px #000;
      transform: translate(-50%, -50%);
      pointer-events: none;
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

  /** Image pixel under the crosshair. */
  protected readonly point = signal<Point | null>(null);
  protected readonly hovered = computed(() => {
    const point = this.point();
    const color = point && colorAt(this.image(), point.x, point.y);
    return color ? { hex: toHex(color), name: colorName(color) } : null;
  });

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  constructor() {
    effect(() => {
      const image = this.image();
      const canvas = this.canvas().nativeElement;
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext('2d')?.putImageData(image, 0, 0);
      this.point.set(null);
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
      const step = Math.max(1, Math.max(width, height) * (event.shiftKey ? BIG_STEP : STEP));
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
