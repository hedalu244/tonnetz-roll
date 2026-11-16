import type { MeterPoint, Project, Tick } from '../model';
import { effectiveMeterMap, nonNegative } from './change-points';
import type { BarBeat, TimeGridLine, TimelineDefaults } from './types';

type MeterSegment = Readonly<{
  point: MeterPoint;
  end: number;
  firstBar: number;
  beatLength: number;
  barLength: number;
}>;

export function meterLengths(
  ppq: number,
  meter: Readonly<{ numerator: number; denominator: number }>,
): Readonly<{ beatTicks: number; barTicks: number }> {
  const beatTicks = (ppq * 4) / meter.denominator;
  return Object.freeze({ beatTicks, barTicks: beatTicks * meter.numerator });
}

export function longestBarTicks(
  ppq: number,
  meterMap: readonly MeterPoint[],
): number {
  return meterMap.reduce(
    (longest, meter) => Math.max(longest, meterLengths(ppq, meter).barTicks),
    0,
  );
}

function meterSegments(
  project: Pick<Project, 'ppq' | 'meterMap'>,
  defaults: Pick<TimelineDefaults, 'meter'>,
): readonly MeterSegment[] {
  let firstBar = 1;
  const meterMap = effectiveMeterMap(project, defaults);

  return meterMap.map((point, index, points) => {
    const next = points[index + 1];
    const { beatTicks: beatLength, barTicks: barLength } = meterLengths(
      project.ppq,
      point,
    );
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
  project: Pick<Project, 'ppq' | 'meterMap'>,
  tick: Tick,
  inclusive: boolean,
  defaults: Pick<TimelineDefaults, 'meter'>,
): Tick {
  const target = nonNegative(tick);
  if (target === 0) return 0 as Tick;
  const segments = meterSegments(project, defaults);
  let segment = segments[0]!;
  for (const candidate of segments) {
    if (inclusive ? candidate.point.at > target : candidate.point.at >= target)
      break;
    segment = candidate;
  }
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
  project: Pick<Project, 'ppq' | 'meterMap'>,
  tick: Tick,
  defaults: Pick<TimelineDefaults, 'meter'>,
): Tick {
  return barLine(project, tick, true, defaults);
}

export function barLineBefore(
  project: Pick<Project, 'ppq' | 'meterMap'>,
  tick: Tick,
  defaults: Pick<TimelineDefaults, 'meter'>,
): Tick {
  return barLine(project, tick, false, defaults);
}

export function barLineAfter(
  project: Pick<Project, 'ppq' | 'meterMap'>,
  tick: Tick,
  defaults: Pick<TimelineDefaults, 'meter'>,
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
  project: Pick<Project, 'ppq' | 'meterMap'>,
  tick: number,
  defaults: Pick<TimelineDefaults, 'meter'>,
): BarBeat {
  const target = nonNegative(tick);
  return barBeatAtSegment(
    meterSegmentAt(meterSegments(project, defaults), target),
    target,
  );
}

export function timeGridLines(
  project: Pick<Project, 'ppq' | 'meterMap'>,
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
