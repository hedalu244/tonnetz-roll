import type { DeepPartial, OklchValue, PartColors } from './config';

export type PartColorPosition =
  | Readonly<{
      target: 'keyboard' | 'tonnetz';
      keyShape: 'white' | 'black';
      scale: 'inScale' | 'outsideScale';
    }>
  | Readonly<{
      target: 'background';
      scale: 'inScale' | 'outsideScale';
    }>
  | Readonly<{ target: 'notes' | 'glow' }>;

export const PART_COLOR_POSITIONS: readonly PartColorPosition[] = Object.freeze(
  [
    { target: 'keyboard', keyShape: 'white', scale: 'inScale' },
    { target: 'keyboard', keyShape: 'white', scale: 'outsideScale' },
    { target: 'keyboard', keyShape: 'black', scale: 'inScale' },
    { target: 'keyboard', keyShape: 'black', scale: 'outsideScale' },
    { target: 'tonnetz', keyShape: 'white', scale: 'inScale' },
    { target: 'tonnetz', keyShape: 'white', scale: 'outsideScale' },
    { target: 'tonnetz', keyShape: 'black', scale: 'inScale' },
    { target: 'tonnetz', keyShape: 'black', scale: 'outsideScale' },
    { target: 'background', scale: 'inScale' },
    { target: 'background', scale: 'outsideScale' },
    { target: 'notes' },
    { target: 'glow' },
  ],
);

export function partColorAt(
  colors: PartColors,
  position: PartColorPosition,
): OklchValue;
export function partColorAt(
  colors: DeepPartial<PartColors>,
  position: PartColorPosition,
): OklchValue | undefined;
export function partColorAt(
  colors: DeepPartial<PartColors>,
  position: PartColorPosition,
): OklchValue | undefined {
  if (position.target === 'keyboard' || position.target === 'tonnetz')
    return colors[position.target]?.[position.keyShape]?.[position.scale];
  if (position.target === 'background')
    return colors.background?.[position.scale];
  return colors[position.target];
}

export function partColorPatch(
  position: PartColorPosition,
  color: OklchValue,
): DeepPartial<PartColors> {
  if (position.target === 'keyboard' || position.target === 'tonnetz')
    return Object.freeze({
      [position.target]: Object.freeze({
        [position.keyShape]: Object.freeze({ [position.scale]: color }),
      }),
    });
  if (position.target === 'background')
    return Object.freeze({
      background: Object.freeze({ [position.scale]: color }),
    });
  return Object.freeze({ [position.target]: color });
}
