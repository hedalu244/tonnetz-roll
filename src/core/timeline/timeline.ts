import { err, isValidScale, ok } from '../model';
import type {
  MeterPoint,
  Note,
  Project,
  Result,
  ScaleDefinition,
  ScaleError,
  ScalePoint,
  TempoPoint,
  Tick,
} from '../model';
import type {
  BarBeat,
  ScaleSegment,
  TimeGridLine,
  TimelineDefaults,
} from './types';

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

function scaleError(code: ScaleError['code'], message: string): ScaleError {
  return Object.freeze({ code, message });
}

const validScaleMaps = new WeakMap<readonly ScalePoint[], boolean>();

function validScaleMap(project: Pick<Project, 'scaleMap'>): boolean {
  const scaleMap = project.scaleMap;
  if (!Array.isArray(scaleMap)) return false;
  const cached = validScaleMaps.get(scaleMap);
  if (cached !== undefined) return cached;
  let previous: number | undefined;
  for (const point of scaleMap) {
    if (
      typeof point !== 'object' ||
      point === null ||
      !Number.isSafeInteger(point.at) ||
      point.at < 0 ||
      (previous !== undefined && point.at <= previous) ||
      !isValidScale(point.scale)
    ) {
      validScaleMaps.set(scaleMap, false);
      return false;
    }
    previous = point.at;
  }
  // Projectは不変なので、scaleMapの参照ごとに検証結果を再利用する。
  validScaleMaps.set(scaleMap, true);
  return true;
}

function ownedScale(scale: ScaleDefinition): ScaleDefinition {
  return Object.freeze({ fifths: scale.fifths, mode: scale.mode });
}

function validateScaleTick(tick: number): ScaleError | null {
  return Number.isFinite(tick) && tick >= 0
    ? null
    : scaleError('InvalidTick', 'tick は有限の0以上である必要があります。');
}

export function scaleAt(
  project: Pick<Project, 'scaleMap'>,
  tick: number,
  defaults: TimelineDefaults,
): Result<ScaleDefinition, ScaleError> {
  const invalidTick = validateScaleTick(tick);
  if (invalidTick !== null) return err(invalidTick);
  if (!validScaleMap(project))
    return err(scaleError('InvalidScaleMap', 'スケールの変化点が不正です。'));

  let selected = defaults.scale;
  for (const point of project.scaleMap) {
    if (point.at > tick) break;
    selected = point.scale;
  }
  return ok(ownedScale(selected));
}

export function scaleSegments(
  project: Pick<Project, 'scaleMap'>,
  from: Tick,
  to: Tick,
  defaults: TimelineDefaults,
): Result<readonly ScaleSegment[], ScaleError> {
  const invalidFrom = validateScaleTick(from);
  if (invalidFrom !== null) return err(invalidFrom);
  const invalidTo = validateScaleTick(to);
  if (invalidTo !== null) return err(invalidTo);
  const initialScale = scaleAt(project, from, defaults);
  if (!initialScale.ok) return initialScale;
  if (to <= from) return ok(Object.freeze([]));

  const segments: ScaleSegment[] = [];
  let segmentFrom = from;
  let selected = initialScale.value;
  for (const point of project.scaleMap) {
    if (point.at <= from) continue;
    if (point.at >= to) break;
    segments.push(
      Object.freeze({
        from: segmentFrom,
        to: point.at,
        scale: selected,
      }),
    );
    segmentFrom = point.at;
    selected = ownedScale(point.scale);
  }
  segments.push(Object.freeze({ from: segmentFrom, to, scale: selected }));
  return ok(Object.freeze(segments));
}

function effectiveTempoMap(
  project: Project,
  defaults: TimelineDefaults,
): readonly TempoPoint[] {
  const first = project.tempoMap[0];
  if (first !== undefined && first.at === 0) return project.tempoMap;
  return Object.freeze([
    Object.freeze({ at: 0 as Tick, ...defaults.tempo }),
    ...project.tempoMap,
  ]);
}

export function effectiveMeterMap(
  project: Project,
  defaults: TimelineDefaults,
): readonly MeterPoint[] {
  const first = project.meterMap[0];
  if (first !== undefined && first.at === 0) return project.meterMap;
  return Object.freeze([
    Object.freeze({ at: 0 as Tick, ...defaults.meter }),
    ...project.meterMap,
  ]);
}

