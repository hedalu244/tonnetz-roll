import type { PythagoreanMonzo, Project } from '../../core/model';
import { pitchToPoint, representativeProjection } from '../../core/geometry';
import type { Point, Rect, TonnetzTransform } from '../../core/geometry';
import { log2HzToY } from '../../core/geometry';
import {
  closeFifthChain,
  fifthChainRange,
  formatPythagoreanPitchClass,
  representGridStep,
  resolvePitch,
  samePitchPeriod,
  spellPitchClass,
} from '../../core/pitch';
import type { PitchSystem } from '../../core/pitch';
import type { TonnetzEdge, TonnetzMetrics, TonnetzNode } from './types';
import type { SceneStyleResolver } from './style-resolver';
import { stepInfo } from './scene-common';
import { finiteNonNegative } from './geometry';

export function monzoKey(pitch: PythagoreanMonzo): string {
  return `${pitch.two},${pitch.three}`;
}

export function tonnetzEdgeKey(
  edge: Pick<TonnetzEdge, 'kind' | 'fromPitch' | 'toPitch'>,
): string {
  return `${edge.kind}:${monzoKey(edge.fromPitch)}:${monzoKey(edge.toPitch)}`;
}

export type TonnetzMetricsInput = Readonly<{
  nodeRadius: number;
  edgeWidthRatio: number;
  nodeBorderWidthRatio: number;
  ringWidthRatio: number;
  labelFontRatio: number;
}>;

export function tonnetzMetrics(input: TonnetzMetricsInput): TonnetzMetrics {
  const nodeRadius = finiteNonNegative(input.nodeRadius);
  return Object.freeze({
    edgeWidth: nodeRadius * finiteNonNegative(input.edgeWidthRatio),
    nodeBorderWidth: nodeRadius * finiteNonNegative(input.nodeBorderWidthRatio),
    ringWidth: nodeRadius * finiteNonNegative(input.ringWidthRatio),
    labelFontSize: finiteNonNegative(
      nodeRadius * finiteNonNegative(input.labelFontRatio),
    ),
  });
}

export type TonnetzNodesInput = Readonly<{
  space: Project['space'];
  pitchSystem: PitchSystem;
  area: Rect;
  transform: TonnetzTransform | null;
  nodeRadius: number;
  ringGapRatio: number;
  labelMinFontPx: number;
  spelledLabels: boolean;
  fifthsStart: number;
  metrics: TonnetzMetrics;
  scale: Project['scaleMap'][number]['scale'];
  styles: SceneStyleResolver;
}>;

