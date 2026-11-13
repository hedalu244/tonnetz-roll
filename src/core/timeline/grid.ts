import type { Project, Tick, TickDuration } from '../model';
import { effectiveMeterMap } from './change-points';
import { meterLengths } from './meter';
import type { GridMap, GridSegment, GridSpec, TimelineDefaults } from './types';

type GridLineRef = Readonly<{
  tick: number;
  ordinal: number;
}>;

function roundedTick(value: number): number {
  return Math.floor(value + 0.5);
}

export function gridCellTicks(
  ppq: number,
  noteQuarters: number,
  kind: GridMap['kind'],
): number {
  const factor = kind === 'triplet' ? 2 / 3 : kind === 'dotted' ? 3 / 2 : 1;
  return ppq * noteQuarters * factor;
}

function lineCount(
  map: Pick<GridMap, 'cell' | 'kind' | 'swing'>,
  length: number,
): number {
  let count = Math.max(1, Math.ceil(length / map.cell));
  while (count > 1 && (count - 1) * map.cell >= length) count -= 1;
  while (count * map.cell < length) count += 1;
  if (
    map.kind === 'swing' &&
    count % 2 === 0 &&
    lineExact(map, 0, count - 1) >= length
  ) {
    count -= 1;
  }
  return count;
}

function lineExact(
  map: Pick<GridMap, 'cell' | 'kind' | 'swing'>,
  barStart: number,
  index: number,
): number {
  const swingOffset =
    map.kind === 'swing' && index % 2 === 1 ? map.cell * map.swing : 0;
  return barStart + index * map.cell + swingOffset;
}

function segmentBarCount(segment: GridSegment): number {
  return segment.fullBars + (segment.partialLineCount > 0 ? 1 : 0);
}

function segmentLineAt(
  map: GridMap,
  segment: GridSegment,
  ordinal: number,
): GridLineRef | null {
  const localOrdinal = ordinal - segment.firstLine;
  if (localOrdinal < 0 || localOrdinal >= segment.lineCount) return null;

  let barIndex: number;
  let lineIndex: number;
  if (
    segment.fullBars === Number.POSITIVE_INFINITY ||
    localOrdinal < segment.fullBars * segment.fullLineCount
  ) {
    barIndex = Math.floor(localOrdinal / segment.fullLineCount);
    lineIndex = localOrdinal - barIndex * segment.fullLineCount;
  } else {
    barIndex = segment.fullBars;
    lineIndex = localOrdinal - segment.fullBars * segment.fullLineCount;
  }
  const barStart = segment.start + barIndex * segment.barLength;
  return Object.freeze({
    tick: roundedTick(lineExact(map, barStart, lineIndex)),
    ordinal,
  });
}

