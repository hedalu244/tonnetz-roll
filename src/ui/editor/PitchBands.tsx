import { memo } from 'react';
import type { OklchValue } from '../../application/config';
import type { EditorScene } from '../../application/scene';
import { oklchCss } from '../theme';

export function visibleGlowLabel(
  glow:
    | Readonly<{
        style: Readonly<{
          label: OklchValue;
          fill: OklchValue;
          opacity: number;
        }>;
      }>
    | null
    | undefined,
): OklchValue | undefined {
  return glow && glow.style.opacity > 0 && glow.style.fill.alpha > 0
    ? glow.style.label
    : undefined;
}

type PitchBandArea = 'tonnetz' | 'keyboard' | 'roll';

type PitchBandsProps = Readonly<{
  bands: EditorScene['pitchBands'];
  area: EditorScene['geometry']['contentLayout'][PitchBandArea];
  name: PitchBandArea;
  keyboardKeys?: EditorScene['keyboard']['keys'];
}>;

export const PitchBands = memo(function PitchBands({
  bands,
  area,
  name,
  keyboardKeys,
}: PitchBandsProps) {
  const keyboardKeysByStep = new Map(
    keyboardKeys?.map((key) => [key.step, key] as const) ?? [],
  );
  const orderedBands =
    name === 'keyboard' && keyboardKeys !== undefined
      ? [...bands].sort((left, right) => {
          const leftBlack = keyboardKeysByStep.get(left.step)?.black ?? false;
          const rightBlack = keyboardKeysByStep.get(right.step)?.black ?? false;
          return Number(leftBlack) - Number(rightBlack);
        })
      : bands;
  return orderedBands.map((band) => {
    const keyboardKey =
      name === 'keyboard' ? keyboardKeysByStep.get(band.step) : undefined;
    const bandX = keyboardKey?.black ? keyboardKey.rect.x : area.x;
    const bandWidth = keyboardKey?.black ? keyboardKey.rect.width : area.width;
    return (
      <g key={`band-${band.step}`}>
        {band.glow !== null && (
          <rect
            className={`pitch-band pitch-band--${name}${keyboardKey?.black ? ' pitch-band--keyboard-black' : ''}`}
            data-band-midi={band.midi ?? undefined}
            data-band-area={name}
            data-glow={band.glow.level}
            x={bandX}
            y={band.y}
            width={bandWidth}
            height={band.height}
            style={{
              fill: oklchCss(band.glow.style.fill),
              opacity:
                name === 'keyboard'
                  ? band.glow.style.opacity
                  : band.glow.style.backgroundOpacity,
            }}
          />
        )}
        {band.previewGlow !== null && (
          <rect
            className={`pitch-band pitch-band--${name}${keyboardKey?.black ? ' pitch-band--keyboard-black' : ''}`}
            data-band-midi={band.midi ?? undefined}
            data-band-area={name}
            data-glow="preview"
            x={bandX}
            y={band.y}
            width={bandWidth}
            height={band.height}
            style={{
              fill: oklchCss(band.previewGlow.style.fill),
              opacity:
                name === 'keyboard'
                  ? band.previewGlow.style.opacity
                  : band.previewGlow.style.backgroundOpacity,
            }}
          />
        )}
      </g>
    );
  });
});
