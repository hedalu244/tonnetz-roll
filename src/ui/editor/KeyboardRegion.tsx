import { memo } from 'react';
import type { EditorScene } from '../../application/scene';
import { oklchCss } from '../theme';
import { visibleGlowLabel, PitchBands } from './PitchBands';

type KeyboardKeysProps = Readonly<{
  keys: EditorScene['keyboard']['keys'];
}>;

const KeyboardKeys = memo(function KeyboardKeys({ keys }: KeyboardKeysProps) {
  return keys.map((key) => (
    <g
      key={key.step}
      role="group"
      aria-label={`${key.noteName ?? `音高 ${key.step}`} の鍵盤`}
      className={`keyboard-key ${key.black ? 'keyboard-key--black' : 'keyboard-key--white'}`}
      data-midi={key.midi ?? undefined}
      data-in-scale={key.inScale}
    >
      <rect
        className="keyboard-key-shape"
        data-midi={key.midi ?? undefined}
        x={key.rect.x}
        y={key.rect.y}
        width={key.rect.width}
        height={key.rect.height}
        style={{
          fill: oklchCss(key.style.fill),
          fillOpacity: key.style.opacity,
        }}
      />
      <rect
        className="keyboard-key-center"
        data-midi={key.midi ?? undefined}
        {...key.centerRect}
      />
    </g>
  ));
});

type KeyboardLabelsProps = Readonly<{
  keys: EditorScene['keyboard']['keys'];
  bands: EditorScene['pitchBands'];
}>;

const KeyboardLabels = memo(function KeyboardLabels({
  keys,
  bands,
}: KeyboardLabelsProps) {
  const bandsByStep = new Map(bands.map((band) => [band.step, band] as const));
  return keys.map(
    (key) =>
      key.label !== null && (
        <text
          key={`label-${key.step}`}
          className="keyboard-key-label"
          data-midi={key.midi ?? undefined}
          x={key.rect.x}
          y={key.centerY}
          style={{
            fill: oklchCss(
              visibleGlowLabel(bandsByStep.get(key.step)?.glow) ??
                visibleGlowLabel(bandsByStep.get(key.step)?.previewGlow) ??
                key.style.label,
            ),
          }}
        >
          {key.label}
        </text>
      ),
  );
});

type KeyboardProps = Readonly<{
  data: EditorScene['keyboard'];
  pitchBands: EditorScene['pitchBands'];
  area: EditorScene['geometry']['contentLayout']['keyboard'];
}>;

export const KeyboardRegion = memo(function KeyboardRegion({
  data,
  pitchBands,
  area,
}: KeyboardProps) {
  return (
    <g className="keyboard-region" data-testid="keyboard-area">
      <KeyboardKeys keys={data.keys} />
      <PitchBands
        bands={pitchBands}
        area={area}
        name="keyboard"
        keyboardKeys={data.keys}
      />
      <KeyboardLabels keys={data.keys} bands={pitchBands} />
    </g>
  );
});
