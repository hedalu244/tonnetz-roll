import type {
  Project,
  RepresentativeProjection,
  ScaleDefinition,
  Tick,
} from '../../core/model';
import { scaleSegments } from '../../core/timeline';
import type { ScaleSegment, TimelineDefaults } from '../../core/timeline';
import { log2HzToY, tickToX } from '../../core/geometry';
import type { PitchAxis, Rect, TimeAxis } from '../../core/geometry';
import { representGridStep, pitchToMidi } from '../../core/pitch';
import type { PitchSystem } from '../../core/pitch';
import type {
  PitchBand,
  PitchRow,
  KeyboardKey,
  SceneGlow,
  SceneInput,
  SceneRowSegment,
} from './types';
import type { SceneStyleResolver } from './style-resolver';
import { stepInfo } from './scene-common';
import { finitePositive, intersecting } from './geometry';
import { makePreviewGlow } from './glow';

type WhiteKeyGroup = Readonly<{
  startClass: number;
  span: number;
  whiteClasses: readonly number[];
}>;

export type PitchRowsAndKeysInput = Readonly<{
  space: Project['space'];
  projection: RepresentativeProjection;
  rollArea: Rect;
  keyboardArea: Rect;
  pitchAxis: PitchAxis;
  timeAxis: TimeAxis;
  pitchRowHeight: number;
  midiReference: SceneInput['midiReference'];
  pitchSystem: PitchSystem;
  scale: ScaleDefinition;
  scaleMap: Project['scaleMap'];
  timelineDefaults: TimelineDefaults;
  styles: SceneStyleResolver;
}>;

function centerYForStep(
  pitchAxis: PitchAxis,
  system: PitchSystem,
  step: number,
): number {
  if (system.log2HzPerStep === null) return pitchAxis.referenceY;
  return log2HzToY(
    pitchAxis,
    Math.log2(system.originHz) + step * system.log2HzPerStep,
  );
}

function whiteKeyGroups(system: PitchSystem): readonly WhiteKeyGroup[] {
  const classes = system.periodClasses;
  const period = system.stepsPerPeriod;
  if (
    classes === null ||
    period === null ||
    classes.length !== period ||
    period <= 0
  )
    return Object.freeze([]);
  const whiteClasses = classes.flatMap(({ keyShape }, index) =>
    keyShape === 'white' ? [index] : [],
  );
  if (whiteClasses.length === 0) return Object.freeze([]);
  const groups: WhiteKeyGroup[] = [];
  let current = [whiteClasses[0]!];
  for (let index = 1; index < whiteClasses.length; index += 1) {
    const currentClass = whiteClasses[index - 1]!;
    const nextClass = whiteClasses[index]!;
    if (nextClass - currentClass !== 2) {
      groups.push(
        Object.freeze({
          startClass: current[0]!,
          span: current[current.length - 1]! - current[0]! + 1,
          whiteClasses: Object.freeze(current),
        }),
      );
      current = [];
    } else {
      current.push(nextClass);
    }
    if (current.length === 0) current.push(nextClass);
  }
  groups.push(
    Object.freeze({
      startClass: current[0]!,
      span: current[current.length - 1]! - current[0]! + 1,
      whiteClasses: Object.freeze(current),
    }),
  );
  return Object.freeze(groups);
}

function keyboardRect(
  input: PitchRowsAndKeysInput,
  info: NonNullable<ReturnType<typeof stepInfo>>,
  step: number,
  centerY: number,
  rowHeight: number,
  whiteGroups: readonly WhiteKeyGroup[],
): Readonly<{ rect: Rect; black: boolean }> | null {
  if (info.keyShape === null) return null;
  const area = input.keyboardArea;
  if (info.keyShape === 'black')
    return Object.freeze({
      rect: Object.freeze({
        x: area.x,
        y: centerY - rowHeight / 2,
        width: area.width * 0.62,
        height: rowHeight,
      }),
      black: true,
    });
  const group = whiteGroups.find(
    ({ startClass, span }) =>
      info.stepInPeriod >= startClass && info.stepInPeriod < startClass + span,
  );
  if (group === undefined) return null;
  const index = group.whiteClasses.indexOf(info.stepInPeriod);
  if (index < 0) return null;
  const groupStartStep = step - (info.stepInPeriod - group.startClass);
  const anchorY = centerYForStep(
    input.pitchAxis,
    input.pitchSystem,
    groupStartStep,
  );
  const keyHeight = (rowHeight * group.span) / group.whiteClasses.length;
  const lowerBoundary = anchorY + rowHeight / 2;
  return Object.freeze({
    rect: Object.freeze({
      x: area.x,
      y: lowerBoundary - (index + 1) * keyHeight,
      width: area.width,
      height: keyHeight,
    }),
    black: false,
  });
}

