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
      key={key.midi}
      role="group"
      aria-label={`MIDI ${key.midi} の鍵盤`}
      className={`keyboard-key ${key.black ? 'keyboard-key--black' : 'keyboard-key--white'}`}
      data-midi={key.midi}
      data-in-scale={key.inScale}
    >
      <rect
        className="keyboard-key-shape"
        data-midi={key.midi}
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
        data-midi={key.midi}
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
  return keys.map(
    (key) =>
      key.label !== null && (
        <text
          key={`label-${key.midi}`}
          className="keyboard-key-label"
          data-midi={key.midi}
          x={key.rect.x}
          y={key.centerY}
          style={{
            fill: oklchCss(
              visibleGlowLabel(
                bands.find((band) => band.midi === key.midi)?.glow,
              ) ??
                visibleGlowLabel(
                  bands.find((band) => band.midi === key.midi)?.previewGlow,
                ) ??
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