function lastLineOrdinalInSegment(
  map: GridMap,
  segment: GridSegment,
  tick: number,
): number | null {
  if (segment.lineCount <= 0 || tick < segment.start) return null;
  if (Number.isFinite(segment.lineCount) && tick >= segment.end) {
    return segment.firstLine + segment.lineCount - 1;
  }
  const bar = Math.max(
    0,
    Math.floor((tick - segment.start) / segment.barLength),
  );
  const maxBars = segmentBarCount(segment);
  const lastBar = Number.isFinite(maxBars)
    ? Math.min(maxBars - 1, bar + 2)
    : bar + 2;
  const lastLine = Number.isFinite(segment.lineCount)
    ? Math.min(segment.lineCount - 1, (lastBar + 1) * segment.fullLineCount - 1)
    : (lastBar + 1) * segment.fullLineCount - 1;
  let low = segment.firstLine;
  let high = segment.firstLine + Math.max(0, lastLine);
  let result: number | null = null;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const line = segmentLineAt(map, segment, middle);
    if (line === null) break;
    if (line.tick <= tick) {
      result = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return result;
}

function lastLineOrdinalAtOrBefore(map: GridMap, tick: number): number | null {
  let lastOrdinal: number | null = null;
  for (const segment of map.segments) {
    const ordinal = lastLineOrdinalInSegment(map, segment, tick);
    if (ordinal !== null && (lastOrdinal === null || ordinal > lastOrdinal))
      lastOrdinal = ordinal;
  }
  return lastOrdinal;
}

function lineAtOrdinal(map: GridMap, ordinal: number): GridLineRef | null {
  for (const segment of map.segments) {
    if (
      ordinal >= segment.firstLine &&
      ordinal < segment.firstLine + segment.lineCount
    )
      return segmentLineAt(map, segment, ordinal);
  }
  return null;
}

function lineAfterTick(map: GridMap, tick: number): GridLineRef | null {
  const lastOrdinal = lastLineOrdinalAtOrBefore(map, tick);
  let ordinal = (lastOrdinal ?? -1) + 1;
  let line = lineAtOrdinal(map, ordinal);
  while (line !== null && line.tick <= tick) {
    ordinal += 1;
    line = lineAtOrdinal(map, ordinal);
  }
  return line;
}

function finiteTick(tick: number): number {
  return Number.isFinite(tick) ? tick : 0;
}

function validMap(map: GridMap): boolean {
  return (
    Number.isFinite(map.ppq) &&
    map.ppq > 0 &&
    Number.isFinite(map.cell) &&
    map.cell > 0 &&
    Array.isArray(map.segments) &&
    map.segments.length > 0
  );
}

export function isValidGridSpec(grid: unknown): grid is GridSpec {
  if (
    typeof grid !== 'object' ||
    grid === null ||
    !('noteQuarters' in grid) ||
    !('kind' in grid) ||
    !('swing' in grid)
  )
    return false;
  return (
    typeof grid.noteQuarters === 'number' &&
    Number.isFinite(grid.noteQuarters) &&
    grid.noteQuarters > 0 &&
    (grid.kind === 'straight' ||
      grid.kind === 'triplet' ||
      grid.kind === 'dotted' ||
      grid.kind === 'swing') &&
    typeof grid.swing === 'number' &&
    Number.isFinite(grid.swing) &&
    grid.swing >= 0 &&
    grid.swing <= 0.75
  );
}

function mapRoundsToTicks(
  map: Pick<GridMap, 'cell' | 'kind' | 'swing'>,
  segments: readonly GridSegment[],
): boolean {
  for (const segment of segments) {
    const barCount = segmentBarCount(segment);
    if (barCount > 1 && !Number.isInteger(segment.barLength)) return true;
    const maximumLines = Math.max(
      segment.fullLineCount,
      segment.partialLineCount,
    );
    if (maximumLines > 1) {
      const firstCell =
        map.kind === 'swing' ? map.cell * (1 + map.swing) : map.cell;
      if (!Number.isInteger(firstCell)) return true;
    }
    if (maximumLines > 2 && !Number.isInteger(map.cell * 2)) return true;
  }
  return false;
}

export function gridMap(
  project: Project,
  grid: GridSpec,
  defaults: TimelineDefaults,
): GridMap {
  const kind = grid.kind;
  const cell = gridCellTicks(project.ppq, grid.noteQuarters, kind);
  let firstLine = 0;
  const meterMap = effectiveMeterMap(project, defaults);
  const segments = meterMap.map((point, index, points) => {
    const next = points[index + 1];
    const end = next?.at ?? Number.POSITIVE_INFINITY;
    const { barTicks: barLength } = meterLengths(project.ppq, point);
    const span = end - point.at;
    const fullBars = Number.isFinite(span)
      ? Math.floor(span / barLength)
      : Number.POSITIVE_INFINITY;
    const remainder = Number.isFinite(span) ? span - fullBars * barLength : 0;
    const pattern = { cell, kind, swing: grid.swing };
    const partialLineCount =
      remainder > 1e-9 ? lineCount(pattern, remainder) : 0;
    const fullLineCount = lineCount(pattern, barLength);
    const count = Number.isFinite(fullBars)
      ? fullBars * fullLineCount + partialLineCount
      : Number.POSITIVE_INFINITY;
    const segment: GridSegment = Object.freeze({
      start: point.at,
      end,
      barLength,
      firstLine,
      fullBars,
      fullLineCount,
      partialLineCount,
      lineCount: count,
    });
    firstLine += count;
    return segment;
  });
  const base = {
    ppq: project.ppq,
    cell,
    kind,
    swing: grid.swing,
    segments: Object.freeze(segments),
  };
  return Object.freeze({
    ...base,
    roundsToTicks: mapRoundsToTicks(base, base.segments),
  });
}

export function gridLineAt(
  map: GridMap,
  tick: number,
  rounding: 'nearest' | 'floor',
): Tick {
  if (!validMap(map)) return 0 as Tick;
  const target = Math.max(0, finiteTick(tick));
  const previousOrdinal = lastLineOrdinalAtOrBefore(map, target);
  const previous =
    previousOrdinal === null ? null : lineAtOrdinal(map, previousOrdinal);
  if (rounding === 'floor') return (previous?.tick ?? 0) as Tick;
  const next = lineAfterTick(map, target);
  if (previous === null) return (next?.tick ?? 0) as Tick;
  if (next === null) return previous.tick as Tick;
  return (
    target - previous.tick < next.tick - target ? previous.tick : next.tick
  ) as Tick;
}

export function gridLineBefore(map: GridMap, tick: Tick): Tick {
  if (!validMap(map) || tick <= 0) return 0 as Tick;
  const ordinal = lastLineOrdinalAtOrBefore(map, tick - 1);
  return (
    ordinal === null ? 0 : (lineAtOrdinal(map, ordinal)?.tick ?? 0)
  ) as Tick;
}

export function gridLineAfter(map: GridMap, tick: Tick): Tick {
  if (!validMap(map)) return 0 as Tick;
  return (lineAfterTick(map, tick)?.tick ?? tick + 1) as Tick;
}

export function gridCellAt(map: GridMap, tick: Tick): TickDuration {
  const start = gridLineAt(map, tick, 'floor');
  const next = gridLineAfter(map, tick);
  return Math.max(1, next - start) as TickDuration;
}

export function gridSteps(
  map: GridMap,
  tick: Tick,
  cells: number,
): Tick | null {
  if (!validMap(map) || !Number.isSafeInteger(cells)) return null;
  const previousOrdinal = lastLineOrdinalAtOrBefore(map, tick);
  if (previousOrdinal === null) return null;
  const previous = lineAtOrdinal(map, previousOrdinal);
  const target = lineAtOrdinal(map, previousOrdinal + cells);
  if (previous === null || target === null) return null;
  const result = target.tick + (tick - previous.tick);
  return Number.isSafeInteger(result) && result >= 0 ? (result as Tick) : null;
}

function firstStepAtLeast(
  map: GridMap,
  tick: Tick,
  distance: number,
  minimumOrdinal: number,
): number {
  const ordinalLimit = 2 ** 52;
  let low = minimumOrdinal;
  let high = ordinalLimit;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const shifted = gridSteps(map, tick, middle);
    const shift =
      shifted === null ? (middle < 0 ? -Infinity : Infinity) : shifted - tick;
    if (shift >= distance) high = middle;
    else low = middle + 1;
  }
  return low;
}

