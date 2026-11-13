import { SCALE_FIFTHS_MAX, SCALE_FIFTHS_MIN } from '../../core/model';
import type { Project, ScaleDefinition } from '../../core/model';
import type { TimelineDefaults } from '../../core/timeline';
import { barBeatAt } from '../../core/timeline';

export const NOTE_NAMES = Object.freeze([
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
]);

const MAJOR_SCALE_TONICS = Object.freeze([
  'C♭',
  'G♭',
  'D♭',
  'A♭',
  'E♭',
  'B♭',
  'F',
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'F♯',
  'C♯',
]);

const MINOR_SCALE_TONICS = Object.freeze([
  'A♭',
  'E♭',
  'B♭',
  'F',
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'F♯',
  'C♯',
  'G♯',
  'D♯',
  'A♯',
]);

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

export function noteName(midi: number): string {
  const name = NOTE_NAMES[midi % 12] ?? 'C';
  return `${name}${Math.floor(midi / 12) - 1}`;
}

export function readableLength(duration: number, ppq: number): string {
  const beats = duration / ppq;
  return `${Number(beats.toFixed(3))}拍`;
}

export function timeLabel(
  project: Project,
  tick: number,
  defaults: TimelineDefaults,
): string {
  const position = barBeatAt(project, tick, defaults);
  return `${position.bar}.${position.beat}.${Math.floor(position.tickInBeat)}`;
}

export function formatBpm(bpm: number): string {
  return Number(bpm.toFixed(2)).toString();
}

function scaleTonic(scale: ScaleDefinition): string {
  const tonics =
    scale.mode === 'major' ? MAJOR_SCALE_TONICS : MINOR_SCALE_TONICS;
  return tonics[scale.fifths - SCALE_FIFTHS_MIN] ?? '';
}

export function scaleName(scale: ScaleDefinition): string {
  return `${scaleTonic(scale)}${scale.mode === 'major' ? 'メジャー' : 'マイナー'}`;
}

export function scaleShortName(scale: ScaleDefinition): string {
  return `${scaleTonic(scale)}${scale.mode === 'minor' ? 'm' : ''}`;
}
