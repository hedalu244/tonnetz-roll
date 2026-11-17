import type { LatticeCoord, MidiNote, Project } from '../../core/model';
import { MIDI_NOTE_MAX } from '../../core/model';
import {
  coordToPoint,
  log2HzToY,
  midiLog2,
  representativeProjection,
} from '../../core/geometry';
import { pitchFromMidi } from '../../core/pitch';
import type {
  Point,
  Rect,
  TonnetzTransform,
  TonnetzShape,
} from '../../core/geometry';
import type {
  SceneInput,
  TonnetzEdge,
  TonnetzMetrics,
  TonnetzNode,
} from './types';
import type { SceneStyleResolver } from './style-resolver';
import { pitchClass, midiForPitch } from './scene-common';
import { finiteNonNegative } from './geometry';
import { NOTE_NAMES } from './labels';

function pointKey(coord: LatticeCoord): string {
  return `${coord.u},${coord.v}`;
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
  area: Rect;
  transform: TonnetzTransform | null;
  pitchRowHeight: number;
  nodeRadiusRatio: number;
  ringGapRatio: number;
  labelMinFontPx: number;
  metrics: TonnetzMetrics;
  midiReference: SceneInput['midiReference'];
  scalePitchClasses: ReadonlySet<number>;
  styles: SceneStyleResolver;
}>;

export function buildTonnetzNodes(
  input: TonnetzNodesInput,
): readonly TonnetzNode[] {
  const { space, area, transform, midiReference, scalePitchClasses, styles } =
    input;
  if (transform === null || area.width <= 0 || area.height <= 0) return [];
  if (space.tuning.kind !== 'equal-step') return [];
  const rowHeight = finiteNonNegative(input.pitchRowHeight);
  const radius = rowHeight * finiteNonNegative(input.nodeRadiusRatio);
  const ringRadius = radius + rowHeight * finiteNonNegative(input.ringGapRatio);
  const metrics = input.metrics;
  const drawnRadius = ringRadius + metrics.ringWidth / 2;
  const showLabel = metrics.labelFontSize >= input.labelMinFontPx;
  const [a, b] = space.tuning.generatorSteps;
  const periodX = transform.uVector.x * b - transform.vVector.x * a;
  if (!Number.isFinite(periodX) || periodX === 0) return [];
  const projection = representativeProjection(transform);
  const nodes: TonnetzNode[] = [];

  // 同音の横の列を走査し、大きいシアーで格子の外接矩形が膨らむのを避ける。
  for (let midiNumber = 0; midiNumber <= MIDI_NOTE_MAX; midiNumber += 1) {
    const midi = midiNumber as MidiNote;
    const y = log2HzToY(transform.pitchAxis, midiLog2(midiReference, midi));
    if (y < area.y - drawnRadius || y > area.y + area.height + drawnRadius)
      continue;
    const representative = pitchFromMidi(
      space,
      midi,
      midiReference,
      projection,
    );
    if (!representative.ok) continue;
    const base = representative.value.coord;
    const baseX = coordToPoint(transform, base).x;
    const first = (area.x - drawnRadius - baseX) / periodX;
    const last = (area.x + area.width + drawnRadius - baseX) / periodX;
    const minPeriod = Math.ceil(Math.min(first, last));
    const maxPeriod = Math.floor(Math.max(first, last));
    if (!Number.isSafeInteger(minPeriod) || !Number.isSafeInteger(maxPeriod))
      continue;
    for (let period = minPeriod; period <= maxPeriod; period += 1) {
      const u = base.u + period * b;
      const v = base.v - period * a;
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
      // 円だけで判定すると、領域の端のリングがスクロールの途中で現れたり消えたりする。
      if (
        distanceX * distanceX + distanceY * distanceY >
        drawnRadius * drawnRadius
      ) {
        continue;
      }
      const pc = pitchClass(midi);
      const inScale = scalePitchClasses.has(pc);
      nodes.push(
        Object.freeze({
          coord,
          midi,
          center,
          radius,
          emphasisRadii: Object.freeze({
            ringRadius,
          }),
          label: showLabel ? (NOTE_NAMES[pc] ?? 'C') : null,
          inScale,
          style: styles.surface({ pitchClass: pc, inScale }, 'tonnetz'),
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
): Readonly<{ midi: MidiNote | null; point: Point }> {
  const midi = midiForPitch(
    space,
    { basisId: transform.basisId, coord },
    reference,
  );
  return Object.freeze({ midi, point: coordToPoint(transform, coord) });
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
  if (transform === null || nodes.length === 0) return [];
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
            fromMidi: from.midi,
            toMidi: to.midi,
          }),
        );
      }
    }
  }
  return Object.freeze([...edges.values()]);
}
