import { SCALE_FIFTHS_MAX, SCALE_FIFTHS_MIN } from '../../core/model';
import type { Project, ScaleDefinition } from '../../core/model';
import type { TimelineDefaults } from '../../core/timeline';
import { barBeatAt } from '../../core/timeline';
import { standardScaleName } from '../../core/pitch';

function scaleOptionsFor(
  mode: ScaleDefinition['mode'],
): readonly ScaleDefinition[] {
  return Object.freeze(
    Array.from(
      { length: SCALE_FIFTHS_MAX - SCALE_FIFTHS_MIN + 1 },
      (_, index) => Object.freeze({ fifths: SCALE_FIFTHS_MIN + index, mode }),
    ),
  );
}

export const SCALE_OPTIONS: readonly ScaleDefinition[] = Object.freeze([
  ...scaleOptionsFor('major'),
  ...scaleOptionsFor('minor'),
]);

export function readableLength(duration: number, ppq: number): string {
  const beats = duration / ppq;
  return `${Number(beats.toFixed(3))}拍`;
}

export function timeLabel(
  project: Pick<Project, 'ppq' | 'meterMap'>,
  tick: number,
  defaults: Pick<TimelineDefaults, 'meter'>,
): string {
  const position = barBeatAt(project, tick, defaults);
  return `${position.bar}.${position.beat}.${Math.floor(position.tickInBeat)}`;
}

export function formatBpm(bpm: number): string {
  return Number(bpm.toFixed(2)).toString();
}

export function scaleName(scale: ScaleDefinition): string {
  const result = standardScaleName(scale);
  return result.ok ? result.value : '';
}
