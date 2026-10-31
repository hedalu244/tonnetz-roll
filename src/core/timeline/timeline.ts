import type { MeterPoint, Note, Project } from '../model';
import type { BarBeat, TimeGridLine } from './types';

type MeterSegment = Readonly<{
  point: MeterPoint;
  end: number;
  firstBar: number;
  beatLength: number;
  barLength: number;
}>;

function nonNegative(value: number): number {
  return Number.isNaN(value) ? 0 : Math.max(0, value);
}

export function activeNotesAt(project: Project, tick: number): readonly Note[] {
  const time = nonNegative(tick);
  return project.notes.filter(
    (note) => note.start <= time && time < note.start + note.duration,
  );
}

export function tickToSeconds(project: Project, tick: number): number {
  const target = nonNegative(tick);
  let elapsed = 0;

  for (let index = 0; index < project.tempoMap.length; index += 1) {
    const point = project.tempoMap[index];
    if (point === undefined) continue;
    const next = project.tempoMap[index + 1];
    const segmentEnd = next === undefined ? target : Math.min(target, next.at);
    const segmentTicks = Math.max(0, segmentEnd - point.at);
    elapsed +=
      (segmentTicks * point.microsecondsPerQuarter) / (project.ppq * 1_000_000);
    if (next === undefined || target <= next.at) return elapsed;
  }

  return elapsed;
}

export function secondsToTick(project: Project, seconds: number): number {
  const target = nonNegative(seconds);
  let elapsed = 0;

  for (let index = 0; index < project.tempoMap.length; index += 1) {
    const point = project.tempoMap[index];
    if (point === undefined) continue;
    const next = project.tempoMap[index + 1];
    const secondsPerTick =
      point.microsecondsPerQuarter / (project.ppq * 1_000_000);
    if (next === undefined)
      return point.at + (target - elapsed) / secondsPerTick;

    const segmentSeconds = (next.at - point.at) * secondsPerTick;
    if (target <= elapsed + segmentSeconds) {
      return point.at + (target - elapsed) / secondsPerTick;
    }
    elapsed += segmentSeconds;
  }

  return 0;
}

export function lastNoteEnd(project: Project): number {
  return project.notes.reduce(
    (latest, note) => Math.max(latest, note.start + note.duration),
    0,
  );
}

function meterSegments(project: Project): readonly MeterSegment[] {
  let firstBar = 1;

  return project.meterMap.map((point, index, points) => {
    const next = points[index + 1];
    const beatLength = (project.ppq * 4) / point.denominator;
    const barLength = beatLength * point.numerator;
    const segment: MeterSegment = {
      point,
      end: next?.at ?? Number.POSITIVE_INFINITY,
      firstBar,
      beatLength,
      barLength,
    };

    if (next !== undefined) {
      const span = next.at - point.at;
      firstBar += Math.ceil(span / barLength);
    }

    return segment;
  });
}

function meterSegmentAt(
  segments: readonly MeterSegment[],
  tick: number,
): MeterSegment {
  let selected = segments[0];
  for (const segment of segments) {
    if (segment.point.at > tick) break;
    selected = segment;
  }
  return selected!;
}

function barBeatAtSegment(segment: MeterSegment, tick: number): BarBeat {
  const elapsed = Math.max(0, tick - segment.point.at);
  const barsIntoSegment = Math.floor(elapsed / segment.barLength);
  const withinBar = elapsed - barsIntoSegment * segment.barLength;
  const beatsIntoBar = Math.floor(withinBar / segment.beatLength);
  return {
    bar: segment.firstBar + barsIntoSegment,
    beat: beatsIntoBar + 1,
    tickInBeat: withinBar - beatsIntoBar * segment.beatLength,
  };
}

export function barBeatAt(project: Project, tick: number): BarBeat {
  const target = nonNegative(tick);
  return barBeatAtSegment(
    meterSegmentAt(meterSegments(project), target),
    target,
  );
}

export function timeGridLines(
  project: Project,
  fromTick: number,
  toTick: number,
): readonly TimeGridLine[] {
  const from = nonNegative(fromTick);
  const to = nonNegative(toTick);
  if (to <= from) return [];

  const lines: TimeGridLine[] = [];
  for (const segment of meterSegments(project)) {
    if (segment.end <= from || segment.point.at >= to) continue;

    const firstBeat = Math.max(
      0,
      Math.ceil((from - segment.point.at) / segment.beatLength),
    );
    for (let beatIndex = firstBeat; ; beatIndex += 1) {
      const exactTick = segment.point.at + beatIndex * segment.beatLength;
      if (exactTick >= segment.end || exactTick >= to) break;
      if (exactTick < from) continue;

      const barOffset = Math.floor(beatIndex / segment.point.numerator);
      const beatInBar = beatIndex % segment.point.numerator;
      const isBar = beatInBar === 0;
      lines.push({
        tick: Math.round(exactTick),
        kind: isBar ? 'bar' : 'beat',
        bar: segment.firstBar + barOffset,
        beat: isBar ? 1 : beatInBar + 1,
      });
    }
  }

  return lines.sort(
    (left, right) =>
      left.tick - right.tick ||
      (left.kind === 'bar' ? -1 : right.kind === 'bar' ? 1 : 0) ||
      left.bar - right.bar ||
      left.beat - right.beat,
  );
}
