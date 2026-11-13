import { err, isValidScale, ok } from '../model';
import type {
  MeterPoint,
  Project,
  Result,
  ScaleDefinition,
  ScaleError,
  ScalePoint,
  TempoPoint,
  Tick,
} from '../model';
import type { ScaleSegment, TimelineDefaults } from './types';

export function nonNegative(value: number): number {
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
  // Projectは不変なので、ScaleMapの参照ごとに検証結果を再利用する。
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

export function lastChangePointAtOrBefore<T extends Readonly<{ at: Tick }>>(
  points: readonly T[],
  tick: number,
): T | undefined {
  let selected: T | undefined;
  for (const point of points) {
    if (point.at > tick) break;
    selected = point;
  }
  return selected;
}

function effectiveMap<Point extends Readonly<{ at: Tick }>>(
  points: readonly Point[],
  defaultPoint: Point,
): readonly Point[] {
  const first = points[0];
  if (first !== undefined && first.at === 0) return points;
  return Object.freeze([defaultPoint, ...points]);
}

export function effectiveTempoMap(
  project: Project,
  defaults: TimelineDefaults,
): readonly TempoPoint[] {
  return effectiveMap(
    project.tempoMap,
    Object.freeze({ at: 0 as Tick, ...defaults.tempo }),
  );
}

export function effectiveMeterMap(
  project: Project,
  defaults: TimelineDefaults,
): readonly MeterPoint[] {
  return effectiveMap(
    project.meterMap,
    Object.freeze({ at: 0 as Tick, ...defaults.meter }),
  );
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

  const selected = lastChangePointAtOrBefore(project.scaleMap, tick);
  return ok(ownedScale(selected?.scale ?? defaults.scale));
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

export function tempoAt(
  project: Project,
  tick: number,
  defaults: TimelineDefaults,
): TempoPoint {
  const target = nonNegative(tick);
  const tempoMap = effectiveTempoMap(project, defaults);
  return lastChangePointAtOrBefore(tempoMap, target)!;
}

export function meterAt(
  project: Project,
  tick: number,
  defaults: TimelineDefaults,
): MeterPoint {
  const target = nonNegative(tick);
  const meterMap = effectiveMeterMap(project, defaults);
  return lastChangePointAtOrBefore(meterMap, target)!;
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