export function buildTonnetzNodes(
  input: TonnetzNodesInput,
): readonly TonnetzNode[] {
  const { space, pitchSystem, area, transform, scale, styles, spelledLabels } =
    input;
  const range = pitchSystem.editableStepRange;
  const log2HzPerStep = pitchSystem.log2HzPerStep;
  if (
    transform === null ||
    input.nodeRadius <= 0 ||
    area.width <= 0 ||
    area.height <= 0 ||
    range === null ||
    log2HzPerStep === null ||
    pitchSystem.stepsPerPeriod === null ||
    space.tuning.kind !== 'equal-step'
  )
    return Object.freeze([]);
  const radius = finiteNonNegative(input.nodeRadius);
  const metrics = input.metrics;
  const ringRadius =
    radius +
    radius * finiteNonNegative(input.ringGapRatio) +
    metrics.ringWidth / 2;
  const drawnRadius = ringRadius + metrics.ringWidth / 2;
  const showLabel = metrics.labelFontSize >= input.labelMinFontPx;
  const chainRange = fifthChainRange(space);
  const fifthsStart = chainRange.ok
    ? Math.max(
        chainRange.value.minStart,
        Math.min(input.fifthsStart, chainRange.value.maxStart),
      )
    : input.fifthsStart;
  const labelForPitch = (
    pitch: PythagoreanMonzo,
    fallback: string | null,
  ): string | null => {
    if (!chainRange.ok) return fallback;
    const closed = closeFifthChain(space, pitch, fifthsStart);
    if (!closed.ok) return fallback;
    const formatted = formatPythagoreanPitchClass(closed.value);
    return formatted.ok ? formatted.value : fallback;
  };
  const cycle = samePitchPeriod(space);
  if (!cycle.ok) return Object.freeze([]);
  const periodX =
    transform.twoVector.x * cycle.value.two +
    transform.threeVector.x * cycle.value.three;
  if (!Number.isFinite(periodX) || periodX === 0) return Object.freeze([]);
  const projection = representativeProjection(transform);
  const nodes: TonnetzNode[] = [];

  for (let step = range.min; step <= range.max; step += 1) {
    const baseY = log2HzToY(
      transform.pitchAxis,
      Math.log2(pitchSystem.originHz) + step * log2HzPerStep,
    );
    if (
      baseY < area.y - drawnRadius ||
      baseY > area.y + area.height + drawnRadius
    )
      continue;
    const info = stepInfo(pitchSystem, step, scale);
    if (info === null) continue;
    const representative = representGridStep(space, step, projection);
    if (!representative.ok) continue;
    const base = representative.value;
    const closedLabel =
      showLabel && !spelledLabels
        ? labelForPitch(base, info.pitchClassName)
        : null;
    const baseX = pitchToPoint(transform, base).x;
    // シアー時に領域の軸平行境界を逆変換すると候補が膨らむため、周期列を横方向で絞る。
    const first = (area.x - drawnRadius - baseX) / periodX;
    const last = (area.x + area.width + drawnRadius - baseX) / periodX;
    const minPeriod = Math.ceil(Math.min(first, last));
    const maxPeriod = Math.floor(Math.max(first, last));
    if (!Number.isSafeInteger(minPeriod) || !Number.isSafeInteger(maxPeriod))
      continue;
    for (let period = minPeriod; period <= maxPeriod; period += 1) {
      const two = base.two + period * cycle.value.two;
      const three = base.three + period * cycle.value.three;
      if (!Number.isSafeInteger(two) || !Number.isSafeInteger(three)) continue;
      const pitch = Object.freeze({ two, three });
      const center = pitchToPoint(transform, pitch);
      const nearestX = Math.max(
        area.x,
        Math.min(center.x, area.x + area.width),
      );
      const nearestY = Math.max(
        area.y,
        Math.min(center.y, area.y + area.height),
      );
      const distanceX = center.x - nearestX;
      const distanceY = center.y - nearestY;
      // 円だけの判定では、リングが領域端で途中から現れるため外半径を使う。
      if (
        distanceX * distanceX + distanceY * distanceY >
        drawnRadius * drawnRadius
      ) {
        continue;
      }
      nodes.push(
        Object.freeze({
          pitch,
          step,
          stepInPeriod: info.stepInPeriod,
          colorIndex: info.colorIndex,
          keyShape: info.keyShape,
          noteName: info.noteName,
          center,
          radius,
          emphasisRadii: Object.freeze({ ringRadius }),
          label: showLabel
            ? spelledLabels
              ? (spellPitchClass(pitchSystem, pitch) ?? info.pitchClassName)
              : closedLabel
            : null,
          inScale: info.inScale,
          style: styles.surface(
            {
              colorIndex: info.colorIndex,
              inScale: info.inScale,
              keyShape: info.keyShape,
            },
            'tonnetz',
          ),
          glow: null,
          previewGlow: null,
          subGlow: null,
          previewSubGlow: null,
        }),
      );
    }
  }
  return Object.freeze(
    nodes.sort(
      (left, right) =>
        left.pitch.two - right.pitch.two ||
        left.pitch.three - right.pitch.three,
    ),
  );
}

function edgeEndpoint(
  space: Project['space'],
  transform: TonnetzTransform,
  pitch: PythagoreanMonzo,
): Readonly<{ step: number | null; point: Point }> {
  const resolved = resolvePitch(space, pitch);
  return Object.freeze({
    step: resolved.ok ? resolved.value.stepFromOrigin : null,
    point: pitchToPoint(transform, pitch),
  });
}

export type TonnetzEdgesInput = Readonly<{
  edges: readonly PythagoreanMonzo[];
  space: Project['space'];
  transform: TonnetzTransform | null;
  nodes: readonly TonnetzNode[];
}>;

export function buildTonnetzEdges(
  input: TonnetzEdgesInput,
): readonly TonnetzEdge[] {
  const { space, transform, nodes } = input;
  if (transform === null || nodes.length === 0) return Object.freeze([]);
  const edges = new Map<string, TonnetzEdge>();
  for (const node of nodes) {
    for (let kind = 0; kind < input.edges.length; kind += 1) {
      const direction = input.edges[kind]!;
      for (const offset of [0, -1]) {
        const fromPitch = Object.freeze({
          two: node.pitch.two + offset * direction.two,
          three: node.pitch.three + offset * direction.three,
        });
        const toPitch = Object.freeze({
          two: fromPitch.two + direction.two,
          three: fromPitch.three + direction.three,
        });
        if (
          !Number.isSafeInteger(fromPitch.two) ||
          !Number.isSafeInteger(fromPitch.three) ||
          !Number.isSafeInteger(toPitch.two) ||
          !Number.isSafeInteger(toPitch.three)
        ) {
          continue;
        }
        const key = `${monzoKey(fromPitch)}>${monzoKey(toPitch)}`;
        if (edges.has(key)) continue;
        const from = edgeEndpoint(space, transform, fromPitch);
        const to = edgeEndpoint(space, transform, toPitch);
        edges.set(
          key,
          Object.freeze({
            kind,
            fromPitch,
            toPitch,
            from: from.point,
            to: to.point,
            fromStep: from.step,
            toStep: to.step,
          }),
        );
      }
    }
  }
  return Object.freeze([...edges.values()]);
}
