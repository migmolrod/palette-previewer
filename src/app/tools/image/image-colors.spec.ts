import { colorAt, candidatesFor, findColors, suggestSources, type Pixels } from './image-colors';
import { hueDistance, parseColor, toHex } from '../../palette/color';

/** An image one pixel tall, with the given number of pixels of each color. */
function image(...areas: [hex: string, count: number][]): Pixels {
  const pixels = areas.flatMap(([hex, count]) => {
    const rgb = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
    return Array.from({ length: count }, () => [...rgb, 255]).flat();
  });
  return { data: Uint8ClampedArray.from(pixels), width: pixels.length / 4, height: 1 };
}

const hexes = (colors: readonly Parameters<typeof toHex>[0][]) => colors.map(toHex);

describe('image colors', () => {
  it('should offer each vivid hue once, the most prominent first', () => {
    const { accents } = findColors(
      image(['#1e1e2e', 600], ['#3366ff', 300], ['#3467fe', 50], ['#e03030', 50]),
    );
    expect(accents).toHaveLength(2);
    expect(hueDistance(accents[0].h!, parseColor('#3366ff')!.h!)).toBeLessThan(2);
    expect(hueDistance(accents[1].h!, parseColor('#e03030')!.h!)).toBeLessThan(2);
  });

  it('should find a hue that straddles 0°', () => {
    const { accents } = findColors(image(['#e0407f', 50], ['#e04075', 50], ['#e04085', 50]));
    expect(accents).toHaveLength(1);
  });

  it('should offer several hues of a smooth gradient', () => {
    const steps = Array.from({ length: 100 }, (_, i): [string, number] => [
      toHex({ mode: 'oklch', l: 0.65, c: 0.1, h: 300 + i }),
      100 + i, // Ever stronger, so that only the end of the gradient peaks.
    ]);
    const { accents } = findColors(image(...steps));
    expect(accents.length).toBeGreaterThanOrEqual(3);
  });

  it('should also offer the muted version of a hue', () => {
    const { accents } = findColors(image(['#8f9fcf', 80], ['#2255ff', 30]));
    expect(accents).toHaveLength(2);
    expect(accents[0].c).toBeGreaterThan(accents[1].c + 0.05);
  });

  it('should ignore specks and transparent pixels', () => {
    const pixels = image(['#222222', 2000], ['#ff0000', 2], ['#00ff00', 500]);
    pixels.data.fill(0, 2002 * 4);
    expect(findColors(pixels).accents).toEqual([]);
  });

  it('should average the neutrals per tone, the largest first', () => {
    const { neutrals } = findColors(image(['#eeeeee', 100], ['#202028', 300], ['#808080', 1]));
    expect(hexes(neutrals)).toEqual(['#202028', '#eeeeee']);
  });

  it('should find nothing in an empty or fully transparent image', () => {
    const empty = { accents: [], neutrals: [] };
    expect(findColors(image())).toEqual(empty);
    expect(findColors({ data: new Uint8ClampedArray(16), width: 2, height: 2 })).toEqual(empty);
  });

  it('should suggest only colors close to what each ramp stands for', () => {
    const colors = findColors(image(['#202028', 300], ['#e03030', 50], ['#3366ff', 50]));
    const sources = suggestSources(colors);
    expect(Object.keys(sources).sort()).toEqual(['blue', 'neutral', 'red']);
    expect(toHex(sources.red!)).toBe('#e03030');
  });

  it('should order the candidates of a ramp by hue', () => {
    const colors = findColors(image(['#3366ff', 500], ['#e03030', 50]));
    expect(hexes(candidatesFor('accent', colors))).toEqual(['#3366ff', '#e03030']);
    expect(hexes(candidatesFor('red', colors))).toEqual(['#e03030', '#3366ff']);
    expect(candidatesFor('neutral', colors)).toEqual([]);
  });

  it('should sample the color around a point, up to the edges', () => {
    const pixels = image(['#ff0000', 3], ['#0000ff', 3]);
    expect(toHex(colorAt(pixels, 0, 0)!)).toBe('#ff0000');
    expect(toHex(colorAt(pixels, 5, 0)!)).toBe('#0000ff');
    pixels.data.fill(0);
    expect(colorAt(pixels, 0, 0)).toBeUndefined();
  });
});
