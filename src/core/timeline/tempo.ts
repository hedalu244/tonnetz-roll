import type { Project } from '../model';
import { nonNegative } from './change-points';
import type { TimelineDefaults } from './types';
import { effectiveTempoMap } from './change-points';

export function tickToSeconds(
  project: Project,
  tick: number,
  defaults: TimelineDefaults,
): number {
  const target = nonNegative(tick);
  let elapsed = 0;
  const tempoMap = effectiveTempoMap(project, defaults);
  const lastIndex = tempoMap.length - 1;

  for (let index = 0; index < lastIndex; index += 1) {
    const point = tempoMap[index]!;
    const next = tempoMap[index + 1]!;
    const segmentEnd = Math.min(target, next.at);
    const segmentTicks = Math.max(0, segmentEnd - point.at);
    elapsed +=
      (segmentTicks * point.microsecondsPerQuarter) / (project.ppq * 1_000_000);
    if (target <= next.at) return elapsed;
  }

  const lastPoint = tempoMap[lastIndex]!;
  const segmentTicks = Math.max(0, target - lastPoint.at);
  return (
    elapsed +
    (segmentTicks * lastPoint.microsecondsPerQuarter) /
      (project.ppq * 1_000_000)
  );
}

export function secondsToTick(
  project: Project,
  seconds: number,
  defaults: TimelineDefaults,
): number {
  const target = nonNegative(seconds);
  let elapsed = 0;
  const tempoMap = effectiveTempoMap(project, defaults);
  const lastIndex = tempoMap.length - 1;

  for (let index = 0; index < lastIndex; index += 1) {
    const point = tempoMap[index]!;
    const next = tempoMap[index + 1]!;
    const secondsPerTick =
      point.microsecondsPerQuarter / (project.ppq * 1_000_000);
    const segmentSeconds = (next.at - point.at) * secondsPerTick;
    if (target <= elapsed + segmentSeconds) {
      return point.at + (target - elapsed) / secondsPerTick;
    }
    elapsed += segmentSeconds;
  }

  const lastPoint = tempoMap[lastIndex]!;
  const secondsPerTick =
    lastPoint.microsecondsPerQuarter / (project.ppq * 1_000_000);
  return lastPoint.at + (target - elapsed) / secondsPerTick;
}