export function buildPitchRowsAndKeys(
  input: PitchRowsAndKeysInput,
): Readonly<{ pitchRows: readonly PitchRow[]; keys: readonly KeyboardKey[] }> {
  const {
    rollArea: area,
    keyboardArea,
    pitchAxis,
    timeAxis,
    pitchSystem,
  } = input;
  const range = pitchSystem.editableStepRange;
  const log2HzPerStep = pitchSystem.log2HzPerStep;
  if (
    range === null ||
    log2HzPerStep === null ||
    pitchSystem.stepsPerPeriod === null ||
    range.min > range.max
  )
    return Object.freeze({
      pitchRows: Object.freeze([]),
      keys: Object.freeze([]),
    });
  const height = finitePositive(input.pitchRowHeight, 1);
  const whiteKeys: KeyboardKey[] = [];
  const blackKeys: KeyboardKey[] = [];
  const pitchRows: PitchRow[] = [];
  const whiteGroups = whiteKeyGroups(pitchSystem);
  const firstWhiteClass = whiteGroups[0]?.startClass ?? null;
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

  for (let step = range.max; step >= range.min; step -= 1) {
    const info = stepInfo(pitchSystem, step, input.scale);
    if (info === null) continue;
    const representative = representGridStep(
      input.space,
      step,
      input.projection,
    );
    const mappedMidi = representative.ok
      ? pitchToMidi(input.space, representative.value, input.midiReference)
      : null;
    const midi = mappedMidi?.ok ? mappedMidi.value : null;
    const centerY = centerYForStep(pitchAxis, pitchSystem, step);
    const black = info.keyShape === 'black';
    const rowRect = Object.freeze({
      x: area.x,
      y: centerY - height / 2,
      width: area.width,
      height,
    });
    if (intersecting(rowRect, area)) {
      const colorSegments: SceneRowSegment[] = timelineScales.flatMap(
        (segment) => {
          const from = Math.max(visibleStart, segment.from);
          const to = Math.min(visibleEnd, segment.to);
          if (to <= from) return [];
          const segmentInfo = stepInfo(pitchSystem, step, segment.scale);
          const segmentInScale = segmentInfo?.inScale ?? null;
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
                colorIndex: segmentInfo?.colorIndex ?? info.colorIndex,
                inScale: segmentInScale,
              }),
            }),
          ];
        },
      );
      pitchRows.push(
        Object.freeze({
          step,
          midi,
          y: centerY,
          height,
          black,
          rect: rowRect,
          inScale: info.inScale,
          style: input.styles.row({
            colorIndex: info.colorIndex,
            inScale: info.inScale,
          }),
          colorSegments: Object.freeze(colorSegments),
        }),
      );
    }

    if (keyboardArea.width <= 0) continue;
    const keyboard = keyboardRect(
      input,
      info,
      step,
      centerY,
      height,
      whiteGroups,
    );
    if (keyboard === null || !intersecting(keyboard.rect, keyboardArea))
      continue;
    const key: KeyboardKey = Object.freeze({
      step,
      stepInPeriod: info.stepInPeriod,
      colorIndex: info.colorIndex,
      keyShape: info.keyShape,
      noteName: info.noteName,
      midi,
      centerY,
      rect: keyboard.rect,
      centerRect: Object.freeze({
        x: keyboard.rect.x,
        y: centerY - height / 2,
        width: keyboard.rect.width,
        height,
      }),
      black: keyboard.black,
      inScale: info.inScale,
      style: input.styles.surface(
        {
          colorIndex: info.colorIndex,
          inScale: info.inScale,
          keyShape: info.keyShape,
        },
        'keyboard',
      ),
      label:
        info.noteName !== null &&
        info.keyShape === 'white' &&
        info.stepInPeriod === firstWhiteClass
          ? info.noteName
          : null,
    });
    if (keyboard.black) blackKeys.push(key);
    else whiteKeys.push(key);
  }

  return Object.freeze({
    pitchRows: Object.freeze(pitchRows),
    keys: Object.freeze([...whiteKeys, ...blackKeys]),
  });
}

export function buildPitchBands(
  pitchRows: readonly PitchRow[],
  glowByStep: ReadonlyMap<number, SceneGlow>,
  previewGlow: ReturnType<typeof makePreviewGlow>,
): readonly PitchBand[] {
  const bands: PitchBand[] = [];
  for (const row of pitchRows) {
    const glow = glowByStep.get(row.step) ?? null;
    const rowPreviewGlow = previewGlow.byStep.get(row.step) ?? null;
    if (glow === null && rowPreviewGlow === null) continue;
    bands.push(
      Object.freeze({
        step: row.step,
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