export function gridShiftAtLeast(
  map: GridMap,
  tick: Tick,
  distance: number,
): number {
  if (
    !validMap(map) ||
    !Number.isSafeInteger(tick) ||
    tick < 0 ||
    !Number.isFinite(distance)
  ) {
    return 0;
  }
  const ordinal = firstStepAtLeast(map, tick, distance, 1);
  const shifted = gridSteps(map, tick, ordinal);
  return shifted === null ? 0 : shifted - tick;
}

export function gridShiftNear(
  map: GridMap,
  tick: Tick,
  delta: number,
  minDelta: number,
): number {
  if (
    !validMap(map) ||
    !Number.isSafeInteger(tick) ||
    tick < 0 ||
    !Number.isFinite(delta) ||
    !Number.isFinite(minDelta)
  ) {
    return 0;
  }

  const target = Math.max(delta, minDelta);
  const ordinalLimit = 2 ** 52;
  const upperOrdinal = firstStepAtLeast(map, tick, target, -ordinalLimit);
  const candidates = [upperOrdinal - 1, upperOrdinal]
    .filter((ordinal) => Math.abs(ordinal) <= ordinalLimit)
    .map((ordinal) => {
      const shifted = gridSteps(map, tick, ordinal);
      return shifted === null ? null : shifted - tick;
    })
    .filter((shift): shift is number => shift !== null && shift >= minDelta);
  if (candidates.length === 0) return 0;
  return candidates.reduce((best, candidate) => {
    const bestDistance = Math.abs(best - delta);
    const candidateDistance = Math.abs(candidate - delta);
    return candidateDistance < bestDistance ||
      (candidateDistance === bestDistance && candidate > best)
      ? candidate
      : best;
  });
}

