import type { Note, Project } from '../model';
import { nonNegative } from './change-points';

export function activeNotesAt(project: Project, tick: number): readonly Note[] {
  const time = nonNegative(tick);
  return project.notes.filter(
    (note) => note.start <= time && time < note.start + note.duration,
  );
}

export type ActiveNoteIndex = (tick: number) => readonly Note[];

export function createActiveNoteIndex(notes: readonly Note[]): ActiveNoteIndex {
  const sorted = notes
    .map((note, index) => ({ note, index }))
    .sort((left, right) => left.note.start - right.note.start);
  const starts = new Float64Array(sorted.length);
  const prefixMaxEnd = new Float64Array(sorted.length);
  let maximumEnd = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < sorted.length; index += 1) {
    const entry = sorted[index]!;
    starts[index] = entry.note.start;
    maximumEnd = Math.max(maximumEnd, entry.note.start + entry.note.duration);
    prefixMaxEnd[index] = maximumEnd;
  }

  return (tick) => {
    const time = nonNegative(tick);
    let low = 0;
    let high = starts.length;
    while (low < high) {
      const middle = low + Math.floor((high - low) / 2);
      if (starts[middle]! <= time) low = middle + 1;
      else high = middle;
    }

    const matches: number[] = [];
    for (let index = low - 1; index >= 0; index -= 1) {
      if (prefixMaxEnd[index]! <= time) break;
      const note = sorted[index]!.note;
      if (time < note.start + note.duration) matches.push(sorted[index]!.index);
    }
    matches.sort((left, right) => left - right);
    return Object.freeze(matches.map((index) => notes[index]!));
  };
}

const lastNoteEnds = new WeakMap<readonly Note[], number>();

export function lastNoteEnd(project: Project): number {
  const cached = lastNoteEnds.get(project.notes);
  if (cached !== undefined) return cached;
  // Projectは不変なので、表示範囲計算で繰り返し走査するのを避ける。
  const result = project.notes.reduce(
    (latest, note) => Math.max(latest, note.start + note.duration),
    0,
  );
  lastNoteEnds.set(project.notes, result);
  return result;
}
