import { hueDistance, toOklch, type Oklch } from '../../palette/color';
import {
  CHROMATIC_SLOTS,
  slotNearestTo,
  type RampName,
  type RampSources,
} from '../accent/generate-from-accent';
import { rgbToLab } from '../colorize/recolor';

/** Colors found in an image, best candidates first. */
export interface ImageColors {
  /** Distinct vivid hues, by how colorful they are and how much of the image they cover. */
  readonly accents: readonly Oklch[];
  /** Average near-gray of the shadows, midtones and highlights, by how much they cover. */
  readonly neutrals: readonly Oklch[];
}

/** The part of `ImageData` read here. */
export interface Pixels {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

/** Below this chroma a pixel counts as neutral. */
const MIN_CHROMA = 0.04;
/** Outside this lightness range hues are barely visible, and noisy in compressed images. */
const MIN_LIGHTNESS = 0.15;
const MAX_LIGHTNESS = 0.97;

const HUE_BINS = 72;
const BIN_DEGREES = 360 / HUE_BINS;
/** Weights of a hue bin's neighbors, so that noise does not split one color into several peaks. */
const SMOOTHING = [1, 2, 3, 2, 1];
/** Closest two hues may be to count as different colors; also how far each one reaches. */
const HUE_SEPARATION = 20;
/** Wider for hues that are not a peak, so the edges of one color do not count as another. */
const GRADIENT_SEPARATION = 35;

/** Smallest share of the image worth offering. */
const MIN_ACCENT_SHARE = 0.002;
const MIN_NEUTRAL_SHARE = 0.02;
const MAX_ACCENTS = 10;
/** A hue is also offered in a muted version when it differs at least this much from the vivid one. */
const MIN_CHROMA_STEP = 0.05;

/** Lightness limits between shadows, midtones and highlights. */
const SHADOWS_BELOW = 0.35;
const HIGHLIGHTS_FROM = 0.7;

/** Farthest a color may be from a ramp's usual hue to be suggested: "red" should stay reddish. */
const MAX_SUGGESTION_DISTANCE = 25;

/** Running OKLab average. */
class Average {
  count = 0;
  private l = 0;
  private a = 0;
  private b = 0;

  add(l: number, a: number, b: number): void {
    this.count++;
    this.l += l;
    this.a += a;
    this.b += b;
  }