export function gridSpanNear(
  map: GridMap,
  anchor: Tick,
  distance: number,
  direction: 1 | -1,
): number {
  if (!validMap(map)) return 1;
  if (direction === -1 && anchor === 0) return gridCellAt(map, anchor);
  const targetDistance = Number.isFinite(distance) ? Math.max(0, distance) : 0;
  const movedDistance = (cells: number): number => {
    const target = gridSteps(map, anchor, direction * cells);
    if (target === null)
      return direction < 0 ? anchor : Number.POSITIVE_INFINITY;
    return Math.abs(target - anchor);
  };

  let high = 1;
  while (
    movedDistance(high) < targetDistance &&
    high < Number.MAX_SAFE_INTEGER / 2
  ) {
    high *= 2;
  }
  let low = 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (movedDistance(middle) >= targetDistance) high = middle;
    else low = middle + 1;
  }
  const upperDistance = movedDistance(low);
  if (low === 1) return Math.max(1, upperDistance);
  const lowerDistance = movedDistance(low - 1);
  const selected =
    targetDistance - lowerDistance < upperDistance - targetDistance
      ? lowerDistance
      : upperDistance;
  return Math.max(1, selected);
}

export function gridLinesIn(
  map: GridMap,
  fromTick: number,
  toTick: number,
): readonly Tick[] {
  if (!validMap(map) || !Number.isFinite(fromTick) || !Number.isFinite(toTick))
    return [];
  const from = Math.max(0, fromTick);
  const to = Math.max(0, toTick);
  if (to <= from) return [];

  const ticks = new Set<number>();
  for (const segment of map.segments) {
    if (segment.end <= from || segment.start >= to) continue;
    const firstBar = Math.max(
      0,
      Math.floor((from - segment.start) / segment.barLength) - 1,
    );
    const lastBar = Math.floor((to - segment.start) / segment.barLength) + 1;
    const barCount = segmentBarCount(segment);
    const endBar = Number.isFinite(barCount)
      ? Math.min(barCount - 1, lastBar)
      : lastBar;
    for (let bar = firstBar; bar <= endBar; bar += 1) {
      const count =
        bar < segment.fullBars
          ? segment.fullLineCount
          : segment.partialLineCount;
      if (count <= 0) continue;
      const barStart = segment.start + bar * segment.barLength;
      for (let index = 0; index < count; index += 1) {
        const tick = roundedTick(lineExact(map, barStart, index));
        if (tick >= from && tick < to) ticks.add(tick);
      }
    }
  }
  return Object.freeze(
    [...ticks].sort((left, right) => left - right) as Tick[],
  );
}

export function gridRoundsToTicks(map: GridMap): boolean {
  return map.roundsToTicks;
}
