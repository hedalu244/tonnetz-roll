function components(value: string): readonly string[] {
  const withoutAlpha = value.split('/')[0]?.trim() ?? '';
  return withoutAlpha.split(/[\s,]+/).filter(Boolean);
}

function numberValue(value: string): number {
  const number = Number.parseFloat(value);
  if (!Number.isFinite(number))
    throw new Error(`Invalid color component: ${value}`);
  return value.endsWith('%') ? number / 100 : number;
}

function normalizeHue(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

function hueValue(value: string): number {
  const number = Number.parseFloat(value);
  if (value.endsWith('turn')) return normalizeHue(number * 360);
  if (value.endsWith('grad')) return normalizeHue(number * 0.9);
  if (value.endsWith('rad')) return normalizeHue((number * 180) / Math.PI);
  return normalizeHue(number);
}

function oklabHue(a: number, b: number): number {
  return normalizeHue((Math.atan2(b, a) * 180) / Math.PI);
}

function linearizeSrgb(channel: number): number {
  return channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
}

function srgbHue(red: number, green: number, blue: number): number {
  const r = linearizeSrgb(red);
  const g = linearizeSrgb(green);
  const b = linearizeSrgb(blue);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const oklabB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return oklabHue(a, oklabB);
}

export function colorHueDifference(first: string, second: string): number {
  const firstHue = colorHue(first);
  const secondHue = colorHue(second);
  const difference = Math.abs(firstHue - secondHue);
  return Math.min(difference, 360 - difference);
}

function colorHue(color: string): number {
  const oklch = color.match(/^oklch\((.*)\)$/i);
  if (oklch !== null) {
    const [, , hue] = components(oklch[1] ?? '');
    if (hue === undefined) throw new Error(`Invalid oklch color: ${color}`);
    return hueValue(hue);
  }

  const oklab = color.match(/^oklab\((.*)\)$/i);
  if (oklab !== null) {
    const [, a, b] = components(oklab[1] ?? '');
    if (a === undefined || b === undefined)
      throw new Error(`Invalid oklab color: ${color}`);
    return oklabHue(numberValue(a), numberValue(b));
  }

  const srgb = color.match(/^color\(srgb\s+(.*)\)$/i);
  const rgb = color.match(/^rgba?\((.*)\)$/i);
  if (srgb !== null || rgb !== null) {
    const channels = components(srgb?.[1] ?? rgb?.[1] ?? '').slice(0, 3);
    if (channels.length !== 3) throw new Error(`Invalid RGB color: ${color}`);
    const values = channels.map((channel) => {
      const value = numberValue(channel);
      return srgb !== null || channel.endsWith('%') ? value : value / 255;
    });
    const [red, green, blue] = values;
    if (red === undefined || green === undefined || blue === undefined)
      throw new Error(`Invalid RGB color: ${color}`);
    return srgbHue(red, green, blue);
  }

  throw new Error(`Unsupported computed color: ${color}`);
}
