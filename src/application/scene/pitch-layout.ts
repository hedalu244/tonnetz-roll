import { MIDI_NOTE_MAX } from '../../core/model';
import type {
  MidiNote,
  Project,
  ScaleDefinition,
  Tick,
} from '../../core/model';
import type { ScaleSegment, TimelineDefaults } from '../../core/timeline';
import { scaleSegments } from '../../core/timeline';
import { log2HzToY, midiLog2, tickToX } from '../../core/geometry';
import type { PitchAxis, Rect, TimeAxis } from '../../core/geometry';
import type {
  PitchBand,
  PitchRow,
  KeyboardKey,
  SceneGlow,
  SceneInput,
  SceneRowSegment,
} from './types';
import type { SceneStyleResolver } from './style-resolver';
import { pitchClass, isBlackKey } from './scene-common';
import { finitePositive, intersecting } from './geometry';
import { noteName } from './labels';
import { makePreviewGlow } from './glow';

export type PitchRowsAndKeysInput = Readonly<{
  rollArea: Rect;
  keyboardArea: Rect;
  pitchAxis: PitchAxis;
  timeAxis: TimeAxis;
  pitchRowHeight: number;
  midiReference: SceneInput['midiReference'];
  scalePitchClasses: ReadonlySet<number>;
  scaleMap: Project['scaleMap'];
  timelineDefaults: TimelineDefaults;
  pitchClassesForScale: (scale: ScaleDefinition) => ReadonlySet<number>;
  styles: SceneStyleResolver;
}>;

export function buildPitchRowsAndKeys(
  input: PitchRowsAndKeysInput,
): Readonly<{ pitchRows: readonly PitchRow[]; keys: readonly KeyboardKey[] }> {
  const { rollArea: area, keyboardArea, pitchAxis, timeAxis } = input;
  const height = finitePositive(input.pitchRowHeight, 1);
  const whiteKeys: KeyboardKey[] = [];
  const blackKeys: KeyboardKey[] = [];
  const pitchRows: PitchRow[] = [];
  const visibleStart = Math.max(0, timeAxis.originTick);
  const visibleEnd = visibleStart + area.width / timeAxis.pixelsPerTick;
  const scaleResult = scaleSegments(
    { scaleMap: input.scaleMap },
    visibleStart as Tick,
    visibleEnd as Tick,
    input.timelineDefaults,
  );
  const timelineScales: readonly ScaleSegment[] = scaleResult.ok
    ? scaleResult.value
    : Object.freeze([
        Object.freeze({
          from: visibleStart as Tick,
          to: visibleEnd as Tick,
          scale: input.timelineDefaults.scale,
        }),
      ]);

  for (let midiNumber = MIDI_NOTE_MAX; midiNumber >= 0; midiNumber -= 1) {
    const midi = midiNumber as MidiNote;
    const centerY = log2HzToY(
      pitchAxis,
      midiLog2(input.midiReference, midiNumber),
    );
    const black = isBlackKey(midiNumber);
    const rowRect = Object.freeze({
      x: area.x,
      y: centerY - height / 2,
      width: area.width,
      height,
    });
    const inScale = input.scalePitchClasses.has(pitchClass(midiNumber));
    if (intersecting(rowRect, area)) {
      const colorSegments: SceneRowSegment[] = timelineScales.flatMap(
        (segment) => {
          const from = Math.max(visibleStart, segment.from);
          const to = Math.min(visibleEnd, segment.to);
          if (to <= from) return [];
          const segmentInScale = input
            .pitchClassesForScale(segment.scale)
            .has(pitchClass(midiNumber));
          const clippedFrom = from as Tick;
          const clippedTo = to as Tick;
          return [
            Object.freeze({
              from: clippedFrom,
              to: clippedTo,
              rect: Object.freeze({
                x: tickToX(timeAxis, clippedFrom),
                y: rowRect.y,
                width: (to - from) * timeAxis.pixelsPerTick,
                height: rowRect.height,
              }),
              inScale: segmentInScale,
              style: input.styles.row({
                pitchClass: pitchClass(midiNumber),
                inScale: segmentInScale,
              }),
            }),
          ];
        },
      );
      pitchRows.push(
        Object.freeze({
          midi,
          y: centerY,
          height,
          black,
          rect: rowRect,
          inScale,
          style: input.styles.row({
            pitchClass: pitchClass(midiNumber),
            inScale,
          }),
          colorSegments: Object.freeze(colorSegments),
        }),
      );
    }

    let rect: Rect;
    if (black) {
      rect = Object.freeze({
        x: keyboardArea.x,
        y: centerY - height / 2,
        width: keyboardArea.width * 0.62,
        height,
      });
    } else {
      const pc = pitchClass(midiNumber);
      const cde = pc === 0 || pc === 2 || pc === 4;
      const anchorMidi = cde ? midiNumber - pc : midiNumber - (pc - 5);
      const anchorY = log2HzToY(
        pitchAxis,
        midiLog2(input.midiReference, anchorMidi),
      );
      const index = cde ? pc / 2 : (pc - 5) / 2;
      const keyHeight = height * (cde ? 5 / 3 : 7 / 4);
      const lowerBoundary = anchorY + height / 2;
      rect = Object.freeze({
        x: keyboardArea.x,
        y: lowerBoundary - (index + 1) * keyHeight,
        width: keyboardArea.width,
        height: keyHeight,
      });
    }
    const centerRect = Object.freeze({
      x: rect.x,
      y: centerY - height / 2,
      width: rect.width,
      height,
    });
    if (keyboardArea.width <= 0 || !intersecting(rect, keyboardArea)) continue;
    const key: KeyboardKey = Object.freeze({
      midi,
      centerY,
      rect,
      centerRect,
      black,
      inScale: input.scalePitchClasses.has(pitchClass(midiNumber)),
      style: input.styles.surface(
        {
          pitchClass: pitchClass(midiNumber),
          inScale: input.scalePitchClasses.has(pitchClass(midiNumber)),
        },
        'keyboard',
      ),
      label: pitchClass(midiNumber) === 0 ? noteName(midiNumber) : null,
    });
    if (black) blackKeys.push(key);
    else whiteKeys.push(key);
  }

  return Object.freeze({
    pitchRows: Object.freeze(pitchRows),
    keys: Object.freeze([...whiteKeys, ...blackKeys]),
  });
}

export function buildPitchBands(
  pitchRows: readonly PitchRow[],
  glowByMidi: ReadonlyMap<MidiNote, SceneGlow>,
  previewGlow: ReturnType<typeof makePreviewGlow>,
): readonly PitchBand[] {
  const bands: PitchBand[] = [];
  for (const row of pitchRows) {
    const glow = glowByMidi.get(row.midi) ?? null;
    const rowPreviewGlow = previewGlow.byMidi.get(row.midi) ?? null;
    if (glow === null && rowPreviewGlow === null) continue;
    bands.push(
      Object.freeze({
        midi: row.midi,
        y: row.rect.y,
        height: row.height,
        glow,
        previewGlow: rowPreviewGlow,
      }),
    );
  }
  return Object.freeze(bands);
}
