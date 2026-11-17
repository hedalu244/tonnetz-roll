import type { LatticeCoord, MidiNote, Project } from '../../core/model';
import { coordToPoint, representativeProjection } from '../../core/geometry';
import type {
  Point,
  Rect,
  TonnetzTransform,
  TonnetzShape,
} from '../../core/geometry';
import { log2HzToY } from '../../core/geometry';
import { representGridStep, resolvePitch } from '../../core/pitch';
import type { PitchSystem } from '../../core/pitch';
import type {
  SceneInput,
  TonnetzEdge,
  TonnetzMetrics,
  TonnetzNode,
} from './types';
import type { SceneStyleResolver } from './style-resolver';
import { midiForPitch, stepInfo } from './scene-common';
import { finiteNonNegative } from './geometry';

function pointKey(coord: LatticeCoord): string {
  return `${coord.u},${coord.v}`;
}

function greatestCommonDivisor(left: number, right: number): number {
  let a = Math.abs(left);
  let b = Math.abs(right);
  while (b !== 0) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }
  return a;
}

export type TonnetzMetricsInput = Readonly<{
  pitchRowHeight: number;
  edgeWidthRatio: number;
  nodeBorderWidthRatio: number;
  ringWidthRatio: number;
  labelFontRatio: number;
}>;

export function tonnetzMetrics(input: TonnetzMetricsInput): TonnetzMetrics {
  const rowHeight = finiteNonNegative(input.pitchRowHeight);
  return Object.freeze({
    edgeWidth: rowHeight * finiteNonNegative(input.edgeWidthRatio),
    nodeBorderWidth: rowHeight * finiteNonNegative(input.nodeBorderWidthRatio),
    ringWidth: rowHeight * finiteNonNegative(input.ringWidthRatio),
    labelFontSize: rowHeight * finiteNonNegative(input.labelFontRatio),
  });
}

export type TonnetzNodesInput = Readonly<{
  space: Project['space'];
  pitchSystem: PitchSystem;
  area: Rect;
  transform: TonnetzTransform | null;
  pitchRowHeight: number;
  nodeRadiusRatio: number;
  ringGapRatio: number;
  labelMinFontPx: number;
  metrics: TonnetzMetrics;
  midiReference: SceneInput['midiReference'];
  scale: Project['scaleMap'][number]['scale'];
  styles: SceneStyleResolver;
}>;

export function buildTonnetzNodes(
  input: TonnetzNodesInput,
): readonly TonnetzNode[] {
  const { space, pitchSystem, area, transform, midiReference, scale, styles } =
    input;
  const range = pitchSystem.editableStepRange;
  const log2HzPerStep = pitchSystem.log2HzPerStep;
  if (
    transform === null ||
    area.width <= 0 ||
    area.height <= 0 ||
    range === null ||
    log2HzPerStep === null ||
    pitchSystem.stepsPerPeriod === null ||
    space.tuning.kind !== 'equal-step'
  )
    return Object.freeze([]);
  const rowHeight = finiteNonNegative(input.pitchRowHeight);
  const radius = rowHeight * finiteNonNegative(input.nodeRadiusRatio);
  const ringRadius = radius + rowHeight * finiteNonNegative(input.ringGapRatio);
  const metrics = input.metrics;
  const drawnRadius = ringRadius + metrics.ringWidth / 2;
  const showLabel = metrics.labelFontSize >= input.labelMinFontPx;
  const [a, b] = space.tuning.generatorSteps;
  const divisor = greatestCommonDivisor(a, b);
  if (divisor === 0) return Object.freeze([]);
  const cycleU = b / divisor;
  const cycleV = -a / divisor;
  const periodX = transform.uVector.x * cycleU + transform.vVector.x * cycleV;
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
    const base = representative.value.coord;
    const baseX = coordToPoint(transform, base).x;
    // シアー時に領域の軸平行境界を逆変換すると候補が膨らむため、周期列を横方向で絞る。
    const first = (area.x - drawnRadius - baseX) / periodX;
    const last = (area.x + area.width + drawnRadius - baseX) / periodX;
    const minPeriod = Math.ceil(Math.min(first, last));
    const maxPeriod = Math.floor(Math.max(first, last));
    if (!Number.isSafeInteger(minPeriod) || !Number.isSafeInteger(maxPeriod))
      continue;
    const midi = midiForPitch(space, representative.value, midiReference);
    for (let period = minPeriod; period <= maxPeriod; period += 1) {
      const u = base.u + period * cycleU;
      const v = base.v + period * cycleV;
      if (!Number.isSafeInteger(u) || !Number.isSafeInteger(v)) continue;
      const coord = Object.freeze({ u, v });
      const center = coordToPoint(transform, coord);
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
          coord,
          step,
          stepInPeriod: info.stepInPeriod,
          colorIndex: info.colorIndex,
          keyShape: info.keyShape,
          noteName: info.noteName,
          midi,
          center,
          radius,
          emphasisRadii: Object.freeze({ ringRadius }),
          label: showLabel ? info.pitchClassName : null,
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
        left.coord.u - right.coord.u || left.coord.v - right.coord.v,
    ),
  );
}

function edgeEndpoint(
  space: Project['space'],
  transform: TonnetzTransform,
  coord: LatticeCoord,
  reference: SceneInput['midiReference'],
): Readonly<{ step: number | null; midi: MidiNote | null; point: Point }> {
  const pitch = { basisId: transform.basisId, coord };
  const resolved = resolvePitch(space, pitch);
  const midi = midiForPitch(space, pitch, reference);
  return Object.freeze({
    step: resolved.ok ? resolved.value.stepFromOrigin : null,
    midi,
    point: coordToPoint(transform, coord),
  });
}

export type TonnetzEdgesInput = Readonly<{
  edgeVectors: TonnetzShape['edges'];
  space: Project['space'];
  transform: TonnetzTransform | null;
  nodes: readonly TonnetzNode[];
  midiReference: SceneInput['midiReference'];
}>;

export function buildTonnetzEdges(
  input: TonnetzEdgesInput,
): readonly TonnetzEdge[] {
  const { space, transform, nodes, midiReference } = input;
  if (transform === null || nodes.length === 0) return Object.freeze([]);
  const edges = new Map<string, TonnetzEdge>();
  for (const node of nodes) {
    for (const kind of [0, 1, 2] as const) {
      const direction = input.edgeVectors[kind];
      for (const offset of [0, -1]) {
        const fromCoord = Object.freeze({
          u: node.coord.u + offset * direction.u,
          v: node.coord.v + offset * direction.v,
        });
        const toCoord = Object.freeze({
          u: fromCoord.u + direction.u,
          v: fromCoord.v + direction.v,
        });
        if (
          !Number.isSafeInteger(fromCoord.u) ||
          !Number.isSafeInteger(fromCoord.v) ||
          !Number.isSafeInteger(toCoord.u) ||
          !Number.isSafeInteger(toCoord.v)
        ) {
          continue;
        }
        const key = `${pointKey(fromCoord)}>${pointKey(toCoord)}`;
        if (edges.has(key)) continue;
        const from = edgeEndpoint(space, transform, fromCoord, midiReference);
        const to = edgeEndpoint(space, transform, toCoord, midiReference);
        edges.set(
          key,
          Object.freeze({
            kind,
            fromCoord,
            toCoord,
            from: from.point,
            to: to.point,
            fromStep: from.step,
            toStep: to.step,
            fromMidi: from.midi,
            toMidi: to.midi,
          }),
        );
      }
    }
  }
  return Object.freeze([...edges.values()]);
}