  color(): Oklch {
    const { count, l, a, b } = this;
    return toOklch({ mode: 'oklab', l: l / count, a: a / count, b: b / count });
  }
}

/** Finds accent and neutral candidates; mostly transparent pixels are ignored. */
export function findColors({ data }: Pixels): ImageColors {
  const tones = [new Average(), new Average(), new Average()];
  const histogram = new Float64Array(HUE_BINS);
  /** Vivid pixels, as consecutive l, a, b, chroma, hue. */
  const vivid: number[] = [];
  let total = 0;

  for (let p = 0; p < data.length; p += 4) {
    if (data[p + 3] < 128) continue;
    total++;
    const { l, a, b } = rgbToLab(data[p], data[p + 1], data[p + 2]);
    const chroma = Math.hypot(a, b);
    if (chroma >= MIN_CHROMA && l >= MIN_LIGHTNESS && l <= MAX_LIGHTNESS) {
      const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
      histogram[Math.floor(hue / BIN_DEGREES) % HUE_BINS] += chroma;
      vivid.push(l, a, b, chroma, hue);
    } else {
      tones[l < SHADOWS_BELOW ? 0 : l < HIGHLIGHTS_FROM ? 1 : 2].add(l, a, b);
    }
  }

  return {
    accents: accentsOf(vivid, findHues(histogram), total),
    neutrals: tones
      .filter((tone) => tone.count > 0 && tone.count >= total * MIN_NEUTRAL_SHARE)
      .sort((x, y) => y.count - x.count)
      .map((tone) => tone.color()),
  };
}

/**
 * Distinct hues: the peaks of the smoothed histogram, strongest first, then the strongest hues
 * those leave uncovered, since a gradient spans many hues with a single peak or none.
 */
function findHues(histogram: Float64Array): number[] {
  const at = (values: Float64Array, bin: number) => values[(bin + HUE_BINS) % HUE_BINS];
  const smooth = histogram.map((_, bin) =>
    SMOOTHING.reduce((sum, weight, i) => sum + weight * at(histogram, bin + i - 2), 0),
  );
  const isPeak = (bin: number) =>
    smooth[bin] >= at(smooth, bin - 1) && smooth[bin] >= at(smooth, bin + 1);
  const bins = [...smooth.keys()]
    .filter((bin) => smooth[bin] > 0)
    .sort((x, y) => smooth[y] - smooth[x]);

  const hues: number[] = [];
  const addApart = (candidates: readonly number[], separation: number) => {
    for (const bin of candidates) {
      const hue = (bin + 0.5) * BIN_DEGREES;
      if (hues.every((other) => hueDistance(other, hue) >= separation)) hues.push(hue);
    }
  };
  addApart(bins.filter(isPeak), HUE_SEPARATION);
  addApart(bins, GRADIENT_SEPARATION);
  return hues;
}

function accentsOf(vivid: readonly number[], hues: readonly number[], total: number): Oklch[] {
  const groups = hues.map((): number[] => []);
  for (let i = 0; i < vivid.length; i += 5) {
    let nearest = -1;
    let distance = HUE_SEPARATION;
    for (let hue = 0; hue < hues.length; hue++) {
      const d = hueDistance(hues[hue], vivid[i + 4]);
      if (d < distance) {
        distance = d;
        nearest = hue;
      }
    }
    if (nearest >= 0) groups[nearest].push(i);
  }

  return groups
    .filter((group) => group.length > 0 && group.length >= total * MIN_ACCENT_SHARE)
    .flatMap((group) => {
      const weight = Math.sqrt(group.length / total);
      return shadesOf(vivid, group).map((color) => ({ color, score: weight * color.c }));
    })
    .sort((x, y) => y.score - x.score)
    .slice(0, MAX_ACCENTS)
    .map(({ color }) => color);
}

/** Average of a hue's most colorful quarter and, if clearly different, of its duller half. */
function shadesOf(vivid: readonly number[], group: readonly number[]): Oklch[] {
  const chromas = Float32Array.from(group, (i) => vivid[i + 3]).sort();
  const vividFrom = chromas[Math.floor(chromas.length * 0.75)];
  const mutedTo = chromas[Math.floor(chromas.length * 0.5)];
  const top = new Average();
  const bottom = new Average();
  for (const i of group) {
    // Rounded like the thresholds, so that a group of equal chromas is never left empty.
    const chroma = Math.fround(vivid[i + 3]);
    if (chroma >= vividFrom) top.add(vivid[i], vivid[i + 1], vivid[i + 2]);
    if (chroma <= mutedTo) bottom.add(vivid[i], vivid[i + 1], vivid[i + 2]);
  }
  const strong = top.color();
  const muted = bottom.color();
  return strong.c - muted.c >= MIN_CHROMA_STEP ? [strong, muted] : [strong];
}

/**
 * Source colors for the ramps the image has a fitting color for. The others are left out, and
 * so generated from the accent.
 */
export function suggestSources({ accents, neutrals }: ImageColors): RampSources {
  const sources: RampSources = {};
  if (neutrals.length > 0) sources.neutral = neutrals[0];
  for (const slot of CHROMATIC_SLOTS) {
    const color = accents.find(
      ({ h }) =>
        h !== undefined &&
        slotNearestTo(h) === slot &&
        hueDistance(h, slot.hue) <= MAX_SUGGESTION_DISTANCE,
    );
    if (color) sources[slot.name] = color;
  }
  return sources;
}

/** Candidates to offer for a ramp, most fitting first. */
export function candidatesFor(ramp: RampName, colors: ImageColors): readonly Oklch[] {
  if (ramp === 'accent') return colors.accents;
  if (ramp === 'neutral') return colors.neutrals;
  const { hue } = CHROMATIC_SLOTS.find((slot) => slot.name === ramp)!;
  const distance = (color: Oklch) => hueDistance(color.h ?? 0, hue);
  return [...colors.accents].sort((x, y) => distance(x) - distance(y));
}

/** Average color of the 3×3 pixels around a point; `undefined` where the image is transparent. */
export function colorAt({ data, width, height }: Pixels, x: number, y: number): Oklch | undefined {
  const average = new Average();
  for (let py = Math.max(0, y - 1); py <= Math.min(height - 1, y + 1); py++) {
    for (let px = Math.max(0, x - 1); px <= Math.min(width - 1, x + 1); px++) {
      const p = (py * width + px) * 4;
      if (data[p + 3] < 128) continue;
      const { l, a, b } = rgbToLab(data[p], data[p + 1], data[p + 2]);
      average.add(l, a, b);
    }
  }
  return average.count > 0 ? average.color() : undefined;
}