export function tempoAt(
  project: Project,
  tick: number,
  defaults: TimelineDefaults,
): TempoPoint {
  const target = nonNegative(tick);
  const tempoMap = effectiveTempoMap(project, defaults);
  let selected = tempoMap[0]!;
  for (const point of tempoMap) {
    if (point.at > target) break;
    selected = point;
  }
  return selected;
}

export function meterAt(
  project: Project,
  tick: number,
  defaults: TimelineDefaults,
): MeterPoint {
  const target = nonNegative(tick);
  const meterMap = effectiveMeterMap(project, defaults);
  let selected = meterMap[0]!;
  for (const point of meterMap) {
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
      .filter((point) => point.at !== at)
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

export function withScalePoint(
  map: readonly ScalePoint[],
  point: ScalePoint,
): readonly ScalePoint[] {
  return withPoint(map, point);
}

export function withoutScalePoint(
  map: readonly ScalePoint[],
  at: Tick,
): readonly ScalePoint[] {
  return withoutPoint(map, at);
}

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

export function tickToSeconds(
  project: Project,
  tick: number,
  defaults: TimelineDefaults,
): number {
  const target = nonNegative(tick);
  let elapsed = 0;
  const tempoMap = effectiveTempoMap(project, defaults);

  for (let index = 0; index < tempoMap.length; index += 1) {
    const point = tempoMap[index];
    if (point === undefined) continue;
    const next = tempoMap[index + 1];
    const segmentEnd = next === undefined ? target : Math.min(target, next.at);
    const segmentTicks = Math.max(0, segmentEnd - point.at);
    elapsed +=
      (segmentTicks * point.microsecondsPerQuarter) / (project.ppq * 1_000_000);
    if (next === undefined || target <= next.at) return elapsed;
  }

  return elapsed;
}

export function secondsToTick(
  project: Project,
  seconds: number,
  defaults: TimelineDefaults,
): number {
  const target = nonNegative(seconds);
  let elapsed = 0;
  const tempoMap = effectiveTempoMap(project, defaults);

  for (let index = 0; index < tempoMap.length; index += 1) {
    const point = tempoMap[index];
    if (point === undefined) continue;
    const next = tempoMap[index + 1];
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

const lastNoteEnds = new WeakMap<readonly Note[], number>();

export function lastNoteEnd(project: Project): number {
  const cached = lastNoteEnds.get(project.notes);
  if (cached !== undefined) return cached;
  // Projectは不変なので、表示範囲計算で繰り返す走査を避ける。
  const result = project.notes.reduce(
    (latest, note) => Math.max(latest, note.start + note.duration),
    0,
  );
  lastNoteEnds.set(project.notes, result);
  return result;
}

function meterSegments(
  project: Project,
  defaults: TimelineDefaults,
): readonly MeterSegment[] {
  let firstBar = 1;
  const meterMap = effectiveMeterMap(project, defaults);

  return meterMap.map((point, index, points) => {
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

function barLine(
  project: Project,
  tick: Tick,
  inclusive: boolean,
  defaults: TimelineDefaults,
): Tick {
  const target = nonNegative(tick);
  if (target === 0) return 0 as Tick;
  const segments = meterSegments(project, defaults);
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

export function barLineAtOrBefore(
  project: Project,
  tick: Tick,
  defaults: TimelineDefaults,
): Tick {
  return barLine(project, tick, true, defaults);
}

export function barLineBefore(
  project: Project,
  tick: Tick,
  defaults: TimelineDefaults,
): Tick {
  return barLine(project, tick, false, defaults);
}

export function barLineAfter(
  project: Project,
  tick: Tick,
  defaults: TimelineDefaults,
): Tick {
  const target = nonNegative(tick);
  const segment = meterSegmentAt(meterSegments(project, defaults), target);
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

export function barBeatAt(
  project: Project,
  tick: number,
  defaults: TimelineDefaults,
): BarBeat {
  const target = nonNegative(tick);
  return barBeatAtSegment(
    meterSegmentAt(meterSegments(project, defaults), target),
    target,
  );
}

export function timeGridLines(
  project: Project,
  fromTick: number,
  toTick: number,
  defaults: TimelineDefaults,
): readonly TimeGridLine[] {
  const from = nonNegative(fromTick);
  const to = nonNegative(toTick);
  if (to <= from) return [];

  const lines: TimeGridLine[] = [];
  for (const segment of meterSegments(project, defaults)) {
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
