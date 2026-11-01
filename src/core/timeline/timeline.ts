import type { MeterPoint, Note, Project, TempoPoint, Tick } from '../model';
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

export function tempoAt(project: Project, tick: number): TempoPoint {
  const target = nonNegative(tick);
  let selected = project.tempoMap[0]!;
  for (const point of project.tempoMap) {
    if (point.at > target) break;
    selected = point;
  }
  return selected;
}

export function meterAt(project: Project, tick: number): MeterPoint {
  const target = nonNegative(tick);
  let selected = project.meterMap[0]!;
  for (const point of project.meterMap) {
    if (point.at > target) break;
    selected = point;
  }
  return selected;
}

function withPoint<Point extends Readonly<{ at: Tick }>>(
  map: readonly Point[],
  point: Point,
): readonly Point[] {
  const index = map.findIndex((candidate) => candidate.at === point.at);
  const points = map.map((candidate, candidateIndex) =>
    Object.freeze({ ...(candidateIndex === index ? point : candidate) }),
  );
  if (index < 0) {
    const insertionIndex = points.findIndex(
      (candidate) => candidate.at > point.at,
    );
    points.splice(
      insertionIndex < 0 ? points.length : insertionIndex,
      0,
      Object.freeze({ ...point }),
    );
  }
  return Object.freeze(points);
}

function withoutPoint<Point extends Readonly<{ at: Tick }>>(
  map: readonly Point[],
  at: Tick,
): readonly Point[] {
  return Object.freeze(
    map
      .filter((point) => point.at !== at || point.at === 0)
      .map((point) => Object.freeze({ ...point })),
  );
}

export function withTempoPoint(
  map: readonly TempoPoint[],
  point: TempoPoint,
): readonly TempoPoint[] {
  return withPoint(map, point);
}

export function withoutTempoPoint(
  map: readonly TempoPoint[],
  at: Tick,
): readonly TempoPoint[] {
  return withoutPoint(map, at);
}

export function withMeterPoint(
  map: readonly MeterPoint[],
  point: MeterPoint,
): readonly MeterPoint[] {
  return withPoint(map, point);
}

export function withoutMeterPoint(
  map: readonly MeterPoint[],
  at: Tick,
): readonly MeterPoint[] {
  return withoutPoint(map, at);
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

function barLine(project: Project, tick: Tick, inclusive: boolean): Tick {
  const target = nonNegative(tick);
  if (target === 0) return 0 as Tick;
  const segments = meterSegments(project);
  let segment = segments[0];
  for (const candidate of segments) {
    if (inclusive ? candidate.point.at > target : candidate.point.at >= target)
      break;
    segment = candidate;
  }
  if (segment === undefined) return 0 as Tick;
  const elapsed = target - segment.point.at;
  const bars = Math.floor(elapsed / segment.barLength);
  const candidate = segment.point.at + bars * segment.barLength;
  const rounded = Math.round(candidate);
  const previous = inclusive
    ? rounded > target
      ? candidate - segment.barLength
      : candidate
    : rounded >= target
      ? candidate - segment.barLength
      : candidate;
  return Math.max(0, Math.round(previous)) as Tick;
}

export function barLineAtOrBefore(project: Project, tick: Tick): Tick {
  return barLine(project, tick, true);
}

export function barLineBefore(project: Project, tick: Tick): Tick {
  return barLine(project, tick, false);
}

export function barLineAfter(project: Project, tick: Tick): Tick {
  const target = nonNegative(tick);
  const segment = meterSegmentAt(meterSegments(project), target);
  const elapsed = target - segment.point.at;
  const bars = Math.floor(elapsed / segment.barLength) + 1;
  return Math.min(
    segment.end,
    Math.round(segment.point.at + bars * segment.barLength),
  ) as Tick;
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
